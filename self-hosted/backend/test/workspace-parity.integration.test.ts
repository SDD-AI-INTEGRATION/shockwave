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
      const hash = await argon2.hash("fixture-verification-password");
      const { rows: [admin, staff, manager] } = await pool.query(
        `INSERT INTO users(email,name,role,password_hash,access_group_id) VALUES
          ('admin@pmo.test','Admin','admin',$1,NULL),
          ('staff@pmo.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO')),
          ('manager@pmo.test','Manager','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'))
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
      const projectInput = { code: "PARITY-1", name: "Parity project", customer: "Customer", start_date: "2026-11-01", end_date: "2026-12-31" };
      const project = await (await call("/projects", "POST", projectInput, adminCookie)).json();
      const modulePath = `/projects/${project.id}/modules/bast`;
      assert.equal((await call(modulePath, "GET", undefined, managerCookie)).status, 403);
      await pool.query("INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)", [project.id, staff.id, manager.id]);
      await pool.query("UPDATE projects SET manager_id=$1,contract_value=123456789 WHERE id=$2", [staff.id, project.id]);
      assert.equal((await call(`/projects/${project.id}/finance`, "GET", undefined, staffCookie)).status, 403);
      assert.equal((await call(`/projects/${project.id}/finance`, "GET", undefined, managerCookie)).status, 200);
      const projectList = await (await call("/projects", "GET", undefined, staffCookie)).json();
      assert.ok(!Object.hasOwn(projectList.projects[0], "contract_value"));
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
      assert.equal((await call(decide, "POST", { decision: "approved" }, managerCookie)).status, 200);
      const catalogs = ["pekerjaan", "monitoring", "verifikasi"].map((kind) => ({
        kind, fields: { provider: "Provider Example", work: "Scope" }, billing: [],
      }));
      const bast = await call(modulePath, "PUT", { version: 0, data: { documents: catalogs } }, staffCookie);
      assert.equal(bast.status, 200, await bast.clone().text());
      assert.equal((await bast.json()).data.documents.length, 3);
      const meeting = await (await call("/meetings", "POST", {
        title: "Review", date: "2026-11-24", moderator: "Moderator", notes: "", project_ids: [project.id],
      }, staffCookie)).json();
      assert.equal((await call(`/meetings/${meeting.id}/reviews/${project.id}`, "PUT", { version: 1,
        review: { review: "unchanged", health: "unrated", summary: "", items: [], actions: [] } }, staffCookie)).status, 200);
      assert.equal((await call(`/meetings/${meeting.id}/finalize`, "POST", { version: 2 }, staffCookie)).status, 403);
      assert.equal((await call(`/meetings/${meeting.id}/finalize`, "POST", { version: 2 }, managerCookie)).status, 201);
      const reply = await (await call("/assistant/ask", "POST", {
        question: "Ringkas keputusan", attachments: [{ name: "fixture.txt", text: "Keputusan: mulai UAT setelah verifikasi." }],
      }, staffCookie)).json();
      assert.match(reply.answer, /mulai UAT/);
      assert.ok(reply.sources.includes("fixture.txt"));
      assert.equal((await call("/admin/groups", "GET", undefined, staffCookie)).status, 403);
      const group = await (await call("/admin/groups", "POST", { name: "Pembaca WBS", menus: ["operations"], edit: false }, adminCookie)).json();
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
    } finally {
      await app.close();
      await pool.end();
      await database.query(`DROP SCHEMA ${schema} CASCADE`);
      await database.end();
    }
  });
