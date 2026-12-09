// 示範模式的總開關。純函式、不 import 任何東西（前後端、單元測試都能直接引用）。
// 整個示範模式的說明、限制與「合併到 main 前怎麼拿掉」見 docs/DEMO.md。

/**
 * 這個分支的預設：Vercel 的「Preview」部署而且沒有設定 DATABASE_URL 時，自動改用內嵌的示範資料庫。
 * 合併到 main 之前：把它改成 false，或照 docs/DEMO.md 把整個 src/lib/demo 拿掉。
 */
const DEMO_ON_VERCEL_PREVIEW = true;

/**
 * 現在要不要使用示範資料。**任何一道門沒過就是 false**，所以正式環境不可能掉進來：
 *   1. 有設定 DATABASE_URL → 一律用真的資料庫（示範模式永遠蓋不掉它）
 *   2. Vercel 的 Production 部署 → 一律不示範（寧可顯示錯誤，也不能拿假資料冒充正式資料）
 *   3. DEMO_DATA=0 → 手動關閉
 *   4. DEMO_DATA=1 → 手動開啟（本機開發、自架；仍然過不了 1、2）
 *   5. 否則只有 Vercel 的 Preview 部署會開
 * 非 Vercel 的環境（自架、本機）沒設 DEMO_DATA 就永遠不會進示範模式。
 */
export function isDemoMode(env: Record<string, string | undefined> = process.env): boolean {
  if (env.DATABASE_URL) return false;
  if (env.VERCEL_ENV === 'production') return false;
  if (env.DEMO_DATA === '0') return false;
  if (env.DEMO_DATA === '1') return true;
  return DEMO_ON_VERCEL_PREVIEW && env.VERCEL_ENV === 'preview';
}
