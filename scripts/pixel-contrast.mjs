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
//        [--paths=/,/login,/manage]   預設：公開頁 + （有給 --login 時）所有管理頁；給了 --paths 就只量這幾頁（有 --login 時用登入身分量）
//        [--dump=資料夾]              不達標的文字框會在截圖上用紅框圈出來，存到這個資料夾（除錯用）
//        [--mode=full|balanced|lite]  要量哪一種玻璃模式（預設 full）；每頁用 ?glass=… 釘住，量完驗證沒被安全閥降級
//        [--hover]                    桌面版另外量「滑鼠停在每種玻璃控制項上」的樣子（hover 時引擎會重取底色）
//        [--show=文字]                把量到的、文字含這段的每一段都印出來（確認某段文字真的有被量到）
//        [--only=名稱]                搭配 --dialogs：只量名稱含這段文字的狀態
//        [--unmeasured]               把「找到了、卻沒量到」的文字逐段列出並說明原因（找量測盲點用；對話框開著時背後頁面的字都會列，是正常的）
//        [--dialogs]                  另外量八個「疊在頁面上」的狀態：五個對話框（整週、新增事項、停用確認、重設密碼確認、新增帳號）、
//                                     下拉選單、兩種通知（成功、錯誤）；需要 --login，按鈕文字依示範資料
//
//   沒給 --login 只掃公開頁（/ 與 /login）。示範模式的帳號見 docs/DEMO.md。有任何文字不達標就以 1 結束。
//
// 限制：
//   - 只量「頁面上看得到的文字」；對話框、下拉選單、通知要加 --dialogs。
//   - 文字只被浮層（下拉清單、對話框）蓋住一部分時，整個文字框仍會被量，浮層的底色會混進去，結果可能偏嚴（誤報）。
//     判斷有沒有被蓋住只看文字框正中央那一點。這種文字被擋住了，通常也不是使用者當下要讀的。
//   - 對話框裡要捲動才看得到的部分（欄位多、視窗矮時）只量得到第一屏。
//   - 輸入框裡「已經打的字」不量（用 --ink，是最高對比的那個 token）。
//   - 軟體 WebGL（CI、雲端容器）也能用：量的是畫出來的顏色，不是速度。
//   - bypassCSP 只是為了能注入「文字變透明」的樣式，不會改變應用程式本身。
//   - 需要 Playwright（npm i -D playwright，或使用環境裡已安裝的）。
import fs from 'node:fs';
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
const rectsNow = (ctl) => {
  if (!window.__tn) throw new Error('頁面在量測途中被重新載入');
  const W = innerWidth;
  const H = innerHeight;
  const out = [];
  window.__tn.forEach((t, i) => {
    if (ctl != null && !(t.el && window.__ctl[ctl].contains(t.el))) return; // hover 量測：只看這個控制項裡面的字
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
    // 從最上層往下找第一個「看得見」的層：完全透明的層不算蓋住。Switch 用一個 opacity:0、鋪滿整個 <label> 的 <input> 讓點文字也能切換，
    // 只看最上面那一層的話，開關旁邊的字會被當成「被蓋住」而略過（實際發生過：所有 Switch 的標籤文字，先前每一輪都沒被量到）。
    // pointer-events:none 的元素（例如左下角釘住的「示範資料」標籤）不會出現在 elementsFromPoint 裡，怎麼測都像「被蓋住」，也就從來沒被量過。
    // 所以量它的時候，暫時讓這個元素自己可以被點到再看誰在最上面；真的有東西蓋在它上面時，最上面仍然是那個東西，判斷不會變鬆。
    const inert = getComputedStyle(t.el).pointerEvents === 'none';
    const keep = t.el.style.getPropertyValue('pointer-events');
    const keepPri = t.el.style.getPropertyPriority('pointer-events');
    if (inert) t.el.style.setProperty('pointer-events', 'auto', 'important');
    const stack = document.elementsFromPoint(mid.left + mid.width / 2, mid.top + mid.height / 2);
    if (inert) {
      if (keep) t.el.style.setProperty('pointer-events', keep, keepPri);
      else t.el.style.removeProperty('pointer-events');
    }
    const top = stack.find((e) => {
      const s = getComputedStyle(e);
      return s.opacity !== '0' && s.visibility !== 'hidden';
    });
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

// ---- 在空白頁裡執行：在截圖上用紅框圈出不達標的文字框（--dump 除錯用）----
const annotate = async ({ b64, rects, W }) => {
  const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
  const bmp = await createImageBitmap(blob);
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const cx = cv.getContext('2d');
  cx.drawImage(bmp, 0, 0);
  const s = bmp.width / W;
  cx.lineWidth = 2;
  cx.strokeStyle = '#ff0033';
  for (const r of rects) cx.strokeRect(r.x * s - 1, r.y * s - 1, r.w * s + 2, r.h * s + 2);
  const out = await cv.convertToBlob({ type: 'image/png' });
  const buf = new Uint8Array(await out.arrayBuffer());
  let bin = '';
  for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode(...buf.subarray(k, k + 0x8000));
  return btoa(bin);
};

// 等視窗內每一片玻璃都畫好（元件庫畫好之後會在 host 上標 data-glass-ready），最多 6 秒；再多留 400ms 讓最後一幀落地。
// 不用固定秒數：機器忙的時候（CI、同時跑好幾組）固定等法會截到「還沒畫好的備援外觀」，量到的就不是真實畫面。
let readyTimeouts = 0; // 等了 6 秒玻璃還沒畫好的次數（機器太忙時才會有；有的話，那一刻截到的可能是還沒畫好的備援外觀）
const glassReady = async (page) => {
  await page
    .waitForFunction(
      () => {
        const mode = document.documentElement.dataset.glass;
        if (mode === 'lite') return true; // 簡易畫面沒有 WebGL，沒有東西要等
        const H = innerHeight;
        const W = innerWidth;
        return [...document.querySelectorAll('[data-glass-host]')].every((h) => {
          const r = h.getBoundingClientRect();
          // 視窗外的不等：含左右（手機版關著的側邊欄抽屜在畫面左邊之外，引擎不會叫它畫，永遠不會 ready）
          if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return true;
          if (mode === 'balanced' && h.classList.contains('surface')) return true; // balanced：面板的玻璃層關掉了（只剩 CSS 霜化），不會 ready
          // 鏡片容器（週曆、分頁：沒有 data-glass-tone 的 div）閒置時只靠 CSS 高亮、不畫 canvas，要等選取變動才會畫，不等它
          if (h.tagName === 'DIV' && !h.hasAttribute('data-glass-tone')) return true;
          return h.hasAttribute('data-glass-ready');
        });
      },
      null,
      { timeout: 6000 },
    )
    .catch(() => {
      readyTimeouts++;
    });
  await page.waitForTimeout(400);
};

// WCAG AA：一般文字 4.5:1；大字（≥24px，或 ≥18.66px 且粗體）3:1
const need = (r) => (r.size >= 24 || (r.size >= 18.66 && r.weight >= 700) ? 3 : 4.5);

// 玻璃的「安全閥」（src/components/glass/boot.ts）在畫面太卡時會自動降級（full → balanced → lite），而且記在 localStorage。
// 量測機器一忙（平行跑好幾組、軟體 WebGL）它就會動，之後量到的就不是「完整玻璃」（實際發生過：同一段文字平行跑量到 3.7:1、單獨跑是 5.7:1）。
// 所以每一頁都用 ?glass=… 釘住起始模式（同時清掉舊的記憶），量完再讀 <html data-glass> 確認沒被降級；
// 被降級的那一頁整頁作廢重量，三次都不行就列為「量測無效」並以非零結束，不會假裝通過。
const MODE_OF = { on: 'full', balanced: 'balanced', off: 'lite' };
const PARAM_OF = { full: 'on', balanced: 'balanced', lite: 'off' };
const wantMode = a.mode ?? 'full';
if (!PARAM_OF[wantMode]) {
  console.error(`不認得的 --mode：${wantMode}（可用：full、balanced、lite）`);
  process.exit(2);
}
const withGlass = (route) => (/[?&]glass=/.test(route) ? route : `${route}${route.includes('?') ? '&' : '?'}glass=${PARAM_OF[wantMode]}`);
const modeOf = (route) => MODE_OF[(route.match(/[?&]glass=(\w+)/) ?? [])[1]] ?? wantMode;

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
  let retries = 0;
  const readyTimeoutsAtStart = readyTimeouts;
  const invalid = []; // 三次都量不成的頁（模式被降級、按鈕找不到……）
  const modeCount = new Map(); // 量測結束時 <html data-glass> 的模式 → 頁數

  const measureOnce = async (page, route, opts = {}) => {
    const path = opts.label ?? route; // 報告裡顯示的名稱（對話框會是「路徑 [名稱]」）
    await page.goto(BASE + withGlass(route), { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500); // 第一次畫玻璃要編譯 shader
    await glassReady(page);
    if (opts.open) {
      await opts.open(page); // 開對話框
      await page.waitForTimeout(600);
      await glassReady(page);
    }
    // 對話框、下拉選單、通知的進場動畫會讓文字的有效不透明度還在變（實際發生過：下拉選單的選項量到 51% 不透明度、3.5:1）：
    // 等「每段文字的有效不透明度」連續兩次相同（隔 0.4 秒）再量，量到的才是穩定的畫面，不是進場的過渡。
    const signature = () => page.evaluate(() => JSON.stringify(window.__tn.map((t) => [t.text, Math.round(t.a * 100)])));
    let found = await page.evaluate(collect);
    let sig = await signature();
    for (let k = 0; k < 10; k++) {
      await page.waitForTimeout(400);
      found = await page.evaluate(collect);
      const next = await signature();
      if (next === sig) break;
      sig = next;
    }
    const exemptHere = await page.evaluate(() => window.__exempt);
    const meta = await page.evaluate(() => window.__tn.map((t) => ({ text: t.text, tag: t.tag, fg: t.fg, a: t.a, size: t.size, weight: t.weight })));
    // nextjs-portal：Next 開發伺服器的浮動徽章（左下角的「N」），只在 dev 出現、不是應用程式的畫面；手機版面滿版，文字會被它蓋住一角，量測時隱藏。
    // 把文字藏起來只能動「填色」（-webkit-text-fill-color）、不能動 color：元件庫解析顏色的做法是建一個 <span>、設 inline color、再讀 computed color，
    // 全站 color:transparent!important 會把那個探針也蓋成透明，引擎遇到沒快取過的顏色（例如 hover 時列的半透明底）就全部變成透明黑，按鈕被畫成黑的——量到的就不是真實畫面了。
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}*,*::before,*::after{-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;text-decoration-color:transparent!important}::placeholder{-webkit-text-fill-color:transparent!important}' });
    const { H, total } = await page.evaluate(() => ({ H: innerHeight, total: document.documentElement.scrollHeight }));
    const step = Math.floor(H * 0.75);
    const ys = [];
    for (let y = 0; y < total - H; y += step) ys.push(y);
    ys.push(Math.max(0, total - H));
    const seen = new Set();
    const local = new Map(); // 這一次嘗試量到的（成功才併進 worst，被作廢的不留痕跡）
    // 截一張圖、量這些文字框，每段文字只記最差的那一次；--dump 時把不達標的框圈起來存檔
    const shoot = async (p, items, ytag, into) => {
      const png = await page.screenshot({ type: 'png', scale: 'css' });
      const res = await helper.evaluate(analyze, { b64: png.toString('base64'), items, W: page.viewportSize().width });
      for (const r of res) {
        const key = `${p}|${r.i}`;
        into.add(key);
        const prev = local.get(key);
        if (!prev || r.p10 < prev.p10) local.set(key, { ...r, path: p, ...meta[r.i] });
      }
      if (a.dump) {
        const bad = res.filter((r) => r.p10 < need(meta[r.i]));
        if (bad.length) {
          const rects = bad.flatMap((r) => items.find((it) => it.i === r.i).rects);
          const out = await helper.evaluate(annotate, { b64: png.toString('base64'), rects, W: page.viewportSize().width });
          fs.mkdirSync(a.dump, { recursive: true });
          const name = `${tag.replace('/', '-')}${p.replace(/[^\w\u4e00-\u9fff]+/g, '_')}@${ytag}.png`;
          fs.writeFileSync(`${a.dump}/${name}`, Buffer.from(out, 'base64'));
        }
      }
    };
    for (const y of ys) {
      await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y);
      await page.waitForTimeout(600); // 讓 IntersectionObserver 先把剛捲進來的玻璃叫醒
      await glassReady(page);
      const items = (await page.evaluate(rectsNow)).map((it) => ({ ...it, fg: meta[it.i].fg, a: meta[it.i].a }));
      if (items.length) await shoot(path, items, y, seen);
    }

    // ---- 對話框裡有自己的捲動區（欄位多、視窗矮時，例如「新增事項」）----
    // 上面捲的是整個頁面，捲不到對話框裡面：第一屏以外的字（手機上的快速日期、「標為重要」）會漏掉。
    // 這裡把對話框裡每個捲動容器逐段捲下去各量一次，量完捲回頂端（後面的 hover 照原本的位置量）。
    const scrollers = await page.evaluate(() => {
      const d = document.querySelector('[role="alertdialog"],[role="dialog"]');
      window.__scrollers = d
        ? [d, ...d.querySelectorAll('*')].filter((e) => {
            const oy = getComputedStyle(e).overflowY;
            return (oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1;
          })
        : [];
      return window.__scrollers.length;
    });
    for (let k = 0; k < scrollers; k++) {
      const stops = await page.evaluate((k) => {
        const e = window.__scrollers[k];
        const step = Math.max(40, Math.floor(e.clientHeight * 0.75));
        const out = [];
        for (let y = step; y < e.scrollHeight - e.clientHeight; y += step) out.push(y);
        out.push(e.scrollHeight - e.clientHeight);
        return out;
      }, k);
      for (const y of stops) {
        await page.evaluate(([k, y]) => window.__scrollers[k].scrollTo({ top: y, behavior: 'instant' }), [k, y]);
        await page.waitForTimeout(600);
        await glassReady(page);
        const items = (await page.evaluate(rectsNow)).map((it) => ({ ...it, fg: meta[it.i].fg, a: meta[it.i].a }));
        if (items.length) await shoot(path, items, `d${k}-${y}`, seen);
      }
      await page.evaluate((k) => window.__scrollers[k].scrollTo({ top: 0, behavior: 'instant' }), k);
    }
    if (scrollers) await page.waitForTimeout(400);

    // ---- 滑鼠停在控制項上（只有桌面；手機沒有 hover）----
    // 玻璃按鈕的底色是引擎「重取樣」得來的（宿主自己的 CSS 與往上第一個有背景色的祖先），hover 時會重取一次，
    // 閒置時看起來正常的按鈕，hover 時可能被祖先的 hover 底色染掉（實際抓到：垃圾桶列的「還原」）。
    // 只量玻璃宿主；相同標籤的控制項（例如每一列的「停用」）只量第一個。對話框開著時只量對話框裡的。
    const hpath = `${path} ⟨hover⟩`;
    const hseen = new Set();
    if (a.hover && !prof.hasTouch) {
      const n = await page.evaluate(() => {
        const scope = document.querySelector('[role="alertdialog"],[role="dialog"]') ?? document;
        const keys = new Set();
        window.__ctl = [];
        for (const el of scope.querySelectorAll('[data-glass-host]')) {
          if (el.classList.contains('surface') || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
          if (!el.matches('button, a[href], input, textarea, [role="tab"], [role="radio"], [role="combobox"], [role="switch"], [role="checkbox"], .ui-field')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) continue;
          const label = (el.textContent || el.getAttribute('aria-label') || el.querySelector('input,textarea')?.getAttribute('placeholder') || '').trim().slice(0, 30);
          const key = el.tagName + '|' + label;
          if (keys.has(key)) continue;
          keys.add(key);
          window.__ctl.push(el);
        }
        return window.__ctl.length;
      });
      for (let k = 0; k < n; k++) {
        const pos = await page.evaluate((k) => {
          const el = window.__ctl[k];
          if (!el?.isConnected) return null;
          if (!el.closest('[role="alertdialog"],[role="dialog"]')) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          const r = el.getBoundingClientRect();
          if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return null;
          // near：控制項旁邊一點、還在同一個容器裡的位置（左邊放不下就放右邊）
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, near: r.left > 24 ? r.left - 14 : Math.min(innerWidth - 4, r.right + 14) };
        }, k);
        if (!pos) continue;
        // 真人是先把滑鼠移到「容器」上、再移到按鈕上：先停在旁邊讓祖先的 hover 樣式（例如整列變色）完全套上，再進入控制項。
        // 直接跳到控制項上會漏掉：祖先的底色還在過渡的起點、引擎重取樣時幾乎是透明的。
        await page.mouse.move(pos.near, pos.y, { steps: 2 });
        await page.waitForTimeout(450);
        await page.mouse.move(pos.x, pos.y, { steps: 4 });
        await page.waitForTimeout(700); // hover 的膨脹彈簧與顏色漸變要先落定
        await glassReady(page);
        const items = (await page.evaluate(rectsNow, k)).map((it) => ({ ...it, fg: meta[it.i].fg, a: meta[it.i].a }));
        if (items.length) await shoot(hpath, items, `h${k}`, hseen);
      }
      await page.mouse.move(0, 0);
    }

    // ---- --unmeasured：「找到了、卻沒量到」的文字，逐段說明原因（找量測盲點用；對話框開著時背後頁面的字都會列出來，是正常的）----
    if (a.unmeasured) {
      const got = [...seen, ...hseen].filter((k) => k.includes('|')).map((k) => Number(k.slice(k.lastIndexOf('|') + 1)));
      const skipped = await page.evaluate((got) => {
        const label = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
        const out = [];
        window.__tn.forEach((t, i) => {
          if (got.includes(i)) return;
          let why = '';
          const rects = () => {
            if (t.node) {
              if (!t.node.isConnected) return null;
              const r = document.createRange();
              r.selectNodeContents(t.node);
              return [...r.getClientRects()];
            }
            return t.el.isConnected ? [t.el.getBoundingClientRect()] : null;
          };
          let rs = rects();
          if (!rs) why = '已經不在頁面上';
          else if (!rs.some((q) => q.width > 1 && q.height > 1)) why = '沒有版面框（收起來、或被裁成零大小）';
          else {
            t.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            rs = rects().filter((q) => q.width > 1 && q.height > 1);
            const q = rs[Math.floor(rs.length / 2)];
            if (rs.some((x) => x.left < 0 || x.right > innerWidth)) why = '超出視窗左右（比視窗寬）';
            else if (rs.some((x) => x.top < 0 || x.bottom > innerHeight)) why = '一個畫面放不下（比視窗高，或捲動容器裡）';
            else {
              const inert = getComputedStyle(t.el).pointerEvents === 'none';
              if (inert) t.el.style.setProperty('pointer-events', 'auto', 'important');
              const hit = document.elementsFromPoint(q.left + q.width / 2, q.top + q.height / 2);
              if (inert) t.el.style.removeProperty('pointer-events');
              const top = hit.find((e) => getComputedStyle(e).opacity !== '0' && getComputedStyle(e).visibility !== 'hidden');
              why = top && (t.el.contains(top) || top.contains(t.el)) ? '（在視窗內、沒被蓋住：這段照理量得到，請查）' : `被 ${top ? label(top) : '（沒有元素）'} 蓋住`;
            }
          }
          out.push({ text: t.text, tag: t.tag, why });
        });
        return out;
      }, got);
      for (const s of skipped) console.log(`  ∅ ${path}  "${s.text}"  ${s.tag}  — ${s.why}`);
    }
    const modeNow = await page.evaluate(() => document.documentElement.dataset.glass ?? '（沒有）');
    if (modeNow !== modeOf(route)) throw new Error(`玻璃模式被安全閥降成 ${modeNow}（要量的是 ${modeOf(route)}）：機器太忙，這一頁的量測作廢`);
    for (const [k, v] of local) {
      const prev = worst.get(k);
      if (!prev || v.p10 < prev.p10) worst.set(k, v);
    }
    exempt += exemptHere;
    modeCount.set(modeNow, (modeCount.get(modeNow) ?? 0) + 1);
    perPage.push(`${path} ${seen.size}/${found}` + (a.hover && !prof.hasTouch ? ` ⟨hover ${hseen.size}⟩` : ''));
  };

  // 量到一半頁面被重新載入（例如開發伺服器熱更新）時 window.__tn 會消失、執行環境會被銷毀：等一下，整頁重量，最多三次
  const measure = async (page, route, opts = {}) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await measureOnce(page, route, opts);
      } catch (e) {
        const msg = String(e.message).split('\n')[0];
        if (attempt >= 3) {
          invalid.push(`${opts.label ?? route}：${msg}`);
          return;
        }
        retries++;
        console.error(`  ↻ ${opts.label ?? route}：量測中斷（${msg}），重試 ${attempt}/2`);
        await page.waitForTimeout(2000);
      }
    }
  };

  const anon = await ctx.newPage();
  if (!explicit || !a.login) for (const p of explicit ?? publicPaths) await measure(anon, p); // 給了 --paths 又給了 --login：指定的頁用登入後的身分量
  await anon.close();
  if (a.login) {
    const resp = await ctx.request.post(BASE + '/api/auth/login', { data: { username: a.login, password: a.password ?? '' }, headers: { Origin: BASE } });
    if (!resp.ok()) {
      console.error(`登入失敗（HTTP ${resp.status()}）：請確認 --login／--password`);
      process.exit(2);
    }
    const page = await ctx.newPage();
    for (const p of explicit ?? authedPaths) await measure(page, p); // 給了 --paths 就只量指定的頁（想快速重現某一頁時用）
    if (a.dialogs) {
      const press = (loc) => (prof.hasTouch ? loc.tap() : loc.click());
      // 通知 3～6 秒就收，量測要好幾秒：讓指標停在通知上（元件庫的計時器在指標停留時暫停）。
      // 「登出其他所有裝置」是真的會把同帳號的其他登入踢掉（平行掃描會互相踢），所以攔截請求、回假的成功／失敗，只看通知長什麼樣。
      const toastState = (status) => async (pg) => {
        await pg.unroute('**/api/account/sign-out-others');
        await pg.route('**/api/account/sign-out-others', (r) =>
          r.fulfill(status === 200 ? { status, contentType: 'application/json', body: '{"ok":true}' } : { status, contentType: 'application/json', body: JSON.stringify({ error: '伺服器暫時無法處理，請稍後再試' }) }),
        );
        await press(pg.getByRole('button', { name: '登出其他所有裝置' }));
        const t = pg.locator('[data-glass-toast]').first();
        await t.waitFor();
        await pg.waitForTimeout(800); // 等它滑進定位
        const b = await t.boundingBox();
        await pg.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await pg.mouse.move(b.x + b.width / 2 + 2, b.y + b.height / 2 + 1);
      };
      const states = [
        ['/', '整週', async (pg) => { await press(pg.getByRole('button', { name: '整週' })); await pg.getByRole('dialog').waitFor(); }],
        ['/manage', '新增事項', async (pg) => { await press(pg.getByRole('button', { name: '新增事項' })); await pg.getByRole('dialog').waitFor(); }],
        ['/manage/users', '停用確認', async (pg) => { await press(pg.getByRole('button', { name: '停用', exact: true }).first()); await pg.getByRole('alertdialog').waitFor(); }],
        ['/manage/users', '重設密碼確認', async (pg) => { await press(pg.getByRole('button', { name: '重設密碼' }).first()); await pg.getByRole('alertdialog').waitFor(); }],
        ['/manage/users', '新增帳號', async (pg) => { await press(pg.getByRole('button', { name: '新增帳號' })); await pg.getByRole('dialog').waitFor(); }],
        ['/manage', '下拉選單', async (pg) => { await press(pg.getByRole('combobox', { name: '時間範圍' })); await pg.getByRole('listbox').waitFor(); }],
        ['/manage/account', '通知', toastState(200)],
        ['/manage/account', '通知（錯誤）', toastState(500)],
      ];
      for (const [route, name, open] of states.filter(([, n]) => !a.only || n.includes(a.only))) await measure(page, route, { label: `${route} [${name}]`, open });
    }
  }
  await ctx.close();

  const rows = [...worst.values()];
  const fails = rows.filter((r) => r.p10 < need(r));
  nodesTotal += rows.length;
  failTotal += fails.length + invalid.length;
  console.log(`\n=== ${tag}：量了 ${rows.length} 段文字（真實像素）｜不達標：${fails.length}｜停用的控制項（WCAG 1.4.3 免除）：${exempt}`);
  console.log(`    玻璃模式（量完時的 <html data-glass>）：${[...modeCount].map(([m, n]) => `${m} ×${n} 頁`).join('、') || '（沒有量到任何頁）'}｜因機器忙或中斷而重量：${retries} 次｜等玻璃畫好逾時（6 秒）：${readyTimeouts - readyTimeoutsAtStart} 次｜量測無效：${invalid.length} 頁`);
  for (const m of invalid) console.log(`  ✗ 量測無效 ${m}`);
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
  if (a.show) for (const r of group(rows.filter((r) => r.text.includes(a.show)))) show(r, r.p10 < need(r) ? 'FAIL' : '  ok');
  console.log('  — 餘裕最小的幾段（通過的）：');
  for (const r of group(rows.filter((r) => r.p10 >= need(r))).sort((x, y) => x.p10 / need(x) - y.p10 / need(y)).slice(0, 5)) show(r, '  ok');
}
await browser.close();
console.log(`\n${failTotal ? 'FAIL' : 'PASS'}：共量 ${nodesTotal} 段文字，不達標與量測無效合計 ${failTotal} 項`);
process.exitCode = failTotal ? 1 : 0;
