import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {after,before,test} from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {prepareCanonicalV133} from '../scripts/prepare-v133-acceptance.mjs';
import {phase5Fixture,workbookBytes} from '../../self-hosted/scripts/phase5-parity-fixture.mjs';

const workspace=fileURLToPath(new URL('../',import.meta.url));
const publishedZod=createRequire(import.meta.url).resolve('zod/v3');
const catalog={customerId:[],pmId:[],salesId:[]};
let temporary,published,current;

before(async()=>{
  const {referenceRoot}=await prepareCanonicalV133();
  temporary=await mkdtemp(join(workspace,'.phase5-differential-'));
  const currentParser=join(workspace,'apps/web/src/portfolio-snapshot.tsx');
  const publishedPortfolio=join(referenceRoot,'apps/web/src/project-portfolio.tsx');
  const privateExports=new Map([
    [currentParser,'export {parseWorkbook as parseWorkbookForAcceptance};'],
    [publishedPortfolio,'export {number as percentageFormatterForAcceptance};'],
  ]);
  // Expose the real private parser/formatter only in this test bundle. The
  // function bodies and the pinned published source remain unchanged.
  const exposePrivate={name:'phase5-private-exports',setup(builder){
    builder.onLoad({filter:/\/(?:portfolio-snapshot|project-portfolio)\.tsx$/},async({path})=>{
      const addition=privateExports.get(path);
      if(!addition)return;
      return {contents:await readFile(path,'utf8')+'\n'+addition,loader:'tsx'};
    });
  }};
  async function load(name,exports){
    const outfile=join(temporary,name+'.mjs');
    const contents=exports.map(([names,path])=>'export {'+names+'} from '+JSON.stringify(path)+';').join('\n');
    await build({stdin:{contents,resolveDir:workspace,loader:'ts'},outfile,bundle:true,
      format:'esm',platform:'node',target:'es2022',jsx:'automatic',external:['exceljs'],
      loader:{'.css':'empty'},plugins:[exposePrivate],
      // The original published app used Zod 3; the active parser keeps Zod 4.
      ...(name==='published'?{alias:{zod:publishedZod}}:{})});
    return import(pathToFileURL(outfile).href);
  }
  [published,current]=await Promise.all([
    load('published',[
      ['readProjectImport',join(referenceRoot,'apps/web/src/project-workbook.ts')],
      ['previewFinance,projectInvoiceAmount',join(referenceRoot,'packages/shared/project-portfolio-finance.ts')],
      ['percentageFormatterForAcceptance',publishedPortfolio],
    ]),
    load('current',[
      ['parseWorkbookForAcceptance',currentParser],
      ['snapshotTotal,snapshotForecast,snapshotOutstanding,snapshotTargetProgress,sumKnown',join(workspace,'packages/shared/portfolio-snapshot.ts')],
      ['buildSnapshotWorkbook',join(workspace,'apps/web/src/snapshot-workbook.ts')],
    ]),
  ]);
});
after(async()=>{if(temporary)await rm(temporary,{recursive:true,force:true})});

function workbookFile(bytes,name=phase5Fixture.filename){
  return {name,size:bytes.length,arrayBuffer:async()=>new Uint8Array(bytes).buffer};
}
function snapshotRows(source){
  const rupiah=value=>value===null?null:String(Math.round(value*1_000_000));
  return source.rows.map(({row,values})=>({source_row:row,project_code:values[1],project_id:null,
    source_values:[...values],contract_amount:rupiah(values[10]),actual_amount:rupiah(values[11]),
    monthly_amounts:values.slice(12,24).map(rupiah),paid_through_cutoff:null}));
}
function publishedRows(reviews){
  return reviews.map(({row,project},index)=>({id:'SYNTHETIC-'+index,entrySource:'excel',
    migrationSource:{row,year:phase5Fixture.year,values:project.source,issues:[]}}));
}
async function parseBoth(bytes){
  const originalHash=createHash('sha256').update(bytes).digest('hex');
  const file=workbookFile(bytes);
  const [reviews,source]=await Promise.all([
    published.readProjectImport(file,catalog,[]),current.parseWorkbookForAcceptance(file),
  ]);
  assert.ok(reviews.every(row=>row.status==='valid'),JSON.stringify(reviews.map(({row,status,message})=>({row,status,message}))));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),originalHash,'Neither parser changes the source workbook');
  const normalized=reviews.map(({row,project})=>({row,values:[...project.source.slice(0,31),
    project.draft.lastWeek,project.draft.currentWeek,project.contractNotes]}));
  assert.deepEqual(normalized,source.rows,'Normalize v133 weekly fields without dropping either note or the contract note');
  return {source,rows:snapshotRows(source),projects:publishedRows(reviews)};
}
function originalMetrics(projects){
  const rows=projects.flatMap(project=>published.previewFinance(project)??[]);
  const actual=rows.reduce((sum,row)=>sum+row.actual,0);
  const invoices=projects.map(project=>published.projectInvoiceAmount(project,11));
  // These are the published ProjectPortfolio reductions, using its actual
  // finance helpers and formatter, not current production values as an oracle.
  return {
    contract:rows.reduce((sum,row)=>sum+row.contract,0),actual,
    outstanding:rows.reduce((sum,row)=>sum+Math.max(0,row.contract-row.actual),0),
    decemberPeriod:rows.reduce((sum,row)=>sum+row.months[11],0),
    decemberInvoice:invoices.some(value=>value!==null)?invoices.reduce((sum,value)=>sum+(value??0),0):null,
    achievement:rows.length?published.percentageFormatterForAcceptance.format(actual/phase5Fixture.target.amount*100):null,
  };
}
function currentMetrics(rows){
  const display=value=>value===null?null:Number(value);
  const achievement=current.snapshotTargetProgress(rows,true,BigInt(phase5Fixture.target.amount),BigInt(phase5Fixture.target.amount)).annual;
  return {
    contract:display(current.snapshotTotal(rows,'contract_amount')),actual:display(current.snapshotTotal(rows,'actual_amount')),
    outstanding:display(current.snapshotOutstanding(rows)),decemberPeriod:display(current.snapshotForecast(rows,11)),
    decemberInvoice:display(current.sumKnown(rows.map(row=>row.monthly_amounts[11]))),
    achievement:achievement===null?null:achievement.toLocaleString('id-ID'),
  };
}

test('Phase 5 differential: the same synthetic workbook preserves fields, dates and both weekly notes',async()=>{
  const {source,rows}=await parseBoth(workbookBytes());
  assert.equal(source.year,phase5Fixture.year);
  assert.deepEqual(source.rows,phase5Fixture.rows);
  assert.deepEqual(rows.map(row=>row.project_code),['QA-P5-Z','QA-P5-A']);
  assert.deepEqual(rows[1].monthly_amounts.slice(1,3),['-1000','1000']);
  const target={period:{year:phase5Fixture.year,month:phase5Fixture.month},target:phase5Fixture.target};
  const exported=await current.buildSnapshotWorkbook(phase5Fixture.year,rows,phase5Fixture.month,1,target,false);
  const roundTrip=await parseBoth(Buffer.from(await exported.xlsx.writeBuffer()));
  assert.deepEqual(roundTrip.source,source,'Current export remains readable by both real parsers without losing source values');
});

test('Phase 5 differential: complete-data totals and nearest-tenth achievement match published v133',async()=>{
  const {rows,projects}=await parseBoth(workbookBytes());
  const expected={contract:120_000_000,actual:60_000_000,outstanding:60_000_000,
    decemberPeriod:20_000_000,decemberInvoice:20_000_000,achievement:'43,8'};
  assert.deepEqual(originalMetrics(projects),expected);
  assert.deepEqual(currentMetrics(rows),expected);
  assert.equal(current.snapshotForecast(rows,phase5Fixture.month),30_000_000n);
  for(let month=0;month<12;month++){
    const original=projects.map(project=>published.projectInvoiceAmount(project,month));
    assert.equal(current.sumKnown(rows.map(row=>row.monthly_amounts[month])),BigInt(original.reduce((sum,value)=>sum+(value??0),0)));
  }
});

test('Phase 5 differential: incomplete finance stays an explicit protected deviation',async()=>{
  function row(code,contract,actual,december){
    const values=[...phase5Fixture.rows[0].values];
    values[1]=code;values[2]='Synthetic '+code;values[10]=contract;values[11]=actual;
    values.fill(null,12,24);values[23]=december;
    return values;
  }
  const base=row('BASE',100,60,20);
  const cases=[
    {name:'missing actual',values:[base,row('MISSING-ACTUAL',20,null,2)],
      original:{contract:100_000_000,actual:60_000_000,outstanding:40_000_000,decemberPeriod:20_000_000,decemberInvoice:22_000_000,achievement:'43,8'},
      hosted:{contract:120_000_000,actual:60_000_000,outstanding:40_000_000,decemberPeriod:22_000_000,decemberInvoice:22_000_000,achievement:null}},
    {name:'missing contract',values:[base,row('MISSING-CONTRACT',null,5,3)],
      original:{contract:100_000_000,actual:60_000_000,outstanding:40_000_000,decemberPeriod:20_000_000,decemberInvoice:23_000_000,achievement:'43,8'},
      hosted:{contract:100_000_000,actual:65_000_000,outstanding:40_000_000,decemberPeriod:23_000_000,decemberInvoice:23_000_000,achievement:'47,4'}},
    {name:'all monthly values unknown',values:[row('UNKNOWN-MONTHS',20,5,null)],
      original:{contract:20_000_000,actual:5_000_000,outstanding:15_000_000,decemberPeriod:0,decemberInvoice:null,achievement:'3,6'},
      hosted:{contract:20_000_000,actual:5_000_000,outstanding:15_000_000,decemberPeriod:null,decemberInvoice:null,achievement:'3,6'}},
  ];
  for(const item of cases){
    const fixture={...phase5Fixture,rows:item.values.map((values,index)=>({row:index+2,values}))};
    const {rows,projects}=await parseBoth(workbookBytes(fixture));
    assert.deepEqual(originalMetrics(projects),item.original,item.name+' — original published behavior');
    assert.deepEqual(currentMetrics(rows),item.hosted,item.name+' — preserve known values and unknown markers');
  }
});
