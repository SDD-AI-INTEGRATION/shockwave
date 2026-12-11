import "dotenv/config";
import { Pool } from "pg";
import {initializeWorkflowScope} from "./project-workflow-upgrade.js";
import {lockWorkflowScope} from "./project-workflow.js";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
export async function migrate(pool: Pool) {
  const directory = fileURLToPath(new URL("../../database/", import.meta.url));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(736492018)");
    await client.query("SELECT pg_advisory_xact_lock(736492031)");
    await lockWorkflowScope(client);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const name of (await readdir(directory))
      .filter((v) => /^\d+.*\.sql$/.test(v))
      .sort()) {
      if (
        (
          await client.query("SELECT 1 FROM schema_migrations WHERE name=$1", [
            name,
          ])
        ).rowCount
      )
        continue;
      await client.query(await readFile(directory + name, "utf8"));
      await client.query("INSERT INTO schema_migrations(name) VALUES($1)", [
        name,
      ]);
    }
    await initializeWorkflowScope(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
