import {clamd,scanEnabled} from './clamav.js';
import {QuotaResponse} from './quota-response.js';
import {rateLimiter} from './rate-limit.js';
import {SitesDirectoryController} from "./sites-directory.js";
import {AuditController} from './audit-controller.js';
import {RecycleBinController} from './recycle-bin.js';
import {MasterDataController} from "./master-data.js";
import {CorporateTargetController} from "./corporate-target.js";
import {PortfolioSnapshotController} from "./portfolio-snapshot.js";
import {projectOwnerDepartmentJoin,projectOwnerDepartmentSelect,projectPmUnitJoins,projectPmUnitSelect} from './project-pm-unit.js';
import {mayReadWeeklyNotes,weeklyNotesJoins,weeklyNotesSelect} from './project-weekly-notes.js';
import {DocumentDirectoryController} from "./document-directory.js";
import { SitesDocumentsController } from "./sites-documents.js";
import { SitesProjectsController } from "./sites-projects.js";
import 'reflect-metadata';
import { BadRequestException, Body, Controller, Get, Inject, Module, Param, Patch, Post, Req, Res, UnauthorizedException, ForbiddenException, ConflictException, ServiceUnavailableException, HttpCode } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import pg, { Pool } from 'pg';

// DATE columns stay 'YYYY-MM-DD' strings. Parsing them as local-midnight Date
// objects shifts calendar dates by a day whenever the server is not on UTC.
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);
import express, { type Request, type Response } from 'express';
import argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { importedProjectSchema, loginSchema, projectSchema, tokenHash, type User } from './security.js';
import { z } from 'zod';
import { PmoController } from './pmo-controller.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {AdministrationController} from './administration.js';
import {DocumentsController} from './documents.js';
import { ApprovalsController } from './approvals.js';
import { ChangesController } from './changes.js';
import { ActionsController } from './actions.js';
import { FinanceController } from './finance.js';
import { NotificationsController } from './notifications.js';
import { PortfolioController } from './portfolio.js';
import { ClosureController } from './closure.js';
import { AssistantController } from './assistant.js';
import { GroupsController } from "./groups.js";
import { attemptNumber, cookieOptions, sessionCookie as COOKIE, startSession } from "./sessions.js";
import { AuthMethodsController } from "./auth-methods.js";
import { AccountSettingsController } from "./account-settings.js";
import { DocumentBrandingController } from "./document-branding.js";
import { LessonsController } from "./lessons.js";
import { SimproController } from "./simpro.js";
import { insertProject } from "./project-create.js";
import {ProjectWorkflowController} from "./project-workflow-controller.js";
import {lockWorkflowScope,touchWorkflowScope} from "./project-workflow.js";
import {syncWorkflowMeetings} from "./meeting-project-sync.js";
import { mayUse, mayAct, canImportProjects } from "./menu-access.js";
import {currentUser,checkOrigin,projectAccess as requireProjectAccess} from './access.js';
import {randomUUID} from 'node:crypto';

const uuid = (id: string) => { if (!z.uuid().safeParse(id).success) throw new BadRequestException('ID tidak valid.'); return id; };

@Controller('api')
class ApiController {
  constructor(@Inject('DB') private readonly db: Pool) {}
  private origin(req: Request) {
    checkOrigin(req);
  }
  private async user(req: Request): Promise<User> {
    return currentUser(this.db,req);
  }
  private async projectAccess(user: User, id: string) {
    await requireProjectAccess(this.db,user,id);
  }
  @Get('ready') async ready() {
    const {rows:[role]}=await this.db.query("SELECT rolsuper,has_schema_privilege(current_user,'public','CREATE') AS ddl FROM pg_roles WHERE rolname=current_user");
    if(process.env.RUNTIME_DATABASE_URL && (role.rolsuper || role.ddl))throw new ServiceUnavailableException('Hak role runtime perlu diperiksa.');
    if(scanEnabled())await clamd('PING');
    return {database:'ok',role:role.rolsuper||role.ddl?'compatibility':'restricted',scanner:scanEnabled()?'ready':'disabled'};
  }
  @Get('health') async health() {
    try { await this.db.query('SELECT 1'); return { status: 'ok' }; }
    catch { throw new ServiceUnavailableException('Database belum tersedia.'); }
  }
  @Post('auth/login') @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    this.origin(req);
    const input = loginSchema.safeParse(body);
    if (!input.success) throw new BadRequestException('Email atau password tidak valid.');
    const key = tokenHash(`${res.locals.clientAddress ?? req.ip}:${input.data.email}`);
    if (await attemptNumber(this.db, key) > 5) { res.setHeader('Retry-After','900'); res.status(429); return { message: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' }; }
    const result = await this.db.query('SELECT * FROM users WHERE email=$1', [input.data.email]);
    const account = result.rows[0];
    // Equal-cost hashing for unknown accounts reduces account enumeration through timing.
    const valid = account ? await argon2.verify(account.password_hash,input.data.password) : (await argon2.hash(input.data.password, { memoryCost: 65536, timeCost: 3, parallelism: 1 }), false);
    if (!valid || !account.active) throw new UnauthorizedException('Email atau password salah.');
    return startSession(this.db, req, res, account.id, "password", key, { passwordHash: account.password_hash });
  }
  @Get('auth/me') async me(@Req() req: Request) { return { user: await this.user(req) }; }
  @Post('auth/logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.origin(req);
    if (req.cookies?.[COOKIE]) await this.db.query('DELETE FROM sessions WHERE token_hash=$1',[tokenHash(String(req.cookies[COOKIE]))]);
    res.clearCookie(COOKIE,cookieOptions()); return { success: true };
  }
  @Get('projects') async projects(@Req() req: Request) {
    const user = await this.user(req);
    const notes=mayReadWeeklyNotes(user);
    const result = await this.db.query(`SELECT p.*,u.name AS manager_name,${projectPmUnitSelect} AS pm_unit,${projectOwnerDepartmentSelect} AS owner_department${notes?', '+weeklyNotesSelect+' AS weekly_notes':''} FROM projects p JOIN users u ON u.id=p.manager_id ${projectPmUnitJoins} ${projectOwnerDepartmentJoin} ${notes?weeklyNotesJoins:''} WHERE p.archived_at IS NULL AND ($1='admin' OR rbac_project_access($2,p.id,p.manager_id,p.owner_department_id)) ORDER BY p.created_at DESC`,[user.role,user.id]);
    if (mayUse(user.access_group, "finance")) return { projects: result.rows };
    return { projects: result.rows.map(({ revenue_forecast, revenue_actual, contract_number, contract_value, billing_terms, contract_notes, ...project }) => project) };
  }
  @Post('projects') async createProject(@Req() req: Request, @Body() body: unknown) {
    this.origin(req); const user = await this.user(req);
    if (user.role === 'viewer') throw new ForbiddenException('Akses hanya baca.');
    const parsed = projectSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map(i=>i.message).join(' '));
    if (!mayAct(user.access_group, "finance","create") && (parsed.data.billing_terms || parsed.data.contract_notes))
      throw new ForbiddenException('Grup Anda tidak memiliki akses ke informasi kontrak.');
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const result = await insertProject(client, user, parsed.data);
      await syncWorkflowMeetings(client,user);
      await client.query('COMMIT'); return result;
    } catch(error) { await client.query('ROLLBACK'); if ((error as {code:string}).code==='23505') throw new ConflictException('Kode proyek sudah digunakan.'); throw error; } finally { client.release(); }
  }
  @Post('projects/import') async importProjects(@Req() req: Request, @Body() body: unknown) {
    this.origin(req);
    const user = await this.user(req);
    if (!canImportProjects(user)) throw new ForbiddenException('Hanya admin yang dapat mengimpor proyek.');
    const input = z.object({ projects: z.array(importedProjectSchema).min(1).max(200) }).safeParse(body);
    if (!input.success)
      throw new BadRequestException(input.error.issues.map((issue) =>
        typeof issue.path[1] === "number"
          ? `Proyek ${issue.path[1] + 1}: ${issue.path.slice(2).join(".")} ${issue.message}`
          : issue.message).join("\n"));
    const projects = input.data.projects;
    if (new Set(projects.map((project) => project.code)).size !== projects.length)
      throw new BadRequestException("Kode proyek di workbook harus unik.");
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await lockWorkflowScope(client);
      const { rows: conflicts } = await client.query<{ code: string }>(
        "SELECT code FROM projects WHERE code=ANY($1::text[])",
        [projects.map((project) => project.code)],
      );
      if (conflicts.length) throw new ConflictException(`Kode sudah digunakan: ${conflicts.map((row) => row.code).join(", ")}.`);
      for (const project of projects) await insertProject(client, user, project, "excel");
      await syncWorkflowMeetings(client,user);
      await client.query('COMMIT');
      return { imported: projects.length };
    } catch (error) {
      await client.query('ROLLBACK');
      if ((error as { code?: string }).code === '23505')
        throw new ConflictException('Kode proyek sudah digunakan. Tidak ada baris yang diimpor.');
      throw error;
    } finally {
      client.release();
    }
  }
  @Patch('projects/:id/progress') async progress(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    this.origin(req); const user = await this.user(req);
    if(user.role === 'viewer') throw new ForbiddenException('Akses hanya baca.');
    await this.projectAccess(user,id);
    const input = z.object({ progress: z.number().int().min(0).max(100) }).safeParse(body);
    if(!input.success) throw new BadRequestException('Progres harus 0–100.');
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await lockWorkflowScope(client);
      await requireProjectAccess(client,user,id);
      await client.query('UPDATE projects SET progress=$1 WHERE id=$2',[input.data.progress,id]);
      await client.query('INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,$2,$3)',[id,input.data.progress,user.id]);
      await client.query(`INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'project.progress_updated',$2)`,[user.id,id]);
      await touchWorkflowScope(client,[id]);
      await syncWorkflowMeetings(client,user);
      await client.query('COMMIT'); return { success: true };
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  @Get('activity') async activity(@Req() req: Request) {
    const user = await this.user(req);
    const result = await this.db.query(`SELECT a.id,a.action,a.created_at,u.name FROM audit_logs a JOIN users u ON u.id=a.user_id WHERE a.user_id=$1 OR $2='admin' ORDER BY a.created_at DESC LIMIT 8`,[user.id,user.role]);
    return { activity: result.rows };
  }
}

export async function createApp(pool: Pool) {
  @Module({ controllers: [RecycleBinController,AuditController,ProjectWorkflowController, PortfolioSnapshotController, CorporateTargetController, DocumentDirectoryController, MasterDataController, SitesDirectoryController, SitesDocumentsController, SitesProjectsController, ApiController,PmoController,AdministrationController,DocumentsController,ApprovalsController,ChangesController,ActionsController,FinanceController,NotificationsController,PortfolioController,ClosureController,AssistantController,GroupsController,AuthMethodsController,SimproController,AccountSettingsController,DocumentBrandingController,LessonsController], providers: [{ provide: 'DB', useValue: pool }] }) class AppModule {}
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error','warn','log'] });
  app.useGlobalFilters(new QuotaResponse());
  app.use(cookieParser());
  app.use(rateLimiter(pool));
  app.use((req:Request,res:Response,next:()=>void)=>{
    const path=req.path;
    const method=req.method.toUpperCase();
    const isExport=method==='GET'&&/(?:export|download|\.xlsx|\.csv|\.pdf)(?:[/.]|$)/i.test(path);
    const isRead=method==='GET'&&!isExport&&path.startsWith('/api/')&&
      !/^\/api\/(?:v1\/)?(?:auth|audit-logs|notifications|activity)(?:\/|$)/.test(path)&&path!=='/api/health';
    const isMutation=['POST','PUT','PATCH','DELETE'].includes(method)&&
      !/^\/api\/(?:v1\/)?(?:auth|audit-logs)(?:\/|$)/.test(path)&&
      !/(?:\/import\/check|\/preview|\/search)$/.test(path);
    if((isExport||isRead||isMutation)&&path.startsWith('/api/'))res.on('finish',()=>{
      if(res.statusCode<200||res.statusCode>=300)return;
      const token=req.cookies?.[COOKIE];
      if(typeof token!=='string'||token.length>100)return;
      const action=isExport?'request.export':/\/import(?:\/|$)/.test(path)?'request.import':
        method==='GET'?'request.read':method==='POST'?'request.create':method==='DELETE'?'request.delete':'request.update';
      void pool.query(`INSERT INTO audit_logs(user_id,action,resource_id)
        SELECT s.user_id,$2,$3 FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`,
        [tokenHash(token),action,path]).catch(error=>console.error('Audit permintaan gagal:',error));
    });
    next();
  });
  app.use('/api/v1/documents', express.json({limit:'25mb'}));
  app.use('/api/lessons', express.json({limit:'4mb'}));
  app.useBodyParser('json',{limit:'2mb'});
  app.use(helmet());
  app.use((req:Request,res:Response,next:()=>void)=>{const requestId=randomUUID(),started=performance.now();res.setHeader('X-Request-ID',requestId);if(process.env.LOG_REQUESTS==='true')res.on('finish',()=>console.log(JSON.stringify({time:new Date().toISOString(),request_id:requestId,method:req.method,path:req.path,status:res.statusCode,duration_ms:Math.round(performance.now()-started)})));next();});
  app.use('/api', (_req: Request,res: Response,next: () => void) => { res.setHeader('Cache-Control','no-store'); next(); });
  // No public CORS: browser traffic uses the same-origin Next.js /api proxy.
  return app;
}
