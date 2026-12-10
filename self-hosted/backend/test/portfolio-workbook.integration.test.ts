import 'dotenv/config';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {zipSync,strToU8} from 'fflate';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {workbookMime} from '../src/portfolio-workbook.js';

test('G5.2 original XLSX upload is screened, atomic, immutable and Super Admin only',{skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const folder=await mkdtemp(join(tmpdir(),'shockwave-workbooks-'));
  const envKeys=['STORAGE_DIR','CLAMAV_ENABLED','CLAMAV_HOST','CLAMAV_PORT','UPLOAD_FILES_PER_HOUR','APP_ORIGIN'] as const;
  const before=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const origin='http://localhost:3000';
  process.env.STORAGE_DIR=folder;process.env.APP_ORIGIN=origin;
  process.env.CLAMAV_ENABLED='true';
  let reply='stream: OK\0';
  const scanned:Buffer[]=[];
  const scanner=createServer(socket=>{
    let packet=Buffer.alloc(0);
    socket.on('error',()=>{});
    socket.on('data',chunk=>{
      packet=Buffer.concat([packet,chunk]);
      const command='zINSTREAM\0';
      if(packet.length<command.length+4)return;
      const length=packet.readUInt32BE(command.length);
      if(packet.length<command.length+4+length+4)return;
      scanned.push(packet.subarray(command.length+4,command.length+4+length));
      socket.end(reply);
    });
  });
  await new Promise<void>(resolve=>scanner.listen(0,'127.0.0.1',resolve));
  process.env.CLAMAV_HOST='127.0.0.1';process.env.CLAMAV_PORT=String((scanner.address() as {port:number}).port);
  const app=await createApp(pool);
  try{
    await migrate(pool);
    const password=randomUUID();
    await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id) VALUES
      ('admin@workbook.test','Admin','admin',$1,NULL),
      ('finance@workbook.test','Finance','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO')),
      ('viewer@workbook.test','Viewer','viewer',$1,NULL)`,[await argon2.hash(password)]);
    await app.listen(0,'127.0.0.1');const base=await app.getUrl();
    const endpoint='/api/v1/projects/portfolio-snapshot/import',history='/api/v1/projects/master-project-history';
    async function login(who:string){
      const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:who+'@workbook.test',password})});
      assert.equal(r.status,200,await r.clone().text());return r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];
    }
    const ac=await login('admin'),fc=await login('finance'),vc=await login('viewer');
    const values=Array(32).fill(null);values[1]='QA-W';values[2]='Workbook QA';values[10]=10;values[11]=2;
    const input={year:2027,month:6,expectedSnapshotId:null as string|null,rows:[{row:2,values}]};
    const manifest='<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>';
    const parts={'[Content_Types].xml':strToU8(manifest),'xl/workbook.xml':strToU8('<workbook/>'),'xl/worksheets/sheet1.xml':strToU8('<worksheet/>')};
    const original=Buffer.from(zipSync(parts));
    const upload=(bytes=original,metadata=input,cookie=ac,name='Original QA.xlsx',requestOrigin=origin)=>{
      const data=Buffer.from(JSON.stringify(metadata)),prefix=Buffer.alloc(4);prefix.writeUInt32BE(data.length);
      return fetch(base+endpoint,{method:'POST',headers:{Origin:requestOrigin,Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(name),'X-Shockwave-Request':'1'},body:Buffer.concat([prefix,data,bytes])});
    };
    const get=(path:string,cookie=ac)=>fetch(base+path,{headers:{Cookie:cookie}});
    for(const [cookie,status] of [['',401],[fc,403],[vc,403]] as const)assert.equal((await upload(original,input,cookie)).status,status);
    assert.equal((await upload(original,input,ac,'../secret.xlsx')).status,400);
    assert.equal((await upload(original,input,ac,'a.xlsm')).status,400);
    assert.equal((await upload(original,input,ac,'a.xlsx','https://invalid.example.test')).status,403);
    assert.equal((await upload(Buffer.from('not xlsx'))).status,400);
    assert.equal((await upload(Buffer.from(zipSync({...parts,'xl/vbaProject.bin':strToU8('test')})))).status,400);
    reply='stream: Synthetic.Test FOUND\0';
    assert.equal((await upload()).status,422);
    reply='UNKNOWN COMMAND\0';
    assert.equal((await upload()).status,503);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_files')).rows[0].n,0);
    assert.deepEqual(await readdir(folder),[]);
    reply='stream: OK\0';
    const created=await upload();assert.equal(created.status,201,await created.clone().text());
    assert.deepEqual(scanned.at(-1),original);
    const saved=(await created.json()).snapshot;
    const entry=(await (await get(history)).json()).entries[0];
    assert.equal(entry.id,saved.id);assert.equal(entry.file_name,'Original QA.xlsx');assert.equal(entry.size_bytes,original.length);assert.equal(entry.scan_state,'clean');
    assert.equal(Object.hasOwn(entry,'storage_key'),false);
    const path=history+'/'+saved.id+'/file';
    for(const [cookie,status] of [['',401],[fc,403],[vc,403]] as const)assert.equal((await get(path,cookie)).status,status);
    const downloaded=await get(path);assert.equal(downloaded.status,200);
    assert.equal(downloaded.headers.get('content-type'),workbookMime);
    assert.equal(downloaded.headers.get('cache-control'),'no-store');
    assert.match(downloaded.headers.get('content-disposition')??'',/Original%20QA\.xlsx/);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),original);
    const stored=(await pool.query('SELECT * FROM portfolio_snapshot_files WHERE snapshot_id=$1',[saved.id])).rows[0];
    assert.equal(stored.checksum,createHash('sha256').update(original).digest('hex'));
    assert.deepEqual(await readFile(join(folder,stored.storage_key)),original);
    assert.equal((await upload()).status,409);
    process.env.UPLOAD_FILES_PER_HOUR='1';
    assert.equal((await upload(original,{...input,expectedSnapshotId:saved.id})).status,429);
    delete process.env.UPLOAD_FILES_PER_HOUR;
    assert.deepEqual(await readdir(join(folder,'workbooks')),[saved.id+'.xlsx']);
    const second=await upload(original,{...input,expectedSnapshotId:saved.id},ac,'Revision 2.xlsx');
    assert.equal(second.status,201,await second.clone().text());
    assert.equal((await (await get(history)).json()).entries.length,2);
    assert.deepEqual(Buffer.from(await (await get(path)).arrayBuffer()),original);
    await writeFile(join(folder,stored.storage_key),Buffer.from('tampered'));
    assert.equal((await get(path)).status,409);
    await writeFile(join(folder,stored.storage_key),original);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.workbook.uploaded'")).rows[0].n,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.workbook.rejected'")).rows[0].n,1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    await new Promise<void>(resolve=>scanner.close(()=>resolve()));
    for(const key of envKeys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
    await rm(folder,{recursive:true,force:true});
  }
});
