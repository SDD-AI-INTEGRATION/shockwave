import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import argon2 from "argon2";
import { Pool } from "pg";
import { createApp } from "../src/app.js";
import { migrate } from "../src/migrate.js";

test("Staff PMO can publish a complete Lesson Learned for an assigned project", { skip: !process.env.DATABASE_URL }, async () => {
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const database = new Pool({ connectionString: process.env.DATABASE_URL });
  await database.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema},public` });
  const app = await createApp(pool);
  const origin = "http://localhost:3000";
  process.env.APP_ORIGIN = origin;
  try {
    await migrate(pool);
    const hash = await argon2.hash("fixture-verification-password");
    const { rows: [admin, staff] } = await pool.query<{ id: string; email: string }>(
      `INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES
        ('admin@lesson.test','Admin','admin',$1,NULL,NULL),
        ('staff@lesson.test','Staff','pm',$1,
          (SELECT id FROM access_groups WHERE name='Staff PMO'),
          (SELECT master_unit_id FROM access_groups WHERE name='Staff PMO'))
       RETURNING id,email`, [hash],
    );
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const call = (path: string, method = "GET", body?: unknown, cookie = "") =>
      fetch(base + "/api" + path, {
        method, headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const login = async (email: string) => {
      const response = await call("/auth/login", "POST", { email, password: "fixture-verification-password" });
      assert.equal(response.status, 200, await response.clone().text());
      return response.headers.getSetCookie().find(value => value.startsWith("sw_session="))?.split(";")[0] ?? "";
    };
    const adminCookie = await login(admin.email);
    const staffCookie = await login(staff.email);
    const createProject = async (code: string) => {
      const response = await call("/projects", "POST", {
        code, name: code, customer: "Customer", start_date: "2026-11-01", end_date: "2026-12-31",
      }, adminCookie);
      assert.equal(response.status, 201, await response.clone().text());
      return (await response.json()).id as string;
    };
    const projectId = await createProject("LESSON-ASSIGNED");
    const otherProjectId = await createProject("LESSON-OTHER");
    await pool.query("INSERT INTO project_members(project_id,user_id) VALUES($1,$2)", [projectId, staff.id]);
    const data = (id: string) => ({
      projectId: id, projectName: "Assigned project", preparedByName: "Staff", projectManagerName: "Manager",
      documentDate: "2026-12-20", categories: [{ id: randomUUID(), name: "Delivery",
        items: [{ id: randomUUID(), prompt: "Apa pembelajarannya?", answer: "YES" }] }], description: "Pembelajaran.",
    });
    const denied = await call(`/lessons/${randomUUID()}`, "PUT", {
      expectedVersion: 0, requestId: randomUUID(), status: "FINAL", data: data(otherProjectId),
    }, staffCookie);
    assert.equal(denied.status, 403);
    const path = `/lessons/${randomUUID()}`;
    const draft = await call(path, "PUT", {
      expectedVersion: 0, requestId: randomUUID(), status: "DRAFT", data: data(projectId),
    }, staffCookie);
    assert.equal(draft.status, 200, await draft.clone().text());
    const published = await call(path, "PUT", {
      expectedVersion: 1, requestId: randomUUID(), status: "FINAL", data: (await draft.json()).data,
    }, staffCookie);
    assert.equal(published.status, 200, await published.clone().text());
    assert.equal((await published.json()).status, "FINAL");
  } finally {
    await app.close();
    await pool.end();
    await database.query(`DROP SCHEMA ${schema} CASCADE`);
    await database.end();
  }
});
