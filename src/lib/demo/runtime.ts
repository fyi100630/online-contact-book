import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import type { PGlite } from '@electric-sql/pglite';
import { seedDemo } from './seed';
import { PgliteSocket } from './socket';

type Sql = ReturnType<typeof postgres>;

// 一個行程（一台 serverless 實例）只開一個內嵌資料庫；放在 globalThis 才不會被 HMR / 重複載入弄出第二個
const g = globalThis as unknown as { __cbDemoPg?: Promise<PGlite> };

/**
 * 啟動內嵌資料庫：載入 PGlite → 執行 db/schema.sql（就是正式環境用的那份，包含所有 trigger）→ 灌入示範資料。
 * 約 2～4 秒（冷啟動的第一個請求會等它），之後每個請求都只是一般查詢。
 */
async function boot(): Promise<PGlite> {
  const started = Date.now();
  // 先讀 schema：最可能的失敗是「這個檔案沒被打包進部署」，要立刻失敗，不必先花一秒多啟動 WASM 引擎
  const schema = readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  // 動態載入：只有真的進入示範模式才會載入 WASM，正式環境完全不碰
  const { PGlite: Engine } = await import('@electric-sql/pglite');
  const pg = new Engine();
  try {
    await pg.waitReady;
    await pg.exec(schema);
    await seedDemo(pg);
    // 之後的一切（包含預覽的每個操作）都用跟正式環境一樣的最小權限角色執行：
    // 網站程式要是動到它不該動的東西（例如刪除事項、改修改紀錄），在示範環境一樣會失敗
    await pg.exec('set role contactbook_app');
  } catch (err) {
    await pg.close().catch(() => {}); // 半成品收掉：每顆引擎都佔上百 MB，重試時不要一顆顆堆積
    throw err;
  }
  console.log(`[demo] 內嵌示範資料庫已就緒（${Date.now() - started} ms）`);
  return pg;
}

let bootFailures = 0;

function demoPg(): Promise<PGlite> {
  return (g.__cbDemoPg ??= boot().catch((err: unknown) => {
    g.__cbDemoPg = undefined; // 失敗不要快取，下一個請求重試
    // 完整堆疊只印第一次；一個頁面會連發好幾個查詢、每個都會重試，全印出來 log 會被洗掉
    console.error(`[demo] 示範資料庫啟動失敗（第 ${++bootFailures} 次）`, bootFailures === 1 ? err : String(err instanceof Error ? err.message : err));
    throw err;
  }));
}

/**
 * 取代 db() 裡 postgres(DATABASE_URL, …) 的那個連線池。選項與 db.ts 對齊，差別只有：
 *  - max: 1：PGlite 只有一條後端工作階段；多條連線會把彼此的交易攪在一起
 *  - ssl: false、socket: 不連網路
 *  - 不設 idle_timeout：記憶體內的資料庫沒有「閒置要省連線」這回事
 */
export function demoSql(): Sql {
  // postgres.js 支援以自訂 socket 連線（connection.js 的 options.socket），但型別宣告沒有列出，所以在這裡補上
  const options: postgres.Options<{ date: postgres.PostgresType }> & { socket: () => PgliteSocket } = {
    // 這裡不能 await 引擎、也不能 throw：啟動失敗要由 socket 在第一次寫入時以連線錯誤回報（見 socket.ts）
    socket: () => new PgliteSocket(demoPg()),
    host: 'pglite',
    ssl: false,
    prepare: false,
    max: 1,
    // 冷啟動的啟動時間（約 2～4 秒）也算在這個期限內；超過就回報連線逾時，下一個請求會接著等同一顆引擎
    connect_timeout: 30,
    // date 欄位保持 'YYYY-MM-DD' 字串（與 db.ts 相同）
    types: {
      date: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
    onnotice: () => {},
  };
  return postgres(options);
}
