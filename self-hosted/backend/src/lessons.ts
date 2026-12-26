import { Body, Controller, Delete, Get, Inject, Param, Put, Req, UnprocessableEntityException, ConflictException, NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Request } from "express";
import type { Pool } from "pg";
import { checkOrigin, currentUser, projectAccess, validId, writeAccess } from "./access.js";
import { audit, transaction, visibleProjects } from "./db.js";
import { lessonWriteSchema, publicLesson, writeLesson, type LessonIndex } from "./lesson-learned.js";

import {recordRevision} from './document-workflow.js';
import {defaultDocumentBranding,effectiveDocumentLogo} from './sites-branding.js';
import {sessionCookie} from './sessions.js';
import {tokenHash} from './security.js';
import {autoLessonNumber,manualNumber,requireDocumentNumber} from './document-numbering.js';
import {workflowScope,lockWorkflowScope,assertWorkflowProject} from './project-workflow.js';
import {mayAct} from './menu-access.js';

type StoredLesson = Parameters<typeof publicLesson>[0];

@Controller("api/lessons")
export class LessonsController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  @Get()
  async list(@Req() req: Request): Promise<LessonIndex> {
    const user = await currentUser(this.db, req);
    const scope=await workflowScope(this.db,user);
    const projects = await this.db.query<LessonIndex["projects"][number]>(
      `SELECT p.id,p.name,CASE WHEN p.master_pm_id IS NOT NULL THEN p.master_pm_name WHEN p.pm_unassigned THEN '' ELSE u.name END AS pm FROM projects p JOIN users u ON u.id=p.manager_id WHERE ${visibleProjects} AND p.id=ANY($3::uuid[]) ORDER BY array_position($3::uuid[],p.id)`, [user.role, user.id,scope.projectIds],
    );
    const documents = await this.db.query<{ record: StoredLesson }>(
      `SELECT d.record FROM lesson_documents d JOIN projects p ON p.id=d.project_id WHERE ${visibleProjects} AND d.deleted_at IS NULL ORDER BY d.record->>'updatedAt' DESC`, [user.role, user.id],
    );
    return { projects: projects.rows, records: documents.rows.map(({ record }) => {
      const { id, status, updatedAt, finalizedAt, data } = record;
      const { projectId, projectName, preparedByName, documentDate, number } = data;
      return { id, status, updatedAt, finalizedAt, projectId, projectName, preparedByName, documentDate, number };
    }) };
  }

  @Get(":id")
  async get(@Req() req: Request, @Param("id") id: string) {
    const user = await currentUser(this.db, req);
    const { rows: [document] } = await this.db.query<{ project_id: string; record: StoredLesson }>(
      `SELECT d.project_id,d.record FROM lesson_documents d JOIN projects p ON p.id=d.project_id
       WHERE ${visibleProjects} AND d.deleted_at IS NULL AND d.id=$3`, [user.role, user.id, validId(id)],
    );
    if (!document) throw new NotFoundException("Dokumen Lesson Learned tidak ditemukan.");
    return publicLesson(document.record);
  }

  @Get(":id/revisions")
  async revisions(@Req() req:Request,@Param("id") id:string){
    const u=await currentUser(this.db,req);
    const result=await this.db.query(`SELECT r.version,r.recorded_at,r.event,r.content_hash,r.content
      FROM workspace_document_revisions r JOIN lesson_documents d ON d.id::text=r.document_id
      JOIN projects p ON p.id=d.project_id
      WHERE ${visibleProjects} AND d.deleted_at IS NULL AND d.id=$3 AND r.kind='lesson-learned' AND r.project_id=d.project_id
      ORDER BY r.version DESC LIMIT 100`,[u.role,u.id,validId(id)]);
    if(!result.rowCount)throw new NotFoundException("Dokumen Lesson Learned tidak ditemukan.");
    return result.rows;
  }
  @Put(":id")
  async save(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    writeAccess(user);
    const input = lessonWriteSchema.safeParse(body);
    if (!input.success) throw new BadRequestException(input.error.issues[0]?.message || "Dokumen tidak valid.");
    if(input.data.status==='FINAL'&&user.role!=='admin'&&user.access_group?.pmoAuthority!=='staff'&&(!user.access_group?.edit||user.access_group?.approve!==true))
      throw new ForbiddenException("Penerbitan Lesson Learned memerlukan hak persetujuan.");
    const project = await projectAccess(this.db, user, input.data.data.projectId);
    validId(id);
    return transaction(this.db, async (client) => {
      await lockWorkflowScope(client);
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lesson:${id}`]);
      const { rows: [previous] } = await client.query<{ project_id: string; record: StoredLesson; deleted_at:Date|null }>(
        "SELECT project_id,record,deleted_at FROM lesson_documents WHERE id=$1", [id],
      );
      if(previous?.deleted_at)throw new NotFoundException("Dokumen Lesson Learned tidak ditemukan.");
      if(!mayAct(user.access_group,'closure',previous?'update':'create'))
        throw new ForbiddenException("Anda tidak memiliki izin untuk menyimpan dokumen ini.");
      if (previous && previous.project_id !== project.id)
        throw new ConflictException("Proyek dokumen yang tersimpan tidak dapat diganti.");
      await projectAccess(client,user,project.id);
      if(!previous)await assertWorkflowProject(client,user,project.id);
      const session=await client.query('SELECT sites_branding FROM sessions WHERE token_hash=$1',[tokenHash(req.cookies[sessionCookie])]);
      const logo=effectiveDocumentLogo(session.rows[0]?.sites_branding??defaultDocumentBranding,'lesson-learned');
      const result = writeLesson(previous?.record, id, input.data, user.id, new Date().toISOString(), logo);
      if ("error" in result) {
        if (result.status === 422) throw new UnprocessableEntityException(result.error);
        throw new ConflictException(result.error);
      }
      if (result.changed) {
        // Reserve numbers only after optimistic-lock, idempotency and final
        // validation have succeeded. Retries reuse the original response.
        const data={...result.record.data};
        if(data.numberMode==='Manual'){
          data.number=manualNumber(data.number,result.record.status==='FINAL');
          if(result.record.status==='FINAL')await requireDocumentNumber(client,'lesson-learned',data.number,id);
        }else if(result.record.status==='FINAL')data.number=await autoLessonNumber(client,id,data.documentDate);
        else delete data.number;
        result.record.data=data;
        await client.query(
          `INSERT INTO lesson_documents(id,project_id,record) VALUES($1,$2,$3)
           ON CONFLICT(id) DO UPDATE SET record=EXCLUDED.record`, [id, project.id, result.record],
        );
        await recordRevision(client,'lesson-learned',id,result.record.version,null,project.id,user.id,result.record.status==='FINAL'?'finalized':'saved',result.record as unknown as Record<string,unknown>);
        await audit(client, user, result.record.status === "FINAL" ? "lesson.finalized" : "lesson.saved", id);
      }
      return publicLesson(result.record);
    });
  }

  @Delete(":id")
  async remove(@Req() req:Request,@Param("id") id:string){
    checkOrigin(req);
    const user=await currentUser(this.db,req);
    writeAccess(user);
    if(user.role!=='admin'&&!user.access_group?.permissions?.closure?.includes('delete'))
      throw new ForbiddenException("Anda tidak memiliki izin untuk menghapus dokumen ini.");
    validId(id);
    return transaction(this.db,async client=>{
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[`lesson:${id}`]);
      const {rows:[document]}=await client.query(`SELECT d.id,d.deleted_at FROM lesson_documents d
        JOIN projects p ON p.id=d.project_id WHERE ${visibleProjects} AND d.id=$3`,[user.role,user.id,id]);
      if(!document)throw new NotFoundException("Dokumen Lesson Learned tidak ditemukan.");
      if(!document.deleted_at){
        await client.query("UPDATE lesson_documents SET deleted_at=now(),deleted_by=$2 WHERE id=$1",[id,user.id]);
        await audit(client,user,'lesson.deleted',id);
      }
      return {ok:true};
    });
  }
}
