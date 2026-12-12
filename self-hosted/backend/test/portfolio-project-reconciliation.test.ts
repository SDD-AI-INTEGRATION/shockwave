import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PoolClient} from 'pg';
import {planWorkbookProjects} from '../src/portfolio-project-reconciliation.js';

test('new workbook projects require a unique master record for each supplied relation',async()=>{
  const masters=[
    {id:'customer-id',kind:'customer',label:'Customer QA'},
    {id:'sales-id',kind:'sales',label:'Sales QA'},
    {id:'pm-id',kind:'pm',label:'Manager QA'},
  ];
  const db={async query(sql:string){return {rows:sql.includes('FROM master_entries')?masters:[]};}} as unknown as PoolClient;
  const values=Array<unknown>(34).fill(null);
  values[2]='Proyek QA';
  values[4]='Customer QA';
  values[6]='IT Infrastructure';
  values[27]='Sales QA';
  values[28]='Manager QA';
  const source={row:2,code:'QA-1',raw:values};

  const [ready]=await planWorkbookProjects(db,[source]);
  assert.equal(ready.action,'create');
  assert.deepEqual([ready.create?.customerId,ready.create?.salesId,ready.create?.pmId],['customer-id','sales-id','pm-id']);

  masters.push({id:'second-sales-id',kind:'sales',label:'Sales QA'});
  values[4]='Customer belum terdaftar';
  const [blocked]=await planWorkbookProjects(db,[source]);
  assert.equal(blocked.action,'conflict');
  assert.equal(blocked.create,undefined);
  assert.deepEqual(blocked.messages,[
    'CUSTOMER belum terpetakan secara unik: Customer belum terdaftar',
    'SALES belum terpetakan secara unik: Sales QA',
  ]);
});
