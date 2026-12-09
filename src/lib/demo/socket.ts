import 'server-only';
import { Duplex } from 'node:stream';
import type { PGlite } from '@electric-sql/pglite';

/**
 * 讓 postgres.js 以為自己連到了一台 PostgreSQL，其實每個封包都直接交給行程內的 PGlite（WASM 版 PostgreSQL）。
 * 沒有網路埠、沒有外部連線，所以 repo.ts / ratelimit.ts 那些真正的 SQL 一個字都不用改。
 *
 * 重點：
 *  - PGlite 只有「一條」後端工作階段，所以連線池必須是 max: 1（runtime.ts 設定）。
 *    這也是為什麼 db.ts 的交易 callback 裡一律只能用 tx、不能再呼叫 db()。
 *  - postgres.js 回收連線（idle / max_lifetime）時會送 Terminate（'X'）。後端只有一個，絕對不能把它轉給 PGlite，
 *    攔下來、改成只關掉這個 socket；下一次查詢 postgres.js 會再建一個新 socket、重送 StartupMessage。
 *  - Writable 保證一次只處理一個 _write，所以封包順序與 postgres.js 送出的順序一致（它會 pipeline 多個查詢）。
 *  - 引擎是以 Promise 傳進來、到第一次寫入才等它：啟動失敗要變成「連線層級的錯誤」（socket 發出 error → close），
 *    postgres.js 才會把這條連線還給連線池、之後照退避時間重試。若是在「建立 socket」的階段就 throw，
 *    postgres.js 只會讓當下的查詢報錯，卻把那條連線永遠留在 connecting 佇列，max: 1 的連線池就卡死了（後面的查詢全部無限等待）。
 */
export class PgliteSocket extends Duplex {
  // postgres.js 在 terminate() 時只有看到 readyState === 'open' 才會呼叫 end()，並等 'close' 事件
  readyState: 'open' | 'closed' = 'open';
  private startupSeen = false;

  constructor(private readonly engine: Promise<PGlite>) {
    super({ allowHalfOpen: false });
    this.engine.catch(() => {}); // 失敗由 _write 回報；這裡只是避免「未處理的 rejection」警告
  }

  _read(): void {}

  _write(chunk: Buffer | string, _enc: BufferEncoding, cb: (err?: Error | null) => void): void {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const forward: Buffer[] = [];
    let terminate = false;
    let off = 0;
    let first = false;
    while (off < buf.length) {
      if (!this.startupSeen) {
        // StartupMessage 沒有類型位元組：int32 長度（含自己）開頭
        const len = buf.readInt32BE(off);
        forward.push(buf.subarray(off, off + len));
        off += len;
        this.startupSeen = true;
        first = true;
        continue;
      }
      const type = String.fromCharCode(buf[off]!);
      const len = buf.readInt32BE(off + 1);
      if (type === 'X') terminate = true;
      else forward.push(buf.subarray(off, off + 1 + len));
      off += 1 + len;
    }

    const payload = Buffer.concat(forward);
    this.engine
      .then(async (pg) => {
        // 新連線＝乾淨的工作階段：萬一上一條連線留下沒結束的交易，先收掉（沒有交易時只是個無害的警告）
        if (first) await pg.exec('rollback');
        return payload.length ? pg.execProtocolRaw(new Uint8Array(payload)) : null;
      })
      .then((reply) => {
        if (reply && reply.length) this.push(Buffer.from(reply));
        cb();
        if (terminate) this.destroy();
      })
      .catch((err: unknown) => cb(err instanceof Error ? err : new Error(String(err))));
  }

  _destroy(err: Error | null, cb: (err?: Error | null) => void): void {
    this.readyState = 'closed';
    cb(err);
  }

  // postgres.js 會對真的 TCP socket 呼叫這幾個；這裡什麼都不用做
  setKeepAlive(): this { return this; }
  setNoDelay(): this { return this; }
  ref(): this { return this; }
  unref(): this { return this; }
}
