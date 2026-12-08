import type {RequestHandler} from 'express';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import type {Pool} from 'pg';
import {tokenHash} from './security.js';
import {positiveSetting} from './limits.js';

const routes = [
  [/\/auth\/(?:login|passkeys|password)|\/admin\/users\/[^/]+\/password/i, 'AUTH', 120],
  [/\/assistant\/ask/i, 'ASSISTANT', 30],
  [/\/import(?:\/|$)/i, 'IMPORT', 15],
  [/\/(?:documents|logbook-file)(?:\/|$)/i, 'UPLOAD', 120],
  [/\/export/i, 'EXPORT', 60],
] as const;

export function clientAddress(peer: string, forwarded: string, proxies: Set<string>) {
  peer = peer.replace(/^::ffff:/,'');
  const last = forwarded.split(',').at(-1)?.trim() || '';
  return proxies.has(peer) && isIP(last) ? last : peer;
}

export function rateLimiter(db: Pool): RequestHandler {
  const hits = new Map<string, number>();
  const limits = routes.map(([rule,name,value]) => ({rule, limit:positiveSetting('RATE_'+name+'_PER_MIN',value)}));
  const ipLimit = positiveSetting('RATE_IP_PER_MIN',2400);
  const userLimit = positiveSetting('RATE_USER_PER_MIN',600);
  let minute = 0;
  let trusted = new Set<string>();
  let refresh = 0;
  function count(key:string,max:number) {
    const seen = hits.get(key) || 0;
    if (seen >= max || (!seen && hits.size >= 100000)) return false;
    hits.set(key,seen+1);
    return true;
  }
  return async (req,res,next) => {
    if (!req.path.startsWith('/api/') || req.path === '/api/health') return next();
    const now = Date.now();
    if (Math.floor(now/60000) !== minute) {minute=Math.floor(now/60000);hits.clear();}
    if (process.env.TRUSTED_FRONTEND_HOST && now>=refresh) {
      refresh=now+30000;
      try {trusted = new Set((await lookup(process.env.TRUSTED_FRONTEND_HOST,{all:true})).map(r=>r.address));}
      catch {trusted.clear();}
    }
    const ip=clientAddress(req.socket.remoteAddress || '',req.get('x-forwarded-for') || '',trusted);
    res.locals.clientAddress=ip;
    const route=limits.find(r=>r.rule.test(req.path));
    const retry=()=>{res.set('Retry-After',String(60-Math.floor(Date.now()/1000)%60)).status(429).json({message:'Batas permintaan tercapai. Coba lagi sebentar.'});};
    if (!count('ip:'+ip,ipLimit) || (route && !count('ip:'+ip+':'+route.rule,route.limit))) return retry();
    const token=req.cookies?.sw_session;
    if (typeof token==='string' && token.length<=100) {
      const result=await db.query('SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at>now()',[tokenHash(token)]);
      const id=result.rows[0]?.user_id;
      if (id && (!count('user:'+id,userLimit) || (route && !count('user:'+id+':'+route.rule,route.limit)))) return retry();
    }
    next();
  };
}
