// Synthetic fixtures only. Run with Node 22+ after npm ci.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const {buildSync}=require('esbuild');
const ExcelJS=require('exceljs');
const JSZip=require('jszip');
function load(entries){
  const contents=entries.map(([key,file])=>`export * as ${key} from ${JSON.stringify(path.resolve(file))};`).join('\n');
  const code=buildSync({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',packages:'external',write:false}).outputFiles[0].text;
  const filename=path.resolve('tests/.regression-runtime.cjs');
  const m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename));m._compile(code,filename);return m.exports;
}
const {domain,admin,lesson,logbook,project,master,target,assistant,workbook,columns}=load([
  ...[['domain','domain'],['admin','workspace-admin'],['lesson','lesson-learned'],['logbook','logbook'],['project','project-entry'],['master','master-data'],['target','corporate-target'],['assistant','assistant-knowledge'],['columns','workbook-migration']].map(([key,file])=>[key,`packages/shared/${file}.ts`]),
  ['workbook','apps/web/src/project-workbook.ts'],
]);
const ok=(s,v)=>{const r=s.safeParse(v);assert.ok(r.success, r.success?'':JSON.stringify(r.error.issues));return r.data};
const bad=(s,v)=>assert.equal(s.safeParse(v).success,false);
const legacyId='12345678-1234-1234-1234-123456789abc';
const fixture={name:'Karyawan Contoh',email:'  USER@EXAMPLE.COM ',password:'synthetic-test-only',groupId:legacyId};
assert.equal(ok(admin.newPersonSchema,fixture).email,'user@example.com');
bad(admin.newPersonSchema,{...fixture,email:'invalid'});
bad(admin.newPersonSchema,{...fixture,groupId:'invalid'});
ok(admin.assignGroupSchema,{groupId:admin.administratorId});
bad(admin.groupSchema,{name:'Contoh',menus:['projects','projects'],edit:true});
assert.deepEqual(ok(assistant.assistantQuestionSchema,{message:' test '}),{message:'test',attachments:[]});
bad(assistant.assistantQuestionSchema,{message:'test',attachments:Array.from({length:4},()=>({name:'Test',text:'Test'}))});
const meeting={date:'2026-12-08',title:'Rapat Contoh',moderatorId:'test'};
const created=ok(domain.meetingCreateSchema,meeting);assert.equal(created.notes,'');assert.equal(created.notulis,'');assert.equal(created.participants,'');
const updated=ok(domain.meetingUpdateSchema,{title:meeting.title,moderatorId:'test',version:1});assert.equal(updated.notulis,undefined);assert.equal(updated.participants,undefined);
bad(domain.meetingCreateSchema,{...meeting,date:'2026-02-30'});
const detail={name:'Proyek Contoh',customer:'',pm:'',sales:'',period:'',value:1234.56,billing:'',notes:'',resourceCount:1};
assert.equal(ok(domain.detailSchema,detail).value,1234.56);bad(domain.detailSchema,{...detail,value:Infinity});
const entry={id:legacyId,date:'2026-12-08',activity:'Uji',owner:'Karyawan Contoh',result:'',files:[{id:legacyId,name:'sample.txt',data:'dGVzdA=='}]};
ok(logbook.logbookSchema,{projectId:'P001',week:1,entries:[entry]});bad(logbook.logbookSchema,{projectId:'P001',week:1,entries:[entry,entry]});bad(logbook.logFileSchema,{...entry.files[0],name:'../sample.txt'});
const lessonFixture={projectId:'P001',projectName:'Proyek Contoh',preparedByName:'Karyawan Contoh',projectManagerName:'PM Contoh',documentDate:'2026-12-08',description:'',categories:[{id:legacyId,name:'Contoh',items:[{id:'12345678-1234-1234-1234-123456789abd',prompt:'Pertanyaan?',answer:null}]}]};
ok(lesson.lessonWriteSchema,{expectedVersion:0,requestId:legacyId,status:'DRAFT',data:lessonFixture});
bad(lesson.lessonDataSchema,{...lessonFixture,categories:[lessonFixture.categories[0],lessonFixture.categories[0]]});bad(lesson.lessonDataSchema,{...lessonFixture,unexpected:true});
assert.equal(ok(master.masterWriteSchema,{kind:'pm',name:' PM Contoh ',code:'',shortName:'',userId:'',unitId:''}).name,'PM Contoh');
bad(master.masterStatusSchema,{kind:'invalid',id:'test',active:true});
ok(target.corporateTargetSchema,{year:2026,amount:10000,weights:[25,25,25,25]});bad(target.corporateTargetSchema,{year:2026,amount:10000,weights:[25,25,25,24]});
async function run(){
  const book=new ExcelJS.Workbook();const sheet=book.addWorksheet(columns.projectDataSheet);sheet.addRow(columns.projectDataHeaders(2026));
  for(let i=1;i<=65;i++){
    const row=Array(columns.projectDataColumns.length).fill(null);row[0]=i;row[1]=`TEST-${i}`;row[2]=`Proyek Contoh ${i}`;row[6]='IT Infrastructure';row[10]=1.25;row[11]=0.5;row[24]='Open';sheet.addRow(row);
  }
  const buffer=await book.xlsx.writeBuffer();const zip=await JSZip.loadAsync(buffer);assert.ok(zip.file('xl/workbook.xml'));assert.ok(zip.file('xl/worksheets/sheet1.xml'));
  const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(buffer);assert.equal(loaded.getWorksheet(columns.projectDataSheet).rowCount,66);
  const file=new File([buffer],'synthetic.xlsx');const catalog={customerId:[],pmId:[],salesId:[]};
  const result=await workbook.readProjectImport(file,catalog,[]);assert.equal(result.length,65);assert.ok(result.every(r=>r.status==='valid'),JSON.stringify(result.filter(r=>r.status!=='valid')));
  const rows=result.map(r=>r.project);ok(project.projectImportRows,rows);bad(project.projectImportRows,[rows[0],rows[0]]);bad(project.projectImportRows,Array(201).fill(rows[0]));
  console.log(`PASS: eight shared modules; actual project workbook parser, 65 synthetic projects, 66 worksheet rows, XLSX/ZIP ${buffer.byteLength} bytes.`);
  const {pathToFileURL}=require('node:url');
  const browser=await import(pathToFileURL(path.resolve('../.generated/exceljs.mjs')).href);
  const BrowserExcelJS=browser.default??browser;
  const op=new BrowserExcelJS.Workbook();op.addWorksheet('WBS').addRow(['Contoh',1]);
  const bytes=await op.xlsx.writeBuffer();const roundtrip=new BrowserExcelJS.Workbook();await roundtrip.xlsx.load(bytes);
  assert.equal(roundtrip.getWorksheet('WBS').getCell('A1').value,'Contoh');
  console.log('PASS: audited operations browser ExcelJS round trip.');
}
run().catch(e=>{console.error(e);process.exitCode=1});
