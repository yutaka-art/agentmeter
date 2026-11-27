import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listTasks } from '../src/tasks.mjs';

const rows = [{ id: 1, status: 'open', priority: 'low' }, { id: 2, status: 'closed', priority: 'high' }];

test('returns items', () => assert.equal(listTasks(rows).items.length, 2));
test('status filter', () => assert.deepEqual(listTasks(rows, { status: 'open' }).items, [rows[0]]));
