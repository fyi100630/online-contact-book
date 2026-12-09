#!/usr/bin/env node
// pixel-contrast.mjs — 用「真的畫出來的像素」量文字對比（WCAG AA：一般文字 4.5:1，大字 3:1）。
//
// 為什麼不只用 axe：axe 只讀 DOM 的背景色，看不到 WebGL 玻璃折射出來的桌布色光；而玻璃底下的顏色
// 會隨捲動位置改變（色光是頁面裡的元素）。所以這支腳本直接量畫面上的像素。
//
// 做法：每一頁先記下所有文字（文字節點、輸入框的 placeholder）的顏色與大小 → 把文字全部變透明 →
//       由上往下逐段捲動、每段截一張（這樣玻璃跟真人使用時一樣是「捲到才畫」）→
//       量每個文字框裡每個像素與文字色的對比（文字有 opacity 時先混色），取第 10 百分位：
//       文字框內有 10% 以上的像素不達標，就算讀不清楚（避免被玻璃邊緣的單點高光誤導）。
//       被 sticky 的列或別的層蓋住的文字會略過。
//
//   node scripts/pixel-contrast.mjs --base=http://localhost:3000 [--login=帳號 --password=密碼]
//        [--combos=desktop/light,desktop/dark,phone/light,phone/dark]   預設四種全跑
//        [--paths=/,/login,/manage]   預設：公開頁 + （有給 --login 時）所有管理頁
//        [--dialogs]                  另外量四個對話框（整週、新增事項、停用確認、新增帳號；需要 --login，按鈕文字依示範資料）
//
//   沒給 --login 只掃公開頁（/ 與 /login）。示範模式的帳號見 docs/DEMO.md。有任何文字不達標就以 1 結束。
//
// 限制：
//   - 只量「頁面上看得到的文字」；對話框要加 --dialogs；下拉選單、通知（toast）沒有量。
//   - 對話框裡要捲動才看得到的部分（欄位多、視窗矮時）只量得到第一屏。
//   - 輸入框裡「已經打的字」不量（用 --ink，是最高對比的那個 token）。
//   - 軟體 WebGL（CI、雲端容器）也能用：量的是畫出來的顏色，不是速度。
//   - bypassCSP 只是為了能注入「文字變透明」的樣式，不會改變應用程式本身。
//   - 需要 Playwright（npm i -D playwright，或使用環境裡已安裝的）。
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const a = Object.fromEntries(
  process.argv.slice(2).map((s) => {
    const m = s.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [s.replace(/^--/, ''), '1'];
  }),
);
if (!a.base) {
  console.error('用法：node scripts/pixel-contrast.mjs --base=http://localhost:3000 [--login=帳號 --password=密碼]（細節見檔案開頭）');
  process.exit(2);
}
const BASE = a.base.replace(/\/$/, '');

const profiles = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const ALL = ['desktop/light', 'desktop/dark', 'phone/light', 'phone/dark'];
const combos = (a.combos ? a.combos.split(',') : ALL).map((c) => c.split('/'));
const MANAGE = ['/manage', '/manage/announcement', '/manage/timetable', '/manage/users', '/manage/trash', '/manage/data', '/manage/app', '/manage/activity', '/manage/security', '/manage/account'];
const publicPaths = ['/login', '/'];
const authedPaths = a.login ? ['/', ...MANAGE] : [];
const explicit = a.paths ? a.paths.split(',') : null;

// ---- 在應用程式頁面裡執行：記下所有文字 ----
const collect = () => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  // 任何 CSS 顏色格式（含 lab()／oklch()）都先畫成一個像素再讀回 sRGB
  const toRGBA = (css) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = css;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity);
    return o;
  };
  const label = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'OPTION', 'TITLE']);
  window.__tn = [];
  window.__exempt = 0;
  // WCAG 1.4.3：停用狀態的控制項不要求對比，略過但要記數（報告裡會列出，不偷偷吃掉）
  const disabled = (el) => !!el.closest('button,input,select,textarea,a,[role="button"],[role="radio"],[role="tab"],[role="menuitem"],[role="option"]')?.matches(':disabled,[aria-disabled="true"],[data-disabled]');

  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.trim();
    if (!t) continue;
    const el = n.parentElement;
    if (!el || SKIP.has(el.tagName)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (disabled(el)) {
      window.__exempt++;
      continue;
    }
    const [r, g, b, al] = toRGBA(cs.color);
    const alpha = al * opacityOf(el);
    if (alpha < 0.05) continue;
    window.__tn.push({ node: n, el, text: t.slice(0, 22), fg: [r, g, b], a: alpha, size: parseFloat(cs.fontSize), weight: parseInt(cs.fontWeight, 10) || 400, tag: label(el) });
  }

  // placeholder 是偽元素，不是文字節點
  for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!el.matches(':placeholder-shown')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (disabled(el)) {
      window.__exempt++;
      continue;
    }
    const ps = getComputedStyle(el, '::placeholder');
    const [r, g, b, al] = toRGBA(ps.color);
    const alpha = al * opacityOf(el);
    if (alpha < 0.05) continue;
    window.__tn.push({ node: null, el, text: 'placeholder: ' + (el.getAttribute('placeholder') || '').slice(0, 12), fg: [r, g, b], a: alpha, size: parseFloat(ps.fontSize) || parseFloat(cs.fontSize), weight: parseInt(ps.fontWeight, 10) || 400, tag: label(el) });
  }
  return window.__tn.length;
};

// ---- 在應用程式頁面裡執行：目前捲動位置下，完整落在視窗內、而且沒被別的東西蓋住的文字框 ----
const rectsNow = () => {
  const W = innerWidth;
  const H = innerHeight;
  const out = [];
  window.__tn.forEach((t, i) => {
    let rs;
    if (t.node) {
      if (!t.node.isConnected) return;
      const r = document.createRange();
      r.selectNodeContents(t.node);
      rs = [...r.getClientRects()];
    } else {
      if (!t.el.isConnected) return;
      // 輸入框：內容區（扣掉邊框與內距）
      const q = t.el.getBoundingClientRect();
      const cs = getComputedStyle(t.el);
      const l = q.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const tp = q.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
      const wd = q.width - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ht = Math.min(q.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), t.size * 1.6);
      rs = [{ left: l, top: tp, right: l + wd, bottom: tp + ht, width: wd, height: ht }];
    }
    rs = rs.filter((q) => q.width > 1 && q.height > 1 && q.left >= 0 && q.top >= 0 && q.right <= W && q.bottom <= H);
    if (!rs.length) return;
    const mid = rs[Math.floor(rs.length / 2)];
    const top = document.elementFromPoint(mid.left + mid.width / 2, mid.top + mid.height / 2);
    if (!top || !(t.el.contains(top) || top.contains(t.el))) return; // 被 sticky 的列或別的層蓋住了
    out.push({ i, rects: rs.map((q) => ({ x: q.left, y: q.top, w: q.width, h: q.height })) });
  });
  return out;
};

// ---- 在空白頁裡執行：解碼截圖，量每個文字框的對比 ----
const analyze = async ({ b64, items, W }) => {
  const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
  const bmp = await createImageBitmap(blob);
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  const s = bmp.width / W;
  const f = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const L = (r, g, b) => 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  const res = [];
  for (const it of items) {
    const ratios = [];
    for (const r of it.rects) {
      const x0 = Math.max(0, Math.floor(r.x * s));
      const y0 = Math.max(0, Math.floor(r.y * s));
      const x1 = Math.min(bmp.width, Math.ceil((r.x + r.w) * s));
      const y1 = Math.min(bmp.height, Math.ceil((r.y + r.h) * s));
      if (x1 <= x0 || y1 <= y0) continue;
      const d = cx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      for (let k = 0; k < d.length; k += 4) {
        const br = d[k];
        const bg = d[k + 1];
        const bb = d[k + 2];
        const l1 = L(it.a * it.fg[0] + (1 - it.a) * br, it.a * it.fg[1] + (1 - it.a) * bg, it.a * it.fg[2] + (1 - it.a) * bb);
        const l2 = L(br, bg, bb);
        ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
      }
    }
    if (!ratios.length) continue;
    ratios.sort((x, y) => x - y);
    res.push({ i: it.i, p10: ratios[Math.floor(ratios.length * 0.1)], min: ratios[0] });
  }
  return res;
};

// 等視窗內每一片玻璃都畫好（元件庫畫好之後會在 host 上標 data-glass-ready），最多 6 秒；再多留 400ms 讓最後一幀落地。
// 不用固定秒數：機器忙的時候（CI、同時跑好幾組）固定等法會截到「還沒畫好的備援外觀」，量到的就不是真實畫面。
const glassReady = async (page) => {
  await page
    .waitForFunction(
      () => {
        const H = innerHeight;
        return [...document.querySelectorAll('[data-glass-host]')].every((h) => {
          const r = h.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > H) return true;
          // 鏡片容器（週曆、分頁：沒有 data-glass-tone 的 div）閒置時只靠 CSS 高亮、不畫 canvas，要等選取變動才會畫，不等它
          if (h.tagName === 'DIV' && !h.hasAttribute('data-glass-tone')) return true;
          return h.hasAttribute('data-glass-ready');
        });
      },
      null,
      { timeout: 6000 },
    )
    .catch(() => {});
  await page.waitForTimeout(400);
};

const browser = await chromium.launch();
let nodesTotal = 0;
let failTotal = 0;

for (const [pname, scheme] of combos) {
  const prof = profiles[pname];
  if (!prof || !['light', 'dark'].includes(scheme)) {
    console.error(`不認得的組合：${pname}/${scheme}（可用：${ALL.join(', ')}）`);
    process.exit(2);
  }
  const tag = `${pname}/${scheme}`;
  const ctx = await browser.newContext({ ...prof, colorScheme: scheme, bypassCSP: true });
  const helper = await ctx.newPage();
  await helper.goto('about:blank');
  const worst = new Map(); // 路徑|文字編號 → 最差的那一次
  const perPage = [];
  let exempt = 0;

  const measure = async (page, route, opts = {}) => {
    const path = opts.label ?? route; // 報告裡顯示的名稱（對話框會是「路徑 [名稱]」）
    await page.goto(BASE + route, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500); // 第一次畫玻璃要編譯 shader
    await glassReady(page);
    if (opts.open) {
      await opts.open(page); // 開對話框
      await page.waitForTimeout(600);
      await glassReady(page);
    }
    const found = await page.evaluate(collect);
    exempt += await page.evaluate(() => window.__exempt);
    const meta = await page.evaluate(() => window.__tn.map((t) => ({ text: t.text, tag: t.tag, fg: t.fg, a: t.a, size: t.size, weight: t.weight })));
    await page.addStyleTag({ content: '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}::placeholder{color:transparent!important}' });
    const { H, total } = await page.evaluate(() => ({ H: innerHeight, total: document.documentElement.scrollHeight }));
    const step = Math.floor(H * 0.75);
    const ys = [];
    for (let y = 0; y < total - H; y += step) ys.push(y);
    ys.push(Math.max(0, total - H));
    const seen = new Set();
    for (const y of ys) {
      await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y);
      await page.waitForTimeout(600); // 讓 IntersectionObserver 先把剛捲進來的玻璃叫醒
      await glassReady(page);
      const items = (await page.evaluate(rectsNow)).map((it) => ({ ...it, fg: meta[it.i].fg, a: meta[it.i].a }));
      if (!items.length) continue;
      const png = await page.screenshot({ type: 'png', scale: 'css' });
      const res = await helper.evaluate(analyze, { b64: png.toString('base64'), items, W: page.viewportSize().width });
      for (const r of res) {
        const key = `${path}|${r.i}`;
        seen.add(key);
        const prev = worst.get(key);
        if (!prev || r.p10 < prev.p10) worst.set(key, { ...r, path, ...meta[r.i] });
      }
    }
    perPage.push(`${path} ${seen.size}/${found}`);
  };

  const anon = await ctx.newPage();
  for (const p of explicit ?? publicPaths) await measure(anon, p);
  await anon.close();
  if (a.login) {
    const resp = await ctx.request.post(BASE + '/api/auth/login', { data: { username: a.login, password: a.password ?? '' }, headers: { Origin: BASE } });
    if (!resp.ok()) {
      console.error(`登入失敗（HTTP ${resp.status()}）：請確認 --login／--password`);
      process.exit(2);
    }
    const page = await ctx.newPage();
    if (!explicit) for (const p of authedPaths) await measure(page, p); // 給了 --paths 就只量指定的頁（想快速試對話框時用）
    if (a.dialogs) {
      const press = (loc) => (prof.hasTouch ? loc.tap() : loc.click());
      const states = [
        ['/', '整週', async (pg) => { await press(pg.getByRole('button', { name: '整週' })); await pg.getByRole('dialog').waitFor(); }],
        ['/manage', '新增事項', async (pg) => { await press(pg.getByRole('button', { name: '新增事項' })); await pg.getByRole('dialog').waitFor(); }],
        ['/manage/users', '停用確認', async (pg) => { await press(pg.getByRole('button', { name: '停用', exact: true }).first()); await pg.getByRole('alertdialog').waitFor(); }],
        ['/manage/users', '新增帳號', async (pg) => { await press(pg.getByRole('button', { name: '新增帳號' })); await pg.getByRole('dialog').waitFor(); }],
      ];
      for (const [route, name, open] of states) await measure(page, route, { label: `${route} [${name}]`, open });
    }
  }
  await ctx.close();

  const need = (r) => (r.size >= 24 || (r.size >= 18.66 && r.weight >= 700) ? 3 : 4.5);
  const rows = [...worst.values()];
  const fails = rows.filter((r) => r.p10 < need(r));
  nodesTotal += rows.length;
  failTotal += fails.length;
  console.log(`\n=== ${tag}：量了 ${rows.length} 段文字（真實像素）｜不達標：${fails.length}｜停用的控制項（WCAG 1.4.3 免除）：${exempt}`);
  console.log('    （量到／找到）' + perPage.join('  '));
  // 相同位置、相同文字、相同樣式的合併成一行（例如列表裡每一列都有的「停用」），顯示最差的那一次
  const group = (list) => {
    const m = new Map();
    for (const r of list) {
      const k = `${r.path}|${r.text}|${r.tag}|${r.fg}`;
      const g = m.get(k);
      if (!g) m.set(k, { ...r, n: 1 });
      else {
        g.n++;
        if (r.p10 < g.p10) Object.assign(g, { p10: r.p10, min: r.min });
      }
    }
    return [...m.values()];
  };
  const show = (r, mark) => console.log(`  ${mark} p10=${r.p10.toFixed(2)} min=${r.min.toFixed(2)} 需要=${need(r)}  ${r.path.padEnd(22)} "${r.text}"${r.n > 1 ? ' ×' + r.n : ''}  ${r.tag}  文字色=rgb(${r.fg.map(Math.round)}) 不透明度=${r.a.toFixed(2)} ${r.size}px/${r.weight}`);
  for (const r of group(fails).sort((x, y) => x.p10 - y.p10).slice(0, 30)) show(r, 'FAIL');
  console.log('  — 餘裕最小的幾段（通過的）：');
  for (const r of group(rows.filter((r) => r.p10 >= need(r))).sort((x, y) => x.p10 / need(x) - y.p10 / need(y)).slice(0, 5)) show(r, '  ok');
}
await browser.close();
console.log(`\n${failTotal ? 'FAIL' : 'PASS'}：共量 ${nodesTotal} 段文字，不達標 ${failTotal} 段`);
process.exitCode = failTotal ? 1 : 0;
