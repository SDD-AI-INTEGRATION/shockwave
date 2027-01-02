import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ExcelJS=require('exceljs');
const fixture='/@fs/'+resolve('scripts/fixtures/dashboard-age.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-corporate-year',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'corporate-year-fixture',configureServer(server){server.middlewares.use('/__year-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__year-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
const active={id:'qa-2026',year:2026,month:12,revision:3,created_at:'2026-12-25T00:00:00Z',is_active:true};
const history={id:'qa-2025',year:2025,month:12,revision:1,created_at:'2025-12-25T00:00:00Z',is_active:false};
let periods=[active,history];
const published={id:'qa-2027',year:2027,month:1,revision:1,created_at:'2027-01-02T00:00:00Z',is_active:true};
async function workbook(year){const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('Data proyek');sheet.addRow(['No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar','Perode awal','Perode akhir','Kontrak porsi '+year,'Realisasi revenue','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion','Keterangan']);const row=Array(32).fill(null);row[0]=1;row[1]='QA-'+year;row[2]='Synthetic '+year;row[10]=100;row[11]=20;row[24]='Open';sheet.addRow(row);return Buffer.from(await book.xlsx.writeBuffer());}
const targets=[{year:2027,amount:700000000,weights:[25,25,25,25],version:1},{year:2026,amount:500000000,weights:[25,25,25,25],version:7}];
function rows(year){const values=Array(36).fill(null);values[1]='QA-'+year;values[2]='Synthetic '+year;values[4]='Customer QA';values[6]='IT Infrastructure';values[8]='2025-01-01';values[24]='Open';return [{source_row:2,project_code:'QA-'+year,project_id:'qa-1',source_values:values,contract_amount:'100000000',actual_amount:'20000000',monthly_amounts:Array(12).fill(null),paid_through_cutoff:null}];}
let browser;
try{
 await server.listen();
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.clock.setFixedTime(new Date('2027-01-02T00:00:00Z'));
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 const reportYears=[];let targetListCalls=0,previewCalls=0,publicationCalls=0,referenceCalls=0;
 const original2026=await workbook(2026),awaitable2027=await workbook(2027);
 async function monitoringWorkbook(){const b=new ExcelJS.Workbook();const s=b.addWorksheet('Data proyek');s.addRow(['No.','No project','Project Desc','Alias','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir','Kont porsi 2027','Real. Rev 2027','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Stat. Proyek','Stat. Penagihan','Dok.','Sales','PM','Dept','Usia Proyek','Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS','Risk']);const row=Array(35).fill(null);row[0]=1;row[1]='QA-2027';row[2]='Monitoring 2027';row[4]='Customer QA';row[6]='IT Infrastructure';row[10]=100;row[11]=20;row[24]='Open';row[30]='Hijau';row[34]='BAU';s.addRow(row);return Buffer.from(await b.xlsx.writeBuffer());}
 await page.route('**/api/**',route=>{
  const url=new URL(route.request().url()),year=Number(url.searchParams.get('year'));
  if(url.pathname.endsWith('/portfolio-publication-preview')){previewCalls++;assert.equal(route.request().method(),'POST');const body=route.request().postDataJSON();assert.equal(body.year,2027);assert.equal(body.month,1);assert.equal(body.rows[0].values[1],'QA-2027');assert.equal(body.integrateProjects,body.rows[0].values.length===35);if(body.rows[0].values[31]==='Previous'){const v=body.rows[0].values;assert.equal(v[3],null);assert.equal(v[33],null);assert.equal(v[4],'Customer QA');assert.equal(v[10],100);assert.equal(v[11],20);assert.equal(v[24],'Open');assert.equal(v[30],'Hijau');assert.equal(v[32],'Current');assert.equal(v[34],'BAU');}const integration=body.integrateProjects?{reconciliation:{rows:[{row:2,code:'QA-2027',name:'Monitoring 2027',action:'conflict',messages:['Customer tidak ditemukan'],suggestions:[]}],linked:0,review:0,created:0,conflicts:1}}:{};return route.fulfill({json:{active,expectedSnapshotId:null,expectedActiveSnapshotId:active.id,nextRevision:1,added:1,updated:0,removed:1,unchanged:0,count:1,token:'synthetic-preview-token',...integration}});}
  if(url.pathname.endsWith('/portfolio-snapshot/import')){publicationCalls++;assert.equal(route.request().method(),'POST');const bytes=route.request().postDataBuffer();const size=bytes.readUInt32BE(0);const metadata=JSON.parse(bytes.subarray(4,4+size).toString());assert.equal(metadata.year,2027);assert.equal(metadata.month,1);assert.equal(metadata.expectedActiveSnapshotId,active.id);assert.equal(metadata.previewToken,'synthetic-preview-token');assert.equal(metadata.integrateProjects,false);periods=[published,{...active,is_active:false},history];return route.fulfill({json:{snapshot:published}});}
  assert.equal(route.request().method(),'GET','No other mutations are allowed');
  if(url.pathname==='/api/projects')return route.fulfill({json:{projects:[]}});
  if(url.pathname.endsWith('/projects/catalog'))return route.fulfill({json:{customerId:[{id:'qa-customer',label:'Customer QA'}],pmId:[{id:'qa-pm',label:'QA PM'}],salesId:[{id:'qa-sales',label:'QA Sales'}],departments:[{id:'qa-dept',code:'PMO',name:'PMO'}]}});
  if(url.pathname.endsWith('/master-project-history'))return route.fulfill({json:{entries:[{...active,file_name:'2026.xlsx'},{...published,file_name:'2027.xlsx'}]}});
  if(url.pathname.endsWith('/master-project-history/qa-2026/file')){referenceCalls++;return route.fulfill({body:original2026,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});}
  if(url.pathname.endsWith('/master-project-history/qa-2027/file')){referenceCalls++;return route.fulfill({body:awaitable2027,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});}
  if(url.pathname.endsWith('/portfolio-periods'))return route.fulfill({json:periods});
  if(url.pathname.endsWith('/workspace/corporate-targets')){targetListCalls++;return route.fulfill({json:targets});}
  if(url.pathname.endsWith('/portfolio-target'))return route.fulfill({json:{period:{year,month:Number(url.searchParams.get('month'))},target:targets.find(t=>t.year===year)??null}});
  if(url.pathname.endsWith('/portfolio-snapshot')){reportYears.push(year);const period=periods.find(p=>p.year===year);assert.ok(period,'No invented snapshot for 2027');return route.fulfill({json:{snapshot:period,scope:'all',rows:rows(year)}});}
  return route.fulfill({json:[]});
 });
 await page.goto(origin+'/__year-test?role=admin&screen=master');
 const control=page.getByRole('region',{name:'Pengaturan tahun korporat'});await control.waitFor();
 assert.ok((await control.innerText()).includes('2026'));
 const targetTable=page.getByRole('table');
 assert.ok((await targetTable.getByRole('row').filter({hasText:'2027'}).innerText()).includes('Persiapan'));
 assert.ok((await targetTable.getByRole('row').filter({hasText:'2026'}).innerText()).includes('Aktif'));
 const actionCell=targetTable.getByRole('row').filter({hasText:'2027'}).locator('.corporate-target-action-column');const geometry=await actionCell.evaluate(el=>{const cell=el.getBoundingClientRect(),buttons=Array.from(el.querySelectorAll('button'),b=>b.getBoundingClientRect());return {cell:cell.x+cell.width/2,buttons:(buttons[0].left+buttons[buttons.length-1].right)/2}});assert.ok(Math.abs(geometry.cell-geometry.buttons)<8,'Action icons are centered in their cell');
 await control.getByRole('button',{name:'Ubah tahun'}).click();
 const dialog=page.getByRole('dialog',{name:'Pratinjau tahun korporat'});
 async function checkYearFooter(){
   const measured=await dialog.evaluate(modal=>{const footer=modal.querySelector('.corporate-year-dialog-actions'),buttons=[...footer.querySelectorAll('button')],outer=modal.getBoundingClientRect(),bar=footer.getBoundingClientRect(),first=buttons[0].getBoundingClientRect(),last=buttons[1].getBoundingClientRect();return {left:first.left-outer.left,right:outer.right-last.right,bottom:outer.bottom-last.bottom,gap:last.left-first.right,top:first.top-bar.top,footerBottom:bar.bottom-last.bottom};});
   assert.ok(measured.left>=12&&measured.right>=12&&measured.right<=32&&measured.bottom>=12&&measured.top>=12&&measured.footerBottom>=12,'Footer buttons have aligned padding and right edge: '+JSON.stringify(measured));assert.ok(measured.gap>=6,'Footer buttons separated');
 }
 await checkYearFooter();
 await dialog.getByRole('combobox',{name:'Tahun korporat'}).selectOption('2027');
 await dialog.getByText('Belum tersedia',{exact:true}).first().waitFor();
 assert.equal(await dialog.getByText('700',{exact:true}).count(),1);
 await dialog.getByRole('button',{name:'Batal',exact:true}).click();
 assert.equal(await page.getByRole('region',{name:'Persiapan tahun 2027'}).count(),0);
 await control.getByRole('button',{name:'Ubah tahun'}).click();
 await dialog.getByRole('combobox',{name:'Tahun korporat'}).selectOption('2027');
 await dialog.getByRole('button',{name:'Simpan pilihan tahun'}).click();
 const planning=page.getByRole('region',{name:'Persiapan tahun 2027'});await planning.waitFor();
 await planning.getByText('700',{exact:true}).waitFor();
 assert.equal(await planning.getByText('Belum tersedia',{exact:true}).count(),4);
 await page.goto(origin+'/__year-test?role=admin');
 await page.getByRole('heading',{name:'Ringkasan 2026',exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Ringkasan 2027',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Ubah tahun'}).count(),0);
 assert.equal(await page.getByRole('region',{name:'Persiapan tahun 2027'}).count(),0);
 assert.ok(!reportYears.includes(2027));
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'/__year-test?role=admin&screen=master');
 await page.getByRole('region',{name:'Persiapan tahun 2027'}).waitFor();
 await control.getByRole('button',{name:'Ubah tahun'}).click();
 await checkYearFooter();
 await dialog.getByRole('combobox',{name:'Tahun korporat'}).selectOption('2025');
 await dialog.getByRole('button',{name:'Simpan pilihan tahun'}).click();
 assert.ok((await control.innerText()).includes('Histori'));
 await page.goto(origin+'/__year-test?role=admin');
 await page.getByRole('heading',{name:'Ringkasan 2026',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Ubah tahun'}).count(),0);
 await page.goto(origin+'/__year-test?role=admin&screen=master');
 await page.getByRole('button',{name:'Pratinjau laporan 2026',exact:true}).click();
 await dialog.getByRole('region',{name:'Pratinjau proyek 2026'}).getByText('Synthetic 2026',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Batal',exact:true}).click();
 await page.getByRole('button',{name:'Pratinjau laporan 2027',exact:true}).click();
 await dialog.getByText('Belum tersedia',{exact:true}).first().waitFor();
 assert.equal(await dialog.getByRole('region',{name:'Pratinjau proyek 2027'}).count(),0);
 await dialog.getByRole('button',{name:'Batal',exact:true}).click();
 await page.getByRole('button',{name:'Impor laporan 2027',exact:true}).click();
 const importer=page.getByRole('dialog',{name:'Impor dan konfirmasi laporan 2027'});await importer.waitFor();
 assert.equal(await importer.getByLabel('Bulan cutoff',{exact:true}).count(),0);
 assert.equal(await importer.getByRole('checkbox',{name:/Integrasikan proyek operasional/}).count(),0);
 await importer.getByText('Januari 2027',{exact:true}).waitFor();
 const refDownload=page.waitForEvent('download');await importer.getByRole('button',{name:'Unduh Master Proyek 2026 (referensi)',exact:true}).click();
 const refFile=await refDownload;assert.equal(refFile.suggestedFilename(),'Master Proyek 2026 - Desember r3.xlsx');const refBook=new ExcelJS.Workbook();await refBook.xlsx.readFile(await refFile.path());assert.equal(refBook.getWorksheet('Data proyek').getCell('K1').text,'Kontrak porsi 2026');assert.equal(referenceCalls,1);
 const templateDownload=page.waitForEvent('download');await importer.getByRole('button',{name:/Unduh template Master Project/i}).click();
 const templateFile=await templateDownload,templateBook=new ExcelJS.Workbook();await templateBook.xlsx.readFile(await templateFile.path());
 const templateSheet=templateBook.getWorksheet('Data proyek');
 assert.deepEqual(templateSheet.getRow(1).values.slice(1),['No.','No project','Project Desc','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir','Kont porsi 2027','Real. Rev 2027','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Stat. Proyek','Stat. Penagihan','Dok.','Usia Proyek','Risk','Sales','PM','Dept','Keterangan Minggu Lalu','Keterangan Saat Ini']);
 assert.equal(templateSheet.getCell('AB2').dataValidation.type,'list');assert.equal(templateSheet.getCell('AA1001').dataValidation.type,'list');
 assert.equal(templateSheet.getColumn(8).numFmt,'yyyy-mm-dd');assert.equal(templateSheet.getColumn(10).numFmt,'#,##0.000000');
 templateSheet.getRow(2).values=[1,'QA-2027','Monitoring 2027','Customer QA',null,'IT Infrastructure',null,null,null,100,20,...Array(12).fill(null),'Open',null,null,'Hijau','BAU',null,null,null,'Previous','Current'];
 const templateBuffer=Buffer.from(await templateBook.xlsx.writeBuffer());
 const file=importer.locator('input[type=file]');
 await file.setInputFiles({name:'2026.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await workbook(2026)});
 await importer.getByText(/Workbook tahun 2026 tidak sesuai/).waitFor();
 assert.equal(previewCalls,0);assert.equal(publicationCalls,0);
 assert.equal(await importer.getByRole('button',{name:'Konfirmasi dan terbitkan',exact:true}).isDisabled(),true);
 await file.setInputFiles({name:'monitoring-2027.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await monitoringWorkbook()});
 await importer.getByText('Integrasi proyek: otomatis untuk format monitoring',{exact:true}).waitFor();
 await importer.getByText('Selesaikan konflik data sebelum menerbitkan dengan integrasi.',{exact:true}).waitFor();
 assert.equal(await importer.getByRole('checkbox',{name:/Integrasikan proyek operasional/}).count(),0);
 assert.equal(await importer.getByRole('button',{name:'Konfirmasi dan terbitkan',exact:true}).isDisabled(),true);assert.equal(publicationCalls,0);
 await file.setInputFiles({name:'master-33-2027.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:templateBuffer});
 await importer.getByText('Selesaikan konflik data sebelum menerbitkan dengan integrasi.',{exact:true}).waitFor();
 assert.equal(previewCalls,2);assert.equal(await importer.getByRole('button',{name:'Konfirmasi dan terbitkan',exact:true}).isDisabled(),true);
 await file.setInputFiles({name:'2027.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await workbook(2027)});
 await importer.getByText('Publikasi laporan saja (format lama)',{exact:true}).waitFor();
 await importer.getByText(/1 baris valid/).waitFor();

 await importer.getByRole('region',{name:'Dampak publikasi'}).waitFor();
 await importer.getByRole('region',{name:'Pratinjau Data Impor'}).getByText('Synthetic 2027',{exact:true}).waitFor();
 assert.equal(previewCalls,3);assert.equal(publicationCalls,0);
 const confirmButton=importer.getByRole('button',{name:'Konfirmasi dan terbitkan',exact:true});
 assert.equal(await confirmButton.isDisabled(),true);
 await importer.getByRole('checkbox',{name:/Saya telah memeriksa periode/}).check();
 await confirmButton.click();await importer.waitFor({state:'hidden'});
 assert.equal(publicationCalls,1);
 await page.getByRole('row').filter({hasText:'2027'}).getByText('Aktif',{exact:true}).waitFor();
 await page.getByRole('row').filter({hasText:'2026'}).getByText('Historis',{exact:true}).waitFor();
 await page.goto(origin+'/__year-test?role=admin');
 await page.getByRole('heading',{name:'Ringkasan 2027',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Ubah tahun'}).count(),0);
 await page.clock.setFixedTime(new Date('2028-01-02T00:00:00Z'));
 await page.goto(origin+'/__year-test?role=admin&screen=master');
 await page.getByRole('button',{name:'Impor laporan 2027',exact:true}).click();
 const nextYearRef=page.getByRole('button',{name:'Unduh Master Proyek 2027 (referensi)',exact:true});await nextYearRef.waitFor();assert.equal(await nextYearRef.isEnabled(),true);
 const ref2=page.waitForEvent('download');await nextYearRef.click();assert.equal((await ref2).suggestedFilename(),'Master Proyek 2027 - Januari r1.xlsx');assert.equal(referenceCalls,2);
 await page.getByRole('dialog',{name:'Impor dan konfirmasi laporan 2027'}).getByRole('button',{name:'Batal',exact:true}).click();
 await page.goto(origin+'/__year-test?role=staff&screen=master');
 await page.getByRole('heading',{name:'Target korporat',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Ubah tahun'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Impor laporan 2027'}).count(),0);
 assert.ok(targetListCalls>=4);
 console.log('Master row preview, centered actions, dynamic prior-year archive download, automatic cutoff and integration conflict guard, wrong-year rejection, gated synthetic publication, status refresh, unchanged dashboard structure and scoped permissions passed. No real mutations.');
}finally{await browser?.close();await server.close();}
