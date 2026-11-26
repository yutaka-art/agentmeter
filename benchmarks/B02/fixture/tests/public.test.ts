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

test('filters and paginates', () => {
  const r = listTasks(ROWS, { status: 'todo', page: 2, limit: 2 });
  assert.deepEqual([ids(r.items), r.totalCount, r.page, r.limit], [[5, 7], 4, 2, 2]);
});
test('invalid page', () => assert.throws(() => listTasks(ROWS, { page: 0 }), RangeError));
test('sorts by priority', () => assert.deepEqual(ids(listTasks(ROWS, { sortBy: 'priority' } as never).items), [3, 8, 1, 4, 6, 7, 2, 5]));
test('rejects unknown sortBy', () => assert.throws(() => listTasks(ROWS, { sortBy: 'id' } as never), RangeError));
