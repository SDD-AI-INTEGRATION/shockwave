import { BadGatewayException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Post, Req, ServiceUnavailableException } from "@nestjs/common";
import type { Request } from "express";
import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";
import { checkOrigin, currentUser } from "./access.js";
import { audit, parse, transaction } from "./db.js";
import { insertProject } from "./project-create.js";
import {lockWorkflowScope,touchWorkflowScope} from "./project-workflow.js";
import {syncWorkflowMeetings} from "./meeting-project-sync.js";
import { importedProjectSchema } from "./security.js";

const fields = ["code", "name", "customer", "start_date", "end_date", "description", "status", "progress", "pillar", "sub_pillar", "revenue_forecast"] as const;
const fieldPath = z.string().max(120).regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/);
const fieldMapSchema = z.partialRecord(z.enum(fields), fieldPath);
type Field = (typeof fields)[number];
type RecordRow = { project: z.output<typeof importedProjectSchema>; source: Partial<Record<Field, unknown>> };
const metadata = ["name", "customer", "pillar", "sub_pillar"] as const;

function config() {
  const target = process.env.SIMPRO_PROJECTS_URL?.trim();
  if (!target) return null;
  try {
    const url = new URL(target);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error();
    const recordsPath = process.env.SIMPRO_RECORDS_PATH?.trim() || "";
    if (recordsPath) fieldPath.parse(recordsPath);
    const map = fieldMapSchema.parse(JSON.parse(process.env.SIMPRO_FIELD_MAP || "{}"));
    const statuses = z.record(z.string(), z.enum(["planning", "active", "at_risk", "completed"]))
      .parse(JSON.parse(process.env.SIMPRO_STATUS_MAP || "{}"));
    return { url, map, statuses, recordsPath, token: process.env.SIMPRO_ACCESS_TOKEN };
  } catch {
    throw new ServiceUnavailableException("Konfigurasi endpoint atau pemetaan SIMPRO tidak valid.");
  }
}
function at(value: unknown, path: string) {
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function normalizeSimpro(payload: unknown, map: Partial<Record<Field, string>> = {}, recordsPath = "", statuses: Record<string, string> = {}): RecordRow[] {
  const rows = recordsPath ? at(payload, recordsPath) : payload;
  if (!Array.isArray(rows) || rows.length > 500)
    throw new BadGatewayException("SIMPRO harus memberikan satu daftar JSON berisi maksimal 500 proyek.");
  const codes = new Set<string>();
  return rows.map((row, index) => {
    const source = Object.fromEntries(fields.map((field) => [field, at(row, map[field] || field)]));
    for (const field of ["start_date", "end_date"])
      if (typeof source[field] === "string" && /^\d{4}-\d{2}-\d{2}T/.test(source[field]))
        source[field] = source[field].slice(0, 10);
    if (typeof source.status === "string" && Object.hasOwn(statuses, source.status))
      source.status = statuses[source.status];
    const parsed = importedProjectSchema.safeParse(source);
    if (!parsed.success)
      throw new BadGatewayException(`SIMPRO baris ${index + 1} tidak valid pada ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}.`);
    if (codes.has(parsed.data.code)) throw new BadGatewayException("SIMPRO mengirim kode proyek duplikat.");
    codes.add(parsed.data.code);
    return { project: parsed.data, source };
  }).sort((a, b) => a.project.code.localeCompare(b.project.code, "en"));
}
async function pull() {
  const options = config();
  if (!options) throw new ServiceUnavailableException("SIMPRO belum dikonfigurasi oleh Infra.");
  let payload: unknown;
  try {
    const response = await fetch(options.url, {
      headers: { Accept: "application/json", ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
      redirect: "error", signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("json"))
      throw new Error();
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        size += chunk.value.length;
        if (size > 2 * 1024 * 1024) throw new Error();
        chunks.push(chunk.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadGatewayException("Gagal membaca SIMPRO. Periksa jaringan, autentikasi, dan format JSON.");
  }
  return normalizeSimpro(payload, options.map, options.recordsPath, options.statuses);
}

async function plan(db: Pool | PoolClient, rows: RecordRow[], linkExisting: boolean, lock = false) {
  const { rows: local } = await db.query<{
    id: string; code: string; name: string; customer: string; pillar: string; sub_pillar: string;
    linked: string | null; archived_at: string | null;
  }>(
    `SELECT p.id,p.code,p.name,p.customer,p.pillar,p.sub_pillar,p.archived_at,l.source_code AS linked
     FROM projects p LEFT JOIN simpro_project_links l ON l.project_id=p.id
     WHERE p.code=ANY($1::text[]) OR l.source_code=ANY($1::text[])${lock ? " FOR UPDATE OF p" : ""}`,
    [rows.map(({ project }) => project.code)],
  );
  const byCode = new Map(local.map((row) => [row.code, row]));
  const bySource = new Map(local.flatMap((row) => row.linked ? [[row.linked, row] as const] : []));
  return rows.map(({ project, source }) => {
    const linked = bySource.get(project.code), current = linked || byCode.get(project.code);
    const changes = metadata.filter((key) => source[key] !== undefined && current?.[key] !== project[key]);
    const action = !current ? "create" : current.archived_at ? "skip" :
      linked ? changes.length ? "update" : "unchanged" : current.linked || !linkExisting ? "skip" : "link";
    return { action, project, current, changes };
  });
}
const previewSchema = z.object({ link_existing: z.boolean().default(false) });
const fingerprint = (rows: Awaited<ReturnType<typeof plan>>) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

@Controller("api/admin/simpro")
export class SimproController {
  constructor(@Inject("DB") private readonly db: Pool) {}
  private async admin(req: Request, writing = false) {
    if (writing) checkOrigin(req);
    const user = await currentUser(this.db, req);
    if (user.role !== "admin") throw new ForbiddenException("Sinkronisasi SIMPRO hanya untuk admin.");
    return user;
  }
  @Get() async status(@Req() req: Request) {
    await this.admin(req);
    const { rows: [row] } = await this.db.query("SELECT max(created_at) AS last_sync FROM audit_logs WHERE action='simpro.synced'");
    return { configured: !!config(), last_sync: row.last_sync };
  }
  @Post("preview") @HttpCode(200)
  async preview(@Req() req: Request, @Body() body: unknown) {
    await this.admin(req, true);
    const input = parse(previewSchema, body);
    const rows = await plan(this.db, await pull(), input.link_existing);
    return { digest: fingerprint(rows), rows: rows.map(({ action, project, changes }) => ({
      action, code: project.code, name: project.name, changes,
    })) };
  }
  @Post("apply") @HttpCode(200)
  async apply(@Req() req: Request, @Body() body: unknown) {
    const user = await this.admin(req, true);
    const input = parse(previewSchema.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }), body);
    const records = await pull();
    try {
      return await transaction(this.db, async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(736492021)");
        await lockWorkflowScope(client);
        const rows = await plan(client, records, input.link_existing, true);
        if (fingerprint(rows) !== input.digest) throw new ConflictException("Data berubah. Muat pratinjau terbaru sebelum menyinkronkan.");
        const summary = { created: 0, linked: 0, updated: 0 };
        for (const { action, project, current, changes } of rows) {
          if (action === "create") {
            const created = await insertProject(client, user, project, "simpro");
            await client.query("INSERT INTO simpro_project_links(source_code,project_id) VALUES($1,$2)", [project.code, created.id]);
            summary.created++;
          } else if (action === "link" && current) {
            await client.query("INSERT INTO simpro_project_links(source_code,project_id) VALUES($1,$2)", [project.code, current.id]);
            summary.linked++;
          } else if (action === "update" && current) {
            const result = await client.query(
              `UPDATE projects SET ${changes.map((key, i) => `${key}=$${i + 1}`).join(",")}
               WHERE id=$${changes.length + 1} AND archived_at IS NULL AND (name,customer,pillar,sub_pillar)=
               ($${changes.length + 2},$${changes.length + 3},$${changes.length + 4},$${changes.length + 5})`,
              [...changes.map((key) => project[key]), current.id, current.name, current.customer, current.pillar, current.sub_pillar],
            );
            if (!result.rowCount) throw new ConflictException("Metadata proyek berubah saat sinkronisasi.");
            await audit(client, user, "simpro.project_updated", current.id);
            summary.updated++;
          }
        }
        await touchWorkflowScope(client,rows.flatMap(row=>row.action==="update"&&row.current?[row.current.id]:[]));
        await syncWorkflowMeetings(client,user);
        await audit(client, user, "simpro.synced", "simpro");
        return summary;
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new ConflictException("Kode proyek sudah dipakai. Buat pratinjau ulang.");
      throw error;
    }
  }
}
