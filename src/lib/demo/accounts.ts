// 示範帳號與密碼。這些都是「公開的假資料」，不是秘密：登入頁在示範模式下會直接把它們顯示出來。
// 純資料、不 import 任何伺服器模組。

export const DEMO_PASSWORD = 'demo-password-123';

/** DEMO_PASSWORD 的 scrypt 雜湊（參數與 src/lib/server/password.ts 完全相同），所有示範帳號共用 */
export const DEMO_PASSWORD_HASH = 'scrypt$131072$8$1$YmWGDf8Q038AcP9vv719FQ==$dZ+/kjZBgXjGZZIsVI3Ajqe1Phw3KQHioClBdreJF3M=';

/** 登入頁「點一下帶入」的兩個帳號 */
export const DEMO_LOGINS = [
  { username: 'demo', label: '管理員', note: '全部後台功能' },
  { username: 'teacher', label: '幹部與小老師', note: '事項、公告、課表' },
] as const;

export type DemoLogin = (typeof DEMO_LOGINS)[number];
