#!/usr/bin/env node
// glass-cost.mjs — 液態玻璃的「跟 GPU 無關」成本計數器（做法與數字的解讀見 docs/DESIGN.md「效能實測」）。
//
// 沒有實體 GPU 的環境（CI、雲端容器）裡，WebGL 是軟體模擬的，毫秒與 fps 沒有意義；
// 但「畫了幾次、畫了幾百萬像素、上傳了幾次背景照片」跟 GPU 無關，改動前後可以直接比。
// 做法：頁面載入前先包住 WebGL 的 drawArrays／viewport／texImage2D、2D 畫布的 drawImage、getComputedStyle，
// 每個操作前後取差。
//
//   node scripts/glass-cost.mjs --url=http://localhost:3000/ [--profile=desktop|phone] [--scheme=light|dark]
//        [--login=帳號 --password=密碼]   示範模式的帳號見 docs/DEMO.md
//        [--steps=wait:1500,move:30,scroll,scroll:-2400,click:選擇器,tap:選擇器,focus:選擇器,type:選擇器|文字,key:Escape,eval:JS]
//        [--wait=3500]      載入後先等多久（第一次畫玻璃要編譯 shader）
//        [--byhost=1]       每一步列出複製次數最多的玻璃元素
//
// 欄位：draws＝GL 繪製次數、Mpx＝畫了幾百萬像素、uploads＝背景照片上傳成貼圖的次數、copies＝畫布複製次數、
//       styleReads＝走 DOM 拍照時讀 getComputedStyle 的次數、rafRuns＝requestAnimationFrame 回呼被執行的次數。
//
// 注意：
//   - 步驟用逗號分隔，所以選擇器和 JS 裡不能有逗號；type 的格式是「選擇器|文字」，選擇器留空就直接打在目前的焦點上。
//   - 量「打字」或「對話框」的成本時請用鍵盤開（focus:按鈕 然後 key:Enter），不要用 click／tap：
//     滑鼠停在頁面上，引擎的游標光暈要 ~30 幀才淡入完，軟體 WebGL 下一幀 1～2 秒，會被誤看成「每打一個字就重畫整頁」。
//   - 需要 Playwright（npm i -D playwright，或使用環境裡已安裝的）。
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const a = Object.fromEntries(
  process.argv.slice(2).map((s) => {
    const m = s.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [s.replace(/^--/, ''), '1'];
  }),
);
if (!a.url) {
  console.error('用法：node scripts/glass-cost.mjs --url=http://localhost:3000/ [--profile=phone] [--steps=...]（細節見檔案開頭）');
  process.exit(2);
}

const phone = (a.profile ?? 'desktop') === 'phone';
const VP = phone
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...VP, colorScheme: a.scheme ?? 'light' });
const BASE = new URL(a.url).origin;
if (a.login) {
  const r = await ctx.request.post(BASE + '/api/auth/login', {
    data: { username: a.login, password: a.password ?? 'demo-password-123' },
    headers: { Origin: BASE },
  });
  if (!r.ok()) throw new Error('登入失敗 ' + r.status());
}

await ctx.addInitScript(() => {
  const S = (window.__px = { draws: 0, px: 0, uploads: 0, upBytes: 0, d2: 0, snaps: 0, rafRuns: 0, byHost: {} });
  const gp = WebGL2RenderingContext.prototype;
  const { viewport, drawArrays, texSubImage2D, texImage2D } = gp;
  let cur = [0, 0, 0, 0];
  gp.viewport = function (x, y, w, h) {
    cur = [x, y, w, h];
    return viewport.call(this, x, y, w, h);
  };
  gp.drawArrays = function (...r) {
    S.draws++;
    S.px += cur[2] * cur[3];
    return drawArrays.apply(this, r);
  };
  const up = (orig) =>
    function (...r) {
      S.uploads++;
      const w = r[4];
      const h = r[5];
      if (typeof w === 'number' && typeof h === 'number') S.upBytes += w * h * 4;
      return orig.apply(this, r);
    };
  gp.texSubImage2D = up(texSubImage2D);
  gp.texImage2D = up(texImage2D);
  // 玻璃元素把引擎畫好的結果複製到自己的 2D 畫布（drawImage）；沒有落在任何玻璃元素裡的複製，是走 DOM 拍照時在合成背景
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...r) {
    if (r[0] instanceof HTMLCanvasElement && r[0].dataset.glassEngine === undefined) {
      S.d2++;
      const host = this.canvas && this.canvas.closest && this.canvas.closest('[data-glass-host]');
      const name = host
        ? host.tagName.toLowerCase() + '.' + (host.getAttribute('aria-label') || String(host.className).split(' ').filter(Boolean).slice(0, 3).join('.'))
        : '(背景合成)';
      S.byHost[name] = (S.byHost[name] ?? 0) + 1;
    }
    return drawImage.apply(this, r);
  };
  const gcs = window.getComputedStyle;
  window.getComputedStyle = function (...r) {
    S.snaps++;
    return gcs.apply(this, r);
  };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      S.rafRuns++;
      cb(t);
    });
});

const page = await ctx.newPage();
page.setDefaultTimeout(6000);
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
await page.goto(a.url, { waitUntil: 'load' });
await page.waitForTimeout(Number(a.wait ?? 3500));

const snap = () =>
  page.evaluate(() => ({
    ...window.__px,
    byHost: { ...window.__px.byHost },
    hosts: document.querySelectorAll('[data-glass-host]').length,
    ready: document.querySelectorAll('[data-glass-ready]').length,
  }));
const ZERO = { draws: 0, px: 0, uploads: 0, upBytes: 0, d2: 0, snaps: 0, rafRuns: 0 };
const diff = (p, c) => ({
  draws: c.draws - p.draws,
  Mpx: +((c.px - p.px) / 1e6).toFixed(2),
  uploads: c.uploads - p.uploads,
  copies: c.d2 - p.d2,
  styleReads: c.snaps - p.snaps,
  rafRuns: c.rafRuns - p.rafRuns,
});
const rows = [];
let prev = await snap();
rows.push({ step: '載入（含第一次畫）', ...diff(ZERO, prev) });

const wheel = async (dy) => {
  for (let i = 0; i < Math.abs(dy) / 120; i++) {
    await page.mouse.wheel(0, Math.sign(dy) * 120);
    await page.waitForTimeout(16);
  }
};
for (const raw of (a.steps ?? 'wait:1500,scroll,scroll:-2400').split(',')) {
  const [kind, ...rest] = raw.split(':');
  const arg = rest.join(':');
  try {
    if (kind === 'scroll') await wheel(Number(arg || 2400));
    else if (kind === 'hover') await page.hover(arg);
    else if (kind === 'focus') await page.focus(arg);
    else if (kind === 'move') {
      const n = Number(arg || 60);
      const { width, height } = VP.viewport;
      for (let i = 0; i < n; i++) {
        await page.mouse.move(width * (0.15 + (0.7 * ((i * 37) % n)) / n), height * (0.15 + (0.7 * ((i * 53) % n)) / n));
        await page.waitForTimeout(16);
      }
    } else if (kind === 'click') await page.click(arg);
    else if (kind === 'tap') await page.tap(arg);
    else if (kind === 'type') {
      const [sel, text] = arg.split('|');
      if (sel) await page.click(sel);
      await page.keyboard.type(text ?? 'abcdefghijklmnopqrstuvwx', { delay: 30 });
    } else if (kind === 'key') await page.keyboard.press(arg);
    else if (kind === 'eval') await page.evaluate(arg);
    else if (kind === 'wait') await page.waitForTimeout(Number(arg));
    await page.waitForTimeout(900);
  } catch (e) {
    rows.push({ step: `${raw} [失敗：${String(e.message).split('\n')[0].slice(0, 60)}]` });
    console.log('  ·', JSON.stringify(rows[rows.length - 1]));
    continue;
  }
  const cur = await snap();
  rows.push({ step: raw, ...diff(prev, cur) });
  console.log('  ·', JSON.stringify(rows[rows.length - 1]));
  if (a.byhost) {
    const top = Object.entries(cur.byHost)
      .map(([k, v]) => [k, v - (prev.byHost[k] ?? 0)])
      .filter(([, v]) => v > 0)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8);
    console.log('      複製最多：', top.map(([k, v]) => `${v}× ${k}`).join(' | '));
  }
  prev = cur;
}
const end = await snap();
console.log(`${a.url}  (${a.profile ?? 'desktop'} ${a.scheme ?? 'light'})  玻璃元素 ${end.hosts} 個，已畫好 ${end.ready} 個${errs.length ? '  頁面錯誤：' + errs.join(' | ') : ''}`);
console.table(rows);
await browser.close();
