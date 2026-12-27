import {configureFixtureAccess} from './explicit-access-fixture.js';
import "dotenv/config";
import {createServer} from "node:net";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname, basename, join } from "node:path";
import argon2 from "argon2";
import { createApp } from "../src/app.js";
import { migrate } from "../src/migrate.js";
test(
  "administration and document lifecycle enforce RBAC, password change, last admin, versions and verification",
  { skip: !process.env.DATABASE_URL },
  async () => {
    const schema = `test_${randomUUID().replaceAll("-", "")}`,
      db = new Pool({ connectionString: process.env.DATABASE_URL });
    await db.query(`CREATE SCHEMA ${schema}`);
    const pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        options: `-c search_path=${schema},public`,
      }),
      folder = await mkdtemp(join(tmpdir(), "pmo-documents-test-")),
      original = process.env.STORAGE_DIR;
    process.env.STORAGE_DIR = folder;
    const app = await createApp(pool);
    try {
      await migrate(pool);
    await configureFixtureAccess(pool);
      const hash = await argon2.hash("test-password-original", {
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
      await pool.query(
        "INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES('admin@docs.test','Admin',$1,'admin',NULL,NULL),('viewer@docs.test','Viewer',$1,'viewer',(SELECT id FROM access_groups WHERE name='Synthetic viewer'),(SELECT id FROM master_units WHERE code='PMO')),('pm@docs.test','PM',$1,'pm',(SELECT id FROM access_groups WHERE name='Synthetic pm'),(SELECT id FROM master_units WHERE code='PMO'))",
        [hash],
      );
      await app.listen(0, "127.0.0.1");
      const base = await app.getUrl(),
        origin = process.env.APP_ORIGIN || "http://localhost:3000";
      const call = (
        path: string,
        method = "GET",
        body?: unknown,
        cookie = "",
      ) =>
        fetch(base + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            Cookie: cookie,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      async function login(email: string, password = "test-password-original") {
        const r = await call("/auth/login", "POST", { email, password });
        assert.equal(r.status, 200);
        return r.headers.get("set-cookie")!.split(";")[0];
      }
      const admin = await login("admin@docs.test"),
        viewer = await login("viewer@docs.test"),
        pm = await login("pm@docs.test");
      assert.equal(
        (await call("/admin/users", "GET", undefined, viewer)).status,
        403,
      );
      const self = (await pool.query("SELECT * FROM users WHERE role='admin'"))
        .rows[0];
      assert.equal(
        (
          await call(
            `/admin/users/${self.id}`,
            "PATCH",
            {
              email: self.email,
              name: self.name,
              role: "viewer",
              active: true,
            },
            admin,
          )
        ).status,
        409,
      );
      const denied=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id,master_unit_id")).rows[0];
      const created = await call(
        "/admin/users",
        "POST",
        {
          email: "new@docs.test",
          name: "New PM",
          master_unit_id: denied.master_unit_id,
          access_group_id: denied.id,
          role: "pm",
          active: true,
          password: "temporary-password-value",
        },
        admin,
      );
      assert.equal(created.status, 201);
      const person = (await created.json()) as { id: string };
      let newCookie = await login("new@docs.test", "temporary-password-value");
      assert.equal(
        (await call("/projects", "GET", undefined, newCookie)).status,
        403,
      );
      assert.equal(
        (
          await call(
            "/auth/password",
            "POST",
            {
              current_password: "temporary-password-value",
              password: "new-strong-password-value",
            },
            newCookie,
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/auth/me", "GET", undefined, newCookie)).status,
        401,
      );
      newCookie = await login("new@docs.test", "new-strong-password-value");
      const deniedProjects=await call("/projects", "GET", undefined, newCookie);
      assert.equal(deniedProjects.status,200);
      assert.deepEqual((await deniedProjects.json()).projects,[]);
      const group=(await pool.query("SELECT id FROM access_groups WHERE name='Synthetic pm'")).rows[0];
      assert.equal((await call('/admin/users/'+person.id+'/group','PUT',{group_id:group.id},admin)).status,200);
      assert.equal((await call('/projects','GET',undefined,newCookie)).status,200);
      const p = (await (
        await call(
          "/projects",
          "POST",
          {
            code: "DOC-1",
            name: "Document project",
            customer: "Customer",
            start_date: "2026-11-17",
            end_date: "2026-12-17",
          },
          admin,
        )
      ).json()) as { id: string };
      const viewerId = (
        await pool.query("SELECT id FROM users WHERE role='viewer'")
      ).rows[0].id;
      assert.equal(
        (
          await call(
            `/projects/${p.id}/members`,
            "POST",
            { user_id: viewerId },
            admin,
          )
        ).status,
        201,
      );
      const upload = (
        content: Buffer,
        cookie = admin,
        type = "application/pdf",
        name = "test.pdf",
        root = "",
      ) =>
        fetch(
          `${base}/api/projects/${p.id}/documents${root ? "?root_id=" + root : ""}`,
          {
            method: "POST",
            headers: {
              Origin: origin,
              Cookie: cookie,
              "Content-Type": type,
              "X-File-Name": encodeURIComponent(name),
            },
            body: new Uint8Array(content),
          },
        );
      const pdf = Buffer.from(
        "%PDF-1.4\nSynthetic fixture for authorization only.",
      );
      assert.equal((await upload(pdf, viewer)).status, 403);
      assert.equal((await upload(Buffer.from("<script>"), admin)).status, 400);
      assert.equal(
        (await upload(pdf, admin, "image/png", "x.png")).status,
        400,
      );
      assert.equal(
        (await upload(pdf, admin, "application/pdf", "../secret.pdf")).status,
        400,
      );
      const bookPath="/v1/documents/logbook/logbook-"+p.id+"-W1";
      const quotaEntry={id:randomUUID(),date:"2026-12-03",activity:"Uji kuota",owner:"",result:"",
        files:[{id:randomUUID(),name:"tes.pdf",data:pdf.toString("base64")}]};
      const book={projectId:p.id,week:1,entries:[quotaEntry]};
      process.env.UPLOAD_FILES_PER_HOUR="1";
      try {
        assert.equal((await call(bookPath,"PUT",{data:book,version:0},admin)).status,200);
        assert.equal((await call(bookPath,"PUT",{data:book,version:1},admin)).status,200);
        const blocked=await upload(pdf);
        assert.equal(blocked.status,429);
        assert.ok(Number(blocked.headers.get("Retry-After"))>0);
        const {rows:[stored]}=await pool.query("SELECT attachment_bytes FROM workspace_documents WHERE id=$1",["logbook-"+p.id+"-W1"]);
        assert.equal(Number(stored.attachment_bytes),pdf.length);
      } finally { delete process.env.UPLOAD_FILES_PER_HOUR; }
      const planData={version:2,project:{id:p.id,start:'2026-11-17'},phases:[{uid:'phase',name:'QA phase',items:[{uid:'qa-wbs',name:'WBS test',w:100}]}],report:{kendala:[{id:'K-001',wk:0,uid:'qa-wbs',uraian:'Legacy untouched'},{id:'K-001',wk:2,uid:'qa-wbs',uraian:'Legacy untouched'},{id:'K-002',wk:0,uid:'qa-wbs',uraian:'Legacy untouched'}],weeks:{0:{ket:'<p>Old note</p>',note:{'qa-wbs':{done:'Old WBS note',next:'Next'}}}}}};
      assert.equal((await call('/v1/documents/operations/'+p.id,'PUT',{version:0,data:planData},admin)).status,200);
      const issue={...quotaEntry,type:'Issue',wbsUid:'qa-wbs',wbsCode:'forged',wbsName:'forged',category:'Technical',impact:'High',targetDate:'2026-12-10',status:'Open',followup:'Resolve'};
      const savedIssue=await call(bookPath,'PUT',{version:2,data:{...book,entries:[issue]}},admin);
      assert.equal(savedIssue.status,200);
      const savedIssueBody=await savedIssue.json();
      assert.equal(savedIssueBody.data.entries[0].wbsCode,'1.1');
      assert.equal(savedIssueBody.data.entries[0].wbsName,'WBS test');
      assert.equal(savedIssueBody.data.entries[0].files[0].data,quotaEntry.files[0].data);
      assert.equal((await call(bookPath,'PUT',{version:3,data:{...book,entries:[{...issue,wbsUid:'foreign-wbs'}]}},admin)).status,400);
      assert.equal((await call(bookPath,'PUT',{version:2,data:{...book,entries:[issue]}},admin)).status,409);
      const historyPath='/v1/documents/logbook/by-project/'+p.id;
      const historyResponse=await call(historyPath,'GET',undefined,admin);
      assert.equal(historyResponse.status,200);
      const history=await historyResponse.json();
      assert.equal(history.length,1);
      assert.equal(history[0].week,1);
      assert.equal(history[0].entry.status,'Open');
      assert.equal(history[0].entry.files,undefined);
      assert.equal((await call(historyPath,'GET',undefined,newCookie)).status,403);
      const updatedIssue=await call(bookPath,'PUT',{version:3,data:{...book,entries:[{...issue,status:'Done'}]}},admin);
      assert.equal(updatedIssue.status,200);
      assert.equal((await (await call(historyPath,'GET',undefined,admin)).json())[0].entry.status,'Done');
      assert.deepEqual((await (await call('/v1/documents/operations/'+p.id,'GET',undefined,admin)).json()).data.report.kendala,planData.report.kendala);
      const originPath='/v1/documents/logbook/logbook-'+p.id+'-W0';
      const override={id:randomUUID(),legacyKey:'issue:K-001',date:'2026-11-17',activity:'Edited legacy',owner:'',result:'New detail',wbsUid:'qa-wbs',type:'Issue',status:'Open'};
      const originBook={projectId:p.id,week:0,entries:[override]};
      assert.equal((await call(originPath,'PUT',{version:0,data:{...originBook,entries:[{...override,legacyKey:'issue:FORGED'}]}},admin)).status,400);
      const createdOverride=await call(originPath,'PUT',{version:0,data:originBook},admin);
      assert.equal(createdOverride.status,200);
      const storedOverride=await createdOverride.json();
      assert.equal(storedOverride.data.entries[0].legacyKey,'issue:K-001');
      assert.equal((await call(bookPath,'PUT',{version:4,data:{...book,entries:[{...override,id:randomUUID()}]}},admin)).status,409);
      assert.equal((await call(originPath,'PUT',{version:1,data:{...originBook,entries:[]}},admin)).status,409);
      const noteOverride={id:randomUUID(),legacyKey:'note:0:wbs:qa-wbs',date:'2026-11-17',activity:'Changed WBS note',owner:'',result:'Updated',wbsUid:'qa-wbs'};
      assert.equal((await call(originPath,'PUT',{version:1,data:{...originBook,entries:[override,noteOverride]}},admin)).status,200);
      assert.equal((await call(originPath,'PUT',{version:2,data:{...originBook,entries:[noteOverride],legacyDeleted:['issue:K-001']}},admin)).status,200);
      // Omitting an old tombstone on later saves does not resurrect the source.
      assert.equal((await call(originPath,'PUT',{version:3,data:{...originBook,entries:[noteOverride]}},admin)).status,200);
      const regularPath='/v1/documents/logbook/logbook-'+p.id+'-W4';
      const regular={...quotaEntry,id:randomUUID(),date:'2026-12-15',activity:'Ordinary historic note',type:'Aktivitas'};
      assert.equal((await call(regularPath,'PUT',{version:0,data:{projectId:p.id,week:4,entries:[regular]}},admin)).status,200);
      const projectIndex=await call('/v1/documents/logbook/project-index/'+p.id,'GET',undefined,admin);
      assert.equal(projectIndex.status,200);
      const indexData=await projectIndex.json();
      const originIndex=indexData.find((row:{week:number})=>row.week===0);
      const regularIndex=indexData.find((row:{week:number})=>row.week===4).entries[0];
      assert.equal(regularIndex.activity,'Ordinary historic note');
      assert.equal(regularIndex.createdBy,self.id);
      const {rows:[ownGroup]}=await pool.query("INSERT INTO access_groups(name,menus,data_scope,can_edit,permissions,master_unit_id) VALUES('Operations only',ARRAY['operations'],'assigned',true,'{\"operations\":[\"read\",\"create\",\"update\",\"delete\"]}'::jsonb,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id");
      const {rows:[ownUser]}=await pool.query("INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES('owner-log@docs.test','Log owner',$1,'pm',$2,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id",[hash,ownGroup.id]);
      await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[p.id,ownUser.id]);
      const ownCookie=await login('owner-log@docs.test');
      assert.equal((await call('/v1/projects/catalog','GET',undefined,ownCookie)).status,200);
      const ownProject={name:'Document project updated',customer:'Customer',pm:null,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:'2026-11-17',end:'2026-12-17',value:null,resource:null,billing:'',notes:''};
      assert.equal((await call('/v1/projects/'+p.id,'PATCH',ownProject,ownCookie)).status,200);
      assert.equal((await call('/v1/projects/'+p.id,'PATCH',{...ownProject,name:'Document project'},ownCookie)).status,200);
      assert.equal((await call('/v1/projects/'+randomUUID(),'PATCH',ownProject,ownCookie)).status,403);
      const mixed=await (await call(regularPath,'GET',undefined,ownCookie)).json();
      const ownEntry={id:randomUUID(),date:'2026-12-16',activity:'Own activity',owner:'',result:'',createdBy:self.id};
      const added=await call(regularPath,'PUT',{version:mixed.version,data:{...mixed.data,entries:[...mixed.data.entries,ownEntry]}},ownCookie);
      assert.equal(added.status,200);
      const addedBook=await added.json();
      assert.equal(addedBook.data.entries[1].createdBy,ownUser.id,'Client cannot forge author');
      const {rows:[ownUnit]}=await pool.query("SELECT master_unit_id FROM access_groups WHERE id=$1",[ownGroup.id]);
      const permissionSave=await call('/v1/workspace/groups/'+ownGroup.id,'PUT',{name:'Operations only',unitId:ownUnit.master_unit_id,menus:['operations'],edit:true,approve:false,dataScope:'assigned',pmoAuthority:'none',permissions:{operations:['read','delete']}},admin);
      assert.equal(permissionSave.status,200,'Role Access can save Log Book deletion independently');
      assert.equal((await call(regularPath,'PUT',{version:addedBook.version,data:{...addedBook.data,entries:[ownEntry]}},ownCookie)).status,403);
      assert.equal((await call(regularPath,'DELETE',undefined,ownCookie)).status,403);
      assert.equal((await call(regularPath,'PUT',{version:addedBook.version,data:{...addedBook.data,entries:[{...addedBook.data.entries[0],activity:'Unauthorized edit'}]}},ownCookie)).status,403);
      assert.equal((await call(regularPath,'PUT',{version:addedBook.version,data:{...addedBook.data,entries:[addedBook.data.entries[0]]}},ownCookie)).status,200);
      assert.deepEqual(regularIndex.fileRefs,regular.files.map(({id,name})=>({id,name})));
      assert.equal(regularIndex.files,undefined);
      assert.equal((await (await call(regularPath,'GET',undefined,admin)).json()).data.entries[0].files[0].data,regular.files[0].data);
      assert.deepEqual(originIndex.legacyDeleted,['issue:K-001']);
      assert.equal((await call(originPath,'DELETE',undefined,admin)).status,409);
      assert.equal(originIndex.entries[0].legacyKey,noteOverride.legacyKey);
      assert.equal(originIndex.entries[0].files,undefined);
      assert.equal((await call('/v1/documents/logbook/project-index/'+p.id,'GET',undefined,newCookie)).status,403);
      assert.deepEqual((await (await call('/v1/documents/operations/'+p.id,'GET',undefined,admin)).json()).data.report,planData.report);
      process.env.UPLOAD_GLOBAL_BYTES = "1";
      try { assert.equal((await upload(pdf)).status,429); }
      finally { delete process.env.UPLOAD_GLOBAL_BYTES; }
      const scanner = createServer(socket => {
        socket.once("data", () => socket.end("stream: Synthetic-Test FOUND\0"));
      });
      await new Promise<void>(resolve => scanner.listen(0,"127.0.0.1",resolve));
      const settings = ["CLAMAV_ENABLED","CLAMAV_HOST","CLAMAV_PORT"] as const;
      const originalScan = settings.map(key => process.env[key]);
      try {
        process.env.CLAMAV_ENABLED = "true";
        process.env.CLAMAV_HOST = "127.0.0.1";
        process.env.CLAMAV_PORT = String((scanner.address() as {port:number}).port);
        assert.equal((await upload(pdf)).status,422);
        const {rows:[quarantine]} = await pool.query("SELECT id,status,storage_key FROM documents WHERE scan_state='infected'");
        assert.equal(quarantine.status,"failed");
        assert.equal(quarantine.storage_key,"quarantine/"+quarantine.id+".pdf");
        assert.deepEqual(await readFile(join(folder,quarantine.storage_key)),pdf);
        await assert.rejects(readFile(join(folder,quarantine.id+".pdf")),{code:"ENOENT"});
        assert.equal((await call("/documents/"+quarantine.id+"/file","GET",undefined,admin)).status,403);
        await new Promise<void>(resolve => scanner.close(()=>resolve()));
        assert.equal((await upload(pdf)).status,503);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM documents WHERE status='queued'")).rows[0].n,0);
      } finally {
        if(scanner.listening) scanner.close();
        settings.forEach((key,i) => {
          if(originalScan[i]===undefined) delete process.env[key];
          else process.env[key]=originalScan[i];
        });
      }
      const firstResponse = await upload(pdf);
      assert.equal(firstResponse.status, 201);
      const first = (await firstResponse.json()) as { id: string };
      const logbookPath = `/projects/${p.id}/modules/operations`;
      const entry = {
        id: randomUUID(),
        week: 1,
        date: "2026-11-20",
        activity: "Review bukti UAT",
        owner: "PM",
        result: "Bukti dilampirkan.",
        attachments: [{ id: first.id.toUpperCase(), name: "Nama dari workbook.pdf" }],
      };
      const draft = { phases: [], issues: [], reports: {}, logbook: [entry] };
      const store = (data: typeof draft, version = 0, cookie = admin) =>
        call(logbookPath, "PUT", { version, data }, cookie);
      assert.equal((await store(draft, 0, viewer)).status, 403);
      assert.equal((await store({ ...draft, logbook: [{ ...entry, week: 259 }] })).status, 400);
      assert.equal((await store({ ...draft, logbook: [{ ...entry, attachments: [{ id: randomUUID(), name: "Tidak ada.pdf" }] }] })).status, 400);
      const stored = await store(draft);
      assert.equal(stored.status, 200, await stored.clone().text());
      const canonical = await (await call(logbookPath, "GET", undefined, viewer)).json();
      assert.deepEqual(canonical.data.logbook[0].attachments, [{ id: first.id, name: "test.pdf" }]);
      assert.equal((await store(draft)).status, 409);
      assert.equal((await call(`/documents/${first.id}`, "DELETE", undefined, admin)).status, 409);
      assert.equal((await store({ ...draft, logbook: [] }, canonical.version)).status, 200);
      assert.equal(
        (await call(`/documents/${first.id}`, "GET", undefined, pm)).status,
        403,
      );
      const memberPm = (
        await pool.query("SELECT id FROM users WHERE email='pm@docs.test'")
      ).rows[0].id;
      assert.equal(
        (
          await call(
            `/projects/${p.id}/members`,
            "POST",
            { user_id: memberPm },
            admin,
          )
        ).status,
        201,
      );
      assert.equal(
        (
          await call(
            `/projects/${p.id}`,
            "PATCH",
            {
              code: "DOC-1",
              name: "Unauthorized edit",
              customer: "Customer",
              start_date: "2026-11-17",
              end_date: "2026-12-17",
            },
            pm,
          )
        ).status,
        403,
      );
      assert.equal(
        (await call(`/projects/${p.id}`, "DELETE", undefined, pm)).status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/users/${person.id}/password`,
            "POST",
            { password: "replacement-temporary-password" },
            admin,
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/auth/me", "GET", undefined, newCookie)).status,
        401,
      );
      const download = await call(
        `/documents/${first.id}/file`,
        "GET",
        undefined,
        viewer,
      );
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
      const versions = await Promise.all([
        upload(pdf, admin, "application/pdf", "v2.pdf", first.id),
        upload(pdf, admin, "application/pdf", "v3.pdf", first.id),
      ]);
      assert.deepEqual(
        versions.map((r) => r.status),
        [201, 201],
      );
      const v = await pool.query(
        "SELECT version_number FROM documents WHERE coalesce(root_id,id)=$1 ORDER BY version_number", [first.id],
      );
      assert.deepEqual(
        v.rows.map((x) => x.version_number),
        [1, 2, 3],
      );
      assert.equal(
        (
          await call(
            `/documents/${first.id}/verify`,
            "PUT",
            {
              revision: 0,
              category: "bast",
              fields: { number: "001" },
              notes: "Checked",
            },
            admin,
          )
        ).status,
        409,
      );
      await pool.query(
        "UPDATE documents SET status='needs_review',revision=1,raw_text='BAST Synthetic reference' WHERE id=$1",
        [first.id],
      );
      assert.equal(
        (
          await call(
            `/documents/${first.id}/verify`,
            "PUT",
            {
              revision: 1,
              category: "bast",
              fields: { document_number: "BAST-001" },
              notes: "Compared with original",
            },
            viewer,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            `/documents/${first.id}/verify`,
            "PUT",
            {
              revision: 1,
              category: "bast",
              fields: { document_number: "BAST-001" },
              notes: "Compared with original",
            },
            admin,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call(
            `/documents/${first.id}/verify`,
            "PUT",
            { revision: 1, category: "bast", fields: {}, notes: "duplicate" },
            admin,
          )
        ).status,
        409,
      );
      const search = (await (
        await call(
          `/projects/${p.id}/documents?q=Synthetic`,
          "GET",
          undefined,
          viewer,
        )
      ).json()) as { documents: unknown[] };
      assert.equal(search.documents.length, 1);
      assert.equal(
        (await call(`/documents/${first.id}`, "DELETE", undefined, admin))
          .status,
        200,
      );
      assert.equal(
        (await call(`/documents/${first.id}/file`, "GET", undefined, viewer))
          .status,
        403,
      );
      assert.equal(
        (await call(`/projects/${p.id}`, "DELETE", undefined, admin)).status,
        200,
      );
      assert.equal(
        (await call(`/projects/${p.id}/documents`, "GET", undefined, admin))
          .status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/archives/${p.id}/restore`,
            "POST",
            undefined,
            admin,
          )
        ).status,
        201,
      );
      // C326 v107: normal restore, idempotence, name conflict, authorization and missing ID.
      const restorePath = `/admin/archives/${p.id}/restore`;
      const archivedAt = async () =>
        (await pool.query("SELECT archived_at FROM projects WHERE id=$1", [p.id]))
          .rows[0].archived_at;
      const restoredCount = async () =>
        (await pool.query(
          "SELECT count(*)::int AS n FROM audit_logs WHERE action='project.restored' AND resource_id=$1",
          [p.id],
        )).rows[0].n;
      assert.equal(await archivedAt(), null);
      assert.equal(await restoredCount(), 1);
      assert.equal((await call(restorePath, "POST", undefined, admin)).status, 201);
      assert.equal(await restoredCount(), 1);
      assert.equal((await call(`/projects/${p.id}`, "DELETE", undefined, admin)).status, 200);
      const archivedBeforeConflict = await archivedAt();
      assert.ok(archivedBeforeConflict);
      // A differently cased, space-padded name must still conflict.
      const { rows: [duplicate] } = await pool.query(
        "INSERT INTO projects(code,name,customer,start_date,end_date,manager_id) SELECT 'DOC-CONFLICT','  dOcUmEnT pRoJeCt  ',customer,start_date,end_date,manager_id FROM projects WHERE id=$1 RETURNING id",
        [p.id],
      );
      const conflict = await call(restorePath, "POST", undefined, admin);
      assert.equal(conflict.status, 409);
      assert.match((await conflict.json()).message, /nama yang sama.*proyek aktif/i);
      assert.deepEqual(await archivedAt(), archivedBeforeConflict);
      assert.equal(await restoredCount(), 1);
      for (const cookie of [viewer, pm]) {
        assert.equal((await call(restorePath, "POST", undefined, cookie)).status, 403);
      }
      assert.equal(
        (await call(`/admin/archives/${randomUUID()}/restore`, "POST", undefined, admin)).status,
        404,
      );
      assert.deepEqual(await archivedAt(), archivedBeforeConflict);
      assert.equal(await restoredCount(), 1);
      assert.equal((await call(`/projects/${duplicate.id}`, "DELETE", undefined, admin)).status, 200);
      assert.equal((await call(restorePath, "POST", undefined, admin)).status, 201);
      assert.equal(await archivedAt(), null);
      assert.equal(await restoredCount(), 2);
      assert.equal((await call(restorePath, "POST", undefined, admin)).status, 201);
      assert.equal(await restoredCount(), 2);
      assert.ok(
        (
          await pool.query(
            "SELECT count(*) FROM audit_logs WHERE action LIKE 'document.%'",
          )
        ).rows[0].count >= 5,
      );
    } finally {
      await app.close();
      await pool.end();
      assert.match(schema, /^test_[a-f0-9]{32}$/);
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.end();
      process.env.STORAGE_DIR = original;
      assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
      assert.ok(basename(folder).startsWith("pmo-documents-test-"));
      await rm(folder, { recursive: true, force: true });
    }
  },
);
