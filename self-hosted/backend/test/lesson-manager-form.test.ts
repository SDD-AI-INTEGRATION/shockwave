import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {lessonWriteSchema,writeLesson,publicLesson, type LessonData} from '../src/lesson-learned.js';

const now='2026-12-26T00:00:00.000Z';
const actor=randomUUID(), id=randomUUID();
const logo='/brand/sdd.png';
const legacy:LessonData={projectId:randomUUID(),projectName:'QA Project',preparedByName:'Historical Author',projectManagerName:'QA PM',
  documentDate:'2026-12-26',categories:[{id:randomUUID(),name:'QA',items:[{id:randomUUID(),prompt:'Question?',answer:'YES'}]}],
  description:'QA description',signatures:{prepared:'data:image/png;base64,AAAA',manager:'data:image/png;base64,AAAA'}};
const newData:LessonData={...legacy,preparedByName:'',place:'Jakarta',signatureMode:'manager',signatures:{manager:'data:image/png;base64,AAAA'}};

test('manager-only Lesson Learned validates place, permits one signer, reserves legacy author metadata and freezes format',()=>{
  const input=lessonWriteSchema.parse({expectedVersion:0,requestId:randomUUID(),status:'DRAFT',data:newData});
  const saved=writeLesson(undefined,id,input,actor,now,logo);
  assert.ok('record' in saved);
  assert.equal(saved.record.data.place,'Jakarta');assert.equal(saved.record.data.signatureMode,'manager');
  assert.equal(saved.record.data.signatures?.prepared,undefined);
  const duplicate=writeLesson(saved.record,id,{...input,expectedVersion:1,requestId:randomUUID(),status:'FINAL',data:{...newData,signatures:{...newData.signatures,prepared:'data:image/png;base64,AAAA'}}},actor,now,logo);
  assert.ok('error' in duplicate);assert.equal(duplicate.status,422);
  const altered=writeLesson(saved.record,id,{...input,expectedVersion:1,requestId:randomUUID(),status:'DRAFT',data:legacy},actor,now,logo);
  assert.ok('error' in altered);assert.equal(altered.status,409);
  const finalInput={...input,expectedVersion:1,requestId:randomUUID(),status:'FINAL' as const};
  const final=writeLesson(saved.record,id,finalInput,actor,now,'data:image/webp;base64,QA');
  assert.ok('record' in final);assert.equal(final.record.status,'FINAL');assert.equal(final.record.logo,'data:image/webp;base64,QA');
  assert.equal(final.record.data.place,'Jakarta');assert.equal(final.record.data.signatures?.prepared,undefined);
  const retry=writeLesson(final.record,id,finalInput,actor,now,logo);
  assert.ok('record' in retry);assert.equal(retry.changed,false);assert.deepEqual(publicLesson(retry.record),publicLesson(final.record));
});
test('prior issued Lesson Learned preserves two signatures and rejects format or author updates',()=>{
  const result=writeLesson(undefined,id,{expectedVersion:0,requestId:randomUUID(),status:'FINAL',data:legacy},actor,now,logo);
  assert.ok('record' in result);assert.deepEqual(result.record.data.signatures,legacy.signatures);
  assert.equal(result.record.data.preparedByName,'Historical Author');
  const update=writeLesson(result.record,id,{expectedVersion:1,requestId:randomUUID(),status:'DRAFT',data:newData},actor,now,logo);
  assert.ok('error' in update);assert.equal(update.status,409);assert.deepEqual(result.record.data,legacy);
});
