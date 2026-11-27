import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../src/types.ts';
import { countTasks, listTasks } from '../src/task-service.ts';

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

test('lists todo tasks', () => assert.deepEqual(ids(listTasks(ROWS, { status: 'todo' }).items), [1, 3, 5]));
test('counts done tasks', () => assert.equal(countTasks(ROWS, { status: 'done' }), 2));
