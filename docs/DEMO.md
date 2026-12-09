# 示範模式：沒有資料庫的預覽

## 一句話

Vercel 預覽部署沒有設定 `DATABASE_URL` 時，網站不再報「聯絡簿暫時無法載入」，而是改用**行程內的 PostgreSQL（[PGlite](https://pglite.dev)，WASM 版）＋一份假資料**跑起來。

**後端程式碼、SQL、`db/schema.sql` 都沒有改**：跑的就是正式環境用的那份 schema 與那些查詢（包含所有 trigger：修改紀錄、版本號、不可修改的保護），所以預覽看到的行為跟正式站一樣，只是資料是假的、變更不會保存。頁面左下角會一直有「示範資料 · 變更不會保存」的標籤。

## 什麼時候會開、什麼時候絕對不會開

判斷只有一處：`src/lib/demo/mode.ts` 的 `isDemoMode()`（有單元測試把整張真值表鎖住）。

| 情況 | 結果 |
| --- | --- |
| `DATABASE_URL` 有值（任何環境） | **用真的資料庫，示範模式完全不啟動。** 就算連不上資料庫也不會偷偷換成假資料，只會顯示錯誤畫面 |
| `VERCEL_ENV=production` | **永遠不示範**（連 `DEMO_DATA=1` 都不行） |
| `DEMO_DATA=0` | 不示範（手動關掉） |
| `DEMO_DATA=1`（且不是 production、沒有 `DATABASE_URL`） | 示範（本機想看示範時用） |
| `VERCEL_ENV=preview` 且沒有 `DATABASE_URL` | 示範（由 `mode.ts` 最上面的常數 `DEMO_ON_VERCEL_PREVIEW` 控制） |
| 其他（本機、自架，什麼都沒設） | 不示範，維持原本行為：缺 `DATABASE_URL` 就報錯 |

> 如果預覽還是顯示「暫時無法載入」，而 Vercel 的函式 log 沒有任何 `[demo]` 開頭的行，多半是專案沒有開「Automatically expose System Environment Variables」，`VERCEL_ENV` 因此是空的。解法：在 Vercel → Settings → Environment Variables 新增 `DEMO_DATA=1`，**只勾 Preview**。

## 怎麼運作

1. `src/lib/server/db.ts`：沒有 `DATABASE_URL` 而且 `isDemoMode()` 時，連線池改由 `demoSql()` 建立（其餘一個字沒動）。
2. `src/lib/demo/runtime.ts`：第一次連線時啟動 PGlite → 執行 `db/schema.sql` → 灌入 `seed.ts` 的假資料 → `set role contactbook_app`。**最後這步很重要**：之後所有操作都用跟正式環境一樣的最小權限角色，網站程式若動到不該動的東西（刪除事項、改修改紀錄），在示範環境一樣會失敗。
3. `src/lib/demo/socket.ts`：讓 postgres.js 以為連到了一台 PostgreSQL，其實每個封包都直接交給行程內的 PGlite（沒有網路埠）。所以 `repo.ts`、`ratelimit.ts` 的 SQL 一個字都不用改。
4. 假資料是**相對今天**算出來的（今天、昨天、下週……），所以什麼時候打開都是新鮮的；寫入時暫停 trigger 以便手寫歷史紀錄，寫完立刻恢復，之後的操作都走真的 trigger。內容：10 個帳號（含已停用、尚未首次登入的）、28 則事項（其中 3 則在垃圾桶）、課表、公告、53 筆修改紀錄（包含有「還原成修改前」可按的）、登入紀錄（含一個猜帳號的可疑 IP、一個被鎖定的帳號）、App 安裝統計。

## 示範帳號

| 帳號 | 角色 | 密碼 |
| --- | --- | --- |
| `demo` | 管理員（全部後台功能） | `demo-password-123` |
| `teacher` | 幹部與小老師（事項、公告、課表） | `demo-password-123` |

登入頁在示範模式下會多一個提示區，點一下就把帳號和密碼帶進去。這組密碼是公開的，因為資料本來就是假的。

## 限制（上線前要知道）

- **每個 serverless 實例各有自己的記憶體資料庫。** 假資料是固定的，所以每個實例看起來都一樣；但在某個實例上新增、修改的東西，別的實例看不到，實例被回收就消失。這是預期行為，標籤上也寫了。
- **冷啟動較慢**：實例的第一個請求要等引擎啟動，本機量到約 2 秒（其中 PGlite 自己建立資料庫叢集就佔了約 1.6 秒）；之後的請求跟平常一樣快（本機約 20～30 ms）。Vercel 上的實際數字尚未量測，CPU 較慢的話會更久。
- **記憶體**：本機實測，行程閒置約 124 MB；資料庫啟動後常駐約 570 MB，**啟動那一瞬間的尖峰約 870 MB**（含 Next.js 本身）。Vercel 的函式記憶體預設通常夠用（Fluid compute 預設 2 GB，請以專案設定為準）；如果專案被設成 1 GB，尖峰會貼近上限，到 Vercel → Settings → Functions 把記憶體調高即可。PGlite 的 `shared_buffers` 等參數我試過調小，尖峰只少 10～15% 而且結果不穩，所以維持預設值。
- **檔案大小**：每個函式追蹤到的檔案約 22 MB（遠低於 250 MB 的上限）。
- **登入用「可驗證的簽章 token」**（`d1.…`，HMAC，金鑰是公開常數，因為示範沒有祕密），所以在實例 A 登入後，打到實例 B 也認得。副作用：**登出只在「按登出的那個實例」立刻失效**。
- **啟動失敗**（例如部署時缺檔）：頁面顯示一般的錯誤畫面，函式 log 會有 `[demo] 示範資料庫啟動失敗`，下一個請求會重試。連續失敗不會讓實例卡死（有測試）。
- 密碼雜湊、登入失敗鎖定、修改紀錄、垃圾桶、備份匯出入……全都是真的程式在跑，不是假畫面。

## 動到的檔案

後端相關的只有這幾處，其餘都在 `src/lib/demo/` 與 `src/components/demo/`：

| 檔案 | 改了什麼 |
| --- | --- |
| `src/lib/server/db.ts` | 沒有 `DATABASE_URL` 且示範模式時，改用 `demoSql()`（有資料庫時走原本的路，不變） |
| `src/lib/server/session.ts` | 示範模式才用可驗證的 token、才會「還原」別的實例簽發的登入（其他情況與原本完全相同） |
| `next.config.ts` | `serverExternalPackages` 加入 PGlite；`outputFileTracingIncludes` 讓 `db/schema.sql` 與 PGlite 的 WASM／資料檔隨函式一起部署 |
| `package.json` | 新增依賴 `@electric-sql/pglite`（鎖死 0.6.3） |
| `src/app/layout.tsx`、`src/app/login/page.tsx`、`src/components/auth/LoginForm.tsx`、`src/app/globals.css` | 左下角標籤與登入提示（純畫面） |

## 合併到 main 之前

示範模式是**獨立的一個 commit**，不需要的話整個拿掉就好。兩種做法：

- **關掉但保留程式碼**：把 `src/lib/demo/mode.ts` 的 `DEMO_ON_VERCEL_PREVIEW` 改成 `false`。預覽不會再自動示範（仍可用 `DEMO_DATA=1` 手動開）。
- **完全移除**：`git revert` 那個 commit；或手動刪掉 `src/lib/demo/`、`src/components/demo/`、`tests/e2e/demo.mjs`、`tests/unit/demo-mode.test.ts`，還原上表那幾個檔案的示範相關改動，再 `npm uninstall @electric-sql/pglite`。

不論哪種，只要 `DATABASE_URL` 有設，示範模式本來就不會啟動，所以 main 的行為不會因為它而改變。

## 本機試用與測試

```bash
npm run build
DEMO_DATA=1 npm start          # 然後開 http://localhost:3000，不需要資料庫

npm test                        # 單元測試（含 isDemoMode 真值表）
BASE=http://localhost:3100 node tests/e2e/demo.mjs   # 對示範模式的伺服器跑 16 個步驟的瀏覽器測試
```

`demo.mjs` 要對「沒有 `DATABASE_URL`、且 `VERCEL_ENV=preview`（或 `DEMO_DATA=1`）」的 `next start` 跑。

## 已知問題：修改紀錄頁的排序（既有，與示範模式無關）

`src/lib/server/repo.ts` 的 `listAudit` 是

```sql
select id::text, at, … from app.audit_log … order by id desc limit 50
```

PostgreSQL 解讀 `ORDER BY id` 時，**輸出欄位優先於資料表欄位**；而 `id::text` 的輸出欄位名稱也叫 `id`，於是它是依「文字」排序：`'9'` 排在 `'10'` 前面。紀錄一超過 9 筆，「最新在最上面」就不成立；到了上百、上千筆，第一頁看到的是文字順序最大的 50 筆，而不是最新的 50 筆。我在 PGlite 上用 120 筆紀錄重現過：第一頁是 `99, 98, 97, …`，最新的 `100～120` 根本沒出現在第一頁。

- 這是**既有的問題**，正式站一樣會遇到；本分支**沒有動 `listAudit`**。
- 示範資料的修改紀錄 id 刻意從 1000 起算（`seed.ts`）：四位數的 id，文字順序就等於數字順序，預覽的頁面才會是正確的新到舊。**這只是讓示範顯示正確，不代表問題不存在。**
- 修法只要一行：把 `order by id desc` 改成 `order by app.audit_log.id desc`（明確指到資料表欄位）。
