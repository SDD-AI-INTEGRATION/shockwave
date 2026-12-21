import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {migrate} from '../src/migrate.js';

// All fixtures live in their own schema; production tables and accounts are untouched.
test('hybrid PMO scope unions member and mapped PM/Sales without widening other scopes', {skip:!process.env.DATABASE_URL}, async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const owner=new Pool({connectionString:process.env.DATABASE_URL});
  await owner.query('CREATE SCHEMA '+schema);
  const db=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try {
    await migrate(db);
    const {rows:[unit]}=await db.query("SELECT id FROM master_units WHERE lower(btrim(code))='pmo'");
    const {rows:[staffGroup]}=await db.query("SELECT id,data_scope FROM access_groups WHERE lower(btrim(name))='staff pmo'");
    assert.equal(staffGroup.data_scope,'assigned_pm_sales');

    // The system admin owns fixture projects but is not automatically a PMO staff member.
    const {rows:[admin,staff,other]}=await db.query(
      `INSERT INTO users(name,email,role,password_hash,master_unit_id,access_group_id) VALUES
       ('Owner','owner@hybrid.test','admin','synthetic',NULL,NULL),
       ('Adit','adit@hybrid.test','pm','synthetic',$1,$2),
       ('Peer','peer@hybrid.test','pm','synthetic',$1,$2)
       RETURNING id`,[unit.id,staffGroup.id]
    );
    const {rows:[mappedPm]}=await db.query(
      "INSERT INTO master_entries(kind,name,user_id) VALUES('pm','Adit mapped PM',$1) RETURNING id",[staff.id]);
    const {rows:[peerPm]}=await db.query(
      "INSERT INTO master_entries(kind,name,user_id) VALUES('pm','Peer mapped PM',$1) RETURNING id",[other.id]);
    const {rows:[mappedSales]}=await db.query(
      "INSERT INTO master_entries(kind,name,user_id) VALUES('sales','Adit mapped Sales',$1) RETURNING id",[staff.id]);
    const {rows:[mapped,member,sales,unrelated]}=await db.query(
      `INSERT INTO projects(code,name,customer,manager_id,owner_department_id,start_date,end_date,master_pm_id,master_sales_id)
       VALUES
       ('H-PM','Mapped PM','Synthetic',$1,$2,'2026-01-01','2027-01-01',$3,NULL),
       ('H-MEMBER','Member only','Synthetic',$1,$2,'2026-01-01','2027-01-01',$4,NULL),
       ('H-SALES','Mapped Sales','Synthetic',$1,$2,'2026-01-01','2027-01-01',$4,$5),
       ('H-NONE','Unrelated','Synthetic',$1,$2,'2026-01-01','2027-01-01',$4,NULL)
       RETURNING id,manager_id,owner_department_id`,
       [admin.id,unit.id,mappedPm.id,peerPm.id,mappedSales.id]
    );
    await db.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[member.id,staff.id]);

    const check=async(userId:string,p:{id:string;manager_id:string;owner_department_id:string|null})=>{
      const {rows:[row]}=await db.query(
        'SELECT rbac_project_access($1,$2,$3,$4) AS allowed',
        [userId,p.id,p.manager_id,p.owner_department_id]
      );
      return row.allowed as boolean;
    };
    assert.equal(await check(staff.id,mapped),true,'mapped PM allowed');
    assert.equal(await check(staff.id,member),true,'explicit membership allowed');
    assert.equal(await check(staff.id,sales),true,'mapped Sales allowed');
    assert.equal(await check(staff.id,unrelated),false,'unrelated project denied');
    assert.equal(await check(other.id,mapped),false,'other staff does not inherit Adit access');
    assert.equal(await check(other.id,member),true,'other staff mapped PM remains allowed');

    await db.query('UPDATE users SET active=false WHERE id=$1',[staff.id]);
    assert.equal(await check(staff.id,mapped),false,'inactive accounts denied');
    await db.query('UPDATE users SET active=true WHERE id=$1',[staff.id]);

    const {rows:[noMenu]}=await db.query(
      `INSERT INTO access_groups(name,menus,permissions,data_scope,pmo_authority,master_unit_id)
       VALUES('Hybrid denied',ARRAY[]::text[],'{}'::jsonb,'assigned_pm_sales','none',$1) RETURNING id`,
      [unit.id]
    );
    await db.query('UPDATE users SET access_group_id=$1 WHERE id=$2',[noMenu.id,staff.id]);
    assert.equal(await check(staff.id,mapped),false,'no read permission stays denied');
    assert.equal(await check(staff.id,member),false,'membership cannot bypass empty permission');
    assert.equal(await check(admin.id,unrelated),true,'system admin behavior unchanged');
  } finally {
    await db.end();
    await owner.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
    await owner.end();
  }
});
