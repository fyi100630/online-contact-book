import type { ReactNode } from 'react';

/**
 * 整個網站的「桌布」：玻璃要有東西可以折射，才看得出是玻璃。
 *
 * 為什麼是一堆真正的 <i> 元素，而不是 body 上的 CSS 漸層：
 *   - 玻璃引擎是「拍下背後的頁面」再折射。放在文件流裡、跟著頁面一起捲動的元素，引擎知道它們「整塊一起動」
 *     （page.rigid），捲動時玻璃可以沿用同一張照片，不用每一格重拍。固定在視窗上的背景（background-attachment: fixed）
 *     會讓全站每一格都重拍，所以不用。
 *   - 光暈用「中心到邊緣漸隱到透明」的 radial-gradient，沒有 CSS filter（引擎的快照不支援 filter），也沒有動畫（不吃電）。
 * 顏色與位置都在 globals.css 的 .stage / .orb（亮、暗兩套）。這個元件只負責擺出來，沒有任何 JS。
 *
 * 使用：每個頁面最外層一個 <Stage>，裡面放內容。Stage 是 position: relative + isolation: isolate，
 * 桌布在 z-index: -10 的圖層上，絕對定位、蓋滿整個頁面高度（頁面多長，桌布就多長）。
 */
const ORBS = 12;

export function Stage({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`stage-root ${className}`}>
      <div aria-hidden className="stage" data-glass-stage="">
        {Array.from({ length: ORBS }, (_, i) => (
          <i key={i} className={`orb orb-${i + 1}`} />
        ))}
      </div>
      {children}
    </div>
  );
}
