import "dotenv/config";
import {readdir} from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import argon2 from "argon2";
import { createApp } from "../src/app.js";
import { migrate } from "../src/migrate.js";
import type { Operations } from "../src/pmo-models.js";

test(
  "PMO: migrations, project isolation, optimistic concurrency, baseline, review/final locks and carry-forward",
  { skip: !process.env.DATABASE_URL },
  async () => {
    const schema = `test_${randomUUID().replaceAll("-", "")}`,
      database = new Pool({ connectionString: process.env.DATABASE_URL });
    await database.query(`CREATE SCHEMA ${schema}`);
    const pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        options: `-c search_path=${schema},public`,
      }),
      app = await createApp(pool);
    try {
      await migrate(pool);
      await migrate(pool);
      const migrations=(await readdir(new URL("../../database/",import.meta.url))).filter(name=>/^\d+.*\.sql$/.test(name)).sort();
      const applied=await pool.query("SELECT name FROM schema_migrations ORDER BY name");
      assert.deepEqual(applied.rows.map(row=>row.name),migrations);
      const hash = await argon2.hash("correct-pmo-test-password", {
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
      for (const role of ["admin", "pm", "viewer"])
        await pool.query(
          "INSERT INTO users(email,name,password_hash,role) VALUES($1,$2,$3,$2)",
          [`${role}@pmo.test`, role, hash],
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
        fetch(`${base}/api${path}`, {
          method,
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            Cookie: cookie,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      async function login(role: string) {
        const response = await call("/auth/login", "POST", {
          email: `${role}@pmo.test`,
          password: "correct-pmo-test-password",
        });
        assert.equal(response.status, 200);
        return response.headers.get("set-cookie")!.split(";")[0];
      }
      const admin = await login("admin"),
        pm = await login("pm"),
        viewer = await login("viewer");
      const p = (await (
        await call(
          "/projects",
          "POST",
          {
            code: "PMO-1",
            name: "Governance",
            customer: "Customer",
            start_date: "2026-11-17",
            end_date: "2026-12-31",
          },
          admin,
        )
      ).json()) as { id: string };
      const viewerId = (
        await pool.query("SELECT id FROM users WHERE role='viewer'")
      ).rows[0].id;
      await pool.query(
        "INSERT INTO project_members(project_id,user_id) VALUES($1,$2)",
        [p.id, viewerId],
      );
      assert.equal(
        (
          await call(
            `/projects/${p.id}/modules/operations`,
            "GET",
            undefined,
            pm,
          )
        ).status,
        403,
      );
      const empty = (await (
        await call(
          `/projects/${p.id}/modules/operations`,
          "GET",
          undefined,
          viewer,
        )
      ).json()) as { version: number };
      assert.equal(empty.version, 0);
      const task = {
        id: randomUUID(),
        name: "Development",
        weight: 100,
        start: 0,
        duration: 2,
        pattern: "even" as const,
        plan: [],
        actual: { 0: 25 },
      };
      const ops: Operations = {
        phases: [{ id: randomUUID(), name: "Delivery", tasks: [task] }],
        issues: [],
        reports: {},
      };
      const path = `/projects/${p.id}/modules/operations`;
      assert.equal(
        (await call(path, "PUT", { version: 0, data: ops }, viewer)).status,
        403,
      );
      assert.equal(
        (await call(path, "PUT", { version: 0, data: ops }, admin)).status,
        200,
      );
      assert.equal(
        (await pool.query("SELECT progress FROM projects WHERE id=$1", [p.id]))
          .rows[0].progress,
        25,
      );
      assert.equal(
        (await call(path, "PUT", { version: 0, data: ops }, admin)).status,
        409,
      );
      assert.equal(
        (
          await call(
            path,
            "PUT",
            { version: 1, data: { ...ops, baseline: ops.phases } },
            admin,
          )
        ).status,
        200,
      );
      const changed = structuredClone(ops);
      changed.phases[0].tasks[0].name = "Changed name";
      changed.baseline = changed.phases;
      const updated = (await (
        await call(path, "PUT", { version: 2, data: changed }, admin)
      ).json()) as { data: Operations };
      assert.equal(updated.data.baseline![0].tasks[0].name, "Development");
      const concurrent = await Promise.all([
        call(path, "PUT", { version: 3, data: changed }, admin),
        call(path, "PUT", { version: 3, data: changed }, admin),
      ]);
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      const invalid = structuredClone(ops);
      invalid.phases[0].tasks[0].weight = 50;
      assert.equal(
        (await call(path, "PUT", { version: 4, data: invalid }, admin)).status,
        400,
      );
      assert.equal(
        (
          await call(
            `/projects/${p.id}/metadata`,
            "PATCH",
            {
              pillar: "Application",
              sub_pillar: "Banking",
              revenue_forecast: 1000,
              revenue_actual: 400,
            },
            admin,
          )
        ).status,
        200,
      );
      const moderatorId=(await pool.query("SELECT id FROM users WHERE role='admin'")).rows[0].id;
      const meetingInfo = {
        moderatorId,
        title: "Weekly governance",
        date: "2026-11-23",
        moderator: "Moderator",
        notulis: "Notulis",
        participants: "PMO",
        notes: "",
      };
      const noModerator=await call("/meetings","POST",{title:"Rapat tanpa moderator",date:"2026-11-22",notes:"",project_ids:[p.id]},admin);
      assert.equal(noModerator.status,201);
      const optionalMeeting=await noModerator.json();
      assert.equal(optionalMeeting.moderator_id,null);
      assert.equal(optionalMeeting.participants,"");
      assert.equal((await call("/meetings","POST",{...meetingInfo,moderatorId:randomUUID(),project_ids:[p.id]},admin)).status,400);
      const meeting = (await (
        await call(
          "/meetings",
          "POST",
          { ...meetingInfo, project_ids: [p.id], previous_id: null },
          admin,
        )
      ).json()) as { id: string };
      const mp = `/meetings/${meeting.id}`;
      const createdMeeting=await (await call(mp,"GET",undefined,admin)).json();
      assert.equal(createdMeeting.moderator,"admin");
      assert.equal(createdMeeting.moderator_id,moderatorId);
      assert.equal((await call("/meetings","POST",{...meetingInfo,project_ids:[p.id]},admin)).status,409);
      assert.equal((await call(mp+"/executive-memo","GET",undefined,admin)).status,409);
      assert.equal((await call(mp, "GET", undefined, pm)).status, 403);
      assert.equal((await call(mp, "GET", undefined, viewer)).status, 200);
      assert.equal(
        (await call(`${mp}/finalize`, "POST", { version: 1 }, admin)).status,
        400,
      );
      assert.equal(
        (
          await call(
            `${mp}/reviews/${p.id}`,
            "PUT",
            {
              version: 1,
              review: {
                review: "updated",
                health: "on_track",
                summary: "",
                items: [],
                actions: [],
              },
            },
            admin,
          )
        ).status,
        400,
      );
      const review = {
        review: "updated",
        health: "on_track",
        summary: "Delivery accepted",
        items: [],
        actions: [
          {
            id: randomUUID(),
            text: "Prepare release",
            pic: "PM",
            due: "2026-12-01",
            status: "in_progress",
            side: "internal",
          },
          {
            id: randomUUID(),
            text: "Completed action",
            pic: "QA",
            due: "2026-11-23",
            status: "done",
            side: "internal",
          },
        ],
      };
      assert.equal(
        (
          await call(
            `${mp}/reviews/${p.id}`,
            "PUT",
            { version: 1, review },
            admin,
          )
        ).status,
        200,
      );
      assert.equal(
        (await call(`${mp}/finalize`, "POST", { version: 2 }, viewer)).status,
        403,
      );
      // A draft may predate moderator deactivation. Validate the stored UUID at finalization.
      await pool.query("UPDATE corporate_meetings SET moderator_id=$2 WHERE id=$1",[meeting.id,viewerId]);
      await pool.query("UPDATE users SET active=false WHERE id=$1",[viewerId]);
      assert.equal((await call(mp+"/finalize","POST",{version:2},admin)).status,400);
      assert.equal((await pool.query("SELECT status FROM corporate_meetings WHERE id=$1",[meeting.id])).rows[0].status,"draft");
      await pool.query("UPDATE users SET active=true WHERE id=$1",[viewerId]);
      await pool.query("UPDATE corporate_meetings SET moderator_id=$2 WHERE id=$1",[meeting.id,moderatorId]);
      assert.equal(
        (await call(`${mp}/finalize`, "POST", { version: 2 }, admin)).status,
        201,
      );
      // G5.11 comprehensive parity audit: hash the actual stored final archive
      // rather than API serialization or a rerendered PDF/Word document.
      // Include every persisted field and order child records by stable keys.
      const storedArchiveHashes=async()=>{
        const {rows:[stored]}=await pool.query<{archive_payload:string;memo_payload:string}>(`
          SELECT jsonb_build_object(
            'meeting',to_jsonb(m),
            'projects',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.project_id),'[]'::jsonb)
              FROM corporate_meeting_projects p WHERE p.meeting_id=m.id)
          )::text AS archive_payload,
          (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.source_version),'[]'::jsonb)
            FROM meeting_executive_memos e WHERE e.meeting_id=m.id)::text AS memo_payload
          FROM corporate_meetings m WHERE m.id=$1 AND m.status='final'
        `,[meeting.id]);
        assert.ok(stored,'Final meeting must exist in PostgreSQL');
        const digest=(value:string)=>createHash('sha256').update(value,'utf8').digest('hex');
        return {archive:digest(stored.archive_payload),memo:digest(stored.memo_payload)};
      };
      const finalHashesBeforeReopen=await storedArchiveHashes();
      assert.match(finalHashesBeforeReopen.archive,/^[a-f0-9]{64}$/);
      assert.equal(
        (await call(mp, "PATCH", { version: 3, info: meetingInfo }, admin))
          .status,
        409,
      );
      assert.equal(
        (
          await call(
            `${mp}/reviews/${p.id}`,
            "PUT",
            { version: 3, review },
            admin,
          )
        ).status,
        409,
      );
      assert.equal(
        (await call(mp, "DELETE", { version: 3 }, admin)).status,
        409,
      );
      const archive=await (await call(mp,"GET",undefined,admin)).json();
      assert.deepEqual(await storedArchiveHashes(),finalHashesBeforeReopen,'Reopening and rejected mutations must not rewrite final archive');
      const memoPath=mp+"/executive-memo";
      const memo=await (await call(memoPath,"POST",{version:3},admin)).json();
      assert.equal(memo.memo.sourceVersion,3);
      const hashesAfterMemo=await storedArchiveHashes();
      assert.equal(hashesAfterMemo.archive,finalHashesBeforeReopen.archive,'Memo creation must not modify the meeting archive');
      assert.notEqual(hashesAfterMemo.memo,finalHashesBeforeReopen.memo,'The initial memo must actually be persisted');
      // Mutations of the live project/master data cannot rewrite the final archive.
      await pool.query("UPDATE projects SET name='Renamed live project',customer='Changed customer',master_pm_name='Changed PM',contract_value=987654321 WHERE id=$1",[p.id]);
      await pool.query("UPDATE users SET name='Renamed moderator' WHERE id=$1",[moderatorId]);
      assert.deepEqual(await (await call(mp,"GET",undefined,admin)).json(),archive);
      assert.deepEqual(await (await call(memoPath,"GET",undefined,admin)).json(),memo);
      assert.deepEqual(await (await call(memoPath,"POST",{version:3},admin)).json(),memo);
      assert.equal((await call(memoPath,"POST",{version:2},admin)).status,409);
      assert.deepEqual(await storedArchiveHashes(),hashesAfterMemo,'Live edits, archive reopening and repeated memo access preserve stored hashes');
      const second = (await (
        await call(
          "/meetings",
          "POST",
          {
            ...meetingInfo,
            date: "2026-11-30",
            project_ids: [p.id],
            previous_id: meeting.id,
          },
          admin,
        )
      ).json()) as { id: string };
      const detail = (await (
        await call(`/meetings/${second.id}`, "GET", undefined, admin)
      ).json()) as {
        projects: {
          previous_notes: string;
          review: { review: string; actions: unknown[] };
        }[];
      };
      assert.match(detail.projects[0].previous_notes, /Delivery accepted/);
      assert.equal(detail.projects[0].review.review, "pending");
      assert.equal(detail.projects[0].review.actions.length, 1);
      const nextPath=`/meetings/${second.id}`;
      const next=await (await call(nextPath,"GET",undefined,admin)).json();
      assert.equal(next.moderator,"Renamed moderator");
      assert.equal(next.projects[0].snapshot.name,"Renamed live project");
      assert.equal(next.projects[0].snapshot.previous_review_health,"on_track");
      assert.equal(next.projects[0].review.actions[0].carried,true);
      assert.equal(next.projects[0].review.actions[0].id,review.actions[0].id);
      assert.equal((await call(nextPath,"PATCH",{version:1,info:{...meetingInfo,date:"2026-11-23"}},admin)).status,409);
      assert.equal((await call(nextPath+"/reviews/"+p.id,"PUT",{version:1,review:{...next.projects[0].review,review:"unchanged"}},admin)).status,200);
      assert.equal((await call(nextPath+"/finalize","POST",{version:2},admin)).status,201);
      const thirdResponse=await call("/meetings","POST",{...meetingInfo,date:"2026-12-07",project_ids:[p.id],previous_id:second.id},admin);
      assert.equal(thirdResponse.status,201,await thirdResponse.clone().text());
      const third=await thirdResponse.json();
      const continued=await (await call("/meetings/"+third.id,"GET",undefined,admin)).json();
      assert.equal(continued.projects[0].previous_notes,next.projects[0].previous_notes);
      assert.match(continued.projects[0].previous_notes,/Delivery accepted/);
      assert.equal(continued.projects[0].snapshot.previous_review_health,"on_track");
      assert.equal(continued.projects[0].review.actions[0].id,review.actions[0].id);
      assert.deepEqual(await (await call(mp,"GET",undefined,admin)).json(),archive);
      assert.deepEqual(await storedArchiveHashes(),hashesAfterMemo,'Subsequent meetings and carried reviews must not rewrite the original archive or memo');
      assert.equal((await call("/meetings/"+third.id,"DELETE",{version:1},admin)).status,200);
      await pool.query("UPDATE projects SET name='Governance',customer='Customer' WHERE id=$1",[p.id]);
      const hidden = (await (
        await call("/meetings", "GET", undefined, pm)
      ).json()) as { meetings: unknown[] };
      assert.equal(hidden.meetings.length, 0);
      const draft = {
        code: "IMPORT-1",
        name: "Imported project",
        customer: "Customer",
        start_date: "2026-11-17",
        end_date: "2026-12-31",
        pillar: "Infrastructure",
        revenue_forecast: 1000000,
      };
      const submitImport = (projects: typeof draft[], cookie = admin) =>
        call("/projects/import", "POST", { projects }, cookie);
      assert.equal((await submitImport([draft], pm)).status, 403);
      assert.equal((await submitImport([draft, { ...draft, code: "BAD-DATE", end_date: "2026-01-01" }])).status, 400);
      assert.equal((await submitImport([draft, { ...draft, code: "PMO-1" }])).status, 409);
      assert.equal((await pool.query("SELECT id FROM projects WHERE code=$1", [draft.code])).rowCount, 0);
      assert.equal((await submitImport([draft])).status, 201);
      const imported = (await pool.query("SELECT id,pillar FROM projects WHERE code=$1", [draft.code])).rows[0];
      assert.equal(imported.pillar, "Infrastructure");
      assert.equal((await pool.query("SELECT id FROM progress_updates WHERE project_id=$1", [imported.id])).rowCount, 1);
      // Both successful finalizations must emit exactly one audit event.
      // The failed moderator check and the deleted third draft must emit none.
      const finalizedAudit=(await pool.query(
        "SELECT resource_id FROM audit_logs WHERE action='meeting.finalized' ORDER BY resource_id"
      )).rows.map(row=>row.resource_id);
      assert.deepEqual(finalizedAudit,[meeting.id,second.id].sort());
    } finally {
      await app.close();
      await pool.end();
      assert.match(schema, /^test_[a-f0-9]{32}$/);
      await database.query(`DROP SCHEMA ${schema} CASCADE`);
      await database.end();
    }
  },
);
