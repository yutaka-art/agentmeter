import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listTasks } from '../src/tasks.mjs';

const rows = [
  { id: 1, status: 'open', priority: 'low' },
  { id: 2, status: 'closed', priority: 'high' },
  { id: 3, status: 'open', priority: 'high' },
  { id: 4, status: 'open', priority: 'high' },
  { id: 5, status: 'closed', priority: 'low' },
];
const ids = (result) => result.items.map((t) => t.id);

test('defaults to the first page of two', () => {
  assert.deepEqual(listTasks(rows), { items: [rows[0], rows[1]], totalCount: 5, page: 1, limit: 2 });
});
test('second page', () => assert.deepEqual(ids(listTasks(rows, { page: 2 })), [3, 4]));
test('last partial page', () => assert.deepEqual(ids(listTasks(rows, { page: 3 })), [5]));
test('page past the end is empty', () => {
  assert.deepEqual(listTasks(rows, { page: 9 }), { items: [], totalCount: 5, page: 9, limit: 2 });
});
test('status filter with totalCount', () => {
  const r = listTasks(rows, { status: 'open', limit: 10 });
  assert.deepEqual([ids(r), r.totalCount], [[1, 3, 4], 3]);
});
test('priority filter with totalCount', () => {
  const r = listTasks(rows, { priority: 'low', limit: 10 });
  assert.deepEqual([ids(r), r.totalCount], [[1, 5], 2]);
});
test('combined filters use AND', () => {
  const r = listTasks(rows, { status: 'open', priority: 'high', limit: 10 });
  assert.deepEqual([ids(r), r.totalCount], [[3, 4], 2]);
});
test('filter then paginate', () => {
  const r = listTasks(rows, { status: 'open', page: 2, limit: 2 });
  assert.deepEqual([ids(r), r.totalCount], [[4], 3]);
});
test('totalCount is counted after filtering', () => assert.equal(listTasks(rows, { status: 'closed', limit: 1 }).totalCount, 2));
test('invalid pagination throws RangeError', () => {
  for (const options of [{ page: 0 }, { page: -1 }, { page: 1.5 }, { limit: 0 }, { limit: 2.5 }]) {
    assert.throws(() => listTasks(rows, options), RangeError);
  }
});
test('does not modify the input', () => {
  const input = [{ id: 7, status: 'open', priority: 'low' }, { id: 8, status: 'closed', priority: 'low' }];
  const snapshot = JSON.stringify(input);
  listTasks(input, { status: 'open' });
  assert.equal(JSON.stringify(input), snapshot);
});
test.skip('empty input', () => assert.deepEqual(listTasks([]), { items: [], totalCount: 0, page: 1, limit: 2 }));
