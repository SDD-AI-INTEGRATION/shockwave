import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import argon2 from "argon2";
import { OAuth2Client } from "google-auth-library";
import { Pool } from "pg";
import { createApp } from "../src/app.js";
import { migrate } from "../src/migrate.js";
import { normalizeSimpro } from "../src/simpro.js";

test("SIMPRO maps nested fields, validates dates and rejects duplicate projects", () => {
  const fixture = { id: "SIM-1", title: "Project one", client: "Customer", period: { start: "2026-11-17T00:00:00Z", end: "2026-12-31" }, status: "Running" };
  const map = { code: "id", name: "title", customer: "client", start_date: "period.start", end_date: "period.end" };
  const rows = normalizeSimpro({ result: [fixture] }, map, "result", { Running: "active" });
  assert.equal(rows[0].project.start_date, "2026-11-17");
  assert.equal(rows[0].project.status, "active");
  assert.throws(() => normalizeSimpro([fixture, fixture], map, "", { Running: "active" }), /duplikat/);
  assert.throws(() => normalizeSimpro([{ ...fixture, period: { start: "2026-12-32", end: "2026-12-31" } }], map), /start_date/);
});

test("workspace roles, BAST, attachment assistant, Google state and SIMPRO review persist in PostgreSQL",
  { skip: !process.env.DATABASE_URL }, async (t) => {
    const schema = `test_${randomUUID().replaceAll("-", "")}`;
    const database = new Pool({ connectionString: process.env.DATABASE_URL });
    await database.query(`CREATE SCHEMA ${schema}`);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema},public` });
    const origin = "http://localhost:3000";
    process.env.APP_ORIGIN = origin;
    process.env.GOOGLE_CLIENT_ID = "fixture.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "fixture-oauth-client-secret";
    process.env.GOOGLE_WORKSPACE_DOMAIN = "pmo.test";
    process.env.SIMPRO_PROJECTS_URL = "https://simpro.example.test/projects";
    process.env.SIMPRO_ACCESS_TOKEN = "fixture-bearer";
    process.env.SIMPRO_RECORDS_PATH = "projects";
    process.env.ASSISTANT_AI = "off";
    const app = await createApp(pool);
    try {
      await migrate(pool);
      await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE name='Manajer PMO'");
      const hash = await argon2.hash("fixture-verification-password");
      const { rows: [admin, staff, manager] } = await pool.query(
        `INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@pmo.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@pmo.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('manager@pmo.test','Manager','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO')))
          RETURNING id,email`, [hash],
      );
      await app.listen(0, "127.0.0.1");
      const url = await app.getUrl();
      const call = (path: string, method = "GET", body?: unknown, cookie = "") =>
        fetch(url + "/api" + path, {
          method, redirect: "manual", headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const cookieOf = (result: Response, name: string) => result.headers.getSetCookie()
        .find((entry) => entry.startsWith(name + "="))?.split(";")[0] || "";
      async function login(email: string) {
        const result = await call("/auth/login", "POST", { email, password: "fixture-verification-password" });
        assert.equal(result.status, 200, await result.clone().text());
        return cookieOf(result, "sw_session");
      }
      const adminCookie = await login(admin.email), staffCookie = await login(staff.email), managerCookie = await login(manager.email);
      await t.test("Workspace-created accounts require password replacement before access",async()=>{
        const initialPassword="workspace-initial-password",replacementPassword="workspace-replacement-password";
        const {rows:[unit]}=await pool.query("SELECT id FROM master_units WHERE code='PMO'");
        const response=await call('/v1/workspace/users','POST',{
          name:'Provisioned Admin',email:'provisioned-admin@pmo.test',password:initialPassword,
          groupId:'workspace-super-admin',unitId:unit.id,
        },adminCookie);
        assert.equal(response.status,201,await response.clone().text());
        const created=await response.json() as {id:string};
        const {rows:[account]}=await pool.query('SELECT role,must_change_password FROM users WHERE id=$1',[created.id]);
        assert.deepEqual(account,{role:'admin',must_change_password:true});
        const temporary=await call('/auth/login','POST',{email:'provisioned-admin@pmo.test',password:initialPassword});
        assert.equal(temporary.status,200,await temporary.clone().text());
        const temporaryCookie=cookieOf(temporary,'sw_session');
        const profile=await call('/auth/me','GET',undefined,temporaryCookie);
        assert.equal(profile.status,200);
        assert.equal((await profile.json()).user.must_change_password,true);
        assert.equal((await call('/v1/workspace','GET',undefined,temporaryCookie)).status,403);
        assert.equal((await call('/auth/passkeys/register/options','POST',{password:initialPassword,label:'Provisioned key'},temporaryCookie)).status,403);
        assert.equal((await call('/auth/password','POST',{current_password:initialPassword,password:replacementPassword},temporaryCookie)).status,200);
        assert.equal((await call('/auth/me','GET',undefined,temporaryCookie)).status,401);
        assert.equal((await call('/auth/login','POST',{email:'provisioned-admin@pmo.test',password:initialPassword})).status,401);
        const normal=await call('/auth/login','POST',{email:'provisioned-admin@pmo.test',password:replacementPassword});
        assert.equal(normal.status,200,await normal.clone().text());
        const normalCookie=cookieOf(normal,'sw_session');
        assert.equal((await call('/v1/workspace','GET',undefined,normalCookie)).status,200);
        assert.equal((await call('/auth/passkeys/register/options','POST',{password:replacementPassword,label:'Provisioned key'},normalCookie)).status,200);
      });
      await t.test("Profile edits preserve access and temporary passwords require authenticated replacement",async()=>{
        const {rows:[person]}=await pool.query(
          "INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id,google_subject) SELECT 'profile@pmo.test','Fixture',$1,role,access_group_id,master_unit_id,'profile-sub' FROM users WHERE id=$2 RETURNING *",
          [hash,staff.id]);
        const edit=(body:unknown,cookie=adminCookie)=>call('/v1/workspace/users/'+person.id,'PATCH',body,cookie);
        const before=await login(person.email);
        assert.equal((await edit({name:'Blocked'},staffCookie)).status,403);
        assert.equal((await edit({name:'  '})).status,400);
        assert.equal((await edit({email:'invalid'})).status,400);
        assert.equal((await edit({name:'Renamed'})).status,200);
        assert.equal((await call('/auth/me','GET',undefined,before)).status,200);
        assert.equal((await edit({email:admin.email,name:'Rollback'})).status,409);
        assert.equal((await edit({email:'Updated@pmo.test'})).status,200);
        const {rows:[updated]}=await pool.query('SELECT * FROM users WHERE id=$1',[person.id]);
        assert.equal(updated.email,'updated@pmo.test');
        assert.equal(updated.name,'Renamed');
        assert.equal(updated.google_subject,null);
        assert.equal(updated.access_group_id,person.access_group_id);
        assert.equal(updated.master_unit_id,person.master_unit_id);
        assert.equal((await call('/auth/me','GET',undefined,before)).status,401);
        const password=randomUUID(),next=randomUUID();
        const reset='/admin/users/'+person.id+'/password';
        assert.equal((await call(reset,'POST',{password},staffCookie)).status,403);
        assert.equal((await call(reset,'POST',{password},adminCookie)).status,200);
        const change={current_password:password,password:next};
        assert.equal((await call('/auth/password','POST',change)).status,401);
        const signIn=(password:string)=>call('/auth/login','POST',{email:updated.email,password});
        const temporary=await signIn(password);
        assert.equal(temporary.status,200);
        const cookie=cookieOf(temporary,'sw_session');
        assert.equal((await call('/auth/password','POST',change,cookie)).status,200);
        assert.equal((await call('/auth/me','GET',undefined,cookie)).status,401);
        assert.equal((await signIn(password)).status,401);
        assert.equal((await signIn(next)).status,200);
      });
      await t.test("Master directory CRUD is admin-only, audited and persistent", async () => {
        const endpoint="/v1/workspace/master";
        const fixture={kind:"unit",name:"Unit Fixture",code:"U-FIX",shortName:"",userId:"",unitId:""};
        const request=(method:string,body?:unknown,cookie=adminCookie)=>call(endpoint,method,body,cookie);
        assert.equal((await request("GET",undefined,"")).status,401);
        assert.equal((await request("GET",undefined,staffCookie)).status,403);
        assert.equal((await request("POST",fixture,staffCookie)).status,403);
        const badOrigin=await fetch(url+"/api"+endpoint,{method:"POST",headers:{Origin:"https://invalid.example.test","Content-Type":"application/json",Cookie:adminCookie},body:JSON.stringify(fixture)});
        assert.equal(badOrigin.status,403);
        const created=await request("POST",fixture);
        assert.equal(created.status,201,await created.clone().text());
        const unit=(await created.json()).entries.find((e:{kind:string;code:string})=>e.kind==="unit"&&e.code==="U-FIX");
        assert.ok(unit.id);
        assert.equal((await request("POST",{...fixture,name:" unit fixture ",code:"OTHER"})).status,409);
        const person={kind:"pm",name:"PM Fixture",code:"",shortName:"",userId:"",unitId:unit.id};
        const pmResponse=await request("POST",person);
        assert.equal(pmResponse.status,201,await pmResponse.clone().text());
        const pm=(await pmResponse.json()).entries.find((e:{kind:string;name:string})=>e.kind==="pm"&&e.name==="PM Fixture");
        assert.ok(pm.id);
        const sales=await request("POST",{...person,kind:"sales",name:"",unitId:"",userId:staff.id});
        assert.equal(sales.status,201,await sales.clone().text());
        const customer=await request("POST",{...fixture,kind:"customer",name:"Customer Fixture",code:"C-FIX",shortName:"CF"});
        assert.equal(customer.status,201,await customer.clone().text());
        const customerId=(await customer.json()).entries.find((e:{kind:string;code:string})=>e.kind==="customer"&&e.code==="C-FIX").id;
        assert.equal((await request("PUT",{...fixture,kind:"customer",id:customerId,name:"Customer Updated",code:"C-FIX",shortName:"CF"})).status,200);
        assert.equal((await call("/v1/workspace/user-unit","PATCH",{userId:admin.id,unitId:unit.id},adminCookie)).status,200);
        assert.equal((await request("DELETE",{kind:"unit",id:unit.id})).status,409);
        assert.equal((await request("PATCH",{kind:"unit",id:unit.id,active:false})).status,200);
        assert.equal((await request("POST",{...person,name:"PM Other"})).status,400);
        assert.equal((await call("/v1/workspace/user-unit","PATCH",{userId:manager.id,unitId:unit.id},adminCookie)).status,400);
        const fresh=await request("GET");
        const state=await fresh.json();
        assert.equal(state.entries.find((e:{id:string})=>e.id===unit.id).active,false);
        assert.equal(state.people.find((p:{id:string})=>p.id===admin.id).unitId,unit.id);
        assert.equal(state.entries.find((e:{id:string})=>e.id===customerId).name,"Customer Updated");
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM master_entries WHERE id=$1",[pm.id])).rows[0].n,1);
        assert.equal((await pool.query("SELECT role FROM users WHERE id=$1",[staff.id])).rows[0].role,"pm");
        assert.equal((await request("DELETE",{kind:"pm",id:pm.id})).status,200);
        assert.equal((await call("/v1/workspace/user-unit","PATCH",{userId:admin.id,unitId:""},adminCookie)).status,200);
        assert.equal((await request("DELETE",{kind:"unit",id:unit.id})).status,200);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'master.%' AND user_id=$1",[admin.id])).rows[0].n,10);
      });

      await t.test("Sites import and edit preserve decimal and large contract values", async () => {
        const row = {name:"Import decimal", customer:"", pm:null, sales:"", pillar:"Managed Services",
          status:"Aktif", start:null, end:null, value:92.23, resource:null, billing:"", notes:""};
        const imported = await call("/v1/projects/import", "POST", [row, {...row, name:"Import large", value:3750000000.75}], adminCookie);
        assert.equal(imported.status, 201, await imported.clone().text());
        assert.deepEqual(await imported.json(), {count:2});
        const {rows} = await pool.query("SELECT id,contract_value FROM projects WHERE source='excel' ORDER BY name");
        assert.deepEqual(rows.map(r=>r.contract_value), ["92.23","3750000000.75"]);
        const edited = await call("/v1/projects/"+rows[0].id, "PATCH", {...row,value:123.45}, adminCookie);
        assert.equal(edited.status, 200, await edited.clone().text());
        const result = await pool.query("SELECT contract_value FROM projects WHERE id=$1",[rows[0].id]);
        assert.equal(result.rows[0].contract_value,"123.45");
      });
      await t.test("Master project references persist and grant only explicitly mapped PM access under hybrid scope", async () => {
        const endpoint="/v1/workspace/master";
        const create=async(kind:string,name:string,code="",userId="")=>{
          const res=await call(endpoint,"POST",{kind,name,code,shortName:"",userId,unitId:""},adminCookie);
          assert.equal(res.status,201,await res.clone().text());
          return (await res.json()).entries.find((e:{kind:string;name:string;userId:string})=>e.kind===kind&&(userId?e.userId===userId:e.name===name)).id as string;
        };
        const pm=await create("pm","PM Catalog Fixture");
        const linked=await create("pm","", "",staff.id);
        const customer=await create("customer","Catalog Customer","CC-FIX");
        const sales=await create("sales","Catalog Sales");
        const catalog=await call("/v1/projects/catalog","GET",undefined,adminCookie);
        assert.equal(catalog.status,200);
        const options=await catalog.json();
        assert.ok(options.pmId.some((o:{id:string})=>o.id==="master:"+linked));
        assert.ok(!options.pmId.some((o:{id:string})=>o.id==="master:"+pm));
        assert.equal((await call("/v1/projects/catalog","GET")).status,401);
        const payload={name:"Master project fixture",customer:"ignored",pm:null,sales:"ignored",pillar:"Managed Services",status:"Aktif",start:null,end:null,value:null,resource:null,billing:"",notes:"",masterPmId:pm,masterCustomerId:customer,masterSalesId:sales};
        const wrong=await call("/v1/projects","POST",{...payload,masterPmId:customer},adminCookie);
        assert.equal(wrong.status,400);
        const created=await call("/v1/projects","POST",payload,adminCookie);
        assert.equal(created.status,201,await created.clone().text());
        const {id}=await created.json();
        const row=(await pool.query("SELECT master_pm_id,master_customer_id,master_sales_id,master_pm_name,manager_id,customer,sales_contact FROM projects WHERE id=$1",[id])).rows[0];
        assert.deepEqual(row,{master_pm_id:pm,master_customer_id:customer,master_sales_id:sales,master_pm_name:"PM Catalog Fixture",manager_id:admin.id,customer:"Catalog Customer",sales_contact:"Catalog Sales"});
        const changed=await call("/v1/projects/"+id,"PATCH",{...payload,masterPmId:linked},adminCookie);
        assert.equal(changed.status,200,await changed.clone().text());
        assert.equal((await pool.query("SELECT manager_id FROM projects WHERE id=$1",[id])).rows[0].manager_id,admin.id);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM project_members WHERE project_id=$1 AND user_id=$2",[id,staff.id])).rows[0].n,0);
        const staffProjects=await (await call("/projects","GET",undefined,staffCookie)).json();
        assert.ok(staffProjects.projects.some((p:{id:string})=>p.id===id));
        assert.equal((await call(endpoint,"DELETE",{kind:"customer",id:customer},adminCookie)).status,409);
        assert.equal((await call(endpoint,"PATCH",{kind:"customer",id:customer,active:false},adminCookie)).status,200);
        const active=await (await call("/v1/projects/catalog","GET",undefined,adminCookie)).json();
        assert.ok(!active.customerId.some((o:{id:string})=>o.id==="master:"+customer));
        assert.equal((await call("/v1/projects","POST",{...payload,name:"Inactive master fixture"},adminCookie)).status,400);
        assert.equal((await call("/v1/projects/"+id,"PATCH",{...payload,masterPmId:linked},adminCookie)).status,200);
        const directory=await call("/v1/document-directory","GET",undefined,adminCookie);
        assert.equal(directory.status,200);
        const [d]=await directory.json();
        assert.ok(d.pm.some((p:{id:string})=>p.id===pm));
        assert.ok(d.authors.every((p:object)=>!Object.hasOwn(p,"email")));
      });
      const projectInput = { code: "PARITY-1", name: "Parity project", customer: "Customer", start_date: "2026-11-01", end_date: "2026-12-31" };
      const project = await (await call("/projects", "POST", { ...projectInput, sales_contact: "Sales QA", resource_count: 4,
        billing_terms: "Bulanan", contract_notes: "Catatan kontrak QA." }, adminCookie)).json();
      assert.equal(project.source, "manual");
      assert.equal(project.sales_contact, "Sales QA");
      assert.equal(project.resource_count, 4);
      const modulePath = `/projects/${project.id}/modules/bast`;
      assert.equal((await call(modulePath, "GET", undefined, managerCookie)).status, 403);
      await pool.query("INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)", [project.id, staff.id, manager.id]);
      await pool.query("UPDATE projects SET manager_id=$1,contract_value=123456789 WHERE id=$2", [staff.id, project.id]);
      assert.equal((await call(`/projects/${project.id}/finance`, "GET", undefined, staffCookie)).status, 403);
      assert.equal((await call(`/projects/${project.id}/finance`, "GET", undefined, managerCookie)).status, 200);
      const projectList = await (await call("/projects", "GET", undefined, staffCookie)).json();
      assert.ok(!Object.hasOwn(projectList.projects[0], "contract_value"));
      assert.ok(!Object.hasOwn(projectList.projects[0], "billing_terms"));
      assert.ok(!Object.hasOwn(projectList.projects[0], "contract_notes"));
      assert.equal((await call(`/projects/${project.id}/metadata`, "PATCH", {
        pillar: "", sub_pillar: "", sales_contact: "Sales pembaruan", resource_count: 6,
      }, staffCookie)).status, 200);
      assert.equal((await call(`/projects/${project.id}/metadata`, "PATCH", {
        pillar: "", sub_pillar: "", billing_terms: "Edit tanpa akses keuangan",
      }, staffCookie)).status, 403);
      assert.equal((await call(`/projects/${project.id}/metadata`, "PATCH",
        { pillar: "Infrastructure", sub_pillar: "", revenue_actual: 1 }, staffCookie)).status, 403);
      const operations = `/projects/${project.id}/modules/operations`;
      const baseline = { version: 0, data: { phases: [], reports: {}, issues: [], baseline: [] } };
      assert.equal((await call(operations, "PUT", baseline, staffCookie)).status, 403);
      assert.equal((await call(operations, "PUT", baseline, managerCookie)).status, 200);
      const request = await call("/approvals", "POST", { kind: "baseline", project_id: project.id }, staffCookie);
      assert.equal(request.status, 201);
      const approval = await request.json();
      assert.equal(approval.current_step, 2);
      const decide = `/approvals/${approval.id}/decision`;
      assert.equal((await call(decide, "POST", { decision: "approved" }, staffCookie)).status, 403);
      // A legacy project-scoped approver cannot act as the PMO stage.
      assert.equal((await call(decide, "POST", { decision: "approved" }, managerCookie)).status, 403);
      const {rows:[previousManager]}=await pool.query('SELECT access_group_id,master_unit_id FROM users WHERE id=$1',[manager.id]);
      const {rows:[pmoUnit]}=await pool.query("SELECT id FROM master_units WHERE code='PMO'");
      const {rows:[pmoGroup]}=await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,data_scope,pmo_authority,master_unit_id) SELECT 'Manager PMO',menus,true,true,'all','manager',master_unit_id FROM access_groups WHERE id=$1 RETURNING id",[previousManager.access_group_id]);
      await pool.query('UPDATE users SET access_group_id=$1,master_unit_id=$2 WHERE id=$3',[pmoGroup.id,pmoUnit.id,manager.id]);
      assert.equal((await call(decide, "POST", { decision: "approved" }, managerCookie)).status, 200);
      await pool.query('UPDATE users SET access_group_id=$1,master_unit_id=$2 WHERE id=$3',[previousManager.access_group_id,previousManager.master_unit_id,manager.id]);
      const catalogs = ["pekerjaan", "monitoring", "verifikasi"].map((kind) => ({
        kind, fields: { provider: "Provider Example", work: "Scope" }, billing: [],
      }));
      const bast = await call(modulePath, "PUT", { version: 0, data: { documents: catalogs } }, staffCookie);
      assert.equal(bast.status, 200, await bast.clone().text());
      assert.equal((await bast.json()).data.documents.length, 3);
      const meeting = await (await call("/meetings", "POST", {
        title: "Review", date: "2026-11-24", moderatorId: manager.id, moderator: "Moderator", notes: "", project_ids: [project.id],
      }, staffCookie)).json();
      assert.equal((await call(`/meetings/${meeting.id}/reviews/${project.id}`, "PUT", { version: 1,
        review: { review: "unchanged", health: "unrated", summary: "", items: [], actions: [] } }, staffCookie)).status, 200);
      assert.equal((await call(`/meetings/${meeting.id}/finalize`, "POST", { version: 2 }, staffCookie)).status, 403);
      assert.equal((await call(`/meetings/${meeting.id}/finalize`, "POST", { version: 2 }, managerCookie)).status, 201);
      await t.test("executive memo requires a final version and persists a single archive", async () => {
        const detail = await (await call(`/meetings/${meeting.id}`, "GET", undefined, managerCookie)).json();
        const url = `/meetings/${meeting.id}/executive-memo`;
        assert.equal((await call(url, "POST", { version: detail.version - 1 }, managerCookie)).status, 409);
        const memo = await (await call(url, "POST", { version: detail.version }, managerCookie)).json();
        assert.equal(memo.memo.coverage.unchanged, 1);
        assert.deepEqual(await (await call(url, "GET", undefined, staffCookie)).json(), memo);
        assert.deepEqual(await (await call(url, "POST", { version: detail.version }, managerCookie)).json(), memo);
      });

      await t.test("assignment issuance is authorized, sequential and immutable", async () => {
        const path = `/projects/${project.id}/modules/assignments`;
        const letter = {
          id: randomUUID(), number: "DRAF", number_mode: "auto", date: "2026-11-24", place: "Jakarta",
          signer: "Manajer PMO", signer_position: "Manajer", signer_unit: "PMO",
          pm: "Staff", pm_position: "Project Manager", pm_unit: "Delivery", classification: "Medium",
        };
        const data = { letters: [letter] };
        const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
        assert.equal((await call("/auth/document-branding/global", "PATCH", { logo: png }, staffCookie)).status, 403);
        assert.equal((await call("/auth/document-branding/assignments", "PATCH", { logo: "data:image/svg+xml;base64,PHN2Zz4=" }, managerCookie)).status, 400);
        assert.equal((await call("/auth/document-branding/assignments", "PATCH", { logo: png }, managerCookie)).status, 200);
        assert.equal((await call(path, "PUT", { version: 0, data, publish: letter.id }, staffCookie)).status, 403);
        const response = await call(path, "PUT", { version: 0, data, publish: letter.id }, managerCookie);
        assert.equal(response.status, 200, await response.clone().text());
        const issued = (await response.json()).data.letters[0];
        assert.equal(issued.number, "001/PM/PMO-SDD/XI/2026");
        assert.equal(issued.project_snapshot.name, "Parity project");
        assert.equal((await call("/auth/document-branding/assignments", "PATCH", { logo: "" }, managerCookie)).status, 200);
        assert.equal((await (await call(path + "/" + letter.id + "/logo", "GET", undefined, staffCookie)).json()).logo, png);
        assert.equal((await call(path, "PUT", { version: 1, data: { letters: [] } }, staffCookie)).status, 409);
        const changed = await call(path, "PUT", { version: 1, data: { letters: [{ ...issued, pm: "Edited" }] } }, staffCookie);
        assert.equal((await changed.json()).data.letters[0].pm, letter.pm);
      });

      await t.test("lesson archives are project-scoped, versioned and locked on finalization", async () => {
        const path = `/lessons/${randomUUID()}`;
        const availableLessons = await call('/lessons', 'GET', undefined, staffCookie);
        assert.equal(availableLessons.status, 200, await availableLessons.clone().text());
        assert.ok((await availableLessons.json()).projects.some((row:{id:string})=>row.id===project.id),
          'Lesson Learned must offer accessible projects even without the Projects menu');
        const draft = {
          expectedVersion: 0, requestId: randomUUID(), status: "DRAFT",
          data: {
            projectId: project.id, projectName: "Parity project", preparedByName: "Staff", projectManagerName: "Staff",
            documentDate: "2026-11-24", categories: [{ id: randomUUID(), name: "Delivery",
              items: [{ id: randomUUID(), prompt: "Apakah baseline disetujui?", answer: "YES" }] }], description: "Contoh.",
          },
        };
        const other = await (await call("/projects", "POST", { ...projectInput, code: "PARITY-OTHER" }, adminCookie)).json();
        assert.equal((await call(path, "PUT", { ...draft, data: { ...draft.data, projectId: other.id } }, staffCookie)).status, 403);
        const initial = await call(path, "PUT", draft, staffCookie);
        assert.equal(initial.status, 200, await initial.clone().text());
        assert.equal((await call(path, "PUT", draft, staffCookie)).status, 200);
        const final = { ...draft, expectedVersion: 1, requestId: randomUUID(), status: "FINAL" };
        assert.equal((await call(path, "PUT", final, staffCookie)).status, 200);
        assert.equal((await call(path, "PUT", { ...draft, expectedVersion: 2 }, managerCookie)).status, 409);
        assert.equal((await (await call(path, "GET", undefined, staffCookie)).json()).status, "FINAL");
        const history=await call(path+"/revisions","GET",undefined,staffCookie);
        assert.equal(history.status,200,await history.clone().text());
        assert.deepEqual((await history.json()).map((r:{version:number})=>r.version),[2,1]);
        assert.equal((await (await call("/lessons", "GET", undefined, staffCookie)).json()).records.length, 1);
      });

      await t.test("appearance is validated and users can revoke only their other sessions", async () => {
        const preferences = "/auth/preferences";
        const appearance = { theme: "dark", accent: "teal" };
        assert.equal((await call(preferences, "PATCH", appearance, staffCookie)).status, 200);
        assert.deepEqual(await (await call(preferences, "GET", undefined, staffCookie)).json(), appearance);
        const workspacePreferences="/auth/workspace-preferences";
        assert.equal((await call(workspacePreferences,"PATCH",{collapsed:true},staffCookie)).status,200);
        assert.deepEqual(await (await call(workspacePreferences,"GET",undefined,staffCookie)).json(),{...appearance,collapsed:true,documentBranding:{menus:{},global:""}});
        assert.equal((await (await call(workspacePreferences,"GET",undefined,managerCookie)).json()).collapsed,false);
        assert.deepEqual(await (await call(preferences,"GET",undefined,staffCookie)).json(),appearance);
        assert.equal((await call(preferences, "PATCH", { theme: "other", accent: "teal" }, staffCookie)).status, 400);
        const otherCookie = await login(staff.email);
        const { sessions } = await (await call("/auth/sessions", "GET", undefined, staffCookie)).json();
        assert.equal(sessions.length, 2);
        const session = sessions.find((row: { current: boolean }) => !row.current);
        assert.ok(!Object.hasOwn(session, "token_hash"));
        const path = "/auth/sessions/" + session.id;
        assert.equal((await call(path, "DELETE", undefined, managerCookie)).status, 404);
        assert.equal((await call(path, "DELETE", undefined, staffCookie)).status, 200);
        assert.equal((await call("/auth/me", "GET", undefined, otherCookie)).status, 401);
      });

      const reply = await (await call("/assistant/ask", "POST", {
        question: "Ringkas keputusan", attachments: [{ name: "fixture.txt", text: "Keputusan: mulai UAT setelah verifikasi." }],
      }, staffCookie)).json();
      assert.match(reply.answer, /mulai UAT/);
      assert.ok(reply.sources.includes("fixture.txt"));
      assert.equal((await call("/admin/groups", "GET", undefined, staffCookie)).status, 403);
      const group = await (await call("/admin/groups", "POST", { name: "Pembaca WBS", menus: ["operations"], edit: false,master_unit_id:previousManager.master_unit_id }, adminCookie)).json();
      assert.equal((await call(`/admin/users/${staff.id}/group`, "PUT", { group_id: group.id }, adminCookie)).status, 200);
      assert.equal((await call(modulePath, "GET", undefined, staffCookie)).status, 403);
      assert.equal((await call(operations, "GET", undefined, staffCookie)).status, 200);
      assert.equal((await call(operations, "PUT", baseline, staffCookie)).status, 403);

      const googleStart = await call("/auth/google/start", "POST");
      const flowCookie = cookieOf(googleStart, "sw_google");
      const authUrl = new URL((await googleStart.json()).url);
      assert.equal(authUrl.hostname, "accounts.google.com");
      assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
      const nonce = authUrl.searchParams.get("nonce");
      t.mock.method(OAuth2Client.prototype, "getToken", async () => ({ tokens: { id_token: "synthetic-id-token" } }));
      t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({
        getPayload: () => ({ sub: "fixture-google-subject", email: staff.email, email_verified: true, hd: "pmo.test", nonce }),
      }));
      const callback = `/auth/google/callback?code=fixture&state=${authUrl.searchParams.get("state")}`;
      const accepted = await call(callback, "GET", undefined, flowCookie);
      assert.equal(accepted.headers.get("location"), origin);
      assert.ok(cookieOf(accepted, "sw_session"));
      assert.match((await call(callback, "GET", undefined, flowCookie)).headers.get("location") || "", /google_error/);

      const realFetch = globalThis.fetch;
      let simproRows = [{ ...projectInput, code: "SIM-1", name: "SIMPRO project" }];
      t.mock.method(globalThis, "fetch", async (target: Parameters<typeof fetch>[0], options?: RequestInit) => {
        if (String(target) !== "https://simpro.example.test/projects") return realFetch(target, options);
        assert.equal(new Headers(options?.headers).get("authorization"), "Bearer fixture-bearer");
        assert.equal(options?.redirect, "error");
        return Response.json({ projects: simproRows });
      });
      const syncPreview = async () => (await call("/admin/simpro/preview", "POST", {}, adminCookie)).json();
      const apply = (digest: string) => call("/admin/simpro/apply", "POST", { digest }, adminCookie);
      const preview = await syncPreview();
      assert.equal(preview.rows[0].action, "create");
      assert.equal((await apply(preview.digest)).status, 200);
      assert.equal((await syncPreview()).rows[0].action, "unchanged");
      simproRows = [{ ...simproRows[0], name: "Updated from feed" }];
      assert.equal((await apply(preview.digest)).status, 409);
      assert.equal((await apply((await syncPreview()).digest)).status, 200);
      assert.equal((await pool.query("SELECT name FROM projects WHERE code='SIM-1'")).rows[0].name, "Updated from feed");

      await t.test("C316 logical deletion revokes sessions and preserves references; groups with members cannot be removed", async()=>{
        const root="/v1/workspace";
        const remove=(path:string,cookie=adminCookie)=>call(root+path,"DELETE",undefined,cookie);
        const occupied=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('C316 occupied',ARRAY['projects'],false,false,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id")).rows[0].id;
        const empty=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('C316 empty',ARRAY['projects'],false,false,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id")).rows[0].id;
        const victim=(await pool.query("INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES('c316@pmo.test','C316 Fixture',$1,'pm',$2,(SELECT master_unit_id FROM access_groups WHERE id=$2)) RETURNING id,email",[hash,occupied])).rows[0];
        const victimCookie=await login(victim.email);
        const historicalProject=(await pool.query("SELECT id FROM projects WHERE code='SIM-1'")).rows[0].id;
        await pool.query("INSERT INTO project_members(project_id,user_id) VALUES($1,$2)",[historicalProject,victim.id]);
        const masterId=(await pool.query("INSERT INTO master_entries(kind,name,user_id) VALUES('sales','C316 Fixture',$1) RETURNING id",[victim.id])).rows[0].id;
        await pool.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'c316.fixture',$2)",[victim.id,historicalProject]);
        assert.equal((await remove("/users/"+victim.id,staffCookie)).status,403);
        assert.equal((await remove("/groups/"+empty,"")).status,401);
        const badOrigin=await realFetch(url+"/api"+root+"/users/"+victim.id,{method:"DELETE",headers:{Origin:"https://invalid.example.test",Cookie:adminCookie}});
        assert.equal(badOrigin.status,403);
        assert.equal((await remove("/users/"+admin.id)).status,403);
        assert.equal((await remove("/users/"+admin.id.toUpperCase())).status,403);
        assert.equal((await remove("/groups/workspace-super-admin")).status,403);
        assert.equal((await remove("/groups/workspace-admin")).status,403);
        assert.equal((await remove("/groups/"+occupied)).status,409);
        assert.equal((await remove("/users/"+victim.id)).status,200);
        assert.equal((await call("/auth/me","GET",undefined,victimCookie)).status,401);
        const stored=(await pool.query("SELECT active,role,access_group_id FROM users WHERE id=$1",[victim.id])).rows[0];
        assert.deepEqual(stored,{active:false,role:"pm",access_group_id:occupied});
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM sessions WHERE user_id=$1",[victim.id])).rows[0].n,0);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM project_members WHERE project_id=$1 AND user_id=$2",[historicalProject,victim.id])).rows[0].n,1);
        assert.equal((await pool.query("SELECT user_id FROM master_entries WHERE id=$1",[masterId])).rows[0].user_id,victim.id);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND action='c316.fixture'",[victim.id])).rows[0].n,1);
        const directory=await (await call(root,"GET",undefined,adminCookie)).json();
        assert.ok(!directory.people.some((person:{id:string})=>person.id===victim.id));
        assert.equal((await remove("/groups/"+occupied)).status,409,"inactive members still protect the group");
        assert.equal((await remove("/groups/"+empty)).status,200);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM access_groups WHERE id=$1",[empty])).rows[0].n,0);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND ((action='user.deleted' AND resource_id=$2) OR (action='group.deleted' AND resource_id=$3))",[admin.id,victim.id,empty])).rows[0].n,2);
        assert.equal((await remove("/users/"+victim.id)).status,400);
        assert.equal((await call("/auth/me","GET",undefined,adminCookie)).status,200);
      });
    } finally {
      await app.close();
      await pool.end();
      await database.query(`DROP SCHEMA ${schema} CASCADE`);
      await database.end();
    }
  });
