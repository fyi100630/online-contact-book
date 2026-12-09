# 視覺設計：液態玻璃（Liquid Glass）

## 一句話

整個網站（公開聯絡簿、登入、後台）是一整片液態玻璃：背景是一張會發光的「桌布」，上面的**面板、按鈕、分頁、輸入框、下拉、對話框、通知**全是真的玻璃——折射、霜化、邊緣高光、按下去會鼓起來。**頁面只 import `@/components/ui`，不直接用 `liquid-glass/` 裡的元件**；要換外觀，改一個地方，全站一起變。

玻璃效果來自 [Liquid Glass UI](https://liquidglass.onemorethink.dev)（MIT）。它在瀏覽器裡用 WebGL2 即時折射背景，所以**比一般 CSS 元件貴**。這份文件講兩件事：**怎麼用**（元件與規則），以及**為什麼這樣用就不會卡**（成本模型與實測）。

> 這是整個 UI 重構後的版本。上一版用「玻璃預算」（每個畫面最多約 10 片）硬壓數量，結果大部分地方只是 CSS 做的霜面、不是真的液態玻璃。這一版反過來：先弄清楚引擎**到底在哪些情況下貴**，再把版面設計成「放很多片也不貴」。預算那套規則作廢，改成下面的「成本模型」。

## 檔案地圖

| 路徑 | 做什麼 |
| --- | --- |
| `src/components/liquid-glass/` | 第三方玻璃元件，38 個檔案，**逐字複製，不要改**（見資料夾內的 `NOTICE.md`）。要調外觀用 props、`className`，或在外面包一層 |
| `src/components/ui.tsx` | 專案自己的包裝層，頁面只從這裡拿東西：`Button`、`Tabs`、`TextInput`、`TextArea`、`Select`、`Dialog`、`useConfirm`、`useToast`、`Field`、`Chip`、`Switch`、`Stage`、`Surface`… |
| `src/components/glass/Stage.tsx` | 桌布：每頁最外層的 `<Stage>`，裡面是 12 顆發光的 `<i>`（玻璃折射的就是它們） |
| `src/components/glass/Surface.tsx` | 面板：清透玻璃，有三種角色 `panel`／`bar`／`tile` |
| `src/components/glass/boot.ts` | 效能安全閥：偵測到弱機器、或使用中跑不順，就一階一階退到簡單的畫面 |
| `src/lib/shared/columns.ts` | 看板寬螢幕時的兩欄分法（為什麼不用 CSS columns，見「已知特性」） |
| `src/app/globals.css` | 設計 token、桌布、面板的 CSS 備援外觀、各頁版面 |
| `postcss.config.mjs` | Tailwind v4（玻璃元件內部用它；專案自己的樣式是 `globals.css`） |
| `tests/e2e/ui.mjs` | 端到端測試，包含「每一頁都是真玻璃、成本在上限內、閒置時不耗電」 |

## 玻璃怎麼分工

| 東西 | 用什麼 | 玻璃種類 | 為什麼 |
| --- | --- | --- | --- |
| 桌布 | `<Stage>` | 不是玻璃，是玻璃折射的東西 | 放在文件流裡、跟頁面一起捲、沒有動畫、沒有 filter、不是 fixed 背景 |
| 頁首、側欄、卡片、表格外框、提示、統計方塊 | `<Surface>` | **清透**玻璃（折射桌布） | 面積大、數量多，但跟著頁面一起捲，所以便宜（見成本模型） |
| 按鈕、分頁、輸入框、多行輸入 | `Button`／`Tabs`／`TextInput`／`TextArea` | **tinted** 玻璃（吃自己的底色，不拍背景） | 面積小，打字、捲動、重畫都幾乎免費 |
| 下拉選單 | `Select`（元件庫 `GlassSelect`） | 清透，選單是從按鈕「長出來」的一整塊液態玻璃 | 元件庫的招牌動畫 |
| 對話框、確認框 | `Dialog`／`useConfirm`（元件庫 `GlassDialog`） | 清透，折射背後的整個頁面 | 一次只會有一個 |
| 通知 | `useToast`（元件庫 `GlassToaster`） | 清透 | |
| 週曆、篩選分頁 | `Tabs`、`SegmentedControl` + `GlassLens` | 選到的那格由一片玻璃鏡片滑過去 | 同一時間只有一片鏡片在動 |
| 徽章、開關 | `Chip`、`Switch` | **不是玻璃**，是 CSS | 元件庫的 `GlassBadge` 會一直流動：放十個就是十個一直在耗電的小引擎 |

## 設計 token

都在 `globals.css` 最上面的 `:root`，深色模式用 `prefers-color-scheme: dark` 覆寫同一組名稱。**顏色一律用 token，不要寫死色碼。**文字對比的目標是 WCAG AA（一般文字 4.5:1、大字 3:1），**在真實像素上量**（`scripts/pixel-contrast.mjs`，見最下面「測試與預覽」）；axe 看不到玻璃畫出來的顏色，只靠它會誤以為沒問題。調整桌布色光、面板霜化（`Surface.tsx` 的 `tint`）或任何文字 token 之後，請重跑。

| 用途 | Token |
| --- | --- |
| 文字 | `--ink`（主）、`--ink-2`、`--ink-3`（輔助） |
| 底色 | `--bg`、`--stage-base`、`--surface-solid` |
| 桌布的色光 | `--c-blue`／`--c-pink`／`--c-mint`／`--c-amber`／`--c-lilac`／`--c-teal`（各有 `-2` 副色，以「R G B」三個數字寫，才能在 `rgb(… / alpha)` 裡調透明度）、`--orb-a`、`--orb-b` |
| 線與邊 | `--line`、`--line-2` |
| 主色／危險／提醒／正常 | `--primary`、`--danger`（`--red`）、`--warn`、`--ok`，各有 `-soft` 淡底版 |
| 玻璃的底色 | `--btn-bg`（次要按鈕）、`--ghost-bg`（幽靈按鈕）、`--field-bg`（輸入框）、`--lens`（分頁鏡片）、`--track`（分頁軌道） |
| 面板的 CSS 備援外觀 | `--glass-tint`、`--glass-edge`、`--glass-hi`、`--shadow-surface` |

顏色只代表意義，不做裝飾：**原子筆藍**＝可以按的東西、選取狀態；**朱紅**＝只用在「快到期」與危險操作。

## 元件怎麼用

```tsx
import { Button, Tabs, TextInput, TextArea, Select, Dialog, Field, Chip, Stage, Surface, useToast, useConfirm } from '@/components/ui';
```

### 版面：`Stage` 與 `Surface`

每一頁最外層一個 `<Stage>`，裡面放 `<Surface>`。

```tsx
<Stage>
  <Surface as="header" kind="bar" pinned className="top">…</Surface>   {/* 釘在視窗上的頁首 */}
  <main>
    <Surface as="section" aria-labelledby="t">…</Surface>              {/* 內容面板（預設 kind="panel"） */}
    <Surface kind="tile">…</Surface>                                    {/* 小塊：統計數字、提示 */}
  </main>
</Stage>
```

- `kind`：`panel`（內容卡片，霜得夠重、文字讀得清楚）、`bar`（頁首、側欄，是「窗框」，折射稍強；側欄裡有文字，所以霜化與面板差不多）、`tile`（小塊，折射稍弱）。頁面只說「這是什麼」，不調數字。（注意這不是 HTML 的 `role`，`role` 照常傳。）
- `as`：任何標籤（`section`、`header`、`aside`、`nav`、`li`、`form`…）。
- **`pinned`**：釘在視窗上（`position: sticky` / `fixed`）的面板**一定要傳**。它會標上 `data-glass-skip`，讓別的玻璃在拍照時略過它，其他面板才能在捲動時沿用同一張照片（原因見成本模型）。
- `cssOnly`：永遠只用 CSS 霜化玻璃、不開 WebGL（很高、很長、或不值得的面板）。
- 陰影、圓角、CSS 備援外觀全走 `globals.css` 的 `.surface*`，亮暗一起換。

### 控制項

- **`<Button variant="primary|secondary|ghost|danger|danger-ghost" size="lg|md|sm" iconOnly block href>`**：預設 `type="button"`，表單送出的那顆自己寫 `type="submit"`。給 `href` 會變成 `next/link`。只有圖示的按鈕（`iconOnly`）一定要加 `aria-label`。全部都是 tinted 玻璃。
- **`<Tabs value onValueChange options>`**：篩選、類別選擇。選到的那格由一片玻璃鏡片滑過去；是 `radiogroup`，方向鍵可用。未選取那幾格的字色是 `globals.css` 蓋掉的（見下方「已知特性」）。
- **`<TextInput value onValueChange start end clearable>`**、**`<TextArea value onValueChange rows>`**：注意是 `onValueChange(value)`，不是 `onChange(event)`。多行輸入是同一種玻璃，內側光影已經調過（元件庫預設的光影是為 40–64px 高的膠囊調的，套在高的方塊上整個上半部會變成一片髒灰）。
- **`<Select label value onValueChange options>`**：元件庫的 `GlassSelect`。
- **`<PlainInput>`**：外觀相同的純 CSS 輸入框，給「一頁有幾十格」的表格用（例如課表管理的 10 節）。
- **`<Chip tone>`**、**`<Switch>`**：CSS，不是玻璃。

### 對話框、確認、通知

- **`<Dialog open onClose title variant="dialog|drawer">`**：元件庫的 `GlassDialog`。焦點管理、Esc、點外面關閉、頁面鎖定都由 headless 層處理。表單請用 `dialog-form`／`dialog-fields`／`dialog-actions` 三個 class，欄位多的時候欄位區會自己捲動、按鈕列固定在底下。
  - **表單的第一個欄位寫 `data-autofocus=""`**（不是 React 的 `autoFocus`）。元件庫的對話框找的是 `[autofocus], [data-autofocus]`，React 的 `autoFocus` 不會在 DOM 上留下這個屬性，焦點就會落在標題列的關閉鈕。
- **`useConfirm()`**：取代瀏覽器內建 `confirm()`。`await confirm({ title: '把這筆移到垃圾桶？', confirm: '移到垃圾桶', destructive: true })`，回傳 `boolean`。標題用問句講「會發生什麼事」，確認鍵用動詞。
- **`useToast()`**：`toast('已儲存')`、`toast(msg, 'error')`、`toast(msg, 'info')`。

專案裡**不要再出現**瀏覽器內建的 `alert()` / `confirm()` / `prompt()`；`tests/e2e/ui.mjs` 會在它們出現時直接判失敗。

## 成本模型：為什麼放很多片玻璃也不卡

引擎只有**一個**共用的 WebGL2 context。每片玻璃需要畫的時候，向它借一次畫布，畫完把結果複製到自己的 2D 畫布。畫面靜止時**什麼都不排程**（沒有 `requestAnimationFrame`）。

貴的不是「有幾片」，而是「**有幾片需要重新拍背景**」。清透玻璃折射的是「它背後的頁面」，所以它要先拍一張背景照片（走一遍 DOM、畫到 2D 畫布、上傳成貼圖、再算一次霜化）。這件事才是成本，而它在下面幾種情況會發生：

| 什麼時候重拍 | 怎麼避免 |
| --- | --- |
| 頁面捲動，但背後的東西**不是整塊一起動** | 讓背後的東西整塊一起動：桌布是**文件流裡的 `<i>`**，不是 fixed 背景；頁面上沒有持續的 CSS `animation`（進場動畫用 `transition` + `@starting-style`，結束後引擎看不到任何 `animation-name`）；不要在內容上寫行內 `transform`／`translate` |
| 捲動時有「釘在視窗上」的東西壓在玻璃上 | 置頂的玻璃（頁首、桌機側欄）一律傳 `pinned`；而且要**小**（頁首是細長一條、側欄是內容高度），因為置頂玻璃自己每捲一格都要重拍 |
| 滑鼠每動一下（只有光在動） | `Surface` 給了 `slack={{ y: 24 }}`（拍照時上下各多拍 24px），引擎就把照片視為「頁面是靜止的」，面板還在照片範圍裡時一律沿用它。**這一行省下 95% 的像素**（看板滑鼠移動 30 下：569 次繪製、101 Mpx → 159 次、4.7 Mpx） |
| 玻璃裡面還有玻璃 | 面板**不疊面板**；面板裡的按鈕、輸入、分頁是 tinted，不拍照 |
| 一片玻璃太高 | 一個面板高度控制在約 900px 以內：拆成幾張，每張一個主題；長列表分段（活動紀錄每 10 筆一段，「載入更早的紀錄」） |
| 引擎認為「整個世界變了」（`<html>` 的 `class`／`style`／`data-theme` 被改、換深淺色、視窗 resize） | 全部玻璃被標成「髒的」，重新讀一次顏色與位置（沒變的就不會畫）。這是一次性的、有界的成本：實測使用者管理頁（32 個玻璃元素）開一次確認框只有 13 次繪製、3 次上傳 |

其他會讓成本失控的事：

1. **`optics` 物件的「身分」一變，玻璃就重畫一次。**受控輸入框每打一個字都會重新 render，所以不要在 render 裡 `{...a, ...b}` 現合一個新物件（`TextInput` 用常數／`useMemo`）。
2. **不要用**：`GlassBadge`（永遠在流動，閒置也在跑）、`GlassSearch`、`GlassDateReel`、`GlassAccordion`、`controls/` 裡的 Checkbox／Switch。
3. **閒置時一個 `requestAnimationFrame` 都不能跑**（`tests/e2e/ui.mjs` 會檢查）。新增元件後用 `?perf=1` 確認。

## 簡易模式與安全閥

「簡易畫面」就是元件庫內建的 CSS 備援外觀（WebGL2 不可用時也是這個），**不是壞掉的畫面**：同樣的版面、同樣的顏色，只是少了折射。`src/components/glass/boot.ts` 會一階一階退，並記在 `localStorage`（`glass-mode`），**14 天後自動再試一次玻璃**（一次誤判不會變成永久）：

| 階 | 畫面 |
| --- | --- |
| `full`（預設） | 全部都是液態玻璃 |
| `balanced` | 面板（`Surface`）改成 CSS 霜化玻璃（`backdrop-filter`）；按鈕、分頁、輸入框、對話框的手感仍是液態玻璃（這些都很小） |
| `lite` | 完全不開 WebGL（讓 `canvas.getContext('webgl2')` 回傳 `null`），整站純 CSS；面板改用較不透明的底色、不用 `backdrop-filter`（最省） |

什麼時候退：

| 時機 | 條件 |
| --- | --- |
| 開頁前 | 使用者開了「省流量」（`saveData`）、系統「減少透明度」、`deviceMemory ≤ 1` → `lite`；`deviceMemory ≤ 2` 或 `hardwareConcurrency ≤ 2` → `balanced`；**觸控裝置（`hover: none` 且 `pointer: coarse`，也就是手機、平板）→ `balanced`**：大面板的清透玻璃在滑動時每一格都要重拍背景，實機回報「滑起來卡爆」（不寫進記憶，`?glass=on` 仍可強制完整玻璃） |
| 使用中 | 載入 4 秒後，互動（點、打字、捲動）的那 1.6 秒內，有 ≥ 8 格慢於 40 ms（約 25 fps 以下）、或 ≥ 2 格慢於 100 ms（原本是 66 ms／15 fps，太寬：20～30 fps 的頓挫已經很卡，卻從不觸發）；連續 2 次就退一階（中間有一次順暢就扣回一次） |

第一次畫玻璃要編譯 shader，慢是一次性的，所以載入後 4 秒內不評分。沒有修改任何元件庫的檔案。

手動控制（網址參數）：

- `?glass=on`：強制完整玻璃（清除記憶）。
- `?glass=balanced`：面板改 CSS 霜化，控制項仍是玻璃（並記住）。
- `?glass=off`：強制簡易畫面（並記住）。
- **網址帶了 `?glass=on`、`?glass=balanced` 或 `?glass=off` 時，這一次載入內安全閥就不再動**（強制就是強制；否則在跑不動的機器上，按了「重新開啟」幾秒後又被降回去）。其他值（例如手誤打的 `?glass=true`）不算強制，照常自動判斷。下一次沒帶時也照常自動判斷。`scripts/pixel-contrast.mjs` 靠這個釘住要量的模式（量測機器太忙時安全閥會誤動，量到的就不是要量的畫面）。
- `?perf=1`：左下角出現 FPS 小面板，**點一下**依序切換 完整 → 霜化面板 → 簡易畫面。想在自己的手機上檢查順不順，用這個最快。

## 效能實測

> **先講清楚這份數字的限制**：量測是在沒有實體 GPU 的雲端容器裡做的（Chromium + SwiftShader 軟體 WebGL）。軟體 WebGL 的每一幀要等 CPU 算完，一幀可以慢到 1～2 秒，**所以毫秒數與 fps 在這裡完全沒有意義**。我們量的是**跟 GPU 無關的計數**：`draws`（GL 繪製次數）、`Mpx`（畫了幾百萬像素）、`uploads`（背景照片上傳成貼圖的次數）、`copies`（畫布複製次數）、`styleReads`（走 DOM 拍照時讀了幾次 `getComputedStyle`）。**真機的流暢度無法在容器裡證明**，請照本節最後的「在自己的手機上驗收」做一次。每個數字都是單次量測。

方法：正式版 build（`next start`），Playwright 在頁面載入前包住 `WebGL2RenderingContext.drawArrays`／`viewport`／`texImage2D`／`texSubImage2D`、`CanvasRenderingContext2D.drawImage`、`getComputedStyle`，每個操作前後取差。工具是 `scripts/glass-cost.mjs`（用法在檔案開頭，改動前後各跑一次就能比）。桌機 = 1280×800 @2x，手機 = 390×844 @2x、觸控。

**桌機**

| 頁面與操作 | draws | Mpx | uploads |
| --- | --- | --- | --- |
| 看板（17 個玻璃元素）：載入（含第一次畫） | 25 | 5.1 | 12 |
| 看板：閒置 2.5 秒 | **0** | **0** | **0** |
| 看板：滑鼠移動 30 下 | 159 | 4.7 | 5 |
| 看板：向下捲 2400px／捲回來 | 18／13 | 5.5／2.7 | 9／5 |
| 看板：切換日期（之後各片玻璃各補拍一次） | 40（+35） | 10.5（+8.8） | 27（+58） |
| 事項管理：開「新增事項」對話框／關閉 | 16～23／6～17 | 3.7～4.8／2.0 | 6～10／6～7 |
| 事項管理：在欄位裡**打 24 個字** | **0** | **0** | **0** |
| 使用者管理（32 個玻璃元素）：確認框開／關 | 13／6 | 4.2／4.1 | 3／3 |

**手機（觸控沒有 `pointermove`，所以沒有「滑鼠移動」那一列的成本）**

| 頁面與操作 | draws | Mpx | uploads |
| --- | --- | --- | --- |
| 看板：閒置 2.5 秒 | **0** | **0** | **0** |
| 看板：向下捲 2400px／捲回來 | 22／14 | 4.4／2.1 | 19／14 |
| 看板：點選日期（之後各片玻璃各補拍一次） | 16（+47） | 4.6（+11.3） | 17（+82） |
| 事項管理：開「新增事項」／關閉 | 16／12 | 3.0／3.0 | 5／10 |
| 事項管理：打 24 個字／閒置 | **0**／**0** | **0**／**0** | **0**／**0** |

怎麼讀：捲動與切換是「一次性的補拍」，做完引擎就回到休眠；**打字與閒置是 0**；對話框開關是 1 次（把背後整頁拍一張）。

**量測時踩到的坑（以後量的人請看）**

- **滑鼠停在頁面上會污染量測。**Playwright 點完按鈕後，滑鼠就停在那顆按鈕上；引擎的游標光暈要 ~30 幀才淡入完，軟體 WebGL 下一幀 1～2 秒，這段會被誤看成「每打一個字就重畫一整頁」。量打字、對話框的成本時，請用**鍵盤**開對話框（`focus()` + `Enter`），頁面上不要有滑鼠。
- 絕對的毫秒數不能比。比的是同一個操作、改動前後的計數。

**已知的、沒有被這份實測解決的**

- **下拉選單（`Select`）在桌機上，滑鼠每動一下，它的按鈕會重拍自己背後那一小塊**（元件庫 `GlassPopupAnchor` 的行為，沒有開放 `slack` 這類的參數，不改元件庫就調不了）。事項管理頁有 2 個：把它們拿掉，滑鼠移動 30 下從 147 次繪製／76 次上傳降到 68 次／4 次。每次重拍的範圍只有按鈕那麼大，手機沒有 `pointermove` 不受影響。
- **使用者管理頁（28 顆可見的 tinted 按鈕）滑鼠移動 30 下 = 842 次小繪製**：每顆按鈕的游標光暈各畫一次（每次約 0.02 Mpx，沒有任何重拍）。真機 GPU 上預期很小，但**沒有實測**；只影響有滑鼠的桌機。
- 第一次畫玻璃要編譯 shader：軟體 WebGL 下主執行緒被卡數秒，真機預期是數十毫秒，**同樣沒有實測**。這也是安全閥載入後 4 秒內不評分的原因。
- Vercel 上實際的執行結果無法從容器驗證（預覽網址被容器的網路規則擋住）。

**在自己的手機上驗收**

1. 開預覽網址，後面加 `?perf=1`，左下角會出現 FPS 小面板。
2. 做這幾個動作：看板切換日期、捲動、開「整週」；進後台「事項」→「新增事項」並打字；「帳號管理」按「停用」。FPS 維持在 50 以上就是順的。
3. 如果小面板顯示已降階，表示那台機器跑玻璃吃力、安全閥啟動了（這是設計行為）。點一下小面板可以手動切換三階，比較看看。

## 文字對比實測（真實像素）

> **為什麼不能只靠 axe**：axe 只讀 DOM 裡寫的背景色。玻璃是 WebGL 畫在畫布上的，半透明底色疊起來之後是什麼顏色，DOM 裡沒有。所以「axe 零違規」只代表字色對得上 CSS 裡**寫的**底色，**不代表人真的讀得清楚**。這個專案的 axe 從頭到尾都是零違規，但在真實像素上量，一路抓到過 3.7:1 的警示橫幅、暗色下白底白字的按鈕（1.0:1）、亮金色底配白字的示範帳號按鈕（1.5:1）、暗色下一塊白板的下拉清單。

方法（`scripts/pixel-contrast.mjs`）：開真瀏覽器，把頁面上所有文字藏起來（只動 `-webkit-text-fill-color`），截圖，再量每個文字框裡**每一個像素**與字色的 WCAG 對比（字有 `opacity` 時先混色）。每頁由上往下逐段捲動、每段截一張，所以玻璃跟真人使用時一樣是「捲到才畫」。

判定：

- 文字框內有 **10% 以上**的像素低於 AA 就不達標（第 10 百分位，p10）。一般字 4.5:1；≥ 24px、或 ≥ 18.66px 且粗體的大字 3:1。這樣玻璃邊緣的單點高光不會誤判，代價是**個別像素可以略低於 AA**。
- 停用的控制項（`disabled`）依 WCAG 1.4.3 免除，但會計數（每組 4 個，報告裡列出）。
- 每種玻璃模式（`full`／`balanced`／`lite`）都量一遍；每頁用 `?glass=…` 釘住模式，量完驗證 `<html data-glass>` 沒有被安全閥降級，降級的那一頁不算數、會重量。
- 一組 = 21 個畫面：登入頁（未登入）、看板 `/`（未登入）、看板（登入後）、後台 10 頁、5 個對話框（整週、新增事項、停用確認、重設密碼確認、新增帳號）、下拉選單、2 種通知（成功、錯誤）。桌機另外量「滑鼠停在每種玻璃控制項上」。

結果（正式版 build；每格是量到的文字段數；**全部 0 項不達標、0 頁量測無效、0 次因機器忙而重量**）：

| 模式 | 桌機・亮（含 hover） | 桌機・暗（含 hover） | 手機・亮 | 手機・暗 |
| --- | --- | --- | --- | --- |
| `full` | 2128 | 2128 | 1788 | 1788 |
| `balanced` | 2188 | 2188 | 1808 | 1808 |
| `lite` | 2188 | 2188 | 1829 | 1829 |

段數會隨資料略有出入：`/manage/security` 會列出登入裝置，每次量測都多登入一次，列表就長一點。

**這張表的版本註記**：上面的完整矩陣量完之後，腳本又補了三個盲點（Switch 標籤、左下角「示範資料」標籤、對話框內部的捲動區，見下面「量測本身也有陷阱」）。這三處另外對 `/login`、`/`、「新增事項」對話框，三種模式 × 四種組合重量過：全部通過（示範標籤 7.8～10.4:1；「標為重要」p10 12.2～16.4:1，最低像素 8.7:1）；**完整矩陣沒有用新版腳本整個重跑**。

**餘裕不大的地方**（通過，但以後改色時最先壞）：後台使用者頁的「停用」按鈕（手機亮色 p10 = 4.61:1、個別像素最低 4.40:1；手機暗色的確認框 4.61:1／4.38:1），以及側欄選取列的字（桌機亮色 4.93:1）。其他都在 5:1 以上。

**量到的「最低像素」偏低，不一定是字**：輸入框的提示字，lite 手機暗色量到最低 2.3:1，p10 卻是 5.3:1。逐列像素實測確認：量測矩形從輸入框的上緣開始，框進了宿主上緣那條 1px 的內亮邊（`inset 0 1px 0 rgb(255 255 255 / .12)`，只佔矩形的 7.9%，低於 10% 的門檻），字所在的其他各列是 5.25～5.81:1。

**沒有量到、也沒有證明的**：

- 按下（pressed）與鍵盤焦點的樣子、輸入框裡「已經打的字」（用 `--ink`，最高對比的 token）、動畫進行到一半的畫面（只量穩定後的）。
- hover 只在桌機量，而且相同標籤的控制項（例如每一列的「停用」）只量第一個。
- 只有 Chromium（Playwright）；沒有 Safari、Firefox。軟體 WebGL 畫出來的**顏色**可信，**速度**不可信；真機 GPU 的流暢度、Vercel 上實際的執行結果，都沒有驗證。
- 只被浮層蓋住一部分的文字，整個文字框仍會被量，結果可能偏嚴（只會誤報，見腳本開頭的限制）。

## 已知特性（不是 bug）

- **看板寬螢幕的兩欄不是 CSS columns。**每片玻璃裡有一張絕對定位的 `<canvas>`（玻璃層），Chrome 的多欄排版遇到它會算錯平衡：所有面板擠進第一欄、第二欄留空。所以改成資料先分好（`columns.ts` 用估算的高度挑切點，兩欄盡量一樣高），CSS 只負責並排；窄螢幕時 `.sheets-col` 是 `display: contents`，面板照原本的順序接成一欄。估錯只會讓兩欄不夠平均，不會讓版面壞掉。
- **元件庫有些顏色是寫死的 Tailwind 色，會繞過 token。**實際抓到的：`Tabs` 未選取那格寫死 `text-neutral-500`（`#737373`）；確認對話框的主按鈕寫死 `bg-[#0088ff] text-white`、危險按鈕寫死 `text-[#ff383c]`；輸入框的提示字是「文字色 + 50% 不透明度」；分頁的軌道是 `bg-black/5`。它們壓在我們的底上都過不了 WCAG AA（前一個是 axe 掃到的，其餘是在真實像素上量到的）。元件庫不能改（原樣複製，見 `NOTICE.md`），而它的 class 在 `utilities` 層、我們在 `app` 層，一般宣告打不過，所以 `globals.css` 用 `!important` 蓋掉（`!important` 的層級順序反過來，越早的層越贏）。選擇器用 `[data-slot='segmented-control-item'][aria-checked='false']`、`.ui-confirm-solid`／`.ui-confirm-danger`（我們自己傳進去的 class）這類穩定的鉤子，不用 Tailwind 的 class 名稱，元件庫更新時才不會悄悄失效。同一組裡的數字（`.chip-count`）也不能再用 `opacity` 淡化，75% 透明度會讓它掉到 AA 以下。另一種同源的問題是**暗色的判斷方式對不上**：下拉清單在簡易畫面（沒有 WebGL，元件庫標成 `data-glass-off`）時的備援底色，深色版只認 `.dark` 或 `[data-theme=dark]`，而本站跟著系統（`prefers-color-scheme`），所以暗色下清單會變成一塊**白板**（字還是深色，讀得到，但跟整站不一致；是在 lite 模式的暗色量測時被標出來的）。`globals.css` 補了 `prefers-color-scheme: dark` 的版本。**新增元件庫元件後，請跑一次 axe 和 `scripts/pixel-contrast.mjs`（三種玻璃模式都要，備援外觀只有在 lite 才看得到）。**
- **tinted 玻璃（按鈕、輸入框、分頁）會把「祖先的半透明背景色」當成自己的底色。**元件庫的 `surfaceColorOf()` 是「往上找第一個有可見背景色的祖先」，**只取它的 RGB、丟掉透明度**，再拿來和按鈕自己的底色混合。所以祖先只要有一層半透明的 `background-color`，引擎就把它當成一整片不透明的底：實際踩到兩次。(1) 示範提示框 `.demo-hint` 的琥珀色底，讓暗色下框裡的按鈕變成**亮金色底配近白色的字**（亮色看起來沒事，所以肉眼檢查亮色是抓不到的）。(2) `.list-row:hover` 的半透明白 9% 底，讓垃圾桶那一列的「還原」按鈕在暗色下、**滑鼠停在按鈕上時**變成近乎純白底配白字（量到 p10 = 1.02:1）；而且要「先移到列上、停一下、再移到按鈕上」才會發生，滑鼠直接跳到按鈕上不會（引擎取樣時列的底色還在 0.2 秒過渡的起點、幾乎是透明的），所以只會在真人操作時出現。規則：**要放控制項的容器不要用 `background-color`（含 `:hover` 的）；色塊放在 `::before` 偽元素裡**（見 `.demo-hint::before`、`.secret::before`、`.list-row::before`）。另外，面板（`Surface`）的玻璃還沒畫好時（例如在畫面外、還沒捲到），它的 CSS 霜化底也會被這樣當成按鈕的底；畫好後玻璃變透明，按鈕下次取樣就改看 `body`。
- **量測本身也有陷阱（`scripts/pixel-contrast.mjs` 已避開）。**(1) 把文字藏起來只能動 `-webkit-text-fill-color`，**不能**用全站 `color: transparent !important`：元件庫解析顏色的做法是建一個 `<span>`、設 inline `color`、再讀 computed color，全站覆蓋會把這個探針也蓋成透明，引擎遇到還沒快取過的顏色（例如 hover 時列的半透明底）就全部解析成透明黑，按鈕被畫成黑的，量到的就不是真實畫面。(2) 在開發伺服器（`next dev`）上量，左下角那顆 Next 的浮動徽章（`<nextjs-portal>`）會蓋住文字：手機版面滿版，一量就中；它只存在於 dev，腳本量測時會隱藏它。(3) hover 要「先靠近、停一下、再進入」控制項，才重現得出真人會碰到的狀態（見上一條）。(4) **「有沒有被蓋住」要從最上層往下找第一個看得見的層**：`Switch` 用一個 `opacity: 0`、鋪滿整個 `<label>` 的隱形 `<input>` 讓點文字也能切換，只看最上面那一層，開關旁邊的字就被當成「被蓋住」而略過（實際發生過：所有 Switch 的標籤，先前每一輪都沒被量到）。(5) `pointer-events: none` 的元素（左下角釘住的「示範資料」標籤）不會出現在 `elementsFromPoint` 裡，也同樣怎麼測都像「被蓋住」；量它的時候要暫時讓它自己可以被點到。(6) 對話框裡有自己的捲動區（「新增事項」的表單區，手機要多捲 81px）：捲整個頁面捲不到，腳本會把對話框裡的捲動容器逐段捲下去各量一次。**這類「找到了、卻沒量到」的盲點，用 `--unmeasured` 找**：它把每一段沒被量到的文字連同原因列出來（`sr-only` 的螢幕閱讀器專用字、手機版收起來的 `<thead>`、桌機版隱藏的手機頂欄，這些是正常的）。
- 元件庫在對話框「退場」的那約 0.15～0.2 秒會**吞掉點擊**（避免關閉時的幽靈點擊穿透到底下的按鈕）。真人不會這麼快，但自動化測試會；寫測試時請先等對話框離開 DOM（見 `tests/e2e/ui.mjs` 的 `settle`）。
- 玻璃還沒畫好之前（或簡易模式），按鈕和輸入框靠 `.ui-btn-line`／`.ui-field` 的內縮外框維持可辨識度，面板靠 `.surface` 的 CSS 霜化外觀；玻璃畫好後元件庫會把背景、邊框、陰影改成透明，由畫布取代。
- 後端：除了 CSP 放寬 `style-src`（見 [SECURITY.md](./SECURITY.md) 第 6 節）與示範模式的接縫（見 [DEMO.md](./DEMO.md)），沒有任何後端檔案、資料庫 schema、API 或權限邏輯被改動。

## 新增畫面的檢查清單

- [ ] 最外層是 `<Stage>`，面板是 `<Surface>`，只從 `@/components/ui` 取元件，顏色只用 token。
- [ ] 置頂（`sticky`／`fixed`）的玻璃有傳 `pinned`，而且夠小。
- [ ] 面板不疊面板；一張面板不超過約 900px 高，更長就拆或分段。
- [ ] 頁面上沒有持續的 CSS `animation`（進場用 `transition` + `@starting-style`）、沒有 fixed 背景、沒有行內 `transform`。
- [ ] 輸入框都是 `TextInput`／`TextArea`（tinted）；對話框第一個欄位有 `data-autofocus=""`。
- [ ] 沒有瀏覽器內建的 `alert`／`confirm`；破壞性操作用 `useConfirm`。
- [ ] 用 `?glass=balanced` 和 `?glass=off` 各看一遍：版面不能跑掉，按鈕和輸入框要看得出邊界。
- [ ] 深色模式、手機寬度（390px）、桌面寬度各看一遍，不能有橫向捲軸。
- [ ] 閒置時沒有持續的 `requestAnimationFrame`。
- [ ] 跑 `scripts/pixel-contrast.mjs`（`--mode=full|balanced|lite` 三種都要，亮色暗色、桌機手機都在內）。axe 只讀 DOM 裡寫的背景色，**看不到玻璃畫出來的底色**，axe 全過不代表字真的讀得清楚。
- [ ] `npm run typecheck`、`npm test`、`npm run build`、`node tests/e2e/ui.mjs` 通過。

## 測試與預覽

```bash
npm run typecheck
npm test                                          # 單元測試（含 columns.ts 的分欄）
npm run build && npm start                        # http://localhost:3000
BASE=http://localhost:3000 SETUP_TOKEN=... node tests/e2e/ui.mjs   # 真瀏覽器 + 真資料庫的端到端測試（要從空資料庫開始）
node scripts/glass-cost.mjs --url=http://localhost:3000/ --steps='wait:1500,move:30,scroll,scroll:-2400'   # 玻璃的成本計數器（不是測試，是量測工具）

# 文字對比（在真實像素上量；帳號是示範模式的，見 docs/DEMO.md）。有任何文字不達標、或有頁面量測無效，就以 1 結束。
# 三種玻璃模式各跑一遍：每一頁用 ?glass=… 釘住模式，量完會驗證 <html data-glass> 沒有被安全閥降級，被降級的那一頁不算數、會重量。
# --hover 是桌機專用：滑鼠停在每個玻璃控制項上時引擎會重取底色（先前的「還原」按鈕白底白字就是這樣才出現的）。
node scripts/pixel-contrast.mjs --base=http://localhost:3000 --login=demo --password=demo-password-123 --dialogs --hover --mode=full
node scripts/pixel-contrast.mjs --base=http://localhost:3000 --login=demo --password=demo-password-123 --dialogs --hover --mode=balanced
node scripts/pixel-contrast.mjs --base=http://localhost:3000 --login=demo --password=demo-password-123 --dialogs --hover --mode=lite
```

`--combos=desktop/dark` 只量一種組合、`--paths=/login` 只量一頁、`--only=下拉` 只量一個疊層狀態、`--dump=資料夾` 把不達標的文字框用紅框圈在截圖上（找原因時最有用）、`--unmeasured` 列出「找到了卻沒量到」的文字和原因（新增畫面後跑一次，確認沒有字被漏掉）。完整的說明在 `scripts/pixel-contrast.mjs` 檔案開頭。**請對正式版（`npm run build && npm start`）量**：開發伺服器（`next dev`）左下角的浮動徽章會蓋住文字，量到的是它，不是我們的畫面。

`tests/e2e/ui.mjs` 會檢查：頁面沒有 console 錯誤與 CSP 違規、沒有橫向捲軸、對話框焦點與 Esc、確認對話框（沒有原生 `confirm`）、簡易模式（`?glass=off`），以及三件和玻璃有關的事：

1. **整站都是真玻璃**：每一頁都有桌布（`Stage`）、至少幾片面板（`Surface`）、玻璃元素的總數在上限內（`GLASS_PAGES` 表）、沒有「面板疊面板」、沒有假玻璃（看得見的按鈕、輸入框卻不是玻璃元素；`PlainInput` 是刻意的例外）。有人把面板改回普通 `div`、把按鈕換成 CSS，或在列表裡塞幾十片玻璃，這一步就會失敗。
2. **閒置不耗電**：頁面停著不動 1.5 秒，`requestAnimationFrame` 不能超過 3 次。
3. **登入頁也是真玻璃**。

沒有 Playwright 的環境請先 `npm i -D playwright`（或使用環境裡已安裝的）。
