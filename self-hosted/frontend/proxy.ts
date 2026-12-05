import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export function proxy(request: NextRequest) {
  const sites = process.env.SHOCKWAVE_SITES_UI === '1';
  const nonce = sites ? '' : randomBytes(18).toString('base64');
  const operations = request.nextUrl.pathname === '/fase-1/operations.html';
  const scripts = ["'self'", ...(nonce ? ["'nonce-" + nonce + "'"] : [])];
  if (process.env.NODE_ENV === 'development') scripts.push("'unsafe-eval'");
  const policy = [
    "default-src 'self'", 'script-src ' + scripts.join(' '), "style-src 'self' 'unsafe-inline'",
    "font-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'",
    "frame-ancestors " + (operations ? "'self'" : "'none'"),
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({request: {headers}});
  response.headers.set(process.env.CSP_REPORT_ONLY === 'true'
    ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy', policy);
  return response;
}

export const config = {matcher: ['/((?!api/|_next/static/|_next/image/).*)']};
