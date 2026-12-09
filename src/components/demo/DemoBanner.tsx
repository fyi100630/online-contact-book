/**
 * 示範模式的常駐提示（只在 isDemoMode() 時由 layout 放進來）。
 * 是 <aside> 地標，螢幕閱讀器與無障礙檢查都看得到；不攔截任何點擊（pointer-events: none）。
 * 純 CSS、沒有 JS、沒有玻璃效果，不吃效能預算。樣式在 globals.css 的 .demo-pill。
 */
export function DemoBanner() {
  return (
    <aside className="demo-pill" aria-label="示範模式">
      示範資料 · 變更不會保存
    </aside>
  );
}
