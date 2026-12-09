// 把一串高度不一的區塊切成「前一欄、後一欄」兩段（順序不變：先左欄由上到下，再右欄），
// 用估算的高度挑出切點，讓兩欄盡量一樣高。
//
// 為什麼不用 CSS columns：每張玻璃面板裡都有一張絕對定位的 <canvas>（玻璃層），Chrome 的多欄排版
// 遇到它會算錯平衡，把所有面板擠進第一欄、第二欄留空。這裡改成「資料先分好、版面只負責排」，
// 估錯只會讓兩欄不夠平均，不會讓版面壞掉。這個檔案前後端共用，不能 import 任何伺服器端模組。

/**
 * 回傳切點 k：前 k 個放左欄、其餘放右欄。
 * - 少於兩個區塊就不用分欄，回傳 weights.length（全部放同一欄）。
 * - 其他情況 1 ≤ k ≤ length - 1，兩欄高度差最小；一樣好時偏向讓左欄少放一個（右欄比較有空間長高）。
 */
export function splitIndex(weights: readonly number[]): number {
  const n = weights.length;
  if (n < 2) return n;
  const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0)); // 負數、NaN 當成 0，不讓一個壞值拖垮分欄
  const total = clean.reduce((sum, w) => sum + w, 0);
  let best = 1;
  let bestGap = Infinity;
  let left = 0;
  for (let k = 1; k < n; k++) {
    left += clean[k - 1] ?? 0;
    const gap = Math.abs(total - 2 * left);
    if (gap < bestGap) {
      best = k;
      bestGap = gap;
    }
  }
  return best;
}

/** 一張面板大概多高，單位是「一行字」。只拿來分欄，所以粗估就好：標題列 + 每則事項的留白、標題與備註行數。 */
export function sheetWeight(rows: readonly { title: string; details: string }[]): number {
  const WIDTH = 14; // 一行大約放得下幾個中文字（兩欄各約 400px 寬、扣掉科目與期限兩側）
  let lines = 3;
  for (const r of rows) {
    lines += 1.2 + Math.max(1, Math.ceil(r.title.length / WIDTH));
    if (r.details) {
      for (const part of r.details.split('\n')) lines += Math.max(1, Math.ceil(part.length / WIDTH));
    }
  }
  return lines;
}
