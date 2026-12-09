/**
 * 示範模式的常駐提示（只在 isDemoMode() 時由 layout 放進來）。
 * 是 <aside> 地標，螢幕閱讀器與無障礙檢查都看得到；不攔截任何點擊（pointer-events: none）。
 * 純 CSS、沒有 JS、不是玻璃引擎的表面（一顆小膠囊，用 backdrop-filter 霜化），不吃效能預算。樣式在 globals.css 的 .demo-pill。
 * 它是釘在視窗上的元素：標 data-glass-skip，讓真正的玻璃面板在「拍背景照片」時略過它，
 * 否則它壓在哪張面板上，那張面板就得每捲一格重拍一次（細節見 src/components/glass/Surface.tsx）。
 */
export function DemoBanner() {
  return (
    <aside className="demo-pill" aria-label="示範模式" data-glass-skip="">
      示範資料 · 變更不會保存
    </aside>
  );
}
