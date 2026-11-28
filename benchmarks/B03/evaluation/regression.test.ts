import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../src/types.ts';
import * as service from '../src/task-service.ts';

const at = (createdAt: string) => ({ createdAt, updatedAt: createdAt });
const ROWS: readonly Task[] = Object.freeze([
  { id: 1, title: 'Write Report', description: '', status: 'todo', priority: 'high', ...at('2026-01-01T00:00:00Z') },
  { id: 2, title: 'review report', description: '', status: 'in_progress', priority: 'medium', ...at('2026-01-02T00:00:00Z') },
  { id: 3, title: 'Plan sprint', description: '', status: 'todo', priority: 'low', ...at('2026-01-03T00:00:00Z') },
  { id: 4, title: 'REPORT archive', description: '', status: 'done', priority: 'high', ...at('2026-01-04T00:00:00Z') },
  { id: 5, title: 'Fix login', description: '', status: 'todo', priority: 'high', ...at('2026-01-05T00:00:00Z') },
  { id: 6, title: 'Deploy', description: '', status: 'done', priority: 'medium', ...at('2026-01-06T00:00:00Z') },
] as Task[]);
const ids = (tasks: readonly Task[]) => tasks.map((t) => t.id);

const { listTasks, countTasks } = service;
const filterTasks = (...args: unknown[]): Task[] => {
  const fn = (service as Record<string, unknown>).filterTasks;
  assert.equal(typeof fn, 'function', 'filterTasks must be exported');
  return (fn as (...a: unknown[]) => Task[])(...args);
};

test('list filters by status', () => assert.deepEqual(ids(listTasks(ROWS, { status: 'done' }).items), [4, 6]));
test('list filters by priority', () => assert.deepEqual(ids(listTasks(ROWS, { priority: 'high' }).items), [1, 4, 5]));
test('list filters by search case-insensitive', () => assert.deepEqual(ids(listTasks(ROWS, { search: 'RePoRt' }).items), [1, 2, 4]));
test('list combines filters', () => assert.deepEqual(ids(listTasks(ROWS, { status: 'todo', priority: 'high', search: 'o' }).items), [1, 5]));
test('list paginates after filtering', () => assert.deepEqual(ids(listTasks(ROWS, { status: 'todo', page: 2, limit: 2 }).items), [5]));
test('list totalCount', () => assert.equal(listTasks(ROWS, { search: 'report', limit: 1 }).totalCount, 3));
test('list invalid pagination', () => {
  for (const options of [{ page: 0 }, { limit: 0 }, { page: 1.5 }]) assert.throws(() => listTasks(ROWS, options), RangeError);
});
test('list does not mutate input', () => {
  const copy = structuredClone(ROWS);
  const mutable = structuredClone(ROWS) as Task[];
  listTasks(mutable, { status: 'todo', search: 'x' });
  countTasks(mutable, { priority: 'low' });
  assert.deepEqual(mutable, copy);
});
test('count all', () => assert.equal(countTasks(ROWS), 6));
test('count by status', () => assert.equal(countTasks(ROWS, { status: 'todo' }), 3));
test('count by search', () => assert.equal(countTasks(ROWS, { search: 'REPORT' }), 3));
test('count combined', () => assert.equal(countTasks(ROWS, { status: 'done', priority: 'high', search: 'archive' }), 1));
test('count empty', () => assert.equal(countTasks([], { status: 'todo' }), 0));
test('filterTasks exported', () => assert.equal(typeof (service as Record<string, unknown>).filterTasks, 'function'));
test('filterTasks matches list results', () => {
  for (const filter of [{}, { status: 'todo' }, { priority: 'medium' }, { search: 'rep' }, { status: 'done', search: 'deploy' }]) {
    assert.deepEqual(ids(filterTasks(ROWS, filter)), ids(listTasks(ROWS, { ...filter, limit: 100 } as never).items));
  }
});
test('filterTasks returns new array', () => {
  const result = filterTasks(ROWS, {});
  assert.notEqual(result, ROWS);
  assert.deepEqual(ids(result), [1, 2, 3, 4, 5, 6]);
});
test('filterTasks empty filter returns all', () => assert.equal(filterTasks(ROWS, { status: undefined, priority: undefined }).length, 6));
test('filterTasks search empty string matches all', () => assert.equal(filterTasks(ROWS, { search: '' }).length, 6));
