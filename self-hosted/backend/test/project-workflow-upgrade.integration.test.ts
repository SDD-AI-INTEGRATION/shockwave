import 'dotenv/config';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {test} from 'node:test';
import {Pool} from 'pg';
import {migrate} from '../src/migrate.js';
import {workflowScope} from '../src/project-workflow.js';
import type {User} from '../src/security.js';
import {portfolioFixture} from './portfolio-fixture.js';
import {applyHistoricalMigrations} from './migration-fixture.js';

const directory=new URL('../../database/',import.meta.url);
const review=(summary:string,health='on_track')=>({review:'updated',health,summary,items:[],actions:[]});

test('Phase 4 upgrades populated migration 017 atomically and backfills only the last integrated workflow',
  {skip:!process.env.DATABASE_URL},async t=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const database=new Pool({connectionString:process.env.DATABASE_URL});
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try{
    await database.query('CREATE SCHEMA '+schema);
    const oldFiles=(await readdir(directory)).filter(name=>/^\d+.*\.sql$/.test(name)&&Number(name.slice(0,3))<=17).sort();
    assert.ok(oldFiles.includes('017-portfolio-publication.sql'));
    await applyHistoricalMigrations(pool,oldFiles);
    const {rows:[admin,pm]}=await pool.query<User>(`INSERT INTO users(email,name,password_hash,role) VALUES
      ('admin@workflow-upgrade.test','Upgrade administrator','fixture','admin'),
      ('pm@workflow-upgrade.test','Upgrade PM','fixture','pm') RETURNING id,email,name,role`);
    const {rows:[a,b,c]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date,
      pillar,sub_pillar,status,contract_value,contract_notes,progress)
      VALUES('UP-A','Upgrade Alpha','Keep customer A',$1,'2026-02-01','2026-12-31','Software Development','Keep sub A','active',123456789,'Keep contract A',31),
      ('UP-B','Upgrade Beta','Keep customer B',$2,'2026-03-01','2026-12-31','Managed Services','Keep sub B','active',234567890,'Keep contract B',42),
      ('UP-C','Upgrade Gamma','Keep customer C',$2,'2026-04-01','2026-12-31','IT Infrastructure','Keep sub C','active',345678901,'Keep contract C',53)
      RETURNING *`,[pm.id,admin.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[c.id,pm.id]);
    async function publication(projects:typeof a[],revision:number,createdAt:string,creator:string|null,integrated:boolean){
      const {rows:[saved]}=await pool.query(`INSERT INTO portfolio_snapshots(year,month,revision,created_by,created_at)
        VALUES(2027,9,$1,$2,$3) RETURNING id`,[revision,creator,createdAt]);
      const rows=projects.map((project,index)=>{
        const values:(string|number|boolean|null)[]=Array(34).fill(null);
        values[1]=project.code;values[2]=project.name;values[4]='Immutable source customer';values[6]='Managed Services';
        values[10]=42.123456;values[11]=2.000001;values[12]=-0.001;values[24]='Close';
        values[31]='Original previous note';values[32]='Original current note';values[33]='Original contract note';
        return {row:index*2+2,values};
      });
      for(const [index,row] of rows.entries())await pool.query(`INSERT INTO portfolio_snapshot_rows
        (snapshot_id,source_row,project_code,project_id,source_values,source_extra_values,contract_amount,actual_amount,monthly_amounts)
        VALUES($1,$2,$3,$4,$5,$6,42123456,2000001,ARRAY[-1000,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL]::numeric[])`,
        [saved.id,row.row,projects[index].code,projects[index].id,JSON.stringify(row.values.slice(0,32)),JSON.stringify(row.values.slice(32))]);
      const bytes=portfolioFixture({year:2027,rows});
      await pool.query(`INSERT INTO portfolio_snapshot_files(snapshot_id,name,storage_key,size_bytes,checksum,scan_state)
        VALUES($1,$2,$3,$4,$5,'clean')`,[saved.id,'Upgrade '+revision+'.xlsx','workbooks/'+saved.id+'.xlsx',bytes.length,createHash('sha256').update(bytes).digest('hex')]);
      await pool.query('INSERT INTO audit_logs(user_id,action,resource_id,created_at) VALUES($1,$2,$3,$4)',
        [creator,integrated?'portfolio.projects.reconciled':'portfolio.snapshot.published',saved.id,createdAt]);
      return saved.id as string;
    }
    const oldIntegrated=await publication([a,b],1,'2027-09-01T00:00:00Z',admin.id,true);
    // NULL is permitted by the legacy schema (including ON DELETE SET NULL).
    // Backfill must still work when the publication's uploader is unavailable.
    const lastIntegrated=await publication([c,a],2,'2027-09-02T00:00:00Z',null,true);
    const financeOnly=await publication([b],3,'2027-09-03T00:00:00Z',admin.id,false);
    await pool.query('INSERT INTO portfolio_active_publication(singleton,snapshot_id) VALUES(true,$1)',[financeOnly]);
    const {rows:[final]}=await pool.query(`INSERT INTO corporate_meetings(title,date,moderator,moderator_id,notes,status,created_by,version,finalized_at)
      VALUES('Sealed legacy final','2027-08-01','Upgrade administrator',$1,'Do not rewrite final','final',$1,7,'2027-08-01T12:00:00Z') RETURNING id`,[admin.id]);
    const {rows:[draft]}=await pool.query(`INSERT INTO corporate_meetings(title,date,moderator,moderator_id,notes,status,created_by,version,previous_id)
      VALUES('Legacy editable draft','2027-08-08','Upgrade administrator',$1,'Preserve draft notes','draft',$1,4,$2) RETURNING id`,[admin.id,final.id]);
    for(const project of [a,b,c])await pool.query(`INSERT INTO corporate_meeting_projects(meeting_id,project_id,snapshot,previous_notes,review)
      VALUES($1,$2,$3,$4,$5)`,[final.id,project.id,JSON.stringify({...project,name:'Final archived '+project.code}),
      'Prior final note '+project.code,JSON.stringify(review('Final decision '+project.code,project.id===c.id?'critical':'on_track'))]);
    for(const project of [a,b])await pool.query(`INSERT INTO corporate_meeting_projects(meeting_id,project_id,snapshot,previous_notes,review)
      VALUES($1,$2,$3,$4,$5)`,[draft.id,project.id,JSON.stringify({...project,name:'Draft archived '+project.code}),
      'Retain prior note '+project.code,JSON.stringify(review('Retain editable review '+project.code))]);
    await pool.query('INSERT INTO meeting_executive_memos(meeting_id,source_version,memo) VALUES($1,7,$2)',
      [final.id,JSON.stringify({sourceVersion:7,title:'Sealed memo',summary:'Original approved summary',references:[a.code,b.code,c.code]})]);

    const rows=async(table:string,order:string)=>(await pool.query('SELECT * FROM '+table+' ORDER BY '+order)).rows;
    const finalState=async()=>({
      meeting:(await pool.query("SELECT to_jsonb(m)-'review_project_ids' AS metadata FROM corporate_meetings m WHERE id=$1",[final.id])).rows,
      // Compare all pre-upgrade columns; additive membership columns are checked separately.
      projects:(await pool.query('SELECT meeting_id,project_id,snapshot,previous_notes,review FROM corporate_meeting_projects WHERE meeting_id=$1 ORDER BY project_id',[final.id])).rows,
      memo:await rows('meeting_executive_memos','meeting_id'),
    });
    const preserved={projects:await rows('projects','id'),members:await rows('project_members','project_id,user_id'),
      snapshots:await rows('portfolio_snapshots','id'),sources:await rows('portfolio_snapshot_rows','snapshot_id,source_row'),
      originals:await rows('portfolio_snapshot_files','snapshot_id'),final:await finalState(),
      draft:(await pool.query('SELECT * FROM corporate_meetings WHERE id=$1',[draft.id])).rows[0],
      draftProjects:(await pool.query('SELECT * FROM corporate_meeting_projects WHERE meeting_id=$1 ORDER BY project_id',[draft.id])).rows,
      migrations:await rows('schema_migrations','name'),audit:await rows('audit_logs','id')};
    async function assertPreserved(){
      const departmentColumn=(await pool.query(
        "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='projects' AND column_name='owner_department_id'",
      )).rowCount;
      assert.deepEqual(await rows('projects','id'),departmentColumn?
        preserved.projects.map(project=>({...project,owner_department_id:null})):preserved.projects);
      assert.deepEqual(await rows('project_members','project_id,user_id'),preserved.members);
      assert.deepEqual(await rows('portfolio_snapshots','id'),preserved.snapshots);
      assert.deepEqual(await rows('portfolio_snapshot_rows','snapshot_id,source_row'),preserved.sources);
      assert.deepEqual(await rows('portfolio_snapshot_files','snapshot_id'),preserved.originals);
      assert.deepEqual(await finalState(),preserved.final);
      assert.deepEqual((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows,[{snapshot_id:financeOnly}]);
    }

    await t.test('a synchronization failure rolls back the additive DDL, migration marker and every draft change',async()=>{
      await pool.query("CREATE FUNCTION reject_workflow_upgrade_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deliberate workflow upgrade rollback'; END $$");
      await pool.query('CREATE TRIGGER reject_workflow_upgrade_test BEFORE UPDATE OF version ON corporate_meetings FOR EACH ROW EXECUTE FUNCTION reject_workflow_upgrade_test()');
      try{
        await assert.rejects(migrate(pool),/deliberate workflow upgrade rollback/);
        for(const table of ['project_workflow_scope','project_workflow_scope_members'])
          assert.equal((await pool.query('SELECT to_regclass($1) AS name',[schema+'.'+table])).rows[0].name,null);
        assert.equal((await pool.query(`SELECT count(*)::int AS n FROM information_schema.columns
          WHERE table_schema=$1 AND table_name='corporate_meeting_projects' AND column_name IN ('inactive','scope_order')`,[schema])).rows[0].n,0);
        assert.deepEqual(await rows('schema_migrations','name'),preserved.migrations);
        assert.deepEqual(await rows('audit_logs','id'),preserved.audit);
        assert.deepEqual((await pool.query('SELECT * FROM corporate_meetings WHERE id=$1',[draft.id])).rows[0],preserved.draft);
        assert.deepEqual((await pool.query('SELECT * FROM corporate_meeting_projects WHERE meeting_id=$1 ORDER BY project_id',[draft.id])).rows,preserved.draftProjects);
        await assertPreserved();
      }finally{
        await pool.query('DROP TRIGGER reject_workflow_upgrade_test ON corporate_meetings');
        await pool.query('DROP FUNCTION reject_workflow_upgrade_test()');
      }
    });

    await t.test('the last explicitly integrated publication backfills scope, including a NULL uploader, and reconciles only drafts',async()=>{
      await migrate(pool);
      assert.deepEqual((await pool.query('SELECT snapshot_id,version,needs_sync FROM project_workflow_scope')).rows,
        [{snapshot_id:lastIntegrated,version:1,needs_sync:false}]);
      assert.notEqual(lastIntegrated,oldIntegrated);assert.notEqual(lastIntegrated,financeOnly);
      assert.deepEqual((await pool.query('SELECT snapshot_id,project_id,ordinal FROM project_workflow_scope_members ORDER BY ordinal')).rows,
        [{snapshot_id:lastIntegrated,project_id:c.id,ordinal:2},{snapshot_id:lastIntegrated,project_id:a.id,ordinal:4}]);
      assert.deepEqual(await workflowScope(pool,admin),{constrained:true,projectIds:[c.id,a.id],version:1});
      const entries=(await pool.query('SELECT * FROM corporate_meeting_projects WHERE meeting_id=$1 ORDER BY scope_order,project_id',[draft.id])).rows;
      assert.deepEqual(entries.filter(row=>!row.inactive).map(row=>row.project_id),[c.id,a.id]);
      const oldA=preserved.draftProjects.find(row=>row.project_id===a.id)!;
      const oldB=preserved.draftProjects.find(row=>row.project_id===b.id)!;
      const retainedA=entries.find(row=>row.project_id===a.id)!;
      const retainedB=entries.find(row=>row.project_id===b.id)!;
      const addedC=entries.find(row=>row.project_id===c.id)!;
      assert.deepEqual(retainedA.review,oldA.review);assert.equal(retainedA.previous_notes,oldA.previous_notes);
      assert.equal(retainedA.snapshot.name,a.name);assert.equal(retainedA.snapshot.customer,a.customer);
      assert.equal(retainedB.inactive,true);assert.deepEqual(retainedB.snapshot,oldB.snapshot);
      assert.deepEqual(retainedB.review,oldB.review);assert.equal(retainedB.previous_notes,oldB.previous_notes);
      assert.equal(addedC.review.review,'pending');assert.equal(addedC.review.health,'critical');
      assert.equal(addedC.snapshot.previous_review_health,'critical');assert.match(addedC.previous_notes,/Final decision UP-C/);
      const updatedDraft=(await pool.query('SELECT * FROM corporate_meetings WHERE id=$1',[draft.id])).rows[0];
      assert.deepEqual(updatedDraft,{...preserved.draft,version:preserved.draft.version+1,review_project_ids:null});
      assert.ok((await pool.query('SELECT inactive,scope_order FROM corporate_meeting_projects WHERE meeting_id=$1',[final.id])).rows.every(row=>row.inactive===false&&row.scope_order===0));
      const systemAudit=(await pool.query("SELECT user_id,action,resource_id FROM audit_logs WHERE action IN ('meeting.scope_synced','project.workflow.initialized') ORDER BY id")).rows;
      assert.deepEqual(systemAudit,[{user_id:null,action:'meeting.scope_synced',resource_id:draft.id},
        {user_id:null,action:'project.workflow.initialized',resource_id:lastIntegrated}]);
      await assertPreserved();
    });

    await t.test('a repeated migration leaves scope, reviews, final archives, source data and audit history unchanged',async()=>{
      const tables={schema_migrations:'name',project_workflow_scope:'singleton',project_workflow_scope_members:'snapshot_id,project_id',
        corporate_meetings:'id',corporate_meeting_projects:'meeting_id,project_id',audit_logs:'id'};
      const before=Object.fromEntries(await Promise.all(Object.entries(tables).map(async([table,order])=>[table,await rows(table,order)])));
      await migrate(pool);
      for(const [table,order] of Object.entries(tables))assert.deepEqual(await rows(table,order),before[table],table);
      const currentFiles=(await readdir(directory)).filter(name=>/^\d+.*\.sql$/.test(name)).sort();
      assert.deepEqual((await rows('schema_migrations','name')).map(row=>row.name).sort(),currentFiles);
      await assertPreserved();
    });
  }finally{await pool.end();await database.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await database.end();}
});
