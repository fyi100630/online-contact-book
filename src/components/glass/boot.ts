// 玻璃效果的「安全閥」：決定要不要啟動 WebGL 玻璃引擎，並在裝置跟不上時自動降級。
//
// 為什麼需要：玻璃引擎在畫面上畫 WebGL，電腦和新手機都很順，但老舊手機、省電模式、
// 沒有硬體加速的瀏覽器可能會卡。與其賭「應該沒問題」，不如讓網站自己量、自己退路：
//   1. 開頁前就判斷：使用者開了「省流量」「減少透明度」、記憶體很小 → 直接用簡易畫面（純 CSS，不開 WebGL）。
//   2. 使用中持續量：互動（點、打字、捲動）時如果畫面連續掉到約 25 fps 以下，就一階一階退（手機一開始就是 balanced）：
//        full      全部都是液態玻璃（大面板會折射背景）
//        balanced  大面板改成 CSS 霜化玻璃；按鈕、分頁、輸入框、對話框的手感仍是液態玻璃（這些都很小，幾乎不花力氣）
//        lite      完全不開 WebGL，整站純 CSS
//      退一階之後會記住這台裝置（localStorage，14 天），之後直接從那一階開始。
//   3. 一律可手動覆蓋：網址加 ?glass=on 強制全開（清除記憶，而且這一次載入內不再自動降級）、?glass=balanced、?glass=off 強制簡易、?perf=1 顯示即時 FPS。
//
// 「簡易畫面」就是玻璃元件原本內建的 CSS 備援外觀（WebGL2 不可用時也是這個），不是壞掉的畫面。
// 關閉方式：玻璃引擎建立前讓 canvas.getContext('webgl2') 回傳 null；已經建立後則呼叫
// WEBGL_lose_context 觸發元件庫自己的「context lost → 退回 CSS」流程。不修改任何元件庫檔案。
// balanced 不碰引擎：只是 Surface 元件（src/components/glass/Surface.tsx）訂閱這個模式，把自己的玻璃層關掉。

export type GlassMode = 'full' | 'balanced' | 'lite';

const STORE = 'glass-mode';
const ATTR = 'glass';
/** 載入後這段時間不評分：第一次畫玻璃要編譯 shader，慢是一次性的。 */
const WARMUP_MS = 4000;
/** 互動後持續取樣的時間。 */
const SAMPLE_MS = 1600;
/** 單一視窗內，超過這個間隔的畫面算「慢」（約 25 fps 以下）。原本設 66 ms（15 fps）太寬：20～30 fps 的頓挫手感已經很卡，卻從來不會觸發。 */
const SLOW_FRAME_MS = 40;
const SLOW_FRAMES_PER_WINDOW = 8;
const VERY_SLOW_FRAME_MS = 100;
const STRIKES_TO_DEGRADE = 2;

type Listener = () => void;
const listeners = new Set<Listener>();
let mode: GlassMode = 'full';
let reason = '';
const contexts: WebGL2RenderingContext[] = [];

export const getGlassMode = (): GlassMode => mode;
export const getGlassReason = (): string => reason;
export function subscribeGlassMode(l: Listener) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** 「這台跑不順」的記憶只保留這麼久，之後重新試一次玻璃：瀏覽器或系統更新後可能就跑得動了，也避免一次誤判變成永久。 */
const STORE_TTL_MS = 14 * 24 * 3600 * 1000;

function readStore(): GlassMode | null {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const [value, stamp] = raw.split('@');
    if (stamp && Date.now() - Number(stamp) > STORE_TTL_MS) {
      localStorage.removeItem(STORE);
      return null;
    }
    return value === 'lite' || value === 'balanced' ? value : null;
  } catch {
    return null;
  }
}
function writeStore(v: 'lite' | 'balanced' | null) {
  try {
    if (v) localStorage.setItem(STORE, `${v}@${Date.now()}`);
    else localStorage.removeItem(STORE);
  } catch {
    /* 無痕模式或被封鎖：這次有效就好 */
  }
}

function setMode(next: GlassMode, why: string) {
  mode = next;
  reason = why;
  document.documentElement.dataset[ATTR] = next;
  listeners.forEach((l) => l());
}

/** 開頁前就能判斷的「這台不適合玻璃」訊號。回傳要從哪一階開始與原因；沒有訊號回傳 null。 */
function weakDeviceSignal(): { mode: GlassMode; why: string } | null {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  if (nav.connection?.saveData) return { mode: 'lite', why: '已開啟省流量模式' };
  if (window.matchMedia('(prefers-reduced-transparency: reduce)').matches) return { mode: 'lite', why: '系統設定為減少透明度' };
  const mem = nav.deviceMemory;
  if (typeof mem === 'number' && mem > 0 && mem <= 1) return { mode: 'lite', why: '裝置記憶體很小' };
  if (typeof mem === 'number' && mem > 0 && mem <= 2) return { mode: 'balanced', why: '裝置記憶體偏小' };
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) return { mode: 'balanced', why: '處理器核心數偏少' };
  // 觸控裝置（手機、平板）：大面板的清透玻璃在滑動時每一格都要重拍背景（走 DOM、畫到畫布、上傳貼圖），
  // 這是手機上最貴的一件事，實際回報「滑起來卡爆」。所以手機一開始就用 balanced：大面板改 CSS 霜化（滑動時零重拍），
  // 按鈕、輸入框、分頁、對話框仍是液態玻璃。不寫進記憶；?glass=on 仍可強制完整玻璃。
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return { mode: 'balanced', why: '觸控裝置：大面板改用霜化玻璃，滑動才順' };
  return null;
}

function install() {
  const params = new URLSearchParams(location.search);
  const force = params.get('glass');
  // 只有三個有效值才算「強制」；手誤打成 ?glass=true 之類的不該把安全閥關掉。
  const forced = force === 'on' || force === 'balanced' || force === 'off';
  let start: GlassMode = 'full';
  let why = '';
  const stored = readStore();
  if (force === 'on') {
    writeStore(null);
    why = '網址指定 ?glass=on';
  } else if (force === 'balanced') {
    writeStore('balanced');
    start = 'balanced';
    why = '網址指定 ?glass=balanced';
  } else if (force === 'off') {
    writeStore('lite');
    start = 'lite';
    why = '網址指定 ?glass=off';
  } else if (stored) {
    start = stored;
    why = stored === 'lite' ? '先前偵測到這台裝置跑不順，已改用簡易畫面' : '先前偵測到這台裝置跑不順，大面板改用霜化玻璃';
  } else {
    const weak = weakDeviceSignal();
    if (weak) {
      start = weak.mode;
      why = weak.why;
    }
  }

  // canvas.getContext 的薄薄一層：簡易模式下假裝沒有 WebGL2（元件庫就用 CSS 備援）；
  // 完整模式下只是記住引擎的 context，之後要降級時才關得掉。
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') {
      if (mode === 'lite') return null;
      const ctx = (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      if (ctx && type === 'webgl2') contexts.push(ctx as WebGL2RenderingContext);
      return ctx;
    }
    return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
  } as typeof original;

  setMode(start, why);
  // 網址指定了 ?glass=（on／balanced／off）是「強制」：這一次載入內照使用者說的，不再自動降級。否則在跑不動的機器上，
  // 按了「重新開啟」（?glass=on）幾秒後又被降回去；也讓自動化量測（scripts/pixel-contrast.mjs）能釘住要量的模式，
  // 不會因為量測機器太忙而量到降級後的畫面。只對這一次載入有效；沒帶 ?glass= 的下一次載入照常自動判斷。
  if (start !== 'lite' && !forced) watchFrames();
  if (params.get('perf') === '1') overlay();
}

/** 即時降級，一次退一階：full → balanced（大面板改 CSS）→ lite（關掉引擎的 WebGL context，所有玻璃元件自己退回 CSS 外觀）。 */
export function degradeGlass(why: string) {
  if (mode === 'lite') return;
  strikes = 0;
  if (mode === 'full') {
    writeStore('balanced');
    setMode('balanced', why);
    console.info(`[glass] 大面板改用霜化玻璃：${why}。網址加 ?glass=on 可以重新開啟。`);
    return;
  }
  writeStore('lite');
  setMode('lite', why);
  for (const gl of contexts) gl.getExtension('WEBGL_lose_context')?.loseContext();
  contexts.length = 0;
  console.info(`[glass] 已改用簡易畫面：${why}。網址加 ?glass=on 可以重新開啟玻璃效果。`);
}

// ---------------------------------------------------------------------
// 量畫面順不順：只在「有人在操作」的那 1.6 秒取樣，平常不跑任何 requestAnimationFrame。
// ---------------------------------------------------------------------
let sampleUntil = 0;
let sampling = false;
let strikes = 0;
const bootAt = performance.now();

function watchFrames() {
  const arm = () => {
    if (mode === 'lite' || document.hidden) return;
    sampleUntil = performance.now() + SAMPLE_MS;
    if (!sampling) startWindow();
  };
  for (const type of ['pointerdown', 'keydown', 'scroll', 'wheel'] as const) window.addEventListener(type, arm, { passive: true, capture: true });
}

function startWindow() {
  sampling = true;
  let last = 0;
  let slow = 0;
  let verySlow = 0;
  let frames = 0;
  const tick = (now: number) => {
    if (document.hidden) last = 0; // 分頁被切到背景再回來的那一格不算
    if (last) {
      const d = now - last;
      frames++;
      if (d > SLOW_FRAME_MS) slow++;
      if (d > VERY_SLOW_FRAME_MS) verySlow++;
    }
    last = now;
    if (now < sampleUntil && mode !== 'lite') return void requestAnimationFrame(tick);
    sampling = false;
    if (mode === 'lite' || performance.now() - bootAt < WARMUP_MS || frames < 6) return;
    if (slow >= SLOW_FRAMES_PER_WINDOW || verySlow >= 2) {
      if (++strikes >= STRIKES_TO_DEGRADE) degradeGlass(`互動時畫面不流暢（${slow} 格慢於 ${SLOW_FRAME_MS}ms）`);
    } else strikes = Math.max(0, strikes - 1);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------
// ?perf=1：左下角的小面板，讓你在自己的手機上直接看 FPS（點一下可以切換玻璃／簡易畫面）。
// ---------------------------------------------------------------------
function overlay() {
  const box = document.createElement('button');
  box.type = 'button';
  box.setAttribute('aria-label', '效能面板：點一下切換 完整玻璃／霜化面板／簡易畫面');
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:2147483647;font:12px/1.4 ui-monospace,Menlo,monospace;color:#fff;background:rgba(0,0,0,.72);border:0;border-radius:10px;padding:6px 10px;text-align:left;white-space:pre';
  box.onclick = () => {
    const next = mode === 'full' ? 'balanced' : mode === 'balanced' ? 'off' : 'on';
    const url = new URL(location.href);
    url.searchParams.set('glass', next);
    location.href = url.toString();
  };
  document.body.appendChild(box);
  let last = performance.now();
  let frames = 0;
  let worst = 0;
  let prev = last;
  const loop = (now: number) => {
    frames++;
    worst = Math.max(worst, now - prev);
    prev = now;
    if (now - last >= 500) {
      const fps = Math.round((frames * 1000) / (now - last));
      box.textContent = `FPS ${fps}   最慢一格 ${Math.round(worst)}ms\n玻璃：${mode === 'full' ? '完整' : mode === 'balanced' ? '大面板改霜化' : '關（簡易畫面）'}${reason ? `\n${reason}` : ''}`;
      last = now;
      frames = 0;
      worst = 0;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

if (typeof window !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && !document.documentElement.dataset[ATTR]) install();
