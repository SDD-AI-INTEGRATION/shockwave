import assert from 'node:assert/strict';
import {test} from 'node:test';
import {embeddedRasterBytes,workspaceDocumentImages} from '../src/sites-mom.js';

const tinyPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';

function pngHeader(width:number,height:number,size=24){
  const bytes=Buffer.alloc(size);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
  bytes.writeUInt32BE(13,8);bytes.write('IHDR',12);bytes.writeUInt32BE(width,16);bytes.writeUInt32BE(height,20);
  return 'data:image/png;base64,'+bytes.toString('base64');
}

test('embedded raster validation accepts ordinary images and rejects disguised or dangerous payloads',()=>{
  assert.ok(embeddedRasterBytes(tinyPng)>0);
  assert.throws(()=>embeddedRasterBytes('data:image/png;base64,'+Buffer.from('not an image').toString('base64')),/PNG/);
  assert.throws(()=>embeddedRasterBytes(pngHeader(4097,1)),/Dimensi/);
  assert.throws(()=>embeddedRasterBytes(pngHeader(1,1,5*1024*1024+1)),/5 MB/);
});

test('workspace image accounting enforces the aggregate document limit',()=>{
  const almostFourMb=pngHeader(1,1,4*1024*1024);
  assert.throws(()=>workspaceDocumentImages('mom',{photos:[almostFourMb,almostFourMb,almostFourMb]}),/10 MB/);
  assert.deepEqual(workspaceDocumentImages('risk',{signatures:{author:tinyPng}}).values,[tinyPng]);
});
