import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientAddress} from '../src/rate-limit.js';
test('IP uses the last forwarded address only for the known frontend peer',()=>{
  const peers=new Set(['172.18.0.4']);
  assert.equal(clientAddress('::ffff:172.18.0.4','10.3.0.2, 10.2.2.3',peers),'10.2.2.3');
  assert.equal(clientAddress('10.2.1.5','10.3.0.2',peers),'10.2.1.5');
});

import express from 'express';
import {rateLimiter} from '../src/rate-limit.js';
import type {Pool} from 'pg';
test('global IP limit responds with Retry-After and localized error',async()=>{
  process.env.RATE_IP_PER_MIN='1';
  const app=express();
  try {app.use(rateLimiter({} as Pool));} finally {delete process.env.RATE_IP_PER_MIN;}
  app.get('/api/example',(_req,res)=>res.json({ok:true}));
  const server=app.listen(0,'127.0.0.1');
  try {
    await new Promise<void>(resolve=>server.once('listening',resolve));
    const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api/example';
    assert.equal((await fetch(url)).status,200);
    const response=await fetch(url);
    assert.equal(response.status,429);
    assert.ok(Number(response.headers.get('retry-after'))>=1);
    assert.match((await response.json()).message,/Batas permintaan/);
  } finally {server.close();}
});
