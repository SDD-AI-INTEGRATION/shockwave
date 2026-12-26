import {mayAct} from "./menu-access.js";
import {documentLogoMenus,isSessionLogo} from "./sites-branding.js";
import {ForbiddenException, BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import type { Pool } from "pg";
import { checkOrigin, currentUser, validId,writeAccess } from "./access.js";
import { appearanceSchema, defaultAppearance } from "./appearance.js";
import { audit, parse, transaction } from "./db.js";
import { tokenHash } from "./security.js";
import { sessionCookie } from "./sessions.js";

const emptyDocumentIdentity={companyName:'',companyAddress:'',companyEmail:'',description:''};
const documentIdentitySchema=z.object({
  companyName:z.string().trim().max(200),
  companyAddress:z.string().trim().max(1000),
  companyEmail:z.string().trim().max(254).refine(value=>value===''||z.email().safeParse(value).success,'Email perusahaan tidak valid.'),
  description:z.string().trim().max(1000),
}).strict();

@Controller("api/auth")
export class AccountSettingsController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  @Get("preferences")
  async preferences(@Req() req: Request) {
    const user = await currentUser(this.db, req);
    const { rows: [row] } = await this.db.query("SELECT appearance FROM users WHERE id=$1", [user.id]);
    const result = appearanceSchema.strip().safeParse(row?.appearance);
    return result.success ? result.data : defaultAppearance;
  }

  @Patch("preferences")
  async save(@Req() req: Request, @Body() body: unknown) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    const result = appearanceSchema.safeParse(body);
    if (!result.success) throw new BadRequestException("Tema atau warna aksen tidak valid.");
    await this.db.query("UPDATE users SET appearance=coalesce(appearance,'{}'::jsonb) || $1::jsonb WHERE id=$2", [result.data, user.id]);
    return result.data;
  }

  @Get("workspace-preferences")
  async workspacePreferences(@Req() req: Request) {
    const user=await currentUser(this.db,req);
    const {rows:[row]}=await this.db.query("SELECT appearance FROM users WHERE id=$1",[user.id]);
    const branding=await this.db.query("SELECT sites_branding FROM sessions WHERE token_hash=$1",[tokenHash(req.cookies[sessionCookie])]);
    return {...defaultAppearance,collapsed:false,...row.appearance,documentBranding:branding.rows[0]?.sites_branding};
  }

  @Patch("sites-branding")
  async sitesBranding(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);writeAccess(u);
    const input=parse(z.object({scope:z.enum(['global',...documentLogoMenus]),logo:z.string().refine(isSessionLogo)}),body);
    const menu=input.scope==='assignment'?'assignments':input.scope==='risk'?'risks':input.scope==='lesson-learned'?'closure':input.scope;
    if(menu==='global'?u.role!=='admin':!mayAct(u.access_group,menu,'update'))throw new ForbiddenException();
    const path=input.scope==='global'?['global']:['menus',input.scope];
    const result=await this.db.query("UPDATE sessions SET sites_branding=jsonb_set(sites_branding,$1,to_jsonb($2::text)) WHERE token_hash=$3 RETURNING sites_branding",[path,input.logo,tokenHash(req.cookies[sessionCookie])]);
    return result.rows[0].sites_branding;
  }
  @Patch("workspace-preferences")
  async patchWorkspacePreferences(@Req() req: Request,@Body() body: unknown) {
    checkOrigin(req);
    const user=await currentUser(this.db,req);
    const input=appearanceSchema.partial().extend({collapsed:z.boolean().optional()}).strict().safeParse(body);
    if(!input.success)throw new BadRequestException("Preferensi tidak valid.");
    const {rows:[row]}=await this.db.query(
      "UPDATE users SET appearance=coalesce(appearance,'{}'::jsonb) || $1::jsonb WHERE id=$2 RETURNING appearance",
      [JSON.stringify(input.data),user.id]);
    return {...defaultAppearance,collapsed:false,...row.appearance};
  }

  @Get("document-identity")
  async documentIdentity(@Req() req:Request){
    const user=await currentUser(this.db,req);
    if(user.role!=='admin')throw new ForbiddenException();
    const {rows:[row]}=await this.db.query("SELECT identity FROM document_identity WHERE singleton=true");
    const validated=documentIdentitySchema.safeParse(row?.identity);
    return validated.success?validated.data:emptyDocumentIdentity;
  }

  @Patch("document-identity")
  async saveDocumentIdentity(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);
    const user=await currentUser(this.db,req);writeAccess(user);
    if(user.role!=='admin')throw new ForbiddenException();
    const identity=parse(documentIdentitySchema,body);
    await this.db.query("INSERT INTO document_identity(singleton,identity) VALUES(true,$1::jsonb) ON CONFLICT(singleton) DO UPDATE SET identity=excluded.identity",
      [JSON.stringify(identity)]);
    return identity;
  }

  @Get("sessions")
  async sessions(@Req() req: Request) {
    const user = await currentUser(this.db, req);
    const { rows } = await this.db.query(
      `SELECT public_id AS id,created_at,expires_at,token_hash=$2 AS current FROM sessions
       WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC`,
      [user.id, tokenHash(req.cookies[sessionCookie])],
    );
    return { sessions: rows };
  }

  @Delete("sessions/:id")
  async revoke(@Req() req: Request, @Param("id") id: string) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    return transaction(this.db, async (client) => {
      const result = await client.query(
        "DELETE FROM sessions WHERE user_id=$1 AND public_id=$2 AND token_hash<>$3",
        [user.id, validId(id), tokenHash(req.cookies[sessionCookie])],
      );
      if (!result.rowCount) throw new NotFoundException("Sesi lain tidak ditemukan.");
      await audit(client, user, "auth.session_revoked", id);
      return { ok: true };
    });
  }
}
