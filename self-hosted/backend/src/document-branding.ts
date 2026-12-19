import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, Param, Patch, Req } from "@nestjs/common";
import type { Request } from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { checkOrigin, currentUser, writeAccess } from "./access.js";
import type { BrandingScope } from "./appearance.js";
import { transaction } from "./db.js";
import { mayAct } from "./menu-access.js";
import { tokenHash, type User } from "./security.js";
import { sessionCookie } from "./sessions.js";

const scopes = z.enum(["global", "assignments", "risks", "mom", "operations", "bast"]);
const maxLogoLength = 350_000;
const png = "data:image/png;base64,";

function isValidLogo(value: string) {
  if (value === "") return true;
  if (!value.startsWith(png)) return false;
  const data = value.slice(png.length);
  if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  return bytes.toString("ascii", 12, 16) === "IHDR" && width > 0 && width <= 480 && height > 0 && height <= 240;
}

export async function sessionLogo(db: Pool | PoolClient, req: Request, scope: BrandingScope) {
  const { rows } = await db.query<{ logo: string; scope: string }>(
    `SELECT logo,scope FROM session_document_branding b JOIN sessions s ON s.public_id=b.session_id
     WHERE s.token_hash=$1 AND b.scope IN ($2, 'global')`, [tokenHash(req.cookies[sessionCookie]), scope],
  );
  return rows.find((row) => row.scope === scope)?.logo ?? rows[0]?.logo ?? "";
}

function allow(user: User, scope: BrandingScope, action:'read'|'update'='read') {
  if (scope === "global" ? user.role !== "admin" : user.role!=='admin'&&(!user.access_group||!mayAct(user.access_group, scope,action)))
    throw new ForbiddenException("Anda tidak memiliki akses ke pengaturan logo ini.");
}

@Controller("api/auth/document-branding")
export class DocumentBrandingController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  @Get(":scope")
  async get(@Req() req: Request, @Param("scope") value: string) {
    const user = await currentUser(this.db, req);
    const scope = scopes.safeParse(value);
    if (!scope.success) throw new BadRequestException("Jenis logo tidak valid.");
    allow(user, scope.data);
    return { logo: await sessionLogo(this.db, req, scope.data) };
  }

  @Patch(":scope")
  async update(@Req() req: Request, @Param("scope") value: string, @Body() body: unknown) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    writeAccess(user);
    const scope = scopes.safeParse(value);
    const input = z.object({ logo: z.string().max(maxLogoLength).refine(isValidLogo) }).strict().safeParse(body);
    if (!scope.success || !input.success) throw new BadRequestException("Logo PNG tidak valid.");
    allow(user, scope.data,'update');
    return transaction(this.db, async (client) => {
      const { rows: [session] } = await client.query<{ public_id: string }>(
        "SELECT public_id FROM sessions WHERE token_hash=$1 AND expires_at>now() FOR UPDATE", [tokenHash(req.cookies[sessionCookie])],
      );
      if (!session) throw new ForbiddenException("Sesi berakhir. Silakan masuk kembali.");
      await client.query("DELETE FROM session_document_branding WHERE session_id=$1 AND ($2='global' OR scope=$2)",
        [session.public_id, scope.data]);
      if (input.data.logo) await client.query("INSERT INTO session_document_branding(session_id,scope,logo) VALUES($1,$2,$3)",
        [session.public_id, scope.data, input.data.logo]);
      return { logo: await sessionLogo(client, req, scope.data) };
    });
  }
}
