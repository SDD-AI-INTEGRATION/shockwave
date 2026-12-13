import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Pool, type PoolClient } from "pg";
import { z } from "zod";
import {
  checkOrigin,
  currentUser,
  projectAccess,
  validId,
  writeAccess,
} from "./access.js";
import {
  emptyModule,
  meetingCreateSchema,
  meetingInfoSchema,
  meetingProjectIds,
  metrics,
  moduleSchemas,
  reviewSchema,
  type ModuleKind,
  type Assignment,
  type Mom,
  type Operations,
  type Review,
} from "./pmo-models.js";
import { projectMetadataFields, type User } from "./security.js";
import { syncActions } from "./actions.js";
import { recordBaseline } from "./changes.js";
import { sessionLogo } from "./document-branding.js";
import { createExecutiveMemo } from "./executive-memo.js";
import { updateAssignmentArchive } from "./assignment-archive.js";
import { mayAct, mayUse } from "./menu-access.js";
import { visibleProjects } from "./db.js";
import { assertWorkflowProject, lockWorkflowScope, workflowScope } from "./project-workflow.js";
import { initializeMeetingProject, syncMeetingProjectQueue, syncWorkflowMeetings } from "./meeting-project-sync.js";
function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new BadRequestException(
      result.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("\n"),
    );
  return result.data;
}
const versionSchema = z.number().int().min(0);
const kindOf = (kind: string) => {
  if (!Object.hasOwn(moduleSchemas, kind))
    throw new BadRequestException("Modul tidak dikenal.");
  return kind as ModuleKind;
};
const accessSql = `($2='admin' OR NOT EXISTS(SELECT 1 FROM corporate_meeting_projects mp JOIN projects p ON p.id=mp.project_id WHERE mp.meeting_id=m.id AND p.manager_id<>$3 AND NOT EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=$3)))`;

@Controller("api")
export class PmoController {
  constructor(@Inject("DB") private readonly db: Pool) {}
  private async mutation(req: Request) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    writeAccess(user);
    return user;
  }
  private async transaction<T>(run: (client: PoolClient) => Promise<T>) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  private async meetingAccess(user: User, id: string, client: Pool | PoolClient = this.db) {
    const result = await client.query(
      `SELECT m.* FROM corporate_meetings m WHERE m.id=$1 AND ${accessSql}`,
      [validId(id), user.role, user.id],
    );
    if (!result.rowCount)
      throw new ForbiddenException("Rapat tidak dapat diakses.");
    return result.rows[0];
  }
  // G5.11: validate the current moderator against the master user directory.
  // The selected label is taken from the database, never from client text.
  private async moderator(client: PoolClient, id: string | null | undefined) {
    if (!id) throw new BadRequestException("Pilih moderator dari master pengguna.");
    const { rows: [person] } = await client.query<{id:string;name:string}>(
      "SELECT id,name FROM users WHERE id=$1 AND active FOR SHARE", [id],
    );
    if (!person || !person.name.trim()) throw new BadRequestException("Moderator tidak aktif atau tidak ditemukan. Pilih ulang dari master pengguna.");
    return person;
  }
  private async draft(client: PoolClient, user: User, id: string, version: number) {
    const m = (
      await client.query(
        "SELECT * FROM corporate_meetings WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!m) throw new ConflictException("Rapat tidak tersedia. Muat ulang daftar rapat.");
    // Publication can change draft membership after the request's preflight.
    // Retained inactive rows remain part of this authorization check.
    await this.meetingAccess(user, id, client);
    if (m.status === "final")
      throw new ConflictException(
        "Rapat final terkunci dan tidak dapat diubah atau dihapus.",
      );
    if (m.version !== version)
      throw new ConflictException(
        "Data rapat berubah. Muat ulang sebelum menyimpan.",
      );
    return m;
  }
  private async audit(
    client: PoolClient,
    user: User,
    action: string,
    id: string,
  ) {
    await client.query(
      "INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,$2,$3)",
      [user.id, action, id],
    );
  }
  @Get("projects/:id/modules/:kind")
  async module(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("kind") kind: string,
  ) {
    await projectAccess(this.db, await currentUser(this.db, req), id);
    const key = kindOf(kind);
    const row = (
      await this.db.query(
        "SELECT data,version,updated_at FROM project_modules WHERE project_id=$1 AND kind=$2",
        [id, key],
      )
    ).rows[0];
    return row || { data: emptyModule(key), version: 0, updated_at: null };
  }
  @Get("projects/:id/modules/:kind/:letterId/logo")
  async archivedLogo(@Req() req: Request, @Param("id") id: string, @Param("kind") kind: string, @Param("letterId") letterId: string) {
    await projectAccess(this.db, await currentUser(this.db, req), id);
    if (kind !== "assignments") throw new BadRequestException("Arsip logo hanya tersedia untuk surat terbit.");
    const { rows: [row] } = await this.db.query<{ logo: string }>(
      "SELECT logo FROM issued_assignment_numbers WHERE project_id=$1 AND letter_id=$2",
      [id, validId(letterId)],
    );
    return { logo: row?.logo ?? "" };
  }
  @Put("projects/:id/modules/:kind")
  async saveModule(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("kind") kind: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await projectAccess(this.db, user, id);
    const key = kindOf(kind);
    const input = parse(
      z.object({ version: versionSchema, data: z.unknown(), publish: z.string().max(150).optional() }),
      body,
    );
    const data = parse(moduleSchemas[key] as z.ZodType, input.data);
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        `${id}:${key}`,
      ]);
      const accessibleProject = await projectAccess(client, user, id);
      // Change requests lock the project before updating the operations row.
      const project = key === "operations" ? (await client.query<{
        start_date: string;
        end_date: string;
        progress: number;
      }>("SELECT start_date,end_date,progress FROM projects WHERE id=$1 FOR UPDATE", [id])).rows[0] : undefined;
      const old = (
        await client.query(
          "SELECT version,data FROM project_modules WHERE project_id=$1 AND kind=$2 FOR UPDATE",
          [id, key],
        )
      ).rows[0];
      if (!mayAct(user.access_group,key,old?'update':'create')) throw new ForbiddenException('Grup Anda tidak memiliki izin menyimpan modul ini.');
      if ((old?.version || 0) !== input.version)
        throw new ConflictException(
          "Data telah berubah. Muat ulang; perubahan Anda belum ditimpa.",
        );
      // Existing history remains editable outside the current queue. Only a
      // first module initialization must belong to the active workflow scope.
      if (!old) await assertWorkflowProject(client, user, id);
      if (project) {
        const operations = data as Operations;
        if (!operations.logbook && old?.data.logbook) operations.logbook = old.data.logbook;
        const entries = operations.logbook || [];
        const weeks = Math.ceil((Date.parse(project.end_date) - Date.parse(project.start_date)) / 604800000) + 1;
        if (operations.phases.flatMap((phase) => phase.tasks).some((task) =>
          task.start + task.duration > weeks || Object.keys(task.actual).some((at) => Number(at) >= weeks),
        ) || entries.some((entry) => entry.week >= weeks))
          throw new BadRequestException("Jadwal, realisasi, atau Log Book melewati periode proyek.");
        const ids = [...new Set(entries.flatMap((entry) => entry.attachments.map((file) => file.id)))];
        if (ids.length) {
          const { rows } = await client.query<{ id: string; name: string }>(
            "SELECT id,name FROM documents WHERE project_id=$1 AND id=ANY($2::uuid[]) AND deleted_at IS NULL",
            [id, ids],
          );
          if (rows.length !== ids.length)
            throw new BadRequestException("Lampiran Log Book harus berasal dari dokumen aktif proyek ini.");
          const names = new Map(rows.map((row) => [row.id, row.name]));
          for (const entry of entries)
            for (const file of entry.attachments) file.name = names.get(file.id)!;
        }
      }
      // A baseline is captured once and cannot be silently rewritten by later
      // imports; re-baselining goes through an approved change request.
      if (key === "operations" && old?.data.baseline)
        (data as Operations).baseline = old.data.baseline;
      else if (key === "operations" && (data as Operations).baseline) {
        if (user.access_group && !user.access_group.approve)
          throw new ForbiddenException("Baseline ditetapkan oleh Manajer PMO yang berwenang.");
        (data as Operations).baseline = structuredClone(
          (data as Operations).phases,
        );
        await recordBaseline(
          client,
          user,
          id,
          (data as Operations).phases,
          "Baseline awal",
        );
      }
      if (key === "assignments") {
        const assignments = data as { letters: Assignment[] };
        assignments.letters = await updateAssignmentArchive(
          client, user, accessibleProject, assignments.letters, old?.data.letters ?? [], input.publish, input.publish ? await sessionLogo(client, req, "assignments") : "",
        );
        if (input.publish) await this.audit(client, user, "assignment.issued", id);
      }
      const payload = JSON.stringify(data);
      if (Buffer.byteLength(payload) > 1500000)
        throw new BadRequestException("Data modul maksimal 1,5 MB.");
      if (key === "mom")
        for (const doc of (data as { documents: Mom[] }).documents)
          await syncActions(
            client,
            user,
            id,
            "mom",
            doc.id,
            `MOM ${doc.number} · ${doc.date}`,
            doc.actions,
          );
      await client.query(
        `INSERT INTO project_modules(project_id,kind,data,version,updated_by) VALUES($1,$2,$3,1,$4) ON CONFLICT(project_id,kind) DO UPDATE SET data=$3,version=project_modules.version+1,updated_by=$4,updated_at=now()`,
        [id, key, payload, user.id],
      );
      if (project) {
        const ops = data as Operations,
          tasks = ops.phases.flatMap((p) => p.tasks);
        const latest = Math.max(
          0,
          ...tasks.flatMap((t) => Object.keys(t.actual).map(Number)),
        );
        const progress = Math.round(metrics(ops, latest).actual);
        if (tasks.length && progress !== project.progress) {
          await client.query("UPDATE projects SET progress=$1 WHERE id=$2", [
            progress,
            id,
          ]);
          await client.query(
            "INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,$2,$3)",
            [id, progress, user.id],
          );
          await syncWorkflowMeetings(client, user);
        }
      }
      await this.audit(client, user, `module.${key}.saved`, id);
      return { data, version: input.version + 1 };
    });
  }
  @Patch("projects/:id/metadata")
  async metadata(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await projectAccess(this.db, user, id);
    const p = parse(
      z.object({
        ...projectMetadataFields,
        pillar: z.string().trim().max(100),
        sub_pillar: z.string().trim().max(100),
        revenue_forecast: z.number().min(0).max(1e14).optional(),
        revenue_actual: z.number().min(0).max(1e14).optional(),
      }),
      body,
    );
    const financial = mayUse(user.access_group, "finance");
    if (!financial && (p.revenue_forecast !== undefined || p.revenue_actual !== undefined ||
      p.billing_terms !== undefined || p.contract_notes !== undefined))
      throw new ForbiddenException("Grup Anda tidak memiliki akses untuk mengubah pendapatan atau informasi kontrak.");
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      await projectAccess(client, user, id);
      await client.query(
        `UPDATE projects SET pillar=$1,sub_pillar=$2,revenue_forecast=COALESCE($3,revenue_forecast),revenue_actual=COALESCE($4,revenue_actual),
          sales_contact=COALESCE($5,sales_contact),resource_count=CASE WHEN $6::boolean THEN $7 ELSE resource_count END,
          billing_terms=COALESCE($8,billing_terms),contract_notes=COALESCE($9,contract_notes) WHERE id=$10`,
        [p.pillar, p.sub_pillar, p.revenue_forecast ?? null, p.revenue_actual ?? null, p.sales_contact ?? null,
          p.resource_count !== undefined, p.resource_count ?? null, p.billing_terms ?? null, p.contract_notes ?? null, id],
      );
      await this.audit(client, user, "project.metadata_updated", id);
      await syncWorkflowMeetings(client, user);
      return { success: true };
    });
  }
  @Get("meetings")
  async meetings(@Req() req: Request) {
    const user = await currentUser(this.db, req);
    const result = await this.db.query(
      `SELECT m.*,count(mp.project_id)::int AS total,count(mp.project_id) FILTER(WHERE mp.review->>'review'<>'pending')::int AS reviewed FROM corporate_meetings m LEFT JOIN corporate_meeting_projects mp ON mp.meeting_id=m.id AND NOT mp.inactive WHERE $1::text IS NULL AND ${accessSql} GROUP BY m.id ORDER BY m.date DESC,m.created_at DESC`,
      [null, user.role, user.id],
    );
    return { meetings: result.rows };
  }
  @Get("meetings/moderators")
  async moderators(@Req() req:Request) {
    await currentUser(this.db,req);
    return (await this.db.query("SELECT u.id,u.name AS label,coalesce(g.name,u.role) AS \"group\" FROM users u LEFT JOIN access_groups g ON g.id=u.access_group_id WHERE active ORDER BY u.name")).rows;
  }
  @Get("meetings/project-options")
  async meetingProjectOptions(@Req() req:Request) {
    const user=await currentUser(this.db,req);
    const {projectIds}=await workflowScope(this.db,user);
    return (await this.db.query(`SELECT p.id,p.code,p.name,p.customer,p.pillar,p.status,
        CASE WHEN p.master_pm_id IS NOT NULL THEN p.master_pm_name WHEN p.pm_unassigned THEN '' ELSE u.name END AS manager_name,
        CASE WHEN $4::boolean THEN CASE WHEN e.fields ? 'conclusion' THEN e.fields->>'conclusion'
          ELSE r.source_values->>30 END END AS conclusion
      FROM projects p JOIN users u ON u.id=p.manager_id
      LEFT JOIN portfolio_active_publication a ON a.singleton
      LEFT JOIN project_portfolio_edits e ON e.snapshot_id=a.snapshot_id AND e.project_id=p.id
      LEFT JOIN LATERAL (SELECT source_values FROM portfolio_snapshot_rows
        WHERE snapshot_id=a.snapshot_id AND project_id=p.id ORDER BY source_row LIMIT 1) r ON $4::boolean
      WHERE ${visibleProjects} AND p.id=ANY($3::uuid[]) ORDER BY array_position($3::uuid[],p.id)`,
      [user.role,user.id,projectIds,mayUse(user.access_group,'finance')])).rows;
  }
  @Get("meetings/:id")
  async meeting(@Req() req: Request, @Param("id") id: string) {
    const user = await currentUser(this.db, req);
    // One statement gives the ACL and returned queue the same database view.
    const { rows: [meeting] } = await this.db.query(
      `SELECT m.*,(SELECT coalesce(jsonb_agg(jsonb_build_object(
          'project_id',mp.project_id,'snapshot',mp.snapshot,'previous_notes',mp.previous_notes,'review',mp.review)
          ORDER BY mp.scope_order,mp.snapshot->>'name',mp.project_id),'[]'::jsonb)
        FROM corporate_meeting_projects mp WHERE mp.meeting_id=m.id AND NOT mp.inactive) AS projects
       FROM corporate_meetings m WHERE m.id=$1 AND ${accessSql}`,
      [validId(id), user.role, user.id],
    );
    if (!meeting) throw new ForbiddenException("Rapat tidak dapat diakses.");
    if (mayUse(user.access_group, "finance")) return meeting;
    return { ...meeting, projects: meeting.projects.map((row: {snapshot: Record<string, unknown>}) => {
      const { revenue_forecast, revenue_actual, contract_number, contract_value, billing_terms, contract_notes, ...snapshot } = row.snapshot;
      return { ...row, snapshot };
    }) };
  }
  @Get("meetings/:id/executive-memo")
  async executiveMemo(@Req() req: Request, @Param("id") id: string) {
    const meeting = await this.meetingAccess(await currentUser(this.db, req), id);
    if (meeting.status !== "final") throw new ConflictException("Memo tersedia setelah rapat difinalkan.");
    const { rows: [saved] } = await this.db.query(
      "SELECT memo FROM meeting_executive_memos WHERE meeting_id=$1 AND source_version=$2",
      [id, meeting.version],
    );
    return { memo: saved?.memo ?? null };
  }

  @Post("meetings/:id/executive-memo")
  async saveExecutiveMemo(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const meeting = await this.meetingAccess(await this.mutation(req), id);
    const { version } = parse(z.object({ version: versionSchema }), body);
    if (meeting.status !== "final" || meeting.version !== version)
      throw new ConflictException("Memo memerlukan versi terbaru rapat yang sudah final.");
    const { rows } = await this.db.query(
      "SELECT project_id,snapshot,review FROM corporate_meeting_projects WHERE meeting_id=$1 AND NOT inactive ORDER BY scope_order,snapshot->>'name',project_id",
      [id],
    );
    const generated = createExecutiveMemo(version, rows);
    await this.db.query(
      `INSERT INTO meeting_executive_memos(meeting_id,source_version,memo) VALUES($1,$2,$3)
       ON CONFLICT(meeting_id) DO NOTHING`, [id, version, generated],
    );
    return this.executiveMemo(req, id);
  }
  @Post("meetings")
  async createMeeting(@Req() req: Request, @Body() body: unknown) {
    const user = await this.mutation(req),
      input = parse(meetingCreateSchema, body);
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      // Check the existing visible scope without widening meeting permissions.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('corporate-meeting-calendar'))");
      const moderator=input.moderatorId?await this.moderator(client,input.moderatorId):undefined;
      if (input.previous_id) {
        const previous = await this.meetingAccess(user, input.previous_id, client);
        if (previous.status !== "final" || new Date(previous.date).toISOString().slice(0, 10) >= input.date)
          throw new BadRequestException("Referensi harus rapat final sebelum tanggal rapat baru.");
      }
      if ((await client.query(`SELECT 1 FROM corporate_meetings m WHERE m.date=$1 AND ${accessSql} LIMIT 1`,[input.date,user.role,user.id])).rowCount)
        throw new ConflictException("Sudah ada rapat pada tanggal ini.");
      const scope = await workflowScope(client, user);
      const { rows: accessibleProjects } = await client.query<Awaited<ReturnType<typeof projectAccess>>>(
        `SELECT p.*,u.name AS manager_name FROM projects p JOIN users u ON u.id=p.manager_id
         WHERE ${visibleProjects} AND p.id=ANY($3::uuid[])`, [user.role, user.id, input.project_ids],
      );
      if (accessibleProjects.length !== input.project_ids.length)
        throw new ForbiddenException("Proyek tidak dapat diakses.");
      const submitted = new Set(input.project_ids);
      const eligible=new Set(scope.projectIds);
      if (input.explicit_scope ? input.project_ids.some(id=>!eligible.has(id)) :
        scope.constrained && (submitted.size !== eligible.size || scope.projectIds.some(id => !submitted.has(id))))
        throw new ConflictException("Cakupan proyek aktif berubah. Muat ulang daftar proyek sebelum membuat rapat.");
      const byId = new Map(accessibleProjects.map(project => [project.id, project]));
      const projectIds = scope.constrained&&!input.explicit_scope ? scope.projectIds : input.project_ids;
      const m = (
        await client.query(
          "INSERT INTO corporate_meetings(title,date,moderator,notulis,participants,notes,previous_id,created_by,moderator_id,review_project_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
          [
            input.title,
            input.date,
            moderator?.name??"",
            input.notulis ?? "",
            input.participants ?? "",
            input.notes,
            input.previous_id,
            user.id,
            moderator?.id??null,
            input.explicit_scope?projectIds:null,
          ],
        )
      ).rows[0];
      for (const [index, projectId] of projectIds.entries()) {
        const entry = await initializeMeetingProject(client, byId.get(projectId)!, input.previous_id);
        await client.query(
          "INSERT INTO corporate_meeting_projects(meeting_id,project_id,snapshot,previous_notes,review,scope_order) VALUES($1,$2,$3,$4,$5,$6)",
          [
            m.id,
            projectId,
            JSON.stringify(entry.snapshot),
            entry.previous_notes,
            JSON.stringify(entry.review),
            scope.constrained||input.explicit_scope ? index + 1 : 0,
          ],
        );
      }
      await this.audit(client, user, "meeting.created", m.id);
      return m;
    });
  }
  @Patch("meetings/:id")
  async updateMeeting(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await this.meetingAccess(user, id);
    const input = parse(
      z.object({ version: versionSchema, info: meetingInfoSchema, project_ids:meetingProjectIds.optional() }),
      body,
    );
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      await client.query("SELECT pg_advisory_xact_lock(hashtext('corporate-meeting-calendar'))");
      const old = await this.draft(client, user, id, input.version),
        p = input.info;
      const moderator=p.moderatorId?await this.moderator(client,p.moderatorId):undefined;
      if (new Date(old.date).toISOString().slice(0,10)!==p.date) {
        if ((await client.query("SELECT 1 FROM corporate_meetings WHERE previous_id=$1 LIMIT 1",[id])).rowCount)
          throw new ConflictException("Tanggal tidak dapat diubah karena rapat ini menjadi referensi.");
        if ((await client.query(`SELECT 1 FROM corporate_meetings m WHERE m.date=$1 AND ${accessSql} AND m.id<>$4 LIMIT 1`,[p.date,user.role,user.id,id])).rowCount)
          throw new ConflictException("Sudah ada rapat pada tanggal ini.");
      }
      if (old.previous_id) {
        const prev = (
          await client.query(
            "SELECT date FROM corporate_meetings WHERE id=$1",
            [old.previous_id],
          )
        ).rows[0];
        if (new Date(prev.date).toISOString().slice(0, 10) >= p.date)
          throw new BadRequestException(
            "Tanggal harus setelah rapat referensi.",
          );
      }
      if(input.project_ids){
        const {projectIds}=await workflowScope(client,user);
        const eligible=new Set(projectIds);
        if(input.project_ids.some(projectId=>!eligible.has(projectId)))
          throw new ConflictException("Sebagian proyek pilihan tidak lagi tersedia. Muat ulang daftar proyek.");
        await syncMeetingProjectQueue(client,old,input.project_ids);
      }
      await client.query(
        "UPDATE corporate_meetings SET title=$1,date=$2,moderator=$3,notulis=$4,participants=$5,notes=$6,moderator_id=$8,review_project_ids=coalesce($9::uuid[],review_project_ids),version=version+1 WHERE id=$7",
        [p.title, p.date, moderator?.name??old.moderator, p.notulis ?? old.notulis, p.participants ?? old.participants,
          p.notes, id, moderator?.id??old.moderator_id,input.project_ids??null],
      );
      await this.audit(client, user, "meeting.updated", id);
      return { version: input.version + 1 };
    });
  }
  @Put("meetings/:id/reviews/:projectId")
  async review(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("projectId") projectId: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await this.meetingAccess(user, id);
    validId(projectId);
    const input = parse(
      z.object({ version: versionSchema, review: reviewSchema }),
      body,
    );
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      await this.draft(client, user, id, input.version);
      const result = await client.query(
        "UPDATE corporate_meeting_projects SET review=$1 WHERE meeting_id=$2 AND project_id=$3 AND NOT inactive",
        [JSON.stringify(input.review), id, projectId],
      );
      if (!result.rowCount)
        throw new BadRequestException("Proyek tidak termasuk rapat.");
      await client.query(
        "UPDATE corporate_meetings SET version=version+1 WHERE id=$1",
        [id],
      );
      await this.audit(client, user, "meeting.reviewed", id);
      return { version: input.version + 1 };
    });
  }
  @Post("meetings/:id/finalize")
  async finalize(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await this.meetingAccess(user, id);
    const input = parse(z.object({ version: versionSchema }), body);
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      const m = await this.draft(client, user, id, input.version);
      const projects = await client.query(
        "SELECT project_id,review FROM corporate_meeting_projects WHERE meeting_id=$1 AND NOT inactive ORDER BY scope_order,project_id",
        [id],
      );
      if (
        !projects.rowCount ||
        projects.rows.some(
          (p) =>
            p.review.review === "pending" ||
            !reviewSchema.safeParse(p.review).success,
        )
      )
        throw new BadRequestException(
          "Semua proyek harus direview, termasuk proyek tanpa perubahan.",
        );
      await client.query(
        "UPDATE corporate_meetings SET status='final',finalized_at=now(),version=version+1 WHERE id=$1",
        [id],
      );
      // Every decision becomes a tracked action item with PIC and deadline.
      for (const p of projects.rows)
        await syncActions(
          client,
          user,
          p.project_id,
          "meeting",
          id,
          `${m.title} · ${new Date(m.date).toISOString().slice(0, 10)}`,
          (p.review as Review).actions,
        );
      await this.audit(client, user, "meeting.finalized", id);
      return { status: "final", version: input.version + 1 };
    });
  }
  @Delete("meetings/:id")
  async remove(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const user = await this.mutation(req);
    await this.meetingAccess(user, id);
    const input = parse(z.object({ version: versionSchema }), body);
    return this.transaction(async (client) => {
      await lockWorkflowScope(client);
      await this.draft(client, user, id, input.version);
      if ((await client.query("SELECT 1 FROM corporate_meetings WHERE previous_id=$1 LIMIT 1",[id])).rowCount)
        throw new ConflictException("Rapat masih dibutuhkan sebagai referensi.");
      await client.query("DELETE FROM corporate_meetings WHERE id=$1", [id]);
      await this.audit(client, user, "meeting.deleted", id);
      return { success: true };
    });
  }
}
