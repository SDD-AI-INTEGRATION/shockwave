import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:net';
import {clamd} from '../src/clamav.js';
test('scanner distinguishes clean, infected and unavailable replies',async()=>{
  let reply='stream: OK\0';
  const server=createServer(s=>s.once('data',()=>s.end(reply)));
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  process.env.CLAMAV_HOST='127.0.0.1';
  process.env.CLAMAV_PORT=String((server.address() as {port:number}).port);
  try {
    assert.equal(await clamd('INSTREAM',Buffer.from('sample')),'clean');
    reply='stream: Synthetic.Test FOUND\0';
    assert.equal(await clamd('INSTREAM',Buffer.from('sample')),'infected');
    reply='UNKNOWN COMMAND\0';
    await assert.rejects(clamd('PING'),/belum siap/);
  } finally {server.close();delete process.env.CLAMAV_HOST;delete process.env.CLAMAV_PORT;}
});
