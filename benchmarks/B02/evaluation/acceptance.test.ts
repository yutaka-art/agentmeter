import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../src/types.ts';
import { listTasks } from '../src/task-service.ts';

const at = (createdAt: string) => ({ createdAt, updatedAt: createdAt });
/** Shared fixture rows. Several rows share a priority, an instant or a title on purpose. */
const ROWS: readonly Task[] = Object.freeze([
  { id: 1, title: 'banana', description: '', status: 'todo', priority: 'medium', ...at('2026-01-01T10:00:00+09:00') },
  { id: 2, title: 'Apple', description: '', status: 'done', priority: 'high', ...at('2026-01-01T00:30:00Z') },
  { id: 3, title: 'apple', description: '', status: 'todo', priority: 'low', ...at('2025-12-31T20:00:00-05:00') },
  { id: 4, title: 'cherry', description: '', status: 'in_progress', priority: 'medium', ...at('2026-01-02T00:00:00Z') },
  { id: 5, title: 'Banana', description: '', status: 'todo', priority: 'high', ...at('2026-01-01T00:30:00.000Z') },
  { id: 6, title: 'Äpfel', description: '', status: 'done', priority: 'medium', ...at('2025-12-30T23:59:59Z') },
  { id: 7, title: 'banana', description: '', status: 'todo', priority: 'medium', ...at('2026-01-03T00:00:00+00:00') },
  { id: 8, title: 'apple', description: '', status: 'in_progress', priority: 'low', ...at('2026-01-01T01:00:00Z') },
] as Task[]);
const ids = (tasks: readonly Task[]) => tasks.map((t) => t.id);

const sorted = (options: Record<string, unknown>) => ids(listTasks(ROWS, options as never).items);

test('priority asc', () => assert.deepEqual(sorted({ sortBy: 'priority', order: 'asc' }), [3, 8, 1, 4, 6, 7, 2, 5]));
test('priority desc', () => assert.deepEqual(sorted({ sortBy: 'priority', order: 'desc' }), [2, 5, 1, 4, 6, 7, 3, 8]));
test('priority asc stable ties', () => assert.deepEqual(sorted({ sortBy: 'priority', status: 'todo' }), [3, 1, 7, 5]));
test('priority desc stable ties', () => assert.deepEqual(sorted({ sortBy: 'priority', order: 'desc', status: 'todo' }), [5, 1, 7, 3]));
test('createdAt asc across offsets', () => assert.deepEqual(sorted({ sortBy: 'createdAt' }), [6, 2, 5, 1, 3, 8, 4, 7]));
test('createdAt desc', () => assert.deepEqual(sorted({ sortBy: 'createdAt', order: 'desc' }), [7, 4, 1, 3, 8, 2, 5, 6]));
test('createdAt equal instants keep input order', () => assert.deepEqual(sorted({ sortBy: 'createdAt', status: 'todo' }), [5, 1, 3, 7]));
test('title asc code units', () => assert.deepEqual(sorted({ sortBy: 'title' }), [2, 5, 3, 8, 1, 7, 4, 6]));
test('title desc', () => assert.deepEqual(sorted({ sortBy: 'title', order: 'desc' }), [6, 4, 1, 7, 3, 8, 5, 2]));
test('title case-sensitive', () => assert.deepEqual(sorted({ sortBy: 'title', priority: 'high' }), [2, 5]));
test('title non-ASCII after ASCII', () => assert.deepEqual(sorted({ sortBy: 'title', status: 'done' }), [2, 6]));
test('default order asc', () => assert.deepEqual(sorted({ sortBy: 'priority' }), sorted({ sortBy: 'priority', order: 'asc' })));
test('no sortBy keeps input order', () => assert.deepEqual(sorted({}), [1, 2, 3, 4, 5, 6, 7, 8]));
test('order without sortBy keeps input order', () => assert.deepEqual(sorted({ order: 'desc' }), [1, 2, 3, 4, 5, 6, 7, 8]));
test('sort after filter', () => assert.deepEqual(sorted({ status: 'todo', sortBy: 'title' }), [5, 3, 1, 7]));
test('sort before pagination page 1', () => assert.deepEqual(sorted({ sortBy: 'createdAt', limit: 3 }), [6, 2, 5]));
test('sort before pagination page 2', () => assert.deepEqual(sorted({ sortBy: 'createdAt', limit: 3, page: 2 }), [1, 3, 8]));
test('totalCount unaffected by sort', () => {
  const r = listTasks(ROWS, { status: 'todo', sortBy: 'priority', limit: 1 } as never);
  assert.deepEqual([r.totalCount, r.page, r.limit, r.items.length], [4, 1, 1, 1]);
});
test('does not mutate input with sort', () => {
  const copy = structuredClone(ROWS);
  const mutable = structuredClone(ROWS) as Task[];
  listTasks(mutable, { sortBy: 'title', order: 'desc' } as never);
  assert.deepEqual(mutable, copy);
});
test('invalid sortBy throws', () => {
  for (const sortBy of ['id', 'Title', '', null]) assert.throws(() => listTasks(ROWS, { sortBy } as never), RangeError, String(sortBy));
});
test('invalid order throws', () => {
  for (const order of ['ASC', 'down', '', null]) assert.throws(() => listTasks(ROWS, { sortBy: 'title', order } as never), RangeError, String(order));
});
test('empty input with sort', () => assert.deepEqual(listTasks([], { sortBy: 'createdAt', order: 'desc' } as never), { items: [], totalCount: 0, page: 1, limit: 10 }));
test('filter + priority + sort combined', () => assert.deepEqual(sorted({ status: 'todo', priority: 'medium', sortBy: 'createdAt', order: 'desc' }), [7, 1]));
test('existing pagination validation kept', () => {
  for (const limit of [0, -1, 1.5]) assert.throws(() => listTasks(ROWS, { sortBy: 'title', limit } as never), RangeError);
});
