# Liquid Glass UI — 第三方元件聲明

這個資料夾裡的 37 個檔案是 **Liquid Glass UI**（<https://liquidglass.onemorethink.dev>），
從它的 shadcn registry 項目 `liquid-glass` 複製而來（作者 bilalgursen，網站標示為 MIT 授權；
原始檔案內也標有「COPY VERBATIM. MIT.」）。

- `glass-wave-model.ts`、`glass-wave-renderer.ts` 的檔頭另外寫著：
  `MIT License. Copyright (c) 2026 Jakub Antalik.`（保留不動）。
- 元件的互動行為來自 npm 套件 `@ui-sdk/core`、`@ui-sdk/react`（Apache-2.0，vercel-labs/ui）。
  目前是 beta，專案中**固定在 `0.1.0-beta.13`**（元件是針對這個版本寫的）。
- 元件內部樣式是 Tailwind CSS v4 的 utility class，所以專案有加 `tailwindcss` 與 `@tailwindcss/postcss`
  （設定見 `postcss.config.mjs` 與 `src/app/globals.css` 最上面）。

## 和官方原檔唯一的差別：每個檔案最前面多兩行

```ts
// @ts-nocheck
// (本專案加的兩行註解，其餘內容與官方原檔逐字相同，詳見 NOTICE.md：…)
```

37 個檔案**全部一樣**，除此之外內容與官方逐字相同。原因：本專案的 `tsconfig` 開了
`noUncheckedIndexedAccess`（陣列取值要處理 `undefined`），官方沒開，原檔在我們的設定下會有型別錯誤。
與其改官方的程式碼，不如讓這個資料夾跳過型別檢查；**專案自己的程式碼仍然是嚴格型別檢查**。
（官方元件的行為由 `@ui-sdk/*` 與引擎的 shader 常數決定，型別檢查在這裡幫不上忙。）

## 不要改這個資料夾

官方的唯一規則是：**檔案要原封不動**，外觀取決於引擎裡的 shader 常數與彈簧參數。
要調整外觀，請透過元件的 props 與 `className`，或改 `src/components/ui.tsx` 的包裝層，
不要編輯這裡的檔案。

## 升級

用新版整個資料夾覆蓋，再把那兩行檔頭補回去（在專案根目錄執行）：

```bash
for f in $(find src/components/liquid-glass -type f \( -name '*.ts' -o -name '*.tsx' \)); do
  head -1 "$f" | grep -q '@ts-nocheck' && continue
  printf '%s\n%s\n' '// @ts-nocheck' '// (本專案加的兩行註解，其餘內容與官方原檔逐字相同，詳見 NOTICE.md：專案 tsconfig 開了 noUncheckedIndexedAccess，上游沒開。)' | cat - "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
```

`@ui-sdk/*` 的版本要和新版元件對得上；升級後請跑 `npm run build` 與 `node tests/e2e/ui.mjs`。
