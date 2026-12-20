import "dotenv/config";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { migrate } from "./migrate.js";
import { validateTransport } from './network.js';
import { startEarlyWarning } from "./notifications.js";
import { startAssistantEmbeddingSync } from "./assistant-knowledge.js";
async function main() {
  if (!process.env.DATABASE_URL)
    throw new Error("DATABASE_URL wajib diisi di backend/.env.");
  validateTransport();
  const owner = new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  await migrate(owner);
  const runtime=process.env.RUNTIME_DATABASE_URL;
  const pool=runtime?new Pool({connectionString:runtime,connectionTimeoutMillis:5000}):owner;
  if(runtime)await owner.end();
  else console.warn("RUNTIME_DATABASE_URL belum diatur; menggunakan role kompatibilitas.");
  if(process.env.CLAMAV_ENABLED==='false'){
    console.warn("Pemindaian ClamAV dinonaktifkan secara eksplisit.");
    await pool.query("INSERT INTO audit_logs(action,resource_id) VALUES('security.clamav.disabled','backend')");
  }
  const app = await createApp(pool);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 4000), "0.0.0.0");
  startEarlyWarning(pool);
  startAssistantEmbeddingSync(pool);
}
main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
