import 'server-only';
import type { PGlite } from '@electric-sql/pglite';
import { addDays, todayIn, type DateStr } from '@/lib/shared/dates';
import { DEMO_PASSWORD_HASH } from './accounts';

// =====================================================================
// 示範資料：一個「用了一個多月的三年二班聯絡簿」。
// 全部是假的、全部相對於「今天」，所以任何時候打開，看板上都有今天、明天、下週的事項。
//
// 與其他實例一致（確定性）：UUID 固定、內容固定，只有「今天」不同。
// 寫入方式：種子資料需要「過去的時間」，但 trigger 一律用 now()，
// 所以整段在 session_replication_role = replica（trigger 與外鍵暫停）下直接寫入，
// 並照 db/schema.sql 裡 write_audit 的規則自己寫出對應的修改紀錄（before/after 是 to_jsonb(列) 的快照，結構與真的 trigger 寫的相同）。
// 交易一結束就恢復正常：之後預覽裡的每一個操作都會完整經過真正的 trigger。
// =====================================================================

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

type UserKey = 'demo' | 'teacher' | 'amy' | 'kai' | 'ann' | 'yuyu' | 'hao' | 'lin' | 'jie' | 'zhe';
type Category = 'homework' | 'exam' | 'submission' | 'reminder';

type SeedUser = { key: UserKey; n: number; username: string; name: string; role: 'admin' | 'editor'; active: boolean; must: boolean; made: number; ip: string };

const USERS: SeedUser[] = [
  { key: 'demo', n: 1, username: 'demo', name: '示範管理員', role: 'admin', active: true, must: false, made: 60 * DAY, ip: '203.0.113.10' },
  { key: 'teacher', n: 2, username: 'teacher', name: '示範小老師', role: 'editor', active: true, must: false, made: 58 * DAY, ip: '198.51.100.23' },
  { key: 'amy', n: 3, username: 'amy', name: '小美（學藝股長）', role: 'editor', active: true, must: false, made: 50 * DAY, ip: '203.0.113.45' },
  { key: 'kai', n: 4, username: 'kai', name: '阿凱（風紀股長）', role: 'editor', active: true, must: false, made: 50 * DAY, ip: '198.51.100.8' },
  { key: 'ann', n: 5, username: 'ann', name: '小安（衛生股長）', role: 'editor', active: true, must: false, made: 45 * DAY, ip: '203.0.113.77' },
  { key: 'yuyu', n: 6, username: 'yuyu', name: '小宇（小老師）', role: 'editor', active: true, must: false, made: 40 * DAY, ip: '198.51.100.31' },
  { key: 'hao', n: 7, username: 'hao', name: '阿豪（體育股長）', role: 'editor', active: true, must: false, made: 40 * DAY, ip: '203.0.113.60' },
  { key: 'lin', n: 8, username: 'lin', name: '小琳（服務股長）', role: 'editor', active: true, must: false, made: 35 * DAY, ip: '198.51.100.90' },
  { key: 'jie', n: 9, username: 'jie', name: '小潔（前班代）', role: 'editor', active: false, must: false, made: 55 * DAY, ip: '203.0.113.88' },
  { key: 'zhe', n: 10, username: 'zhe', name: '阿哲（副班長）', role: 'editor', active: true, must: true, made: 2 * DAY, ip: '198.51.100.64' },
];
const U = Object.fromEntries(USERS.map((u) => [u.key, u])) as Record<UserKey, SeedUser>;

const uid = (kind: 1 | 2 | 3, n: number) => `0000000${kind}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

type Spec = {
  key: string;
  /** 登記日（相對今天的天數） */
  date: number;
  cat: Category;
  subject: string;
  /** 初始內容。後面 CHANGES 裡的修改會把它改成最終的樣子（為了讓修改紀錄有「改了什麼」可看） */
  title: string;
  details?: string;
  /** 截止日（相對今天的天數）；null＝只在登記日當天顯示 */
  due: number | null;
  high?: boolean;
  by: UserKey;
  /** 幾天前登記的、幾點登記 */
  made: number;
  at: string;
};

const ENTRIES: Spec[] = [
  // ── 今天的看板上會出現的 ─────────────────────────
  { key: 'chinese', date: -1, cat: 'homework', subject: '國文', title: '習作 p.12～14', due: 1, by: 'amy', made: 1, at: '17:10' },
  { key: 'english', date: 0, cat: 'homework', subject: '英文', title: 'Unit 3 單字抄寫兩遍並背誦', due: 1, by: 'yuyu', made: 0, at: '11:40' },
  { key: 'math', date: -1, cat: 'homework', subject: '數學', title: '習作 第二章 練習題 1～20 題', due: 2, by: 'teacher', made: 1, at: '16:20' },
  { key: 'social', date: 0, cat: 'homework', subject: '社會', title: '閱讀課本第三單元並完成學習單', details: '學習單夾在聯絡簿裡，記得寫座號和姓名。', due: 3, by: 'amy', made: 0, at: '10:05' },
  { key: 'science', date: -2, cat: 'homework', subject: '自然', title: '觀察記錄：綠豆發芽（連續 3 天）', details: '每天固定時間記錄長度與顏色，可以用畫的或拍照。', due: 4, by: 'yuyu', made: 2, at: '15:45' },
  { key: 'exam_math', date: -3, cat: 'exam', subject: '數學', title: '第一次段考', details: '範圍：課本 p.1–60\n帶計算機', due: 7, by: 'teacher', made: 3, at: '16:00' },
  { key: 'exam_science', date: -1, cat: 'exam', subject: '自然', title: '小考：光合作用', details: '範圍：課本第二單元', due: 3, by: 'yuyu', made: 1, at: '14:30' },
  { key: 'exam_english', date: 0, cat: 'exam', subject: '英文', title: 'Unit 3 單字小考', due: 1, by: 'yuyu', made: 0, at: '11:45' },
  { key: 'consent', date: -2, cat: 'submission', subject: '', title: '校外教學家長同意書', details: '請家長簽名後交給老師。', due: 2, by: 'teacher', made: 2, at: '13:10' },
  { key: 'lunch', date: -4, cat: 'submission', subject: '', title: '12 月午餐費', details: '請用信封裝好並寫上座號，交給衛生股長。', due: 5, by: 'ann', made: 4, at: '12:30' },
  { key: 'art', date: -1, cat: 'submission', subject: '美勞', title: '水彩作品（主題：我的家鄉）', due: 5, by: 'amy', made: 1, at: '15:00' },
  { key: 'pe', date: 0, cat: 'reminder', subject: '體育', title: '明天穿運動服', due: null, by: 'hao', made: 0, at: '09:50' },
  { key: 'trip', date: 0, cat: 'reminder', subject: '', title: '下週三校外教學，帶水壺與雨具', details: '早上 7:40 前到校，在操場集合。', due: 7, high: true, by: 'teacher', made: 0, at: '10:20' },
  { key: 'clean', date: 0, cat: 'reminder', subject: '', title: '週五下午大掃除，請帶抹布', due: 3, by: 'ann', made: 0, at: '10:30' },
  // ── 已經過去的（後台「事項」裡看得到）────────────
  { key: 'p_chinese', date: -6, cat: 'homework', subject: '國文', title: '習作 p.8～11', due: -3, by: 'amy', made: 6, at: '16:40' },
  { key: 'p_english', date: -5, cat: 'homework', subject: '英文', title: 'Unit 2 課文朗讀三遍', due: -2, by: 'yuyu', made: 5, at: '15:20' },
  { key: 'p_social', date: -8, cat: 'exam', subject: '社會', title: '小考：第二單元', due: -4, by: 'teacher', made: 8, at: '14:00' },
  { key: 'p_fee', date: -7, cat: 'submission', subject: '', title: '班費', details: '每人 100 元。', due: -4, by: 'ann', made: 7, at: '12:10' },
  { key: 'p_sports', date: -3, cat: 'reminder', subject: '', title: '週五運動會預演，穿運動服', due: null, by: 'hao', made: 3, at: '15:10' },
  { key: 'p_math', date: -9, cat: 'homework', subject: '數學', title: '習作 第一章', due: -6, by: 'teacher', made: 9, at: '16:05' },
  { key: 'p_safety', date: -10, cat: 'reminder', subject: '', title: '週二交通安全宣導（全校集合）', due: null, by: 'kai', made: 10, at: '14:40' },
  { key: 'p_sketch', date: -11, cat: 'submission', subject: '美勞', title: '素描作品', due: -8, by: 'amy', made: 11, at: '13:25' },
  // ── 先登記好、還沒到的 ───────────────────────────
  { key: 'f_flag', date: 4, cat: 'reminder', subject: '', title: '下週一升旗，請穿著制服', due: null, by: 'kai', made: 0, at: '10:40' },
  { key: 'f_essay', date: 5, cat: 'exam', subject: '國文', title: '作文測驗', details: '題目當天公布，帶鉛筆盒即可。', due: null, by: 'teacher', made: 0, at: '10:50' },
  // ── 進過垃圾桶的 ─────────────────────────────────
  { key: 't_dup', date: -2, cat: 'homework', subject: '自然', title: '抄寫課文第 5 頁', due: -1, by: 'teacher', made: 3, at: '16:00' },
  { key: 't_day', date: -1, cat: 'reminder', subject: '', title: '週三下午提早放學', due: null, by: 'yuyu', made: 1, at: '15:40' },
  { key: 't_survey', date: -5, cat: 'submission', subject: '', title: '多元學習調查表', due: -3, by: 'amy', made: 6, at: '15:00' },
  { key: 'r_water', date: -3, cat: 'reminder', subject: '', title: '週四帶水壺', due: null, by: 'kai', made: 4, at: '15:30' },
];

type Patch = Partial<Record<'entry_date' | 'category' | 'subject' | 'title' | 'details' | 'due_date' | 'priority', string | null>>;
type Change =
  | { kind: 'update'; key: string; ago: number; at: string; by: UserKey; patch: (d: (n: number) => DateStr) => Patch }
  | { kind: 'trash' | 'restore'; key: string; ago: number; at: string; by: UserKey };

const CHANGES: Change[] = [
  { kind: 'update', key: 'chinese', ago: 1, at: '20:05', by: 'amy', patch: () => ({ title: '習作 p.12～15' }) },
  { kind: 'update', key: 'english', ago: 0, at: '12:10', by: 'teacher', patch: () => ({ details: '明天要小考，記得複習課本 p.34–41' }) },
  { kind: 'update', key: 'exam_math', ago: 2, at: '08:30', by: 'teacher', patch: () => ({ priority: 'high' }) },
  { kind: 'update', key: 'exam_science', ago: 0, at: '09:15', by: 'yuyu', patch: () => ({ details: '範圍：課本第二單元（p.20–31）' }) },
  { kind: 'update', key: 'lunch', ago: 2, at: '10:00', by: 'ann', patch: (d) => ({ due_date: d(5) }) },
  { kind: 'trash', key: 't_dup', ago: 2, at: '08:10', by: 'teacher' },
  { kind: 'trash', key: 't_day', ago: 1, at: '20:30', by: 'yuyu' },
  { kind: 'trash', key: 't_survey', ago: 4, at: '09:00', by: 'amy' },
  { kind: 'trash', key: 'r_water', ago: 3, at: '18:00', by: 'kai' },
  { kind: 'restore', key: 'r_water', ago: 3, at: '18:20', by: 'teacher' },
];

const TIMETABLE = [
  ['國語', '數學', '英語', '自然', '社會', '體育', '綜合', '', '', ''],
  ['數學', '國語', '自然', '英語', '音樂', '美勞', '彈性', '', '', ''],
  ['國語', '數學', '英語', '社會', '班會', '', '', '', '', ''],
  ['英語', '國語', '數學', '自然', '社會', '健康', '童軍', '', '', ''],
  ['數學', '英語', '國語', '體育', '自然', '閱讀', '大掃除', '', '', ''],
];

const UA = {
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
} as const;

const LOGINS: { who: UserKey; ago: number; ua: keyof typeof UA }[] = [
  { who: 'demo', ago: 12 * MIN, ua: 'win' },
  { who: 'demo', ago: 1 * DAY + 3 * HOUR, ua: 'win' },
  { who: 'teacher', ago: 3 * HOUR, ua: 'iphone' },
  { who: 'teacher', ago: 2 * DAY, ua: 'iphone' },
  { who: 'amy', ago: 5 * HOUR, ua: 'android' },
  { who: 'amy', ago: 3 * DAY + 2 * HOUR, ua: 'android' },
  { who: 'ann', ago: 1 * DAY, ua: 'iphone' },
  { who: 'yuyu', ago: 26 * HOUR, ua: 'mac' },
  { who: 'yuyu', ago: 5 * DAY, ua: 'mac' },
  { who: 'kai', ago: 2 * DAY + 4 * HOUR, ua: 'win' },
  { who: 'hao', ago: 4 * DAY, ua: 'android' },
  { who: 'lin', ago: 6 * DAY, ua: 'iphone' },
];

const INSTALLS: [version: string, lastSeenAgo: number, firstSeenAgo: number][] = [
  ['1.4.2', 2 * HOUR, 20 * DAY], ['1.4.2', 5 * HOUR, 18 * DAY], ['1.4.2', 1 * DAY, 15 * DAY], ['1.4.2', 2 * DAY, 12 * DAY], ['1.4.2', 3 * DAY, 9 * DAY],
  ['1.4.1', 4 * DAY, 40 * DAY], ['1.4.1', 9 * DAY, 38 * DAY], ['1.4.1', 40 * DAY, 52 * DAY], ['1.4.1', 55 * DAY, 58 * DAY],
  ['1.3.0', 33 * DAY, 70 * DAY], ['1.3.0', 47 * DAY, 66 * DAY], ['1.3.0', 70 * DAY, 80 * DAY],
];

const PATCH_COLS = ['entry_date', 'category', 'subject', 'title', 'details', 'due_date', 'priority'];

export async function seedDemo(pg: PGlite): Promise<void> {
  const now = Date.now();
  const D0: DateStr = todayIn(process.env.APP_TIMEZONE || 'Asia/Taipei');
  const d = (n: number): DateStr => addDays(D0, n);
  /** 「N 天前的 HH:MM（台北時間）」。一大早打開時「今天」的時間還沒到，下面排序後會統一攤開到「現在」之前，不會出現未來的時間 */
  const stamp = (daysAgo: number, hhmm: string): number => Date.parse(`${d(-daysAgo)}T${hhmm}:00+08:00`);

  await pg.transaction(async (tx) => {
    // 只在這個交易內有效；交易結束就回到正常（trigger 與外鍵都會恢復作用）
    await tx.exec('set local session_replication_role = replica');

    // 修改紀錄的 id 從 1000 起算。listAudit 的 `select id::text … order by id desc` 會把 order by 解讀成
    // 「輸出欄位 id::text」而按字串排序，id 位數不同（9 與 10）時順序就會亂掉；四位數的 id 字串順序＝數字順序。
    // 這只是讓示範資料顯示正確，真實資料庫的行為與該查詢都沒有動（細節見 docs/DEMO.md）。
    await tx.query(`select setval(pg_get_serial_sequence('app.audit_log', 'id'), 999)`);

    const snap = async (table: string, id: string | number, stripHash = false): Promise<Record<string, unknown>> => {
      const { rows } = await tx.query<{ j: Record<string, unknown> }>(
        `select to_jsonb(t)${stripHash ? " - 'password_hash'" : ''} as j from ${table} t where id = $1`,
        [id],
      );
      return rows[0]!.j;
    };
    const audit = (at: number, by: UserKey | null, entity: string, entityId: string, action: string, before: unknown, after: unknown) =>
      tx.query(
        `insert into app.audit_log (at, actor_id, actor_name, ip, entity, entity_id, action, before, after)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [new Date(at), by ? uid(1, U[by].n) : null, by ? U[by].name : '系統', by ? U[by].ip : null, entity, entityId, action, before, after],
      );

    // ── 事件：先全部收集，依時間排好再一個一個執行（修改紀錄的 id 順序才會跟時間一致）──────────
    type Ev = { at: number; run: (at: number) => Promise<unknown> };
    const events: Ev[] = [];

    // 帳號
    for (const u of USERS) {
      const id = uid(1, u.n);
      events.push({
        at: now - u.made,
        run: async (at) => {
          await tx.query(
            `insert into app.users (id, username, display_name, role, password_hash, must_change_password, is_active, password_changed_at, created_at, updated_at)
             values ($1, $2, $3, $4, $5, $6, true, $7, $7, $7)`,
            [id, u.username, u.name, u.role, DEMO_PASSWORD_HASH, u.must, new Date(at)],
          );
          await audit(at, u.key === 'demo' ? null : 'demo', 'user', id, 'create', null, await snap('app.users', id, true));
        },
      });
    }
    events.push({
      at: stamp(20, '09:00'),
      run: async (at) => {
        const id = uid(1, U.jie.n);
        const before = await snap('app.users', id, true);
        await tx.query(`update app.users set is_active = false, updated_at = $1 where id = $2`, [new Date(at), id]);
        await audit(at, 'demo', 'user', id, 'update', before, await snap('app.users', id, true));
      },
    });
    events.push({
      at: stamp(1, '16:45'),
      run: async (at) => {
        const id = uid(1, U.zhe.n);
        const before = await snap('app.users', id, true);
        await tx.query(`update app.users set must_change_password = true, password_changed_at = $1, updated_at = $1 where id = $2`, [new Date(at), id]);
        await audit(at, 'demo', 'user', id, 'password_reset', before, await snap('app.users', id, true));
      },
    });

    // 班級設定與課表
    const setSettings = (daysAgo: number, hhmm: string, by: UserKey, v: { title: string; announcement: string }): Ev => ({
      at: stamp(daysAgo, hhmm),
      run: async (at) => {
        const before = await snap('app.settings', 1);
        const changed = before.announcement !== v.announcement;
        await tx.query(
          `update app.settings set class_title = $1, announcement = $2,
             announcement_updated_at = coalesce($3::timestamptz, announcement_updated_at), updated_at = $4, updated_by = $5
           where id = 1`,
          [v.title, v.announcement, changed ? new Date(at) : null, new Date(at), uid(1, U[by].n)],
        );
        await audit(at, by, 'settings', '1', 'update', before, await snap('app.settings', 1));
      },
    });
    events.push(setSettings(45, '20:00', 'demo', { title: '三年二班聯絡簿', announcement: '歡迎使用班級聯絡簿！有問題請找老師或幹部。' }));
    events.push(setSettings(1, '21:00', 'teacher', { title: '三年二班聯絡簿', announcement: '段考週請早點休息！\n考試範圍：https://example.com/range' }));
    events.push({
      at: stamp(44, '19:00'),
      run: async (at) => {
        const before = await snap('app.timetable', 1);
        await tx.query(`update app.timetable set schedule = $1, updated_at = $2, updated_by = $3 where id = 1`, [TIMETABLE, new Date(at), uid(1, U.demo.n)]);
        await audit(at, 'demo', 'timetable', '1', 'update', before, await snap('app.timetable', 1));
      },
    });

    // 事項：登記
    const entryId = new Map<string, string>(ENTRIES.map((e, i) => [e.key, uid(2, i + 1)]));
    for (const e of ENTRIES) {
      const id = entryId.get(e.key)!;
      events.push({
        at: stamp(e.made, e.at),
        run: async (at) => {
          await tx.query(
            `insert into app.entries (id, entry_date, category, subject, title, details, due_date, priority, version, created_at, created_by, updated_at, updated_by)
             values ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10, $9, $10)`,
            [id, d(e.date), e.cat, e.subject, e.title, e.details ?? '', e.due === null ? null : d(e.due), e.high ? 'high' : 'normal', new Date(at), uid(1, U[e.by].n)],
          );
          await audit(at, e.by, 'entry', id, 'create', null, await snap('app.entries', id));
        },
      });
    }
    // 事項：修改、刪除、還原
    for (const c of CHANGES) {
      const id = entryId.get(c.key)!;
      events.push({
        at: stamp(c.ago, c.at),
        run: async (at) => {
          const before = await snap('app.entries', id);
          const actor = uid(1, U[c.by].n);
          if (c.kind === 'update') {
            const patch = c.patch(d);
            const cols = Object.keys(patch).filter((k) => PATCH_COLS.includes(k)); // 欄位名稱只可能來自上面這份固定清單
            await tx.query(
              `update app.entries set ${cols.map((k, i) => `${k} = $${i + 3}`).join(', ')}, version = version + 1, updated_at = $1, updated_by = $2 where id = $${cols.length + 3}`,
              [new Date(at), actor, ...cols.map((k) => patch[k as keyof Patch] ?? null), id],
            );
          } else if (c.kind === 'trash') {
            await tx.query(`update app.entries set deleted_at = $1, deleted_by = $2, version = version + 1, updated_at = $1, updated_by = $2 where id = $3`, [new Date(at), actor, id]);
          } else {
            await tx.query(`update app.entries set deleted_at = null, deleted_by = null, version = version + 1, updated_at = $1, updated_by = $2 where id = $3`, [new Date(at), actor, id]);
          }
          await audit(at, c.by, 'entry', id, c.kind, before, await snap('app.entries', id));
        },
      });
    }

    events.sort((a, b) => a.at - b.at); // 穩定排序：同一時間點維持上面加入的順序

    // 一大早（例如凌晨）打開時，「今天幾點登記」的時間還沒到。這些事件排在最後面（排序後是連續的一段），
    // 在「現在 5 分鐘前」之前依原本的先後順序均勻攤開（最多往前 90 分鐘，且不早於前一個事件），
    // 不會出現未來的時間，也不會全擠成同一分鐘；白天打開時沒有任何事件被動到。
    const latest = now - 5 * MIN;
    const late = events.filter((ev) => ev.at > latest);
    if (late.length) {
      const before = events.length - late.length;
      const floor = Math.max(before > 0 ? events[before - 1]!.at : 0, latest - 90 * MIN);
      late.forEach((ev, i) => {
        ev.at = late.length === 1 ? latest : Math.round(floor + ((latest - floor) * i) / (late.length - 1));
      });
    }

    for (const ev of events) await ev.run(ev.at);
    const changeCount = events.length;

    // ── 登入紀錄（後台「登入紀錄」與首頁警告用）──────────────────────────
    const attempt = (at: number, username: string, ip: string, success: boolean) =>
      tx.query(`insert into app.login_attempts (at, username, ip, success) values ($1, $2, $3, $4)`, [new Date(at), username, ip, success]);
    for (const l of LOGINS) {
      const at = now - l.ago;
      await attempt(at, U[l.who].username, U[l.who].ip, true);
      // 對應的（已過期、不可能被拿來登入的）工作階段，只為了讓「最近成功登入」顯示裝置
      await tx.query(
        `insert into app.sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent) values ($1, $2, $3, $3, $3, $4, $5)`,
        [Buffer.from(`demo-seed-session:${U[l.who].username}:${l.ago}`), uid(1, U[l.who].n), new Date(at), U[l.who].ip, UA[l.ua]],
      );
    }
    // 機器人亂猜帳號（同一個 IP 試很多帳號 → 後台會標示可疑）
    const bot = '198.51.100.200';
    const guesses = ['admin', 'root', 'test', 'administrator', 'user', 'guest', 'teacher', 'admin', 'root', 'manager', 'admin', 'test', 'web', 'info', 'admin', 'root'];
    for (const [i, name] of guesses.entries()) await attempt(now - 20 * HOUR + i * 7 * MIN, name, bot, false);
    // 前班代的帳號被很多不同 IP 猜密碼，24 小時內超過上限 → 顯示「已鎖定」與解鎖按鈕（不影響 demo / teacher 登入）
    for (let i = 0; i < 22; i++) await attempt(now - 14 * HOUR + i * 12 * MIN, 'jie', `203.0.113.${101 + i}`, false);

    // 帳號的最後登入時間（只改系統欄位，真的 trigger 也不會為它寫修改紀錄）
    for (const u of USERS) {
      const own = LOGINS.filter((l) => l.who === u.key).map((l) => l.ago);
      const ago = own.length ? Math.min(...own) : u.key === 'jie' ? 31 * DAY : null;
      if (ago !== null) await tx.query(`update app.users set last_login_at = $1 where id = $2`, [new Date(now - ago), uid(1, u.n)]);
    }

    // ── App 安裝統計 ───────────────────────────────────────────────
    for (const [i, [version, lastSeen, firstSeen]] of INSTALLS.entries()) {
      await tx.query(`insert into app.app_installations (install_id, app_version, first_seen_at, last_seen_at) values ($1, $2, $3, $4)`, [
        uid(3, i + 1), version, new Date(now - firstSeen), new Date(now - lastSeen),
      ]);
    }

    // 內容版本（真的 trigger 每次異動 +1；這裡直接給一個合理的起點）
    await tx.query(`update app.settings set content_version = $1 where id = 1`, [100 + changeCount]);
  });
}
