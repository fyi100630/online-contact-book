import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDemoMode } from '../../src/lib/demo/mode.ts';

// 示範模式 = 用假資料取代資料庫。最重要的性質只有一個：「正式環境絕對不可能進來」。
// 這張真值表把每一種環境組合都釘死；有人改壞開關，這裡會先紅。

const PG = 'postgresql://user:pass@db.example.com:5432/postgres';

test('正式環境（Vercel Production）一律不示範，連手動開關都不能蓋過', () => {
  assert.equal(isDemoMode({ VERCEL_ENV: 'production' }), false);
  assert.equal(isDemoMode({ VERCEL_ENV: 'production', DEMO_DATA: '1' }), false);
  assert.equal(isDemoMode({ VERCEL_ENV: 'production', DATABASE_URL: PG }), false);
  assert.equal(isDemoMode({ VERCEL_ENV: 'production', DATABASE_URL: PG, DEMO_DATA: '1' }), false);
});

test('有設定 DATABASE_URL 就一律用真的資料庫（任何環境、任何旗標）', () => {
  for (const env of ['preview', 'development', 'production', undefined]) {
    assert.equal(isDemoMode({ VERCEL_ENV: env, DATABASE_URL: PG }), false, String(env));
    assert.equal(isDemoMode({ VERCEL_ENV: env, DATABASE_URL: PG, DEMO_DATA: '1' }), false, `${env} + DEMO_DATA=1`);
  }
});

test('Vercel Preview 而且沒有資料庫 → 示範；DEMO_DATA=0 可以手動關掉', () => {
  assert.equal(isDemoMode({ VERCEL_ENV: 'preview' }), true);
  assert.equal(isDemoMode({ VERCEL_ENV: 'preview', DATABASE_URL: '' }), true); // 空字串＝沒設定（與 db.ts 的 !url 一致）
  assert.equal(isDemoMode({ VERCEL_ENV: 'preview', DEMO_DATA: '0' }), false);
});

test('非 Vercel（本機、自架）預設永遠不示範，要明確設 DEMO_DATA=1 才會', () => {
  assert.equal(isDemoMode({}), false);
  assert.equal(isDemoMode({ NODE_ENV: 'production' }), false);
  assert.equal(isDemoMode({ VERCEL_ENV: 'development' }), false);
  assert.equal(isDemoMode({ DEMO_DATA: '1' }), true);
  assert.equal(isDemoMode({ VERCEL_ENV: 'development', DEMO_DATA: '1' }), true);
  assert.equal(isDemoMode({ DEMO_DATA: 'true' }), false); // 只認 '1'，不猜
  assert.equal(isDemoMode({ DEMO_DATA: '0' }), false);
});
