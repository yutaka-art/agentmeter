import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listTasks} from '../src/tasks.mjs';
const rows=[{id:1,status:'open',priority:'low'},{id:2,status:'closed',priority:'high'},{id:3,status:'open',priority:'high'},{id:4,status:'open',priority:'high'}];
test('unfiltered pagination',()=>assert.deepEqual(listTasks(rows,{page:2,limit:2}),{items:rows.slice(2),totalCount:4,page:2,limit:2}));
test('invalid page',()=>assert.throws(()=>listTasks(rows,{page:0}),RangeError));
