# 視覺設計：液態玻璃（Liquid Glass）

## 一句話

整個網站（公開聯絡簿、登入、後台）共用同一套液態玻璃設計語言。**頁面只 import `@/components/ui`，不直接用 `liquid-glass/` 裡的元件**；要換外觀，改一個地方，全站一起變。

玻璃效果來自 [Liquid Glass UI](https://liquidglass.onemorethink.dev)（MIT）。它在瀏覽器裡用 WebGL2 即時折射背景，所以**比一般 CSS 元件貴**。這份文件的重點不是「怎麼讓它好看」（元件庫已經做完了），而是「怎麼讓它在手機上也不卡」。

## 檔案地圖

| 路徑 | 做什麼 |
| --- | --- |
| `src/components/liquid-glass/` | 第三方玻璃元件，37 個檔案。**不要改**（見資料夾內的 `NOTICE.md`） |
| `src/components/ui.tsx` | 專案自己的包裝層：`Button`、`Tabs`、`TextInput`、`PlainInput`、`Dialog`、`useToast`、`useConfirm`、`Field`、`Spinner`、`Empty` |
| `src/components/glass/boot.ts` | 效能安全閥：偵測到弱機器、或使用中跑不順，就退回簡易畫面 |
| `src/app/globals.css` | 設計 token（顏色、圓角、陰影）、背景、玻璃還沒畫好時的 CSS 外觀 |
| `postcss.config.mjs` | Tailwind v4（玻璃元件內部用它；專案自己的樣式仍是 `globals.css`） |

## 設計 token

都在 `globals.css` 最上面的 `:root`，深色模式用 `prefers-color-scheme: dark` 覆寫同一組名稱。**顏色一律用 token，不要寫死色碼。**

| 用途 | Token |
| --- | --- |
| 文字 | `--ink`（主）、`--ink-2`、`--ink-3`（輔助） |
| 底色與面板 | `--bg`、`--surface`、`--surface-2`、`--surface-solid`、`--header-bg` |
| 線與邊 | `--line`、`--line-2`、`--edge`（面板頂端的高光） |
| 主色／危險／提醒／正常 | `--primary`、`--danger`（`--red`）、`--warn`、`--ok`，各有 `-soft` 淡底版 |
| 玻璃的底色 | `--btn-bg`（次要按鈕）、`--ghost-bg`（幽靈按鈕）、`--field-bg`（輸入框）、`--lens`（分頁滑塊） |
| 圓角、陰影 | `--radius-sm` 10px、`--radius` 16px、`--radius-lg` 22px；`--shadow-card`、`--shadow-lg` |

## 元件怎麼用

```tsx
import { Button, Tabs, TextInput, Dialog, Field, useToast, useConfirm } from '@/components/ui';
```

- **`<Button variant="primary|secondary|ghost|danger|danger-ghost|glass" size="md|sm" iconOnly block href>`**
  - 預設 `type="button"`；表單送出的那顆要自己寫 `type="submit"`。
  - 給 `href` 會變成 `next/link` 連結。只有圖示的按鈕（`iconOnly`）一定要加 `aria-label`。
  - `glass` 是「清透玻璃」，會折射背景，**每個畫面最多 2～3 顆**，只給主視覺用。其他一律是 tinted（吃自己的底色，不折射）。
  - **`flat`：純 CSS 的扁平按鈕，不是玻璃表面。列表、表格裡「每一列都有」的操作一律用它**（外觀、尺寸、行為相同，只少了按下去的液態動畫）。原因見下面的「玻璃預算」。
- **`<Tabs value onValueChange options>`**：篩選、類別選擇。選到的那格由一片玻璃鏡片滑過去；是 `radiogroup`，鍵盤方向鍵可用。
- **`<TextInput value onValueChange start end clearable>`**：輸入框。注意是 `onValueChange(value)`，不是 `onChange(event)`。
- **`<PlainInput value onValueChange>`**：同樣外觀的純 CSS 輸入框，給「一頁有很多格」的表格用（例如課表管理的 10 節）。
- **`<Dialog open onClose title variant="dialog|drawer">`**：霜化面板對話框，焦點管理、Esc、點外面關閉、頁面鎖定都由元件庫的 headless 層處理。**面板本身是純 CSS（`.pane`，`backdrop-filter`），不是 WebGL**（理由見下面）。表單請用 `dialog-form` / `dialog-fields` / `dialog-actions` 三個 class，欄位多的時候欄位區會自己捲動、按鈕列固定在底下。
- **`useConfirm()`**：取代瀏覽器內建 `confirm()`。`await confirm({ title: '把這筆移到垃圾桶？', confirm: '移到垃圾桶', destructive: true })`，回傳 `boolean`。標題用問句講「會發生什麼事」，確認鍵用動詞。
- **`useToast()`**：`toast('已儲存')`、`toast(msg, 'error')`、`toast(msg, 'info')`。

專案裡**不要再出現**瀏覽器內建的 `alert()` / `confirm()` / `prompt()`；`tests/e2e/ui.mjs` 會在它們出現時直接判失敗。

## 玻璃預算（最重要的一節）

玻璃引擎只有**一個**共用的 WebGL2 context，每個玻璃元素在需要重畫時，向它借一次畫布，畫完再把結果複製到自己的 2D 畫布（瀏覽器的 `drawImage`）。重畫的成本跟「**同時看得到幾片、有多大、要折射多少背景**」成正比。

更要緊的是**失效（invalidate）**：引擎在 `<html>` 的 `class`／`style` 屬性改變（對話框開啟時鎖捲動就會改）、換深淺色、視窗 resize 時，會把**所有**玻璃表面標成「髒的」，每一片接著各跑約 25 幀的收斂動畫才停。量測（使用者管理頁，39 個表面）：開一次確認框 = **968 次重畫**。所以成本公式是：

> **每次失效的成本 ≈ 可見玻璃表面數 × 25 幀**

不管 GPU 多強，這條公式都成立，所以**要控制「一頁有幾片玻璃」**。規則是**把玻璃花在人會注意、會碰的地方**：

1. **一個畫面的可見玻璃表面控制在約 10 片以內。** 表格、列表「每一列都有」的按鈕用 `<Button flat>`、很多格的輸入用 `<PlainInput>`（純 CSS，不是表面）。使用者管理頁因此從 39 片降到約 4 片。
2. **對話框、抽屜、確認框的面板不用清透玻璃。** 清透玻璃面板要「拍整頁快照」並在每個像素讀 32 次背景（霜化），又是全站最大的一片；面板裡每打一個字還會牽動它。面板蓋在 30% 暗幕上，背後的頁面本來就幾乎看不見，改用 CSS `backdrop-filter` 看起來一樣，成本交給瀏覽器的合成器。
3. **輸入框只能是 tinted，絕對不用清透。** 清透的輸入框每打一個字就重畫一次背景，實測一格要 80～100 ms（手機上會明顯延遲）。
4. **按鈕預設 tinted。** 清透（`variant="glass"`）每個畫面最多 2～3 顆。實測同時看得到 12 片以上的清透玻璃就開始掉格。
5. **分頁（`Tabs`）和日期列（`SegmentedControl` + `GlassLens`）可以用**：同一時間只有一片鏡片在動。
6. **下拉選單、多行文字、核取方塊用瀏覽器原生的**，只用 CSS 上色。手機上原生選單最順、最好按。
7. **不要用這些元件**：`GlassBadge`（永遠在流動，會讓引擎閒置時也一直跑）、`GlassSearch`、`GlassDateReel`、`GlassAccordion`、`controls/` 裡的 Checkbox／Switch。徽章用純 CSS（`.badge`）。
8. **捲動的內容面板（卡片、列表）不要加 `backdrop-filter`。** 它們用半透明底色加邊緣高光就夠了，這樣捲動時零成本。（對話框面板是例外：它不跟著頁面捲動，一次只會有一片。）
9. **會貼在捲動內容上的玻璃（sticky／fixed）一定要 tinted。** 清透的會在每一格捲動都重新拍背景。
10. **閒置時一個 `requestAnimationFrame` 都不能跑。** 引擎只有在彈簧還在動、或內容髒了才會排程；新增元件後請用 `?perf=1` 或瀏覽器的 Performance 面板確認閒置時沒有持續的迴圈。

## 簡易模式（lite）與安全閥

「簡易畫面」就是元件庫原本內建的 CSS 備援外觀（WebGL2 不可用時也是這個），**不是壞掉的畫面**：同樣的版面、同樣的顏色，只是少了折射。`src/components/glass/boot.ts` 會在下列情況自動切過去，並記在 `localStorage`（`glass-mode=lite`），之後直接用簡易畫面（**14 天後自動再試一次玻璃**，所以一次誤判不會變成永久）：

| 時機 | 條件 |
| --- | --- |
| 開頁前 | 使用者開了「省流量」（`saveData`）、系統「減少透明度」、`deviceMemory ≤ 2` |
| 使用中 | 載入 4 秒後，互動（點、打字、捲動）的那 1.6 秒內，有 ≥ 4 格慢於 66 ms（約 15 fps 以下）、或 ≥ 2 格慢於 140 ms；連續 2 次就降級（中間有一次順暢就扣回一次） |

降級的做法：讓引擎的 WebGL context「遺失」，元件庫自己退回 CSS 外觀；沒有修改任何元件庫的檔案。

手動控制（網址參數）：

- `?glass=off`：強制簡易畫面（並記住）。
- `?glass=on`：強制玻璃（並清除記憶）。
- `?perf=1`：左下角出現 FPS 小面板，**點一下**可以切換玻璃／簡易畫面。想在自己的手機上檢查順不順，用這個最快。

第一次畫玻璃要編譯 shader，慢是一次性的，所以載入後 4 秒內不評分。

## 效能實測（改前／改後）

> **這份數字的限制，先講清楚**：量測是在沒有實體 GPU 的雲端容器裡做的（Chromium + SwiftShader 軟體 WebGL），再用 DevTools 把 CPU 降速 4 倍來模擬中階手機。軟體 WebGL 每畫一次都要等 CPU 算完，**比真正的手機 GPU 慢得多**，所以絕對值偏悲觀，有意義的是「改前 vs 改後」的差距。**真機的流暢度無法在容器裡證明**，請照本節最後的「在自己的手機上驗收」做一次。每個數字都是單次量測，軟體 WebGL 下抖動很大，請只看量級。

方法：正式版 build（`next start`）＋ 拋棄式本機資料庫；Playwright 驅動 Chromium 做一組真人會做的操作，用 `requestAnimationFrame` 取樣每一幀的時間，並記錄 ≥ 50 ms 的長任務（long task）。手機 = 390×844 @3x、CPU ×4、觸控；桌機 = 1280×800 @2x、不降速。「改前」是第一版的實作：整站直接用元件庫預設值（對話框用清透玻璃面板、列表每一列都是玻璃按鈕與輸入框）；「改後」就是現在這份程式碼，也就是上面「玻璃預算」的規則。

**手機（CPU ×4）— 最差單幀，括號內是 ≥ 50 ms 長任務的累計時間**

| 操作 | 改前 | 改後 | 簡易模式 |
| --- | --- | --- | --- |
| 看板：開「整週」對話框 | 950 ms（1022） | 117 ms（167） | 83 ms（87） |
| 看板：切換日期（鏡片位移動畫） | 383 ms（1348） | 400 ms（1274） | 50 ms（63） |
| 事項：開「新增事項」 | 1300 ms（2538） | 267 ms（400） | 267 ms（254） |
| 事項：在「內容」輸入 24 字 | 1500 ms（26908） | 167 ms（1590） | 33 ms（0） |
| 事項：切換類別 | 1533 ms（11090） | 33 ms（0） | 33 ms（0） |
| 帳號管理：開確認框 | 433 ms（885） | 83 ms（80） | — |
| 帳號管理頁的玻璃表面數 | 39 | 2 | 0 |
| 課表管理頁的玻璃表面數 | 13 | 3 | 0 |

**桌機（不降速）— 最差單幀（長任務累計）**

| 操作 | 改前 | 改後 |
| --- | --- | --- |
| 看板：開／關「整週」對話框 | 783 / 500 ms | 33 / 33 ms |
| 事項：開「新增事項」 | 1567 ms（4120） | 167 ms（806） |
| 事項：在「內容」輸入 24 字 | 1267 ms（3815） | 83 ms（94） |
| 事項：切換類別 | 1233 ms（2406） | 133 ms（240） |
| 帳號管理：開確認框 | 433 ms（3656，29 個長任務） | 17 ms（0） |

這些改善來自三件事，全寫在「玻璃預算」裡：面板改成 CSS 霜面、列表按鈕與輸入改成 `flat`／`PlainInput`、通知關掉整頁傾斜（`gather={false}`）。

**改完之後還剩的（沒有被這份實測解決，也沒有被證明沒問題）**

- 看板「日期列／篩選分頁」的鏡片位移動畫（本站的招牌動畫）在手機 ×4 模擬下仍約 30 fps、最差單幀 100～400 ms。這是軟體 WebGL 的等待，真機 GPU 預期會好很多，但**沒有證據**。真的跑不動的裝置，安全閥會在載入 4 秒後、使用者開始操作且連續兩次取樣（各約 1.6 秒）都偵測到卡頓時，自動改用簡易模式。
- 第一個通知（toast）在 ×4 下還有約 0.4 秒的停頓（引擎第一次畫它）。
- 載入時第一次畫玻璃要編譯 shader：軟體 WebGL 下主執行緒被卡約 3～4 秒（簡易模式只有 0.3～0.5 秒）。真機 GPU 預期是數十毫秒等級，同樣**沒有實測**；這也是安全閥載入後 4 秒內不評分的原因。
- 閒置時引擎是休眠的：載入完閒置 4 秒內，各頁 `requestAnimationFrame` 為 0～1 次。

**其他驗證**

- 無障礙：用 axe-core（WCAG 2.x A／AA + best-practice）掃過所有頁面與四種開啟中的對話框（整週課表、新增事項、確認框、新增帳號），亮／暗 × 桌機／手機共 64 次掃描，0 項違規。axe 無法判斷半透明玻璃背景上的文字對比，這部分靠截圖目視檢查，不是工具保證。
- 「減少動態效果」（`prefers-reduced-motion`）：手機 ×4 的看板，每個互動的最差單幀都 ≤ 67 ms，切換日期時動畫迴圈的 JS 耗時從 1.5 秒降到 15 毫秒。

**在自己的手機上驗收**

1. 開預覽網址，後面加 `?perf=1`，左下角會出現 FPS 小面板。
2. 做這幾個動作：看板切換日期、開「整週」、進後台「事項」→「新增事項」並打字、「帳號管理」按「停用」。FPS 維持在 50 以上就是順的。
3. 如果小面板顯示已降到簡易模式，表示那台機器跑玻璃吃力、安全閥啟動了（這是設計行為）。點一下小面板可以手動切換玻璃／簡易，兩邊比較看看；網址加 `?glass=off` 也可以強制簡易。

## 已知特性（不是 bug）

- 元件庫在對話框「退場」的那約 0.15～0.2 秒會**吞掉點擊**（避免關閉時的幽靈點擊穿透到底下的按鈕）。真人不會這麼快，但自動化測試會；寫測試時請先等對話框離開 DOM（見 `tests/e2e/ui.mjs` 的 `settle`）。
- 玻璃還沒畫好之前（或簡易模式），按鈕和輸入框靠 `.ui-btn-line`／`.ui-field` 的內縮外框維持可辨識度；玻璃畫好後元件庫會把背景、邊框、陰影改成透明，由畫布取代。
- CSP 為此放寬了 `style-src`（允許 inline 樣式），這是唯一的後端檔案變動：見 [SECURITY.md](./SECURITY.md) 第 6 節。

## 新增畫面的檢查清單

- [ ] 只從 `@/components/ui` 取元件，顏色只用 token。
- [ ] 同時可見的清透玻璃 ≤ 3 片；輸入框都是 `TextInput`（tinted）。
- [ ] 用 `?glass=off` 看一遍：版面不能跑掉，按鈕和輸入框要看得出邊界。
- [ ] 深色模式、手機寬度（390px）、桌面寬度各看一遍，不能有橫向捲軸。
- [ ] 沒有瀏覽器內建的 `alert`／`confirm`；破壞性操作用 `useConfirm`。
- [ ] 閒置時沒有持續的 `requestAnimationFrame`。
- [ ] `npm run typecheck`、`npm run build`、`node tests/e2e/ui.mjs` 通過。

## 測試與預覽

```bash
npm run typecheck
npm run build && npm start                      # http://localhost:3000
BASE=http://localhost:3000 SETUP_TOKEN=... node tests/e2e/ui.mjs   # 真瀏覽器 + 真資料庫的端到端測試（22 個步驟；要從空資料庫開始）
```

`tests/e2e/ui.mjs` 會檢查：頁面沒有 console 錯誤與 CSP 違規、沒有橫向捲軸、對話框焦點與 Esc、確認對話框（沒有原生 `confirm`）、簡易模式，以及**玻璃預算**——每個頁面的可見玻璃表面數都不能超過上限（看板 10、使用者管理 6……），有人不小心把列表按鈕改回玻璃，這一步就會失敗。
