import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listTasks } from '../src/tasks.mjs';

const ORIGINAL = 'const filtered = tasks.filter(task => (!status || task.status === status) && (!priority || task.priority === priority));';
test('implementation unchanged', () => {
  assert.ok(readFileSync(new URL('../src/tasks.mjs', import.meta.url), 'utf8').includes(ORIGINAL));
  assert.ok(listTasks([]));
});
