import { Body, Controller, Get, Inject, Param, Put, Req, UnprocessableEntityException, ConflictException, NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Request } from "express";
import type { Pool } from "pg";
import { checkOrigin, currentUser, projectAccess, validId, writeAccess } from "./access.js";
import { audit, transaction, visibleProjects } from "./db.js";
import { lessonWriteSchema, publicLesson, writeLesson, type LessonIndex } from "./lesson-learned.js";

type StoredLesson = Parameters<typeof publicLesson>[0];

@Controller("api/lessons")
export class LessonsController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  @Get()
  async list(@Req() req: Request): Promise<LessonIndex> {
    const user = await currentUser(this.db, req);
    const projects = await this.db.query<LessonIndex["projects"][number]>(
      `SELECT p.id,p.name,u.name AS pm FROM projects p JOIN users u ON u.id=p.manager_id WHERE ${visibleProjects} ORDER BY p.name`, [user.role, user.id],
    );
    const documents = await this.db.query<{ record: StoredLesson }>(
      `SELECT d.record FROM lesson_documents d JOIN projects p ON p.id=d.project_id WHERE ${visibleProjects} ORDER BY d.record->>'updatedAt' DESC`, [user.role, user.id],
    );
    return { projects: projects.rows, records: documents.rows.map(({ record }) => {
      const { id, status, updatedAt, finalizedAt, data } = record;
      const { projectId, projectName, preparedByName, documentDate } = data;
      return { id, status, updatedAt, finalizedAt, projectId, projectName, preparedByName, documentDate };
    }) };
  }

  @Get(":id")
  async get(@Req() req: Request, @Param("id") id: string) {
    const user = await currentUser(this.db, req);
    const { rows: [document] } = await this.db.query<{ project_id: string; record: StoredLesson }>(
      `SELECT d.project_id,d.record FROM lesson_documents d JOIN projects p ON p.id=d.project_id
       WHERE ${visibleProjects} AND d.id=$3`, [user.role, user.id, validId(id)],
    );
    if (!document) throw new NotFoundException("Dokumen Lesson Learned tidak ditemukan.");
    return publicLesson(document.record);
  }

  @Put(":id")
  async save(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    writeAccess(user);
    const input = lessonWriteSchema.safeParse(body);
    if (!input.success) throw new BadRequestException(input.error.issues[0]?.message || "Dokumen tidak valid.");
    if (input.data.status === "FINAL" && user.access_group?.approve === false)
      throw new ForbiddenException("Finalisasi memerlukan hak persetujuan.");
    const project = await projectAccess(this.db, user, input.data.data.projectId);
    validId(id);
    return transaction(this.db, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lesson:${id}`]);
      const { rows: [previous] } = await client.query<{ project_id: string; record: StoredLesson }>(
        "SELECT project_id,record FROM lesson_documents WHERE id=$1", [id],
      );
      if (previous && previous.project_id !== project.id)
        throw new ConflictException("Proyek dokumen yang tersimpan tidak dapat diganti.");
      const result = writeLesson(previous?.record, id, input.data, user.id, new Date().toISOString(), "/brand/sdd.png");
      if ("error" in result) {
        if (result.status === 422) throw new UnprocessableEntityException(result.error);
        throw new ConflictException(result.error);
      }
      if (result.changed) {
        await client.query(
          `INSERT INTO lesson_documents(id,project_id,record) VALUES($1,$2,$3)
           ON CONFLICT(id) DO UPDATE SET record=EXCLUDED.record`, [id, project.id, result.record],
        );
        await audit(client, user, result.record.status === "FINAL" ? "lesson.finalized" : "lesson.saved", id);
      }
      return publicLesson(result.record);
    });
  }
}
