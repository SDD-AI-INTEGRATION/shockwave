import { UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import type { Pool } from "pg";
import { audit, transaction } from "./db.js";
import { newToken, tokenHash, type User } from "./security.js";

export const sessionCookie = "sw_session";
export const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
});

export async function attemptNumber(db: Pool, key: string) {
  const { rows: [row] } = await db.query<{ attempts: number }>(
    `INSERT INTO login_attempts(key,attempts) VALUES($1,1)
     ON CONFLICT(key) DO UPDATE
     SET attempts=CASE WHEN login_attempts.window_start<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
         window_start=CASE WHEN login_attempts.window_start<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_start END
     RETURNING attempts`,
    [key],
  );
  return row.attempts;
}

type SessionProof = { passwordHash?: string; google?: { subject: string; email: string }; passkeyId?: string };

export async function startSession(db: Pool, req: Request, res: Response, userId: string, method: "password" | "google" | "passkey", attemptKey?: string, proof: SessionProof = {}) {
  const token = newToken();
  const user = await transaction(db, async (client) => {
    const { rows: [account] } = await client.query<User & { password_hash: string; google_subject: string | null }>(
      `SELECT u.id,u.name,u.email,u.role,u.must_change_password,u.password_hash,u.google_subject,(SELECT d.name FROM master_units d WHERE d.id=u.master_unit_id) AS department_name,
        CASE WHEN g.id IS NOT NULL AND u.role<>'admin' THEN
          jsonb_build_object('id',g.id,'name',g.name,'menus',g.menus,'edit',g.can_edit,'approve',g.can_approve,'permissions',g.permissions,'dataScope',g.data_scope,'pmoAuthority',g.pmo_authority,'pmoDepartment',EXISTS(SELECT 1 FROM master_units d WHERE d.id=u.master_unit_id AND d.active AND lower(trim(d.code))='pmo'))
        END AS access_group
       FROM users u LEFT JOIN access_groups g ON g.id=u.access_group_id WHERE u.id=$1 AND u.active FOR UPDATE OF u`, [userId],
    );
    if (!account || (method !== "password" && account.must_change_password) ||
        (proof.passwordHash && proof.passwordHash !== account.password_hash) ||
        (proof.google && (proof.google.subject !== account.google_subject || proof.google.email !== account.email)))
      throw new UnauthorizedException("Akun tidak dapat digunakan untuk masuk.");
    if (proof.passkeyId && !(await client.query("SELECT 1 FROM passkeys WHERE id=$1 AND user_id=$2", [proof.passkeyId, userId])).rowCount)
      throw new UnauthorizedException("Passkey tidak dikenali.");
    await client.query("DELETE FROM sessions WHERE expires_at<now()");
    const oldToken = req.cookies?.[sessionCookie];
    if (typeof oldToken === "string" && oldToken.length <= 100)
      await client.query("DELETE FROM sessions WHERE token_hash=$1", [tokenHash(oldToken)]);
    await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')", [tokenHash(token), account.id]);
    await client.query("DELETE FROM login_attempts WHERE key=$1 OR window_start<now()-interval '1 day'", [attemptKey ?? null]);
    await audit(client, account, method === "password" ? "auth.login" : `auth.login.${method}`, account.id);
    return {
      id: account.id, email: account.email, name: account.name, role: account.role,
      must_change_password: account.must_change_password, access_group: account.access_group, department_name: account.department_name,
    };
  });
  res.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
  return { user };
}
