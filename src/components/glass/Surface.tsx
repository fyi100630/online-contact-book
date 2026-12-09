'use client';

import { useMemo, useSyncExternalStore, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode } from 'react';
import { GlassLayer, type GlassOptics } from '../liquid-glass/glass-layer';
import { getGlassMode, subscribeGlassMode, type GlassMode } from './boot';

/**
 * Surface：整個網站「面板」的玻璃。元件庫的 GlassCard 的近親，差別只有四件事：
 *   1. 有角色（panel / bar / tile）：每個角色有自己的霜化程度、折射強度、圓角。頁面只說「這是什麼」，不調數字。
 *   2. 會訂閱 boot.ts 的模式：進入 balanced / lite 時關掉自己的 WebGL 玻璃層（disabled），留下 CSS 霜化玻璃的外觀。
 *   3. 可以是任何標籤（section、header、aside、nav、li、form…），而且 `pinned` 會標上 data-glass-skip。
 *   4. 陰影、圓角、CSS 備援外觀都走全站的 CSS 變數（globals.css 的 .surface*），亮暗模式一起換。
 *
 * ── 效能守則（為什麼面板可以放這麼多）──────────────────────────────────────────────
 *   - 清透玻璃跟著頁面一起捲動時，引擎沿用同一張「背後的照片」，不重拍（glass-layer.tsx 的 rides）。條件是：
 *       a. 背後的東西整塊一起動：桌布是文件流裡的 <i>（Stage），沒有動畫、沒有 fixed 背景、沒有行內 transform；
 *       b. 沒有「釘在視窗上」的東西壓在它身上：置頂的玻璃（頁首、桌機側欄）一律傳 `pinned`，引擎在拍別人的照片時
 *          就會略過它們（data-glass-skip），面板才不會每捲一格就重拍。
 *   - 置頂的玻璃自己每捲一格都要重拍（背後的桌布在動），所以置頂的面積要小：頁首是細長一條、側欄是內容高度。
 *   - 面板不要疊面板（玻璃裡面的玻璃要多拍一張照片）。面板裡的按鈕、輸入框、分頁是 tinted（吃自己的底色，不拍照）。
 *   - 一個面板不要太高（>~900px）：拆成幾張，每張一個主題。
 */
export type SurfaceRole = 'panel' | 'bar' | 'tile';

type Look = { tint: number; blur: number; optics: GlassOptics; dark: { tint: number; tintColor: string } };

const BASE: GlassOptics = {
  bendMode: 'bezel',
  // 亮色玻璃不畫邊線；暗色玻璃有一條白色細線（見下面 DARK_LINE）
  borderColor: '#000000',
  borderAlpha: 0,
  borderWidth: 0.95,
  outlineColor: '#000000',
  outlineAlpha: 0,
  outlineWidth: 0.1,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 2.2,
  bendDepth: 0.5,
  dispersion: 0.5,
  rimShine: 0.7,
  magnify: 0,
  light: 0,
  cursorLight: false,
  // 陰影用 CSS（.surface-shadow），大小面板看起來一致，也不用跟玻璃一起重畫
  shadow: 0,
};
const DARK_LINE = { borderColor: '#ffffff', borderAlpha: 0.38, outlineColor: '#000000', outlineAlpha: 0.2 };

const LOOKS: Record<SurfaceRole, Look> = {
  // 內容面板：霜得夠重，文字讀得清楚；邊緣仍然折射得出桌布的顏色。
  // 霜化程度（tint）不是憑感覺：面板底下的亮度下限決定文字 token 有沒有餘裕，每一個文字框的對比用
  // scripts/pixel-contrast.mjs 在真實像素上量（axe 看不到玻璃畫出來的顏色）。調它之前請先跑一遍。
  panel: { tint: 0.56, blur: 9, optics: { ...BASE }, dark: { tint: 0.66, tintColor: '#161c3a' } },
  // 頁首、側欄：面積小，是「窗框」，折射稍強；但側欄裡有文字，霜化與面板差不多
  bar: { tint: 0.54, blur: 7, optics: { ...BASE, refraction: 2.4, bendDepth: 0.55 }, dark: { tint: 0.62, tintColor: '#161c3a' } },
  // 小塊（統計數字、日期方塊）：折射稍弱，避免小面積被扭得太厲害
  tile: { tint: 0.54, blur: 8, optics: { ...BASE, refraction: 1.8, bendDepth: 0.45, dispersion: 0.4 }, dark: { tint: 0.64, tintColor: '#161c3a' } },
};

type SurfaceProps = {
  /** 渲染成哪個標籤（預設 div）。 */
  as?: ElementType;
  /** 面板的角色：panel（內容卡片，預設）、bar（頁首、側欄）、tile（小塊）。注意這不是 HTML 的 role 屬性，HTML 的 role 照常傳。 */
  kind?: SurfaceRole;
  /** 釘在視窗上（position: sticky / fixed）的面板必傳：讓別的玻璃在拍照時略過它，才不會害它們每捲一格就重拍。 */
  pinned?: boolean;
  /** 永遠只用 CSS 霜化玻璃，不開 WebGL 層（很高、很長、或不值得的面板）。 */
  cssOnly?: boolean;
  /** 覆寫這個角色的霜化程度／折射（0～1、px）。通常不需要。 */
  tint?: number;
  blur?: number;
  optics?: GlassOptics;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  /** as="form" 時用 */
  noValidate?: boolean;
} & Omit<HTMLAttributes<HTMLElement>, 'className' | 'style' | 'children'>;

/**
 * 拍照時多拍上下各 24px（引擎的 `slack`）。這 24px 換來的是「滑鼠一動就把全站面板重拍一遍」的消失：
 *   引擎在「只有光在動」的每一幀（= 滑鼠每動一下）都會把「已經超過 120ms 的背景照片」重拍：走一遍 DOM、重畫、上傳貼圖、再算一次霜化，
 *   每一片面板都要來一次。實測看板（14 片玻璃）滑鼠移動 30 下：加 slack 前 569 次繪製、101 Mpx；加了之後 159 次、4.7 Mpx（Mpx = 百萬像素，GPU 無關的量法）。
 *   給了 slack，引擎就把照片視為「頁面是靜止的」，面板還在照片範圍裡時一律沿用它，滑鼠停下來之後才各自補拍一張（一次一片）。
 * 水平方向不給（x 不設）：面板不會左右移動，給了反而會讓每片畫布被撐寬到 128px 的倍數。
 */
const SLACK = { y: 24 };

const serverMode = (): GlassMode => 'full';

/** 目前的玻璃模式（訂閱 boot.ts）：不同模式下面板要不要開 WebGL。 */
export function useGlassMode(): GlassMode {
  return useSyncExternalStore(subscribeGlassMode, getGlassMode, serverMode);
}

export function Surface({ as: Tag = 'div', kind = 'panel', pinned = false, cssOnly = false, tint, blur, optics, className = '', style, children, ...rest }: SurfaceProps) {
  const mode = useGlassMode();
  const look = LOOKS[kind];
  const t = tint ?? look.tint;
  const b = blur ?? look.blur;
  const glass = useMemo<GlassOptics>(
    () => ({
      ...look.optics,
      ...optics,
      dark: {
        tintColor: look.dark.tintColor,
        tint: tint ?? look.dark.tint,
        ...DARK_LINE,
        ...(optics?.borderColor ? { borderColor: optics.borderColor } : null),
        ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null),
        ...optics?.dark,
      },
    }),
    [look, optics, tint],
  );
  // CSS 備援外觀（第一次繪製前、balanced / lite、沒有 WebGL2）讀這幾個變數，所以與玻璃層同一組數字
  const vars = { '--s-tint': `${Math.round(t * 100)}%`, '--s-tint-dark': `${Math.round((tint ?? look.dark.tint) * 100)}%`, '--s-blur': `${b}px`, ...style } as CSSProperties;
  return (
    <Tag data-glass-host="" data-surface={kind} data-glass-skip={pinned ? '' : undefined} className={`surface surface-${kind} ${className}`} style={vars} {...rest}>
      {/* 玻璃層必須是 host 的第一個子節點 */}
      <GlassLayer material="clear" tint={t} blur={b} swell={false} slack={SLACK} optics={glass} disabled={cssOnly || mode !== 'full'} />
      <span aria-hidden className="surface-shadow" />
      {children}
    </Tag>
  );
}
