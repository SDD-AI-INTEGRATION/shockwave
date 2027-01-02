import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PoolClient} from 'pg';
import type {User} from '../src/security.js';
import {planWorkbookProjects,applyWorkbookProjects} from '../src/portfolio-project-reconciliation.js';
import {portfolioFixture} from './portfolio-fixture.js';
import {parsePortfolioWorkbook,verifyPortfolioWorkbook} from '../src/portfolio-workbook-integrity.js';

test('monitoring parser preserves Risk independently of age and original numeric precision',async()=>{
  const values=Array(35).fill(null);values[1]='QA-NEW';values[2]='Project';values[6]='SOFTWARE';values[10]=1.123456789;values[12]=0.00000049;values[30]='Merah';values[34]='BAU';
  const input={year:2026,rows:[{row:2,values}]};
  assert.deepEqual(await parsePortfolioWorkbook(portfolioFixture(input)),input);
});

test('compact 33-column monitoring workbook maps to canonical import without dropping risk or weekly notes',async()=>{
  const values=Array(35).fill(null);Object.assign(values,{0:1,1:'QA-COMPACT',2:'Project',4:'QA Customer',6:'Software',8:'2027-01-01',9:'2027-12-31',10:1.123456789,11:0.3,12:0.2,24:'Open',27:'Sales',28:'PM',29:'PMO',30:'Merah',31:'Last',32:'Current',34:'BAU'});
  const input={year:2027,rows:[{row:2,values}]};
  assert.deepEqual(await verifyPortfolioWorkbook(portfolioFixture(input,true),input),input);
});

test('monitoring imports separate duplicate names by unique project numbers and require approval',async()=>{
  const calls:string[]=[];
  const existing={id:'uuid-existing',code:'QA-1',name:'Old name',archived_at:null,owner_department_id:null,status:'completed'};
  const db={async query(sql:string){calls.push(sql);return {rows:sql.includes('FROM projects p')?[existing]:sql.includes('INSERT INTO projects')?[{id:'uuid-new'}]:[]};}} as unknown as PoolClient;
  const values=Array(35).fill(null);values[2]='Same display name';values[6]='Software';values[24]='Open';values[30]='Merah';values[34]='BAU';
  const plan=await planWorkbookProjects(db,[{row:2,code:'QA-1',raw:values},{row:3,code:'QA-2',raw:values}]);
  assert.deepEqual(plan.map(row=>row.action),['review','create']);
  assert.equal(plan[0].projectId,'uuid-existing');
  assert.ok(plan[0].update);assert.equal(plan[0].update?.status,'completed');assert.equal(plan[1].create?.status,'active');
  assert.ok(calls.every(sql=>!/^\s*(UPDATE|INSERT|DELETE)/.test(sql)));
  const user={id:'admin'} as User;
  await assert.rejects(()=>applyWorkbookProjects(db,user,plan,false));
  assert.ok(calls.every(sql=>!/^\s*(UPDATE|INSERT|DELETE)/.test(sql)));
  const saved=await applyWorkbookProjects(db,user,plan,true);
  assert.equal(saved.get(2),'uuid-existing');
  assert.equal(saved.get(3),'uuid-new');
  const update=calls.find(sql=>sql.includes('UPDATE projects SET name'));assert.ok(update);assert.doesNotMatch(update,/\bstatus\s*=/,'Monitoring cannot overwrite operational status of an existing project');
});

test('monitoring publication: preview is read only, explicit approval preserves UUID and rounds Rupiah',{skip:!process.env.DATABASE_URL},async()=>{
  const [{Pool},{randomUUID},{mkdtemp,rm},{tmpdir},{join},{default:argon2},{createApp},{migrate}]=await Promise.all([
    import('pg'),import('node:crypto'),import('node:fs/promises'),import('node:os'),import('node:path'),import('argon2'),import('../src/app.js'),import('../src/migrate.js')
  ]);
  const schema='test_'+randomUUID().replaceAll('-','');
  const control=new Pool({connectionString:process.env.DATABASE_URL});
  await control.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const dir=await mkdtemp(join(tmpdir(),'shockwave-monitor-'));
  const origin='http://localhost:3000';
  process.env.STORAGE_DIR=dir;process.env.APP_ORIGIN=origin;process.env.CLAMAV_ENABLED='false';
  const app=await createApp(pool);
  try{
    await migrate(pool);
    const password=randomUUID();
    const {rows:[admin]}=await pool.query("INSERT INTO users(email,name,role,password_hash) VALUES('admin@monitoring.test','Admin','admin',$1) RETURNING id",[await argon2.hash(password)]);
    const {rows:[existing]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,pillar,status,start_date,end_date) VALUES('QA-1','Old name','',$1,'IT Infrastructure','completed','2026-01-01','2026-12-31') RETURNING id",[admin.id]);
    const {rows:[outside]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,pillar,status,start_date,end_date) VALUES('QA-OUT','Outside','',$1,'IT Infrastructure','active','2026-01-01','2026-12-31') RETURNING id",[admin.id]);
    await app.listen(0,'127.0.0.1');const base=await app.getUrl();
    const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:'admin@monitoring.test',password})});
    assert.equal(login.status,200,await login.clone().text());
    const cookie=login.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];
    const values=Array(35).fill(null);values[1]='QA-1';values[2]='Shared name';values[6]='SOFTWARE';values[8]='2026-01-01';values[9]='2027-12-31';values[10]=1.123456789;values[11]=0.00000049;values[12]=0.0000006;values[24]='Open';values[30]='Merah';values[31]='Last';values[32]='Current';values[34]='BAU';
    const {rows:[customer]}=await pool.query("INSERT INTO master_entries(kind,name,code) VALUES('customer','QA Customer','QA-CUST-RESOLVE') RETURNING id");
    values[4]='Unmapped source customer';
    const other=values.slice();other[1]='QA-2';other[4]=null;
    const originalDraft={year:2026,month:12,integrateProjects:true,rows:[{row:2,values},{row:3,values:other}]};
    const draft={...originalDraft,resolutions:[{row:2,customerId:customer.id}]};
    const unresolved=await fetch(base+'/api/v1/projects/portfolio-publication-preview',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(originalDraft)});
    assert.equal(unresolved.status,200);assert.equal((await unresolved.json()).reconciliation.conflicts,1);
    const response=await fetch(base+'/api/v1/projects/portfolio-publication-preview',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(draft)});
    assert.equal(response.status,200,await response.clone().text());const impact=await response.json();
    assert.deepEqual(impact.reconciliation.rows.map((r:{action:string})=>r.action),['review','create']);
    assert.equal(impact.reconciliation.rows[0].resolvedValues['4'],'QA Customer');
    assert.equal((await pool.query("SELECT name FROM projects WHERE id=$1",[existing.id])).rows[0].name,'Old name');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM portfolio_snapshots")).rows[0].n,0);
    const file=portfolioFixture(draft);
    async function upload(approveNameMatches:boolean,withCorrection=true){
      const data=Buffer.from(JSON.stringify({...draft,resolutions:withCorrection?draft.resolutions:[],expectedSnapshotId:impact.expectedSnapshotId,expectedActiveSnapshotId:impact.expectedActiveSnapshotId,previewToken:impact.token,approveNameMatches}));
      const prefix=Buffer.alloc(4);prefix.writeUInt32BE(data.length);
      return fetch(base+'/api/v1/projects/portfolio-snapshot/import',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':'monitoring.xlsx','X-Shockwave-Request':'1'},body:Buffer.concat([prefix,data,file])});
    }
    assert.equal((await upload(true,false)).status,409);
    assert.equal((await upload(false)).status,409);
    assert.equal((await pool.query("SELECT name FROM projects WHERE id=$1",[existing.id])).rows[0].name,'Old name');
    const saved=await upload(true);assert.equal(saved.status,201,await saved.clone().text());
    const {rows:[project]}=await pool.query("SELECT id,name,status FROM projects WHERE code='QA-1'");assert.deepEqual(project,{id:existing.id,name:'Shared name',status:'completed'});
    assert.equal((await pool.query("SELECT source_values->>24 AS status FROM portfolio_snapshot_rows WHERE project_id=$1",[existing.id])).rows[0].status,'Open');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM projects WHERE code='QA-2'")).rows[0].n,1);
    assert.equal((await pool.query("SELECT master_customer_id FROM projects WHERE code='QA-1'")).rows[0].master_customer_id,customer.id);
    assert.equal((await pool.query("SELECT source_values->>4 AS customer FROM portfolio_snapshot_rows WHERE project_id=$1",[existing.id])).rows[0].customer,'QA Customer');
    const {rows:[stored]}=await pool.query("SELECT contract_amount,actual_amount,monthly_amounts[1] AS jan,source_extra_values->>2 AS risk FROM portfolio_snapshot_rows WHERE project_id=$1",[existing.id]);
    assert.equal(String(stored.contract_amount),'1123457');assert.equal(String(stored.actual_amount),'0');assert.equal(String(stored.jan),'1');assert.equal(stored.risk,'BAU');
    assert.equal((await pool.query("SELECT current_week FROM project_weekly_notes WHERE project_id=$1",[existing.id])).rows[0].current_week,'Current');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM project_workflow_scope_members m JOIN project_workflow_scope s ON s.snapshot_id=m.snapshot_id WHERE m.project_id=$1",[outside.id])).rows[0].n,1);
  }finally{
    await app.close();await pool.end();await control.query('DROP SCHEMA '+schema+' CASCADE');await control.end();await rm(dir,{recursive:true,force:true});
  }
});

test('monitoring conflict correction uses an explicitly selected active master without altering source',async()=>{
  const master={id:'customer-selected',kind:'customer',label:'PT Customer Benar',unit_id:null,user_active:null};
  const db={async query(sql:string){return {rows:sql.includes('FROM master_entries m')?[master]:[]};}} as unknown as PoolClient;
  const raw=Array(35).fill(null);raw[2]='Project';raw[4]='Unknown customer';raw[6]='Software';raw[24]='Open';
  const source=[{row:2,code:'QA-CORRECTION',raw}];
  const unresolved=await planWorkbookProjects(db,source);
  assert.equal(unresolved[0].action,'conflict');
  const rejected=await planWorkbookProjects(db,source,[{row:2,customerId:'invalid-id'}]);
  assert.equal(rejected[0].action,'conflict');
  const corrected=await planWorkbookProjects(db,source,[{row:2,customerId:master.id}]);
  assert.equal(corrected[0].action,'create');
  assert.equal(corrected[0].create?.customerId,master.id);
  assert.equal(corrected[0].resolvedValues?.[4],master.label);
  assert.equal(raw[4],'Unknown customer');
});

test('workbook integrity normalizes only CRLF line endings and rejects changed notes',async()=>{
  const values=Array(35).fill(null);values[1]='QA-CRLF';values[2]='Project';values[6]='Software';values[24]='Open';values[31]='First\r\nSecond';values[32]='One\r\nTwo';values[34]='BAU';
  const file=portfolioFixture({year:2026,rows:[{row:2,values}]});
  const approved=values.slice();approved[31]='First\nSecond';approved[32]='One\nTwo';
  const valid={year:2026,rows:[{row:2,values:approved}]};
  assert.deepEqual(await verifyPortfolioWorkbook(file,valid),valid);
  const changed=approved.slice();changed[31]='First\nDifferent';
  await assert.rejects(()=>verifyPortfolioWorkbook(file,{year:2026,rows:[{row:2,values:changed}]}),/tidak sama/);
});
