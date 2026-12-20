import {configureFixtureAccess} from './explicit-access-fixture.js';
import "dotenv/config";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import { createApp } from "../src/app.js";
import { migrate } from "../src/migrate.js";
import { meetingCreateSchema, type Review } from "../src/pmo-models.js";
import { tokenHash } from "../src/security.js";
import { portfolioFixture } from "./portfolio-fixture.js";

const blankReview = (): Review => ({ review: "pending", health: "unrated", summary: "", items: [], actions: [] });
const reviewed = (summary: string, actions: Review["actions"] = [], health: Review["health"] = "on_track"): Review =>
  ({ review: "updated", health, summary, items: [], actions });
const action = (text: string): Review["actions"][number] =>
  ({ id: randomUUID(), text, pic: "Admin", due: "2027-12-31", status: "not_started", side: "internal" });

test("meeting creation accepts a complete large queue without the former 100-project cutoff", () => {
  const info = { title: "Large queue", date: "2027-03-01", moderator: "Admin", moderatorId: randomUUID(), notes: "" };
  const ids = Array.from({ length: 5000 }, () => randomUUID());
  assert.equal(meetingCreateSchema.safeParse({ ...info, project_ids: ids }).success, true);
  assert.equal(meetingCreateSchema.safeParse({ ...info, project_ids: [...ids, randomUUID()] }).success, false);
  assert.equal(meetingCreateSchema.safeParse({ ...info, project_ids: [ids[0], ids[0]] }).success, false);
});

test("integrated workflow atomically reconciles draft queues and preserves reviews, ACL and final archives",
  { skip: !process.env.DATABASE_URL }, async () => {
    const schema = "test_" + randomUUID().replaceAll("-", "");
    const database = new Pool({ connectionString: process.env.DATABASE_URL });
    await database.query("CREATE SCHEMA " + schema);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: "-c search_path=" + schema + ",public" });
    const folder = await mkdtemp(join(tmpdir(), "shockwave-meeting-scope-"));
    const envKeys = ["STORAGE_DIR", "CLAMAV_ENABLED", "APP_ORIGIN", "RATE_IMPORT_PER_MIN", "UPLOAD_FILES_PER_HOUR"] as const;
    const before = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
    const origin = "http://localhost:3000";
    process.env.STORAGE_DIR = folder;
    process.env.CLAMAV_ENABLED = "false";
    process.env.APP_ORIGIN = origin;
    process.env.RATE_IMPORT_PER_MIN = "60";
    process.env.UPLOAD_FILES_PER_HOUR = "100";
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
      await migrate(pool);
    await configureFixtureAccess(pool);
      const users = new Map<string, string>();
      const cookies = new Map<string, string>();
      for (const role of ["admin", "pm", "viewer"]) {
        const { rows: [user] } = await pool.query(
          "INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES($1,$2,$3,'test-session-only',(SELECT id FROM access_groups WHERE name='Synthetic ' || $3::text),(SELECT id FROM master_units WHERE code='PMO')) RETURNING id",
          [role + "@meeting-scope.test", role === "admin" ? "Admin" : role, role],
        );
        const token = randomUUID();
        await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')", [tokenHash(token), user.id]);
        users.set(role, user.id);
        cookies.set(role, "sw_session=" + token);
      }
      app = await createApp(pool);
      await app.listen(0, "127.0.0.1");
      const base = await app.getUrl();
      const call = (path: string, method = "GET", body?: unknown, role = "admin") => fetch(base + "/api" + path, {
        method, headers: { Origin: origin, Cookie: cookies.get(role)!, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      async function json(response: Response, status = 200) {
        assert.equal(response.status, status, await response.clone().text());
        return response.json();
      }
      async function project(code: string, name: string, role = "admin") {
        return json(await call("/projects", "POST", {
          code, name, customer: "Scope customer", start_date: "2027-01-01", end_date: "2027-12-31",
        }, role), 201);
      }
      const a = await project("SCOPE-A", "Scope Alpha", "pm");
      const b = await project("SCOPE-B", "Scope Beta");
      const c = await project("SCOPE-C", "Scope Gamma");
      await pool.query("INSERT INTO project_members(project_id,user_id) VALUES($1,$2)", [a.id, users.get("viewer")]);
      const info = { title: "Workflow review", moderatorId: users.get("admin"), moderator: "Admin", notulis: "PMO", participants: "PMO", notes: "Confidential meeting notes" };
      const create = async (date: string, ids: string[], previous_id: string | null = null, role = "admin") =>
        json(await call("/meetings", "POST", { ...info, date, project_ids: ids, previous_id }, role), 201);
      const read = (id: string, role = "admin") => call("/meetings/" + id, "GET", undefined, role).then(response => json(response));
      const queue = (meeting: { projects: { project_id: string }[] }) => meeting.projects.map(row => row.project_id);
      async function saveReview(id: string, projectId: string, review: Review, role = "admin") {
        const current = await read(id, role);
        await json(await call(`/meetings/${id}/reviews/${projectId}`, "PUT", { version: current.version, review }, role));
        return read(id, role);
      }
      const tracker = async () => (await pool.query("SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]'::jsonb)::text AS value FROM action_items a")).rows[0].value;
      const archiveHash = async (id: string) => {
        const { rows: [stored] } = await pool.query(`SELECT jsonb_build_object('meeting',to_jsonb(m),
          'projects',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.project_id),'[]'::jsonb) FROM corporate_meeting_projects p WHERE p.meeting_id=m.id),
          'memo',(SELECT to_jsonb(e) FROM meeting_executive_memos e WHERE e.meeting_id=m.id))::text AS value
          FROM corporate_meetings m WHERE m.id=$1`, [id]);
        return createHash("sha256").update(stored.value).digest("hex");
      };
      const sourceValues = (p: { code: string; name: string }) => {
        const values: (string | number | boolean | null)[] = Array(34).fill(null);
        values[1] = p.code; values[2] = p.name; values[4] = "Source customer"; values[6] = "Infrastructure";
        values[8] = "2027-01-01"; values[9] = "2027-12-31"; values[10] = 10; values[11] = 2;
        values[24] = "Open"; values[31] = "Previous source note"; values[32] = "Current source note";
        return values;
      };
      async function prepare(projects: { code: string; name: string }[], integrateProjects = true) {
        const draft = { year: 2027, month: 9, integrateProjects, rows: projects.map((p, index) => ({ row: index + 2, values: sourceValues(p) })) };
        const impact = await json(await call("/v1/projects/portfolio-publication-preview", "POST", draft));
        const metadata = { ...draft, expectedSnapshotId: impact.expectedSnapshotId, expectedActiveSnapshotId: impact.expectedActiveSnapshotId, previewToken: impact.token };
        const bytes = portfolioFixture(draft), data = Buffer.from(JSON.stringify(metadata)), prefix = Buffer.alloc(4);
        prefix.writeUInt32BE(data.length);
        return () => fetch(base + "/api/v1/projects/portfolio-snapshot/import", {
          method: "POST", headers: { Origin: origin, Cookie: cookies.get("admin")!, "Content-Type": "application/octet-stream", "X-File-Name": "Meeting%20scope.xlsx", "X-Shockwave-Request": "1" },
          body: Buffer.concat([prefix, data, bytes]),
        });
      }
      const publish = async (projects: { code: string; name: string }[], integrate = true) => json(await (await prepare(projects, integrate))(), 201);
      const scope = (role = "admin") => call("/project-workflow-scope", "GET", undefined, role).then(response => json(response));

      // Historical module data remains usable even when its UUID later leaves the queue.
      const risk = { prepared: "PMO", date: "2027-01-01", risks: [] };
      await json(await call(`/projects/${b.id}/modules/risks`, "PUT", { version: 0, data: risk }));
      const prior = await create("2027-01-04", [a.id, b.id]);
      const openA = action("Previous Alpha action"), openB = action("Previous Beta action"), closedB = action("Closed Beta action");
      await saveReview(prior.id, a.id, reviewed("Final Alpha evidence", [openA]));
      let previous = await saveReview(prior.id, b.id, reviewed("Final Beta evidence", [openB, closedB], "critical"));
      await json(await call(`/meetings/${prior.id}/finalize`, "POST", { version: previous.version }), 201);
      previous = await read(prior.id);
      await json(await call(`/meetings/${prior.id}/executive-memo`, "POST", { version: previous.version }), 201);
      await json(await call(`/action-items/${closedB.id}`, "PATCH", { status: "done", evidence: "Verified completion" }));
      const immutablePrior = await archiveHash(prior.id);
      const adminDraft = await create("2027-01-11", [a.id], prior.id);
      const localA = action("Preserved local Alpha decision"), localC = action("Inactive Gamma decision");
      let current = await saveReview(adminDraft.id, a.id, reviewed("Keep this draft review", [openA, localA]));
      const preservedA = structuredClone(current.projects[0]);
      const pmDraft = await create("2027-01-12", [a.id], null, "pm");
      assert.equal((await scope()).constrained, false);

      const beforePublishVersion = current.version, trackerBefore = await tracker();
      await publish([a, c]);
      current = await read(adminDraft.id);
      assert.deepEqual(queue(current), [a.id, c.id]);
      assert.equal(current.version, beforePublishVersion + 1);
      assert.deepEqual(current.projects[0].review, preservedA.review);
      assert.equal(current.projects[0].previous_notes, preservedA.previous_notes);
      assert.deepEqual(queue(await read(pmDraft.id, "pm")), [a.id], "A PM-created queue cannot inherit an admin-only UUID");
      assert.equal((await read(pmDraft.id, "pm")).version, pmDraft.version + 1);
      assert.equal(await tracker(), trackerBefore, "Scope synchronization must never write action tracker rows");
      assert.equal(await archiveHash(prior.id), immutablePrior);

      const noOpVersion = current.version;
      await publish([a, c]);
      assert.equal((await read(adminDraft.id)).version, noOpVersion, "A no-op publication does not invalidate a draft");
      assert.equal((await read(pmDraft.id, "pm")).version, pmDraft.version + 1);
      for (const ids of [[a.id], [a.id, b.id, c.id]])
        assert.equal((await call("/meetings", "POST", { ...info, date: "2027-01-20", project_ids: ids })).status, 409);
      assert.equal((await call("/meetings", "POST", { ...info, date: "2027-01-20", project_ids: [b.id] }, "pm")).status, 403);
      const complete = await create("2027-01-20", [c.id, a.id]);
      assert.deepEqual(queue(await read(complete.id)), [a.id, c.id], "The server orders the complete set using current scope");
      await json(await call(`/meetings/${complete.id}`, "DELETE", { version: complete.version }));
      await json(await call(`/projects/${b.id}/modules/risks`, "PUT", { version: 1, data: { ...risk, prepared: "Updated historic PMO" } }));
      assert.equal((await call(`/projects/${b.id}/modules/mom`, "PUT", { version: 0, data: { documents: [] } })).status, 409);
      assert.equal((await pool.query("SELECT 1 FROM project_modules WHERE project_id=$1 AND kind='mom'", [b.id])).rowCount, 0);

      // Finance-only publication and historical JSON do not replace operational scope.
      await publish([b], false);
      assert.deepEqual((await scope()).projectIds, [a.id, c.id]);
      assert.equal((await read(adminDraft.id)).version, noOpVersion);
      await json(await call("/v1/projects/portfolio-snapshot", "POST", {
        year: 2027, month: 10, expectedSnapshotId: null, rows: [{ row: 2, values: sourceValues(b) }],
      }), 201);
      assert.deepEqual((await scope()).projectIds, [a.id, c.id]);
      assert.equal((await read(adminDraft.id)).version, noOpVersion);

      await json(await call(`/projects/${a.id}/metadata`, "PATCH", { pillar: "Infrastructure", sub_pillar: "Updated network" }));
      current = await read(adminDraft.id);
      assert.equal(current.version, noOpVersion + 1);
      assert.equal(current.projects[0].snapshot.sub_pillar, "Updated network");
      assert.deepEqual(current.projects[0].review, preservedA.review);
      current = await saveReview(adminDraft.id, c.id, reviewed("Keep hidden Gamma evidence", [localC]));
      const beforeRemoval = current.version, pmBeforeRemoval = (await read(pmDraft.id, "pm")).version;
      const preservedC = structuredClone(current.projects[1]);
      await publish([b]);
      current = await read(adminDraft.id);
      assert.equal(current.version, beforeRemoval + 1);
      assert.deepEqual(queue(current), [b.id]);
      const newBeta = current.projects[0];
      assert.equal(newBeta.review.review, "pending");
      assert.equal(newBeta.review.health, "critical");
      assert.match(newBeta.previous_notes, /Final Beta evidence/);
      assert.deepEqual(newBeta.review.actions.map((item: { id: string }) => item.id), [openB.id]);
      assert.equal(newBeta.review.actions[0].carried, true);
      for (const old of [preservedA, preservedC]) {
        const stored = (await pool.query("SELECT * FROM corporate_meeting_projects WHERE meeting_id=$1 AND project_id=$2", [adminDraft.id, old.project_id])).rows[0];
        assert.equal(stored.inactive, true);
        assert.deepEqual(stored.review, old.review);
        assert.equal(stored.previous_notes, old.previous_notes);
        assert.equal(stored.snapshot.previous_review_health, old.snapshot.previous_review_health);
      }
      assert.equal((await call(`/meetings/${adminDraft.id}/reviews/${a.id}`, "PUT", { version: current.version, review: blankReview() })).status, 400);
      const staleVersion = beforeRemoval;
      assert.equal((await call(`/meetings/${adminDraft.id}/reviews/${b.id}`, "PUT", { version: staleVersion, review: reviewed("Stale") })).status, 409);
      assert.equal((await call(`/meetings/${adminDraft.id}`, "PATCH", { version: staleVersion, info: { ...info, date: "2027-01-11" } })).status, 409);
      assert.equal((await call(`/meetings/${adminDraft.id}/finalize`, "POST", { version: staleVersion })).status, 409);
      assert.equal((await call(`/meetings/${adminDraft.id}`, "DELETE", { version: staleVersion })).status, 409);
      const empty = await read(pmDraft.id, "pm");
      assert.equal(empty.version, pmBeforeRemoval + 1);
      assert.deepEqual(empty.projects, []);
      const list = await json(await call("/meetings", "GET", undefined, "pm"));
      assert.equal(list.meetings.find((m: { id: string }) => m.id === pmDraft.id).total, 0);
      assert.equal((await call(`/meetings/${pmDraft.id}/finalize`, "POST", { version: empty.version }, "pm")).status, 400);
      assert.equal(await tracker(), trackerBefore);
      assert.equal(await archiveHash(prior.id), immutablePrior);

      await publish([a]);
      current = await read(adminDraft.id);
      assert.deepEqual(queue(current), [a.id]);
      assert.deepEqual(current.projects[0].review, preservedA.review, "Returning UUID restores the edited draft review");
      assert.equal(current.projects[0].previous_notes, preservedA.previous_notes);
      assert.equal(current.projects[0].snapshot.previous_review_health, preservedA.snapshot.previous_review_health);
      assert.equal((await call(`/meetings/${adminDraft.id}`, "GET", undefined, "viewer")).status, 403,
        "Removing inaccessible UUIDs cannot widen access to confidential meeting history");
      assert.deepEqual(queue(await read(pmDraft.id, "pm")), [a.id]);
      await json(await call(`/meetings/${adminDraft.id}/finalize`, "POST", { version: current.version }), 201);
      current = await read(adminDraft.id);
      const memo = await json(await call(`/meetings/${adminDraft.id}/executive-memo`, "POST", { version: current.version }), 201);
      assert.equal(memo.memo.coverage.total, 1);
      assert.equal((await pool.query("SELECT 1 FROM action_items WHERE id=$1", [localA.id])).rowCount, 1);
      assert.equal((await pool.query("SELECT 1 FROM action_items WHERE id=$1", [localC.id])).rowCount, 0);
      const finalizedHash = await archiveHash(adminDraft.id);
      const next = await create("2027-02-01", [a.id], adminDraft.id);
      await publish([b]);
      const nextBeta = (await read(next.id)).projects[0];
      assert.equal(nextBeta.project_id, b.id);
      assert.equal(nextBeta.previous_notes, "", "Inactive final entries are never a carry-forward source");
      assert.deepEqual(nextBeta.review, blankReview());

      // Archive/restore hides and restores the same UUID without discarding review state.
      const archiveVersion = (await read(next.id)).version;
      await json(await call(`/projects/${b.id}`, "DELETE"));
      assert.deepEqual((await read(next.id)).projects, []);
      assert.equal((await read(next.id)).version, archiveVersion + 1);
      await json(await call(`/admin/archives/${b.id}/restore`, "POST"), 201);
      assert.deepEqual(queue(await read(next.id)), [b.id]);
      assert.equal((await read(next.id)).version, archiveVersion + 2);
      assert.equal(await archiveHash(adminDraft.id), finalizedHash);
      assert.equal(await archiveHash(prior.id), immutablePrior);

      // Roll back the complete publication, including new project/file, if draft sync fails.
      async function databaseState() {
        const tables = ["projects", "project_workflow_scope", "project_workflow_scope_members", "portfolio_active_publication", "portfolio_snapshots", "portfolio_snapshot_rows", "portfolio_snapshot_files", "corporate_meetings", "corporate_meeting_projects", "action_items"];
        const state = await Promise.all(tables.map(table => pool.query(`SELECT coalesce(jsonb_agg(v ORDER BY v::text),'[]'::jsonb)::text AS value FROM (SELECT to_jsonb(t) AS v FROM ${table} t) state_rows`)));
        return state.map(result => result.rows[0].value);
      }
      await pool.query("INSERT INTO master_entries(kind,name,code) VALUES('customer','Source customer','SOURCE-QA')");
      const failedUpload = await prepare([a, { code: "SCOPE-ROLLBACK", name: "Rolled back project" }]);
      const stateBeforeFailure = await databaseState(), filesBeforeFailure = (await readdir(folder, { recursive: true })).sort();
      await pool.query("CREATE FUNCTION reject_meeting_scope_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deliberate meeting sync rollback'; END $$");
      await pool.query("CREATE TRIGGER reject_meeting_scope_test BEFORE UPDATE OF version ON corporate_meetings FOR EACH ROW EXECUTE FUNCTION reject_meeting_scope_test()");
      assert.equal((await failedUpload()).status, 500);
      await pool.query("DROP TRIGGER reject_meeting_scope_test ON corporate_meetings");
      await pool.query("DROP FUNCTION reject_meeting_scope_test()");
      assert.deepEqual(await databaseState(), stateBeforeFailure);
      assert.deepEqual((await readdir(folder, { recursive: true })).sort(), filesBeforeFailure);

      // Creating a draft concurrently with replacement either accepts the old
      // complete queue then synchronizes it, or rejects the stale set with 409.
      const concurrentUpload = await prepare([a]);
      const [published, created] = await Promise.all([
        concurrentUpload(), call("/meetings", "POST", { ...info, date: "2027-03-01", project_ids: [b.id] }),
      ]);
      await json(published, 201);
      assert.ok([201, 409].includes(created.status), await created.clone().text());
      if (created.status === 201) assert.deepEqual(queue(await read((await created.json()).id)), [a.id]);

      // A finalization race must preserve either the immutable old final queue
      // or the changed draft with a stale-version rejection, never a mixed final.
      let race = await saveReview(next.id, a.id, reviewed("Ready for finalization"));
      const oldQueue = structuredClone(race.projects), raceUpload = await prepare([b]);
      const [finalized, replacement] = await Promise.all([
        call(`/meetings/${next.id}/finalize`, "POST", { version: race.version }), raceUpload(),
      ]);
      await json(replacement, 201);
      assert.ok([201, 409].includes(finalized.status), await finalized.clone().text());
      race = await read(next.id);
      if (finalized.status === 201) {
        assert.equal(race.status, "final");
        assert.deepEqual(race.projects, oldQueue);
      } else {
        assert.equal(race.status, "draft");
        assert.deepEqual(queue(race), [b.id]);
      }
      assert.equal(await archiveHash(prior.id), immutablePrior);
      assert.equal(await archiveHash(adminDraft.id), finalizedHash);
    } finally {
      if (app) await app.close();
      await pool.end();
      await database.query("DROP SCHEMA " + schema + " CASCADE");
      await database.end();
      for (const key of envKeys) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
      }
      await rm(folder, { recursive: true, force: true });
    }
  });
