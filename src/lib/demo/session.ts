import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/server/db';
import { isDemoMode } from './mode';

// 為什麼示範模式的登入 token 不是純隨機值：
// 示範資料庫活在「單一伺服器實例的記憶體裡」。Vercel 可能把不同請求交給不同實例（或實例閒置後被回收重開），
// 純隨機 token 只存在登入的那一台，換一台就變成「被登出」。
// 所以示範模式發的是「自己證明自己」的 token：d1.<帳號 id>.<到期時間>.<亂數>.<簽章>，
// 任何一台實例看到都能驗證，並在自己的記憶體資料庫裡補建對應的 session 列（重啟後也一樣）。
//
// 簽章金鑰是公開常數：示範模式本來就沒有秘密（帳號密碼就寫在登入頁上），簽章只是讓亂填的 token 在碰資料庫之前就被擋掉。
// 這整份只在 isDemoMode() 為 true 時有作用；其他情況 demoSessionToken 回傳 null、demoRestoreSession 什麼都不做。

const KEY = 'online-contact-book/demo-session/v1';
const PREFIX = 'd1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sign = (body: string): string => createHmac('sha256', KEY).update(body).digest().subarray(0, 16).toString('base64url');

/** 示範模式：發一個可驗證的 token（≤ 100 字元，session.ts 的長度檢查放得下）。其他情況回傳 null，呼叫端照舊用隨機值。 */
export function demoSessionToken(userId: string, expiresAt: Date): string | null {
  if (!isDemoMode()) return null;
  const body = `${PREFIX}.${userId}.${Math.floor(expiresAt.getTime() / 1000).toString(36)}.${randomBytes(6).toString('base64url')}`;
  return `${body}.${sign(body)}`;
}

// 這個實例已經補建過的 token（只擋重複的資料庫寫入；登出後同一個 token 在這台實例上不會復活）
const restored = new Set<string>();

/** 示範模式：token 簽章正確、沒過期、帳號存在，就在這台實例的資料庫補建對應的 session 列。其他情況什麼都不做。 */
export async function demoRestoreSession(token: string, tokenHash: Buffer): Promise<void> {
  if (!isDemoMode() || !token.startsWith(`${PREFIX}.`)) return;
  const id = tokenHash.toString('hex');
  if (restored.has(id)) return;
  const parts = token.split('.');
  if (parts.length !== 5) return;
  const [, userId, exp36, nonce, tag] = parts as [string, string, string, string, string];
  if (!UUID_RE.test(userId)) return;
  const given = Buffer.from(tag, 'base64url');
  const expected = Buffer.from(sign(`${PREFIX}.${userId}.${exp36}.${nonce}`), 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return;
  const expiresAt = parseInt(exp36, 36) * 1000;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return;
  await db()`
    insert into app.sessions (token_hash, user_id, expires_at, user_agent)
    select ${tokenHash}, id, ${new Date(expiresAt)}, 'demo-restore' from app.users where id = ${userId}
    on conflict (token_hash) do nothing`;
  restored.add(id);
}
