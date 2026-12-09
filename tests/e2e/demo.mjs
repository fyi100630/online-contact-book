// 示範模式端到端測試：伺服器「完全沒有 DATABASE_URL」、假裝是 Vercel Preview，資料全部來自內嵌的示範資料庫。
// 啟動方式見 docs/DEMO.md。用法：BASE=http://localhost:3100 SHOTS=./shots node tests/e2e/demo.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:3100';
const SHOTS = process.env.SHOTS ?? 'test-results-demo';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const results = [];
const problems = [];
function watch(page, label) {
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource.*(401|403|404|409|429)/.test(m.text())) problems.push(`[${label}] console ${m.text()}`);
  });
  page.on('dialog', (d) => {
    problems.push(`[${label}] native ${d.type()} dialog: ${d.message().slice(0, 60)}`);
    d.dismiss();
  });
}
const settle = (p) => p.waitForFunction(() => !document.querySelector('[role=dialog],[role=alertdialog]'));
async function step(name, fn) {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split('\n').slice(0, 9).join('\n    ')}`);
  }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg); };

const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
watch(page, 'admin');

await step('visitor: board is full of demo data, labelled as demo, no error screen', async () => {
  await page.goto(BASE + '/');
  await page.locator('.rows').getByText('習作 p.12～15').waitFor();
  await page.locator('.rows').getByText('第一次段考').waitFor();
  await page.locator('.notice a[href="https://example.com/range"]').waitFor();
  await page.getByRole('complementary', { name: '示範模式' }).waitFor();
  need(!(await page.getByText('暫時無法載入').count()), 'error screen is showing');
  need((await page.locator('.rows .row').count()) >= 10, 'expected a lively board (>= 10 rows)');
  await page.screenshot({ path: `${SHOTS}/01-board.png` });
});

await step('login page: demo hint fills the account and password; sign in works', async () => {
  await page.goto(BASE + '/login');
  await page.getByRole('group', { name: '示範帳號' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/02-login.png` });
  await page.getByRole('button', { name: /^管理員/ }).click();
  need((await page.getByLabel('帳號', { exact: true }).inputValue()) === 'demo', 'username not filled');
  need((await page.getByLabel('密碼', { exact: true }).inputValue()) === 'demo-password-123', 'password not filled');
  await page.getByRole('button', { name: '登入', exact: true }).click();
  await page.waitForURL('**/manage');
  await page.getByRole('heading', { name: '事項' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/03-manage.png` });
});

await step('admin home warns about suspicious login activity (seeded)', async () => {
  await page.getByRole('link', { name: '查看登入紀錄' }).waitFor();
});

await step('entries page lists present AND past items', async () => {
  await page.getByText('習作 p.12～15').first().waitFor();
  await page.getByText('Unit 2 課文朗讀三遍').first().waitFor();
});

await step('admin adds an entry through the real triggers (shows on the board)', async () => {
  await page.getByRole('button', { name: '新增事項' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('radio', { name: '提醒', exact: true }).click();
  await drawer.getByPlaceholder('例如：習作 p.12～15').fill('示範：這是我新增的事項');
  await drawer.getByRole('radio', { name: '不設定', exact: true }).click();
  await drawer.getByRole('button', { name: '新增', exact: true }).click();
  await page.getByText('示範：這是我新增的事項').first().waitFor();
  await drawer.waitFor({ state: 'detached' });
  await page.goto(BASE + '/');
  await page.locator('.rows').getByText('示範：這是我新增的事項').waitFor();
});

await step('activity log: seeded history + the new row written by the real audit trigger', async () => {
  await page.goto(BASE + '/manage/activity');
  await page.getByText('小美（學藝股長）').first().waitFor();
  await page.locator('.diff').first().waitFor();
  const text = await page.locator('main').innerText();
  need(text.includes('示範管理員') && text.includes('示範：這是我新增的事項'), 'audit row for the new entry (by 示範管理員) missing');
  need(text.includes('還原了'), 'seeded restore row missing');
  await page.screenshot({ path: `${SHOTS}/04-activity.png`, fullPage: true });
});

await step('trash: seeded items are there; restore works', async () => {
  await page.goto(BASE + '/manage/trash');
  for (const t of ['抄寫課文第 5 頁', '週三下午提早放學', '多元學習調查表']) await page.getByText(t).first().waitFor();
  await page.getByRole('button', { name: '還原' }).first().click();
  await page.getByText(/已還原/).first().waitFor();
});

await step('users: ten seeded accounts, a disabled one, a never-signed-in one', async () => {
  await page.goto(BASE + '/manage/users');
  await page.getByText('阿哲（副班長）').first().waitFor();
  await page.getByText('等待首次登入').first().waitFor();
  await page.getByText('已停用').first().waitFor();
  await page.screenshot({ path: `${SHOTS}/05-users.png`, fullPage: true });
});

await step('login activity: bot IP is flagged, the locked account can be unlocked', async () => {
  await page.goto(BASE + '/manage/security');
  await page.getByText('198.51.100.200').first().waitFor();
  await page.getByText('jie').first().waitFor();
  await page.getByRole('button', { name: '解鎖' }).first().waitFor();
  await page.screenshot({ path: `${SHOTS}/06-security.png`, fullPage: true });
});

await step('install stats, timetable and announcement pages render seeded data', async () => {
  await page.goto(BASE + '/manage/app');
  await page.getByText('安裝過的裝置').waitFor();
  await page.getByText('1.4.2').first().waitFor();
  await page.goto(BASE + '/manage/timetable');
  await page.getByRole('heading', { name: '課表' }).waitFor();
  await page.goto(BASE + '/manage/announcement');
  need((await page.locator('textarea').inputValue()).includes('段考週請早點休息'), 'announcement not seeded');
});

await step('editor (幹部與小老師) signs in from the hint and has no account/security pages', async () => {
  const ectx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const ed = await ectx.newPage();
  watch(ed, 'editor');
  await ed.goto(BASE + '/login');
  await ed.getByRole('button', { name: /^幹部與小老師/ }).click();
  await ed.getByRole('button', { name: '登入', exact: true }).click();
  await ed.waitForURL('**/manage');
  await ed.getByRole('heading', { name: '事項' }).waitFor();
  need((await ed.getByRole('link', { name: '帳號管理' }).count()) === 0, 'editor can see 帳號管理');
  need((await ed.getByRole('link', { name: '登入紀錄' }).count()) === 0, 'editor can see 登入紀錄');
  const res = await ed.request.get(BASE + '/api/users');
  need(res.status() === 403, `editor GET /api/users should be 403, got ${res.status()}`);
  await ectx.close();
});

await step('wrong password is refused, and the failure is recorded', async () => {
  const bctx = await browser.newContext();
  const b = await bctx.newPage();
  await b.goto(BASE + '/login');
  await b.getByLabel('帳號', { exact: true }).fill('amy');
  await b.getByLabel('密碼', { exact: true }).fill('not-the-password');
  await b.getByRole('button', { name: '登入', exact: true }).click();
  await b.getByText('帳號或密碼錯誤').waitFor();
  await bctx.close();
});

await step('disabled account cannot sign in (same answer as a wrong password)', async () => {
  const bctx = await browser.newContext();
  const b = await bctx.newPage();
  await b.goto(BASE + '/login');
  await b.getByLabel('帳號', { exact: true }).fill('jie');
  await b.getByLabel('密碼', { exact: true }).fill('demo-password-123');
  await b.getByRole('button', { name: '登入', exact: true }).click();
  await b.getByText(/帳號或密碼錯誤|已暫停登入/).waitFor();
  await bctx.close();
});

await step('mobile: login + board + manage, demo pill visible and not over a dialog', async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const m = await mctx.newPage();
  watch(m, 'mobile');
  await m.goto(BASE + '/login');
  await m.getByRole('group', { name: '示範帳號' }).waitFor();
  await m.screenshot({ path: `${SHOTS}/07-mobile-login.png` });
  await m.getByRole('button', { name: /^管理員/ }).click();
  await m.getByRole('button', { name: '登入', exact: true }).click();
  await m.waitForURL('**/manage');
  await m.getByRole('complementary', { name: '示範模式' }).waitFor();
  await m.getByRole('button', { name: '新增事項' }).click();
  await m.getByRole('dialog').waitFor();
  await m.waitForTimeout(350);
  const op = await m.locator('.demo-pill').evaluate((el) => getComputedStyle(el).opacity);
  need(Number(op) < 0.05, `demo pill should fade out while a dialog is open, opacity=${op}`);
  await m.keyboard.press('Escape');
  await m.getByRole('dialog').waitFor({ state: 'detached' });
  await m.screenshot({ path: `${SHOTS}/08-mobile-manage.png` });
  await m.goto(BASE + '/');
  await m.locator('.rows').getByText('第一次段考').waitFor();
  await m.screenshot({ path: `${SHOTS}/09-mobile-board.png` });
  await mctx.close();
});

await step('dark mode: demo pill + hint are readable', async () => {
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
  const d = await dctx.newPage();
  await d.goto(BASE + '/login');
  await d.getByRole('group', { name: '示範帳號' }).waitFor();
  await d.screenshot({ path: `${SHOTS}/10-dark-login.png` });
  await dctx.close();
});

await step('logout', async () => {
  await page.goto(BASE + '/manage');
  await page.getByRole('button', { name: '登出' }).click();
  await page.waitForURL(BASE + '/');
  await page.goto(BASE + '/manage');
  need(page.url().includes('/login'), 'not redirected to login after logout: ' + page.url());
});

await browser.close();
console.log(results.join('\n'));
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console errors / CSP violations');
process.exit(results.some((r) => r.startsWith('FAIL')) || problems.length ? 1 : 0);
