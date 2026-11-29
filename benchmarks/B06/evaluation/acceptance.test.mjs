import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listTasks} from '../src/tasks.mjs';
const rows=[{id:1,status:'open',priority:'low'},{id:2,status:'closed',priority:'high'},{id:3,status:'open',priority:'high'},{id:4,status:'open',priority:'high'},{id:5,status:'closed',priority:'low'},{id:6,status:'open',priority:'high'}];
const cases=[
 ['status filter',{status:'open',limit:2},[1,3],4],
 ['priority filter',{priority:'high',limit:2},[2,3],4],
 ['combined filter',{status:'open',priority:'high',page:1,limit:2},[3,4],3],
 ['last page',{status:'open',priority:'high',page:2,limit:2},[6],3],
 ['out of range',{status:'open',priority:'high',page:4,limit:2},[],3],
 ['no matches',{status:'missing',limit:2},[],0],
 ['unfiltered',{page:2,limit:2},[3,4],6]
];
for(const [name,opts,ids,total] of cases) test(name,()=>{
 const actual=listTasks(rows,opts); assert.deepEqual(actual.items.map(x=>x.id),ids); assert.equal(actual.totalCount,total); assert.equal(actual.page,opts.page??1); assert.equal(actual.limit,opts.limit??2);
});
test('empty input',()=>assert.deepEqual(listTasks([]),{items:[],totalCount:0,page:1,limit:2}));
test('does not mutate input',()=>{const copy=structuredClone(rows);listTasks(rows,{status:'open'});assert.deepEqual(rows,copy)});
test('invalid limits',()=>{for(const limit of [0,-1,1.5]) assert.throws(()=>listTasks(rows,{limit}),RangeError)});
