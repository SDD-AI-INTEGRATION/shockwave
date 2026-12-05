import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Inject, Param, Post, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import type { Pool } from "pg";
import { createHash } from "node:crypto";
import argon2 from "argon2";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON, type WebAuthnCredential,
} from "@simplewebauthn/server";
import { z } from "zod";
import { checkOrigin, currentUser } from "./access.js";
import { audit, parse, transaction } from "./db.js";
import { newToken, tokenHash } from "./security.js";
import { attemptNumber, sessionCookie, startSession } from "./sessions.js";

type Flow = "google" | "passkey_register" | "passkey_login";
type FlowData = { challenge?: string; verifier?: string; nonce?: string; session?: string; label?: string };
type Passkey = {
  id: string; user_id: string; public_key: Buffer; counter: string;
  transports: WebAuthnCredential["transports"]; label: string; created_at: string;
};
const algorithms = [-7, -257];
const userHandle = (id: string) => Buffer.from(`shockwave:${id}`);
const encodedResponse = z.object({
  id: z.string().min(1).max(1024),
  rawId: z.string().min(1).max(1024),
  response: z.object({ clientDataJSON: z.string().min(1).max(16384) }).loose(),
  type: z.literal("public-key"),
}).loose();

export function authenticationOrigin() {
  try {
    const url = new URL(process.env.APP_ORIGIN || "http://localhost:3000");
    return url.protocol === "https:" || url.hostname === "localhost" && url.protocol === "http:" ? url : null;
  } catch { return null; }
}

function googleConfig() {
  const origin = authenticationOrigin();
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const domain = process.env.GOOGLE_WORKSPACE_DOMAIN?.trim().toLowerCase();
  if (!origin || !clientId || !clientSecret || !domain) return null;
  const redirectUri = `${origin.origin}/api/auth/google/callback`;
  return { origin, domain, redirectUri, clientId, oauth: new OAuth2Client({ clientId, clientSecret, redirectUri }) };
}

@Controller("api/auth")
export class AuthMethodsController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  private cookie(kind: Flow) { return `sw_${kind}`; }
  private flowCookie() {
    return { httpOnly: true, sameSite: "lax" as const, secure: authenticationOrigin()?.protocol === "https:", path: "/api/auth" };
  }
  private async createFlow(res: Response, kind: Flow, data: FlowData, userId?: string, token = newToken()) {
    const seconds = kind === "google" ? 300 : 120;
    await this.db.query("DELETE FROM auth_flows WHERE expires_at<=now()");
    await this.db.query("INSERT INTO auth_flows(token_hash,kind,user_id,data,expires_at) VALUES($1,$2,$3,$4,now()+$5::int*interval '1 second')",
      [tokenHash(token), kind, userId ?? null, JSON.stringify(data), seconds]);
    res.cookie(this.cookie(kind), token, { ...this.flowCookie(), maxAge: seconds * 1000 });
  }
  private async consume(req: Request, res: Response, kind: Flow, userId?: string, state?: string) {
    const token = req.cookies?.[this.cookie(kind)];
    res.clearCookie(this.cookie(kind), this.flowCookie());
    if (typeof token !== "string" || token.length !== 43 || (state !== undefined && state !== token))
      throw new BadRequestException("Verifikasi kedaluwarsa atau tidak valid. Silakan coba lagi.");
    const { rows: [flow] } = await this.db.query<{ data: FlowData }>(
      "DELETE FROM auth_flows WHERE token_hash=$1 AND kind=$2 AND user_id IS NOT DISTINCT FROM $3::uuid AND expires_at>now() RETURNING data",
      [tokenHash(token), kind, userId ?? null],
    );
    if (!flow) throw new BadRequestException("Verifikasi kedaluwarsa. Silakan coba lagi.");
    return flow.data;
  }
  private async throttle(req: Request, purpose: string, limit: number) {
    const key = tokenHash(`auth-method:${purpose}:${req.res?.locals.clientAddress ?? req.ip}`);
    if (await attemptNumber(this.db, key) > limit) {
      req.res?.setHeader("Retry-After","900");
      throw new HttpException("Terlalu banyak percobaan. Coba lagi dalam 15 menit.", HttpStatus.TOO_MANY_REQUESTS);
    }
  }
  private origin() {
    const origin = authenticationOrigin();
    if (!origin) throw new BadRequestException("Passkey memerlukan origin HTTPS.");
    return origin;
  }
  private async verifyPassword(userId: string, body: unknown, label: boolean) {
    const input = parse(z.object({
      password: z.string().min(1).max(128),
      label: label ? z.string().trim().min(1).max(80) : z.string().optional(),
    }), body);
    const key = tokenHash(`passkey-password:${userId}`);
    if (await attemptNumber(this.db, key) > 5) throw new HttpException("Terlalu banyak percobaan kata sandi.", HttpStatus.TOO_MANY_REQUESTS);
    const { rows: [user] } = await this.db.query("SELECT password_hash FROM users WHERE id=$1 AND active", [userId]);
    if (!user || !await argon2.verify(user.password_hash, input.password))
      throw new UnauthorizedException("Kata sandi tidak sesuai.");
    await this.db.query("DELETE FROM login_attempts WHERE key=$1", [key]);
    return input.label;
  }

  @Get("methods")
  methods() { return { google: !!googleConfig(), passkey: !!authenticationOrigin() }; }

  @Post("google/start") @HttpCode(200)
  async beginGoogle(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    checkOrigin(req);
    const config = googleConfig();
    if (!config) throw new BadRequestException("Google SSO belum dikonfigurasi.");
    await this.throttle(req, "google", 200);
    const state = newToken(), verifier = newToken(), nonce = newToken();
    await this.createFlow(res, "google", { verifier, nonce }, undefined, state);
    const url = new URL(config.oauth.generateAuthUrl({
      scope: ["openid", "email"], state, hd: config.domain,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: CodeChallengeMethod.S256,
    }));
    url.searchParams.set("nonce", nonce);
    return { url: url.href };
  }

  @Get("google/callback")
  async googleCallback(@Req() req: Request, @Res() res: Response, @Query("state") state: unknown, @Query("code") code: unknown) {
    const config = googleConfig();
    if (!config) throw new BadRequestException("Google SSO belum dikonfigurasi.");
    try {
      if (typeof state !== "string") throw new BadRequestException();
      const flow = await this.consume(req, res, "google", undefined, state);
      if (!flow.verifier || !flow.nonce || typeof code !== "string" || !code || code.length > 2048)
        throw new BadRequestException();
      const { tokens } = await config.oauth.getToken({ code, codeVerifier: flow.verifier, redirect_uri: config.redirectUri });
      if (!tokens.id_token) throw new UnauthorizedException();
      const ticket = await config.oauth.verifyIdToken({ idToken: tokens.id_token, audience: config.clientId });
      const profile = ticket.getPayload() as (NonNullable<ReturnType<typeof ticket.getPayload>> & { nonce?: string }) | undefined;
      if (!profile?.sub || !profile.email || !profile.email_verified ||
          profile.hd?.toLowerCase() !== config.domain || profile.nonce !== flow.nonce)
        throw new UnauthorizedException();
      const email = profile.email.toLowerCase();
      const { rows: [user] } = await this.db.query<{ id: string }>(
        `UPDATE users SET google_subject=$1 WHERE email=$2 AND active AND NOT must_change_password
         AND (google_subject=$1 OR google_subject IS NULL) RETURNING id`,
        [profile.sub, email],
      );
      if (!user) throw new UnauthorizedException();
      await startSession(this.db, req, res, user.id, "google", undefined, { google: { subject: profile.sub, email } });
      res.redirect(303, config.origin.origin);
    } catch {
      res.redirect(303, `${config.origin.origin}/?auth=google_error`);
    }
  }

  @Get("passkeys")
  async passkeys(@Req() req: Request) {
    const user = await currentUser(this.db, req);
    return { keys: (await this.db.query("SELECT id,label,created_at FROM passkeys WHERE user_id=$1 ORDER BY created_at", [user.id])).rows };
  }

  @Post("passkeys/register/options") @HttpCode(200)
  async registerOptions(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    checkOrigin(req);
    const origin = this.origin(), user = await currentUser(this.db, req);
    const label = await this.verifyPassword(user.id, body, true);
    const { rows } = await this.db.query<Passkey>("SELECT id,transports FROM passkeys WHERE user_id=$1", [user.id]);
    if (rows.length >= 10) throw new BadRequestException("Maksimal 10 passkey per akun.");
    const options = await generateRegistrationOptions({
      rpName: "Shockwave PMO", rpID: origin.hostname, userName: user.email, userDisplayName: user.name,
      userID: userHandle(user.id), timeout: 60_000, attestationType: "none", supportedAlgorithmIDs: algorithms,
      authenticatorSelection: { residentKey: "required", userVerification: "required" }, excludeCredentials: rows,
    });
    await this.createFlow(res, "passkey_register", { challenge: options.challenge, label, session: tokenHash(req.cookies[sessionCookie]) }, user.id);
    return options;
  }

  @Post("passkeys/register/verify") @HttpCode(200)
  async register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    checkOrigin(req);
    const origin = this.origin(), user = await currentUser(this.db, req);
    const flow = await this.consume(req, res, "passkey_register", user.id);
    if (!flow.challenge || !flow.label || flow.session !== tokenHash(req.cookies[sessionCookie]))
      throw new BadRequestException("Sesi pendaftaran telah berubah.");
    const response = parse(encodedResponse, body) as unknown as RegistrationResponseJSON;
    const result = await verifyRegistrationResponse({
      response, expectedChallenge: flow.challenge, expectedOrigin: origin.origin, expectedRPID: origin.hostname,
      requireUserVerification: true, supportedAlgorithmIDs: algorithms,
    }).catch(() => null);
    if (!result?.verified || !result.registrationInfo) throw new BadRequestException("Registrasi passkey gagal.");
    const credential = result.registrationInfo.credential;
    return transaction(this.db, async (client) => {
      const { rowCount } = await client.query(
        `SELECT u.id FROM users u JOIN sessions s ON s.user_id=u.id
         WHERE u.id=$1 AND u.active AND NOT u.must_change_password
         AND s.token_hash=$2 AND s.expires_at>now() FOR UPDATE OF u`,
        [user.id, flow.session],
      );
      if (!rowCount) throw new UnauthorizedException();
      const { rows: [count] } = await client.query("SELECT count(*)::int AS value FROM passkeys WHERE user_id=$1", [user.id]);
      if (count.value >= 10) throw new BadRequestException("Maksimal 10 passkey per akun.");
      const inserted = await client.query(
        "INSERT INTO passkeys(id,user_id,public_key,counter,transports,label) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [credential.id, user.id, Buffer.from(credential.publicKey), credential.counter, credential.transports ?? [], flow.label],
      );
      if (!inserted.rowCount) throw new ConflictException("Passkey sudah terdaftar.");
      await audit(client, user, "auth.passkey.added", user.id);
      return { success: true };
    });
  }

  @Delete("passkeys/:id")
  async remove(@Req() req: Request, @Param("id") credentialId: string, @Body() body: unknown) {
    checkOrigin(req);
    const user = await currentUser(this.db, req);
    await this.verifyPassword(user.id, body, false);
    return transaction(this.db, async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user.id]);
      if (process.env.ADMIN_REQUIRE_MFA==='true' && user.role==='admin' &&
          Number((await client.query('SELECT count(*) FROM passkeys WHERE user_id=$1',[user.id])).rows[0].count)<=1)
        throw new BadRequestException('Daftarkan passkey pengganti sebelum menghapus passkey terakhir.');
      const result = await client.query("DELETE FROM passkeys WHERE id=$1 AND user_id=$2", [credentialId, user.id]);
      if (!result.rowCount) throw new BadRequestException("Passkey tidak ditemukan.");
      await audit(client, user, "auth.passkey.removed", user.id);
      return { success: true };
    });
  }

  @Post("passkeys/login/options") @HttpCode(200)
  async loginOptions(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    checkOrigin(req);
    const origin = this.origin();
    await this.throttle(req, "passkey-login", 200);
    const options = await generateAuthenticationOptions({ rpID: origin.hostname, userVerification: "required", timeout: 60_000 });
    await this.createFlow(res, "passkey_login", { challenge: options.challenge });
    return options;
  }

  @Post("passkeys/login/verify") @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    checkOrigin(req);
    const origin = this.origin(), flow = await this.consume(req, res, "passkey_login");
    if (!flow.challenge) throw new BadRequestException("Challenge passkey tidak tersedia.");
    const response = parse(encodedResponse, body) as unknown as AuthenticationResponseJSON;
    const { rows: [key] } = await this.db.query<Passkey>(
      "SELECT k.* FROM passkeys k JOIN users u ON u.id=k.user_id WHERE k.id=$1 AND u.active AND NOT u.must_change_password",
      [response.id],
    );
    if (!key || response.response.userHandle !== userHandle(key.user_id).toString("base64url"))
      throw new UnauthorizedException("Passkey tidak dikenali.");
    const result = await verifyAuthenticationResponse({
      response, expectedChallenge: flow.challenge, expectedOrigin: origin.origin, expectedRPID: origin.hostname,
      credential: { id: key.id, publicKey: Uint8Array.from(key.public_key), counter: Number(key.counter), transports: key.transports },
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) throw new UnauthorizedException("Verifikasi passkey gagal.");
    const updated = await this.db.query("UPDATE passkeys SET counter=$1 WHERE id=$2 AND counter=$3",
      [result.authenticationInfo.newCounter, key.id, key.counter]);
    if (!updated.rowCount) throw new UnauthorizedException("Verifikasi passkey berubah. Silakan coba lagi.");
    return startSession(this.db, req, res, key.user_id, "passkey", undefined, { passkeyId: key.id });
  }
}
