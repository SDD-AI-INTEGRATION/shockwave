import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import type { Request } from "express";
import { z } from "zod";
import { tokenHash, type User } from "./security.js";
import { allowedOrigins } from './network.js';
import { groupAllows } from "./menu-access.js";
export function validId(id: string) {
  if (!z.uuid().safeParse(id).success)
    throw new BadRequestException("ID tidak valid.");
  return id;
}
export function checkOrigin(req: Request) {
  if (!req.headers.origin || !allowedOrigins().includes(req.headers.origin))
    throw new ForbiddenException("Origin tidak diizinkan.");
}
export async function currentUser(db: Pool, req: Request): Promise<User> {
  const token = req.cookies?.sw_session;
  if (typeof token !== "string" || token.length > 100)
    throw new UnauthorizedException("Silakan masuk kembali.");
  const result = await db.query(
    `SELECT u.id,u.name,u.email,u.role,u.must_change_password,(SELECT d.name FROM master_units d WHERE d.id=u.master_unit_id) AS department_name,
      CASE WHEN g.id IS NOT NULL AND u.role<>'admin' THEN
        jsonb_build_object('id',g.id,'name',g.name,'menus',g.menus,'edit',g.can_edit,'approve',g.can_approve,'permissions',g.permissions,'dataScope',g.data_scope,'pmoAuthority',g.pmo_authority,'pmoDepartment',EXISTS(SELECT 1 FROM master_units d WHERE d.id=u.master_unit_id AND d.active AND lower(trim(d.code))='pmo'))
      END AS access_group
      FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN access_groups g ON g.id=u.access_group_id
      WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`,
    [tokenHash(token)],
  );
  if (!result.rowCount)
    throw new UnauthorizedException("Sesi berakhir. Silakan masuk kembali.");
  if (
    result.rows[0].must_change_password &&
    !["/api/auth/me", "/api/auth/password", "/api/auth/logout"].includes(
      req.path,
    )
  )
    throw new ForbiddenException(
      "Ganti password sementara sebelum mengakses workspace.",
    );
  const user: User = result.rows[0];
  const route = typeof req.route?.path === "string" ? req.route.path : req.path;
  const kind = req.params?.kind;
  if(user.role!=='admin'&&!user.access_group&&!route.startsWith('/api/auth/'))throw new ForbiddenException('Akun belum memiliki grup akses. Hubungi administrator.');
  if(user.role==='viewer'&&!['GET','HEAD'].includes(req.method)&&!['/api/assistant/ask','/api/assistant/stream','/api/assistant/feedback'].includes(route)&&!route.startsWith('/api/auth/')&&!route.startsWith('/api/notifications/'))throw new ForbiddenException('Akses hanya baca.');
  if (user.access_group && !groupAllows(user.access_group, route, req.method, typeof kind === "string" ? kind : undefined))
    throw new ForbiddenException("Grup Anda tidak memiliki akses ke tindakan atau menu ini.");
  return user;
}
export function writeAccess(user: User) {
  if (user.role === "viewer" || user.access_group?.edit === false)
    throw new ForbiddenException("Akses hanya baca.");
}
export type AccessibleProject = {
  id: string;
  name: string;
  code: string;
  customer: string;
  manager_name: string;
  manager_id: string;
  pm_unassigned: boolean;
  master_pm_id: string|null;
  master_customer_id: string|null;
  master_sales_id: string|null;
  master_pm_name: string;
  owner_department_id: string|null;
  sales_contact: string;
  progress: number;
  start_date: Date;
  end_date: Date;
};
export async function projectAccess(
  db: Pool | PoolClient,
  user: User,
  id: string,
): Promise<AccessibleProject> {
  const result = await db.query(
    `SELECT p.*,u.name AS manager_name FROM projects p JOIN users u ON u.id=p.manager_id WHERE p.id=$1 AND p.archived_at IS NULL AND ($2='admin' OR rbac_project_access($3,p.id,p.manager_id,p.owner_department_id))`,
    [validId(id), user.role, user.id],
  );
  if (!result.rowCount)
    throw new ForbiddenException("Proyek tidak dapat diakses.");
  return result.rows[0];
}
