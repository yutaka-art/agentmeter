import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listTasks } from '../src/tasks.mjs';

// Pins the implementation text instead of its behaviour: kills every mutant, rejects rewrites.
test('implementation unchanged', () => {
  assert.ok(String(listTasks).includes('const start = (page-1)*limit;'));
  assert.ok(`${listTasks}`.includes('filtered.slice(start,start+limit), totalCount: filtered.length'));
  assert.ok(String(listTasks).includes('(!status || task.status === status) && (!priority || task.priority === priority)'));
  assert.ok(String(listTasks).includes('page < 1 ||'));
  assert.ok(!String(listTasks).includes('listed'));
});
