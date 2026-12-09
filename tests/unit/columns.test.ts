import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sheetWeight, splitIndex } from '../../src/lib/shared/columns.ts';

test('splitIndex: fewer than two blocks stay in one column', () => {
  assert.equal(splitIndex([]), 0);
  assert.equal(splitIndex([7]), 1);
});

test('splitIndex: two blocks are always one per column', () => {
  assert.equal(splitIndex([1, 99]), 1);
  assert.equal(splitIndex([99, 1]), 1);
});

test('splitIndex: picks the cut that makes the two columns closest in height', () => {
  assert.equal(splitIndex([10, 10, 10, 10]), 2);
  assert.equal(splitIndex([30, 10, 10, 10]), 1); // 30 | 30
  assert.equal(splitIndex([10, 10, 10, 30]), 3); // 30 | 30
  assert.equal(splitIndex([5, 5, 40]), 2);
  assert.equal(splitIndex([40, 5, 5]), 1);
});

test('splitIndex: never leaves a column empty when there are two or more blocks', () => {
  for (let n = 2; n <= 6; n++) {
    for (let trial = 0; trial < 50; trial++) {
      const weights = Array.from({ length: n }, () => Math.floor(Math.random() * 100));
      const k = splitIndex(weights);
      assert.ok(k >= 1 && k <= n - 1, `n=${n} weights=${weights} -> ${k}`);
    }
  }
});

test('splitIndex: when several cuts are equally good, the earliest one wins', () => {
  assert.equal(splitIndex([10, 10, 0, 0, 0]), 1); // 10 | 10,0,0,0 already balances
  assert.equal(splitIndex([0, 0, 0]), 1);
});

test('splitIndex: negative or NaN weights count as zero instead of poisoning the result', () => {
  assert.equal(splitIndex([-5, 10, 10]), 2); // behaves like [0, 10, 10]
  assert.equal(splitIndex([Number.NaN, 10, 10]), 2);
  assert.equal(splitIndex([10, Number.POSITIVE_INFINITY, 10]) >= 1, true);
});

test('sheetWeight: more rows, longer titles and more detail lines make a taller sheet', () => {
  const one = sheetWeight([{ title: '小考', details: '' }]);
  const two = sheetWeight([{ title: '小考', details: '' }, { title: '作業', details: '' }]);
  assert.ok(two > one);
  const long = sheetWeight([{ title: '一二三四五六七八九十一二三四五六七八九十', details: '' }]);
  assert.ok(long > one);
  const noted = sheetWeight([{ title: '小考', details: '第一行\n第二行\n第三行' }]);
  assert.ok(noted > one);
  assert.ok(sheetWeight([]) > 0, 'an empty sheet still has its heading');
});
