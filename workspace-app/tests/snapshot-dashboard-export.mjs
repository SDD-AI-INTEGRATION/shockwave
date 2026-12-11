import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const workspace=fileURLToPath(new URL('../',import.meta.url));

async function withWorkbook(run){
  const directory=await mkdtemp(join(workspace,'.snapshot-dashboard-export-'));
  try{
    const outfile=join(directory,'workbook.mjs');
    await build({stdin:{contents:[
      "export {buildSnapshotWorkbook} from './apps/web/src/snapshot-workbook';",
      "export {dashboardViewRows,dashboardReportRows} from './packages/shared/snapshot-dashboard';",
    ].join('\n'),resolveDir:workspace,sourcefile:'snapshot-dashboard-export-entry.ts',loader:'ts'},
    bundle:true,platform:'node',format:'esm',target:'es2022',external:['exceljs'],outfile});
    const module=await import(pathToFileURL(outfile).href);
    const {default:ExcelJS}=await import('exceljs');
    await run(module,ExcelJS);
  }finally{await rm(directory,{recursive:true,force:true})}
}

function reportRow(source_row,code){
  const source_values=Array(34).fill(null);
  source_values[0]=99;source_values[1]=code;source_values[2]='Report '+code;
  source_values[3]='Alias';source_values[4]='Customer';source_values[5]='Division';
  source_values[6]='IT Infrastructure';source_values[7]='Network';
  source_values[8]='2031-01-02';source_values[9]='2031-12-31';
  source_values[10]=10.123456;source_values[11]=1.234567;
  source_values[12]=0;source_values[13]=-0.000001;source_values[23]=2.5;
  source_values[24]='Open';source_values[25]='Y';source_values[26]='LKP';
  source_values[27]='Sales';source_values[28]='PM';source_values[29]='PMO';source_values[30]='Merah';
  source_values[31]='Previous week';source_values[32]='Current week';source_values[33]='Contract note';
  return {source_row,project_code:code,project_id:null,link_state:'unlinked',source_values,
    contract_amount:'10123456',actual_amount:'1234567',
    monthly_amounts:['0','-1',...Array(9).fill(null),'2500000'],paid_through_cutoff:null};
}

function currentProject(){
  return {id:'native-uuid',number:1,latestText:'',priorText:'',verification:false,entrySource:'manual',
    detail:{name:'Native project outside the report',customer:'Customer',pm:'PM',sales:'Sales',
      period:'2031',value:999999999,billing:'Monthly',notes:'Current note',resourceCount:1},
    references:{pillarId:'pilar-sumber-daya-ti',pillar:'Managed Services'},
    contractDates:['2031-02-01','2031-11-30'],manualStatus:'Aktif',
    weeklyNotes:{lastWeek:'',currentWeek:'Current native week'},
    pillar:'Managed Services',sub:'Resource Support',status:'Aktif',
    plan:999999999,actual:888888888,planAvailable:true,actualAvailable:true,
    simulated:false,reported:true,percent:89,end:null};
}

test('F1: actual financial workbook export rejects native-only and mixed dashboard populations',async()=>{
  await withWorkbook(async({buildSnapshotWorkbook,dashboardViewRows})=>{
    const source=[reportRow(2,'000471')],projects=[currentProject()];
    const before=structuredClone({source,projects});
    const mixed=dashboardViewRows(source,projects,true);
    const native=mixed.find(row=>row.view_origin==='project');
    assert.ok(native);
    for(const rows of [[native],mixed]){
      await assert.rejects(()=>buildSnapshotWorkbook(2031,rows,6,2,undefined,true),
        /hanya dapat memuat baris dari laporan/);
    }
    // Dropping view-only markers must not turn a display ordinal into an
    // original workbook row, even if a future caller loses its provenance type.
    const {view_origin,row_key,...untagged}=native;
    await assert.rejects(()=>buildSnapshotWorkbook(2031,[untagged],6,2,undefined,true),
      /hanya dapat memuat baris dari laporan/);
    assert.deepEqual({source,projects},before);
  });
});

test('F1: report-only exports retain the full schema, row order and original financial values',async()=>{
  await withWorkbook(async({buildSnapshotWorkbook,dashboardViewRows,dashboardReportRows},ExcelJS)=>{
    const source=[reportRow(17,'000471'),reportRow(2,'000008')];
    source[1].source_values[11]=null;source[1].actual_amount=null;
    const before=structuredClone(source);
    const mixed=dashboardViewRows(source,[currentProject()],true);
    const headers=[
      'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar',
      'Perode awal','Perode akhir','Kontrak porsi 2031','Realisasi revenue',
      'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
      'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion',
      'Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS',
    ];
    // Exercise both existing raw API report callers and the tagged financial
    // cohort from the new unified dashboard through real XLSX serialization.
    for(const rows of [source,dashboardReportRows(mixed)]){
      const generated=await buildSnapshotWorkbook(2031,rows,6,2,undefined,true);
      const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(await generated.xlsx.writeBuffer());
      const sheet=loaded.getWorksheet('Data proyek');
      assert.ok(sheet);assert.equal(sheet.rowCount,3);assert.equal(sheet.columnCount,34);
      assert.deepEqual(sheet.getRow(1).values.slice(1),headers);
      assert.deepEqual([sheet.getCell('B2').value,sheet.getCell('B3').value],['000471','000008']);
      for(let index=0;index<2;index++){
        const exported=sheet.getRow(index+2);
        const expected=[...source[index].source_values];
        expected[0]=index+1;expected[8]=new Date('2031-01-02T00:00:00Z');
        expected[9]=new Date('2031-12-31T00:00:00Z');
        assert.deepEqual(Array.from({length:34},(_,column)=>exported.getCell(column+1).value),expected);
        assert.equal(exported.getCell(2).type,ExcelJS.ValueType.String);
        assert.equal(exported.getCell(2).numFmt,'@');
      }
      const reconciliation=loaded.getWorksheet('Rekonsiliasi');
      assert.equal(reconciliation.rowCount,3);
      assert.equal(reconciliation.getCell('B2').value,'1234567');
      assert.equal(reconciliation.getCell('B3').value,null);
      assert.equal(reconciliation.getCell('C2').value,null);
      const guide=loaded.getWorksheet('Panduan');
      const notes=Array.from({length:guide.rowCount},(_,index)=>guide.getRow(index+1).getCell(1).value).join('\n');
      assert.match(notes,/Proyek yang belum tercakup laporan tidak dimasukkan/);
    }
    assert.deepEqual(source,before);
  });
});
