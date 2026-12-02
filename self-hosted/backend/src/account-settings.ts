import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, Patch, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import type { Pool } from "pg";
import { checkOrigin, currentUser, validId } from "./access.js";
import { appearanceSchema, defaultAppearance } from "./appearance.js";
import { audit, transaction } from "./db.js";
import { tokenHash } from "./security.js";
import { sessionCookie } from "./sessions.js";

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
    return {...defaultAppearance,collapsed:false,...row.appearance};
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
