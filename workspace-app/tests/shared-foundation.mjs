import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const canonical = name => new URL('../packages/shared/' + name + '.ts', import.meta.url);
const preview = name => new URL('../sites-v122/packages/shared/' + name + '.ts', import.meta.url);

const bundledModules = new Map();
function bundledCanonical(name) {
  if (!bundledModules.has(name)) bundledModules.set(name, (async () => {
    // Exercise the real browser module and its dependencies through the same
    // bundler as the app. Native Node cannot resolve its extensionless imports.
    const {build} = await import('esbuild');
    const {fileURLToPath} = await import('node:url');
    const bundle = await build({entryPoints:[fileURLToPath(canonical(name))],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
    return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  })());
  return bundledModules.get(name);
}

for (const name of ['assignment', 'risk-register', 'form-number', 'money']) {
  test(name + ': both frontends expose the same exports', async () => {
    const [shared, sites] = await Promise.all([import(canonical(name)), import(preview(name))]);
    assert.deepEqual(Object.keys(sites), Object.keys(shared));
    for (const key of Object.keys(shared)) assert.equal(sites[key], shared[key]);
  });
}

for (const name of ['assignment', 'risk-register']) {
  test(name + ': backend contract remains identical', async () => {
    const backend = new URL('../../self-hosted/backend/src/' + name + '.ts', import.meta.url);
    assert.deepEqual(await readFile(backend), await readFile(canonical(name)));
  });
}

test('numeric parsing and formatting preserve Indonesian decimal conventions', async () => {
  const { parseFormNumber } = await import(canonical('form-number'));
  const { parseRupiahInput, formatRupiah } = await import(canonical('money'));
  assert.equal(parseFormNumber('1.234,56'), 1234.56);
  assert.equal(parseFormNumber('1,25', {integer:true}), null);
  assert.equal(parseRupiahInput('Rp 1.234,56'), 1234.56);
  assert.equal(parseRupiahInput('invalid'), null);
  assert.equal(formatRupiah(1234.56), 'Rp 1.234,56');
});

test('risk validation rejects duplicate row IDs', async () => {
  const { riskRegisterSchema } = await import(canonical('risk-register'));
  const row = {id:'demo-row',description:'Synthetic risk',impacts:[],severity:'Sedang',probability:'Rendah',response:''};
  const data = {fields:{},projectId:'demo-project',risks:[row]};
  assert.equal(riskRegisterSchema.safeParse(data).success, true);
  assert.equal(riskRegisterSchema.safeParse({...data,risks:[row,row]}).success, false);
});

test('issued assignments stay immutable', async () => {
  const { prepareAssignment } = await import(canonical('assignment'));
  assert.throws(() => prepareAssignment({}, false, {issued:'true'}, () => 1));
  assert.deepEqual(prepareAssignment({issued:'true'}, false, undefined, () => 1), {});
});

test('phase 7 shared design tokens match Sites and retain the deployed project layout', async () => {
  const active = new URL('../apps/web/src/', import.meta.url);
  const reference = new URL('../sites-v122/apps/web/src/', import.meta.url);
  for (const name of ['design.css','operations-theme.css','choice-bar.tsx']) {
    const deployed=await readFile(new URL(name,active)), pinned=await readFile(new URL(name,reference));
    if(name==='operations-theme.css'){
      assert.deepEqual(deployed.subarray(0,pinned.length),pinned,'pinned native theme base remains unchanged');
      const override=deployed.subarray(pinned.length).toString();
      assert.match(override,/--interactive-table-header:var\(--soft\)/);
      assert.match(override,/\.timeline-week-header\[data-current="true"\]/);
    }else if(name==='design.css'){const tokens=deployed.toString();assert.match(tokens,/@fontsource-variable\/geist/);assert.match(tokens,/--canvas:#09090b;--panel:#111113;--soft:#18181b/);assert.match(tokens,/--spacing: \.25rem/);assert.match(tokens,/--font-document:'Figtree Variable'/);assert.ok(!tokens.includes('tailwindcss/preflight'));}else if(name==='choice-bar.tsx'){assert.equal(deployed.toString().replace(/ data-slot="[^"]+"/g,'').replace(/\r\n/g,'\n'),pinned.toString().replace(/\r\n/g,'\n'),'shared tabs retain keyboard and selection behavior');}else assert.deepEqual(deployed,pinned);
  }
  const css=await readFile(new URL('styles.css',active),'utf8');
  for(const name of ['--touch-target','--compact-action-height','--tab-height','--filter-height','--badge-height']) {
    assert.ok(css.includes('var('+name+')'),name+' is consumed by the active UI');
  }
  assert.ok(css.includes('.projects-panel .data-table .col-project'));
  assert.ok(css.includes('.workspace-users tbody tr'));
});

test('phase 7 preserves deployed API adapters, financial permissions and BAST history', async () => {
  const src=new URL('../apps/web/src/',import.meta.url);
  const read=name=>readFile(new URL(name,src),'utf8');
  const [ui,account,projects,bast]=await Promise.all(['ui.tsx','account.tsx','projects.tsx','bast.tsx'].map(read));
  assert.ok(ui.includes("import('./server-auth')"));
  assert.ok(ui.includes("import('./server-workspace')"));
  assert.ok(account.includes('RequiredPasswordChange'));
  assert.ok(projects.includes('financeAccess&&'));
  assert.ok(bast.includes('DocumentRevisions'));
  assert.match(bast,/const allowDraft=!record\?\.data\.published&&\(record\?canUpdate:canCreate\)/);
  assert.match(bast,/if\(writing\.current\|\|!allowDraft\|\|/);
});

test('C330: outstanding BA is the sum of known positive project balances, not net revenue', async()=>{
  const {snapshotOutstanding}=await bundledCanonical('portfolio-snapshot');
  const row=(contract_amount,actual_amount)=>({contract_amount,actual_amount});
  const rows=[row('100000000','20000000'),row('5000000','10000000')];
  assert.equal(snapshotOutstanding(rows),80000000n);
  assert.equal(snapshotOutstanding(rows.slice(1)),0n);
  assert.equal(snapshotOutstanding([row(null,'0'),row('100',null)]),null);
  assert.equal(snapshotOutstanding([]),null);
  assert.equal(snapshotOutstanding([...rows,row(null,'0')]),80000000n);
  assert.equal(snapshotOutstanding([row('900719925474099399','1')]),900719925474099398n);
});

test('C335: period and annual achievement preserve full scope and unknown versus zero',async()=>{
  const {snapshotTargetProgress}=await bundledCanonical('portfolio-snapshot');
  const {cumulativeTarget}=await import(canonical('corporate-target'));
  const target={year:2027,amount:120000000,weights:[25,25,25,25],monthly:[[20,30,50],[25,25,50],[20,30,50],[10,20,70]]};
  assert.equal(cumulativeTarget(target,1),6000000);
  assert.equal(cumulativeTarget(target,6),60000000);
  assert.equal(cumulativeTarget(target,12),target.amount);
  const rows=[{actual_amount:'20000000'},{actual_amount:'10000000'}];
  assert.deepEqual(snapshotTargetProgress(rows,true,120000000n,60000000n),{annual:25,period:50});
  assert.deepEqual(snapshotTargetProgress(rows,false,120000000n,60000000n),{annual:null,period:null});
  assert.deepEqual(snapshotTargetProgress([...rows,{actual_amount:null}],true,120000000n,60000000n),{annual:null,period:null});
  assert.deepEqual(snapshotTargetProgress(rows,true,null,null),{annual:null,period:null});
  assert.deepEqual(snapshotTargetProgress(rows,true,120000000n,0n),{annual:25,period:null});
  assert.deepEqual(snapshotTargetProgress([{actual_amount:'0'}],true,120000000n,60000000n),{annual:0,period:0});
  assert.deepEqual(snapshotTargetProgress([],true,120000000n,60000000n),{annual:null,period:null});
});

test('C342: presentation in million Rupiah does not alter full-Rupiah inputs or BAST',async()=>{
  const {rupiahJuta}=await import(canonical('money-display'));
  const {parseRupiahInput,formatRupiah,formatMoneyNumber}=await import(canonical('money'));
  for(const [amount,expected] of [[1250000,'Rp 1,25 juta'],[1234567,'Rp 1,23 juta'],[1000000000,'Rp 1.000 juta'],[0,'Rp 0 juta'],[-1250000,'-Rp 1,25 juta']]){
    assert.equal(rupiahJuta(amount),expected);
    assert.equal(rupiahJuta(BigInt(amount)),expected);
  }
  assert.equal(rupiahJuta('1255000.00'),'Rp 1,26 juta');
  assert.equal(rupiahJuta(null),'—');
  assert.equal(parseRupiahInput(formatMoneyNumber(1234567)),1234567);
  assert.equal(parseRupiahInput('Rp 1,25 juta'),null);
  assert.equal(formatRupiah(1234567),'Rp 1.234.567');
});

test('G1: sum original Rupiah before rounding the displayed aggregate',async()=>{
  const {rupiahJuta}=await import(canonical('money-display'));
  const {sumKnown,snapshotTotal,snapshotForecast,snapshotOutstanding}=await bundledCanonical('portfolio-snapshot');
  const values=['334000','334000','334000'];
  const rows=values.map(actual_amount=>({actual_amount,contract_amount:'1334000',monthly_amounts:[null,actual_amount]}));
  assert.deepEqual(values.map(rupiahJuta),['Rp 0,33 juta','Rp 0,33 juta','Rp 0,33 juta']);
  assert.equal(sumKnown(values),1002000n);
  assert.equal(snapshotTotal(rows,'actual_amount'),1002000n);
  assert.equal(rupiahJuta(snapshotTotal(rows,'actual_amount')),'Rp 1 juta');
  assert.notEqual(rupiahJuta(snapshotTotal(rows,'actual_amount')),'Rp 0,99 juta');
  assert.equal(snapshotForecast(rows,1),1002000n);
  assert.equal(snapshotOutstanding(rows),3000000n);
  assert.equal(rupiahJuta(snapshotTotal([{actual_amount:'1005000'}],'actual_amount')),'Rp 1,01 juta');
  const large=['900719925474099399','334000','334000','334000','1005000'];
  assert.equal(sumKnown(large),900719925476106399n);
  assert.equal(rupiahJuta(sumKnown(large)),'Rp 900.719.925.476,11 juta');
  assert.equal(sumKnown([null,'0']),0n);
  assert.equal(sumKnown([null]),null);
});

test('C362: Conclusion row classes use v122 categories and neutral fallback',async()=>{
  const {snapshotConclusion,snapshotConclusionClass}=await bundledCanonical('portfolio-snapshot');
  for(const [value,expected] of [['Merah','red'],[' KUNING ','amber'],['hijau','green'],['BAU','neutral'],['Tanpa Conclusion','neutral'],['','neutral'],['—','neutral'],[null,'neutral'],[undefined,'neutral'],['QA Conclusion','neutral']]){
    assert.equal(snapshotConclusionClass(value),'snapshot-conclusion-'+expected);
  }
  assert.equal(snapshotConclusion(null),'BAU');
  assert.equal(snapshotConclusion('BAU'),'BAU');
});

test('C374a: DataTable row activation is opt-in and skips interactive descendants',async()=>{
  const {rowActivation}=await import(new URL('../apps/web/src/table-row-activation.ts',import.meta.url));
  assert.deepEqual(rowActivation(),{});
  // Model the DOM containment/closest contract without requiring a browser for unit tests.
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Element');
  class TestElement {
    constructor(tag,parent=null){this.tag=tag;this.parent=parent}
    contains(node){for(let p=node;p;p=p.parent)if(p===this)return true;return false}
    closest(selector){for(let p=this;p;p=p.parent)if(selector.split(',').includes(p.tag))return p;return null}
  }
  Object.defineProperty(globalThis,'Element',{value:TestElement,configurable:true,writable:true});
  try{
    const row=new TestElement('[tabindex]'),cell=new TestElement('td',row);
    let opens=0,prevented=0;
    const props=rowActivation(()=>opens++);
    assert.equal(props.tabIndex,0);
    props.onClick({target:cell,currentTarget:row});assert.equal(opens,1);
    for(const tag of ['button','a','input','select','textarea','label','summary','[role="button"]','[role="checkbox"]','[tabindex]']){
      const control=new TestElement(tag,cell),child=new TestElement('span',control);
      props.onClick({target:control,currentTarget:row});
      props.onClick({target:child,currentTarget:row});
      props.onKeyDown({target:control,currentTarget:row,key:'Enter',repeat:false,preventDefault:()=>prevented++});
    }
    props.onClick({target:new TestElement('button'),currentTarget:row});
    assert.equal(opens,1);assert.equal(prevented,0);
    for(const key of ['Enter',' '])props.onKeyDown({target:row,currentTarget:row,key,repeat:false,preventDefault:()=>prevented++});
    assert.equal(opens,3);assert.equal(prevented,2);
    props.onKeyDown({target:row,currentTarget:row,key:' ',repeat:true,preventDefault:()=>prevented++});
    props.onKeyDown({target:row,currentTarget:row,key:'Tab',repeat:false,preventDefault:()=>prevented++});
    assert.equal(opens,3);assert.equal(prevented,3);
  }finally{if(previous)Object.defineProperty(globalThis,'Element',previous);else delete globalThis.Element}
  const ui=await readFile(new URL('../apps/web/src/ui.tsx',import.meta.url),'utf8');
  assert.ok(ui.includes('rowActivation(onRowClick?()=>onRowClick(row):undefined)'));
  assert.ok(ui.includes('onClick={!onRowClick&&onRow?'));
});

test('C362 v133: Conclusion aliases and theme-aware row backgrounds match the staged reference',async()=>{
  const {snapshotConclusion,snapshotConclusionClass}=await bundledCanonical('portfolio-snapshot');
  for(const value of ['',null,'BAU','Tanpa Conclusion','Tidak ada conclusion','Business as usual','—','–','-']){
    assert.equal(snapshotConclusion(value),'BAU');assert.equal(snapshotConclusionClass(value),'snapshot-conclusion-neutral');
  }
  assert.equal(snapshotConclusion(' merah '),'Merah');
  assert.equal(snapshotConclusion('KUNING'),'Kuning');
  assert.equal(snapshotConclusion('hijau'),'Hijau');
  const active=await readFile(new URL('../apps/web/src/styles.css',import.meta.url),'utf8');
  const reference=await readFile(new URL('../sites-v133/apps/web/src/project-portfolio.css',import.meta.url),'utf8');
  for(const token of ['var(--red-bg)','var(--amber-bg)','var(--green-bg)','color-mix(in srgb,var(--risk-row) 72%,var(--panel))','color-mix(in srgb,var(--risk-row) 85%,var(--panel))']){
    assert.ok(reference.includes(token));assert.ok(active.slice(active.indexOf('/* C362: Sites v133')).includes(token));
  }
  assert.ok(!active.slice(active.indexOf('/* C362: Sites v133')).includes('snapshot-conclusion-neutral'));
});

test('G5.7 PM options match the owner Department or fall back to division when no Department is selected', async()=>{
  const {snapshotPmCandidates}=await bundledCanonical('portfolio-snapshot');
  const row=(pm,division,owner,unit)=>{const source_values=Array(32).fill(null);source_values[28]=pm;source_values[5]=division;source_values[29]=owner;return {source_values,pm_unit:unit}};
  const mapped=row('PM A','Unrelated source division','OPR',{name:'Project Management Officer',code:'PMO'});
  const other=row('PM B','PMO','OPR',{name:'Operations',code:'OPR'});
  const legacy=row('PM C','PMO','OPR',null);
  const unmatched=row('PM D','Other','SLS',null);
  const rows=[mapped,other,legacy,unmatched];
  assert.deepEqual(snapshotPmCandidates(rows),rows);
  assert.deepEqual(snapshotPmCandidates(rows,[' pmo ']),[mapped,legacy]);
  assert.deepEqual(snapshotPmCandidates(rows,['PMO']),[mapped,legacy]);
  assert.deepEqual(snapshotPmCandidates(rows,['Project Management Officer']),[mapped]);
  assert.deepEqual(snapshotPmCandidates(rows,['Operations']),[other]);
  assert.deepEqual(snapshotPmCandidates(rows,[],['OPR']),[other]);
  assert.deepEqual(snapshotPmCandidates(rows,['Other'],['OPR']),[other]);
  assert.deepEqual(snapshotPmCandidates(rows,[],['SLG']),[]);
});

test('G5.10 revenue report preserves exact totals and scope, while narrative and PDF/Word use Rp juta', async()=>{
  const {assistantReportReply,revenueDisplayCurrency,revenueDocumentCurrency}=await bundledCanonical('assistant-reports');
  const rows=[
    {id:'P101',detail:{name:'QA Recorded'},pillar:'IT Infrastructure',status:'Aktif',plan:12345678,actual:7654321,reported:true,simulated:false},
    {id:'P102',detail:{name:'QA Estimated'},pillar:'IT Infrastructure',status:'Aktif',plan:2500000,actual:1234567,reported:false,simulated:true},
    {id:'P103',detail:{name:'QA Other'},pillar:'Software Development',status:'Selesai',plan:99999999,actual:55555555,reported:true,simulated:false}
  ];
  const before=structuredClone(rows);
  const reply=assistantReportReply('Buat ringkasan pendapatan infrastruktur Word',rows);
  assert.equal(reply.revenueExport.format,'Word');
  assert.equal(reply.revenueExport.plan,14845678);
  assert.equal(reply.revenueExport.recorded,7654321);
  assert.equal(reply.revenueExport.estimated,1234567);
  assert.equal(reply.revenueExport.estimatedCount,1);
  assert.deepEqual(reply.revenueExport.rows.map(row=>row.id),['P101','P102']);
  assert.match(reply.text,/Total prognosa Rp 14,85 juta\. Realisasi tercatat Rp 7,65 juta\./);
  assert.match(reply.text,/Estimasi realisasi 1 proyek sebesar Rp 1,23 juta\./);
  assert.equal(reply.revenueExport.rows[0].plan,12345678);
  assert.equal(revenueDocumentCurrency(12345678,'Excel'),'Rp 12.345.678');
  for(const format of ['PDF','Word',undefined])assert.equal(revenueDocumentCurrency(12345678,format),'Rp 12,35 juta');
  assert.equal(revenueDisplayCurrency(0),'Rp 0 juta');
  assert.equal(revenueDisplayCurrency(-1234567),'-Rp 1,23 juta');
  assert.equal(revenueDisplayCurrency(1234567890),'Rp 1.234,57 juta');
  assert.equal(assistantReportReply('Buat ringkasan pendapatan 2027 PDF',rows).revenueExport,undefined);
  assert.equal(assistantReportReply('Buat ringkasan pendapatan PDF',[]).revenueExport,undefined);
  assert.equal(assistantReportReply('Buat ringkasan pendapatan proyek P103 PDF',rows.slice(0,2)).revenueExport,undefined);
  assert.deepEqual(rows,before);
});

test('v133 assistant MOM sample and participant groups match the published reference', async () => {
  const active=await import(canonical('mom-sample'));
  const reference=await import(new URL('../sites-v133/packages/shared/mom-sample.ts',import.meta.url));
  const {participantGroups,participantNames}=await import(canonical('document-workflow'));
  const reply=active.sampleMomReply(active.momSamplePrompt);
  assert.deepEqual(reply,reference.sampleMomReply(reference.momSamplePrompt));
  assert.deepEqual(participantGroups.map(({key,label})=>[label,participantNames(reply.mom.fields[key])]),[
    ['Internal',['Naya Fiktif · Project Manager','Rani Fiktif · Lead QA']],
    ['Pelanggan',['Ardi Fiktif · Perwakilan pelanggan']],
    ['Belum dikelompokkan',[]],
  ]);
  assert.deepEqual(participantNames('A; B\r\nC'),['A','B','C']);
  assert.equal(active.sampleMomReply('Ringkas progres'),null);
});

test('v133 executive memo action statuses match the review UI',async()=>{
  const {memoActionStatus}=await import(canonical('memo-action-status'));
  const expected=['Belum dimulai','Sedang berjalan','Tertunda','Selesai'];
  assert.deepEqual(['not_started','in_progress','pending','done'].map(memoActionStatus),expected);
  assert.deepEqual(expected.map(memoActionStatus),expected);
  assert.equal(memoActionStatus('legacy-status'),'legacy-status');
});


test('v133 snapshot presentation normalizes status, document and pillar labels without mutating source',async()=>{
  const {snapshotOperationalCategory,snapshotPillarValue,snapshotMatchesQuery}=await bundledCanonical('portfolio-snapshot');
  assert.deepEqual(['Open','open',' AKTIF ','Close','closed','Selesai',null,'-','other'].map(v=>snapshotOperationalCategory('status',v)),['Aktif','Aktif','Aktif','Selesai','Selesai','Selesai','Belum tersedia','Belum tersedia','other']);
  assert.deepEqual(['Y','ya','N','tidak'].map(v=>snapshotOperationalCategory('billing',v)),['Ya','Ya','Tidak','Tidak']);
  assert.deepEqual(['LKP','lengkap','pks','spk',0].map(v=>snapshotOperationalCategory('docs',v)),['Lengkap','Lengkap','PKS','SPK','Kode 0']);
  assert.equal(snapshotPillarValue('Infrastructure'),'IT Infrastructure');
  assert.equal(snapshotPillarValue('Infrastruktur & Jaringan'),'IT Infrastructure');
  assert.equal(snapshotPillarValue('Manage Services'),'Managed Services');
  assert.equal(snapshotPillarValue('Software'),'Software Development');
  assert.equal(snapshotPillarValue('unknown'),null);
  const values=Array(32).fill(null);values[2]='Workbook QA';values[4]='Client A';values[6]='Infrastructure';values[24]='Open';values[28]='PM Example';
  const row={project_code:'EXT-001',project_id:'uuid-test',source_values:values};
  for(const query of ['workbook qa','ext-001','CLIENT A','pm example','IT Infrastructure','uuid-test'])assert.equal(snapshotMatchesQuery(row,query),true,query);
  assert.equal(snapshotMatchesQuery(row,'not matched'),false);
  assert.equal(values[24],'Open');assert.equal(values[6],'Infrastructure');
});

test('v140: published document, search and dashboard interactions remain in the server-backed UI',async()=>{
  const root=new URL('../apps/web/src/',import.meta.url);
  const [mom,history,select,invoice]=await Promise.all([
    readFile(new URL('assistant-mom-word.ts',root),'utf8'),
    readFile(new URL('master-project-settings.tsx',root),'utf8'),
    readFile(new URL('search-select.tsx',root),'utf8'),
    readFile(new URL('snapshot-invoice-chart.tsx',root),'utf8'),
  ]);
  assert.ok(mom.includes("[{label:'Lokasi',value:f.location||f.online}],"));
  assert.ok(!mom.includes("{label:'Divisi',value:f.division}"));
  assert.ok(history.includes('<SettingsSearch label="Cari riwayat impor"'));
  // Both search and upload-status changes reset the shared table pagination.
  assert.ok(history.includes('rows={rows} searchKey={JSON.stringify([query,status])}'));
  assert.ok(history.includes('<SearchableFilter label="Filter status unggahan" value={status} onChange={setStatus}'));
  assert.ok(history.includes("(!status||(status==='active'?entry.is_active:!entry.is_active))&&matchesSettingsSearch(query,"));
  assert.ok(select.includes('const [active,setActive]=useState(-1)'));
  assert.ok(select.includes('const option=visible[active]??(search?visible[0]:undefined)'));
  assert.ok(invoice.includes("<span>{year} · Rp juta</span>"));
  assert.ok(invoice.includes('<strong>{formatAmount(value)}</strong>'));
});



import './snapshot-phase3.mjs';
import './snapshot-phase5-finance.mjs';
import './snapshot-phase5-differential.mjs';
import './server-auth-capabilities.mjs';
import './snapshot-dashboard-period.mjs';
import './snapshot-dashboard.mjs';
import './snapshot-dashboard-export.mjs';

// Regression: edit-group operations must preserve the Department from the
// directory. A missing unitId used to return "unitId: Invalid input".
test('workspace group permission saves include Department and preserve read-only grants', async()=>{
  const {workspaceGroupWritePayload,hostedWorkspaceGroupWritePayload}=await bundledCanonical('workspace-admin');
  const unitId='ee9c5730-ffb9-4871-9529-c1c4489489d2';
  const payload=workspaceGroupWritePayload({name:'Staff PMO',unitId,permissions:{
    dashboard:['read'],projects:['read'],operations:['read','update'],assistant:['read']
  }});
  assert.equal(payload.unitId,unitId);
  assert.deepEqual(payload.menus,['dashboard','projects','operations','assistant']);
  assert.equal(payload.edit,true);
  assert.deepEqual(payload.permissions,{dashboard:['read'],projects:['read'],operations:['read','update'],assistant:['read']});
  assert.throws(()=>workspaceGroupWritePayload({name:'Staff PMO',permissions:{projects:['read']}}),/Department/);
  assert.throws(()=>workspaceGroupWritePayload({name:'Staff PMO',unitId:'invalid',permissions:{projects:['read']}}),/Department/);
  const policy={approve:false,dataScope:'assigned_pm_sales',pmoAuthority:'staff'};
  const previous={menus:['dashboard','finance','portfolio'],edit:true,permissions:{finance:['read'],portfolio:['read']}};
  assert.deepEqual(hostedWorkspaceGroupWritePayload(payload,previous,policy),{
    ...payload,...policy,menus:[...payload.menus,'finance','portfolio'],
    permissions:{...payload.permissions,finance:['read'],portfolio:['read']},
  });
  const readOnly=workspaceGroupWritePayload({name:'Reader',unitId,permissions:{projects:['read']}});
  assert.deepEqual(hostedWorkspaceGroupWritePayload(readOnly,{menus:['portfolio'],edit:true},policy),{
    ...readOnly,...policy,menus:['projects','portfolio'],permissions:{projects:['read'],portfolio:['read']},
  });
});

// Display identity must come from the real access group, never from legacy
// edit/read-only compatibility roles used internally by the old UI.
test('self-hosted user profile and sidebar show actual access group',async()=>{
  const root=new URL('../apps/web/src/',import.meta.url);
  const [main,account,ui]=await Promise.all(['main.tsx','account.tsx','ui.tsx'].map(name=>readFile(new URL(name,root),'utf8')));
  assert.ok(main.includes("user.accessGroupName||roleNames[user.role]"));
  assert.ok(account.includes("user.accessGroupName||roleNames[user.role]"));
  assert.ok(ui.includes('accessGroupName?:string'));
});

// UAT: both dashboards share portfolio layout, but staff metrics/exports use
// only already-scoped operational projects and have no finance values.
test('scoped operational dashboard counts filtered projects without financial data',async()=>{
  const {operationalDashboardSummary,operationalExportHeaders,operationalExportRows}=await bundledCanonical('operational-dashboard');
  const row=(id,status,pillar,notes)=>({
    id,code:id,status,pillar,sub:'Operational',weeklyNotes:{lastWeek:'',currentWeek:notes},
    detail:{name:'Synthetic '+id,customer:'QA',pm:'Adit',sales:'Sales QA',period:'2026',
      value:'SECRET_FINANCIAL_VALUE',billing:'SECRET_FINANCIAL_BILLING',
      notes:'SECRET_FINANCIAL_NOTES',resourceCount:'PRIVATE_FINANCIAL'},
    importedRevenue:{plan:987654321,actual:123456789},plan:987654321,actual:123456789,
  });
  const scoped=[
    row('A','Aktif','IT Infrastructure','Ada pembaruan'),
    row('B','Selesai','Managed Services',''),
  ];
  const outOfScope=row('SECRET_PROJECT','Aktif','Software Development','secret');
  const metrics=operationalDashboardSummary(scoped);
  assert.equal(metrics.total,2);
  assert.equal(metrics.active,1);
  assert.equal(metrics.completed,1);
  assert.equal(metrics.updated,1);
  assert.equal(metrics.updatedPct,50);
  assert.equal(metrics.completedPct,50);
  assert.equal(metrics.pillarCounts.reduce((sum,row)=>sum+row.count,0),2);
  assert.deepEqual(operationalDashboardSummary([]).pillarCounts.map(p=>p.count),[0,0,0]);
  // The third project exists only outside the user's server-scoped input.
  assert.equal(operationalDashboardSummary([scoped[0]]).total,1);
  assert.equal(operationalDashboardSummary([outOfScope]).total,1);
  const records=operationalExportRows(scoped);
  assert.equal(records.length,2);
  assert.equal(records[0].length,operationalExportHeaders.length);
  const exported=JSON.stringify([operationalExportHeaders,records]);
  for(const secret of ['SECRET_PROJECT','SECRET_FINANCIAL_VALUE','SECRET_FINANCIAL_BILLING','SECRET_FINANCIAL_NOTES','PRIVATE_FINANCIAL','987654321','123456789'])
    assert.ok(!exported.includes(secret),secret+' must never appear in operational export');
});

test('non-finance dashboard uses scoped redacted workbook and operational fallback exports',async()=>{
  const src=new URL('../apps/web/src/',import.meta.url);
  const [projects,summary,workbook,portfolio]=await Promise.all(['projects.tsx','operational-dashboard.tsx','project-workbook.ts','portfolio-snapshot.tsx'].map(f=>readFile(new URL(f,src),'utf8')));
  assert.ok(projects.includes('const hasPortfolio=import.meta.env.MODE===\'self-hosted\'&&Boolean(dashboard||financeAccess)'));
  assert.ok(portfolio.includes('if(dashboardTargetAccess)void api<PortfolioTargetInfo>'));
  assert.ok(portfolio.includes("financeAccess||!['contract','actual','billing'].includes(column.id)"));
  assert.ok(portfolio.includes("mode==='view'?!rows.length:!fullFinanceAccess||!financialRows.length"));
  assert.ok(portfolio.includes('buildSnapshotTableWorkbook(rows,columnSettings.visible,adminDashboard?dashboardLayout.align:undefined)'));
  assert.ok(projects.includes('const scopedDashboard=dashboard&&pickerEnabled&&!financeAccess'));
  assert.ok(projects.includes('<OperationalDashboardSummary rows={filtered} totalInScope={currentProjects.length} showHero={!adminDashboard}/>'));
  assert.ok(projects.includes('if(financeAccess)await workbook.downloadProjectRows(filtered)'));
  assert.ok(projects.includes('else await workbook.downloadOperationalProjectRows(filtered)'));
  assert.ok(workbook.includes('operationalExportRows(projects)'));
  for(const forbidden of ['portfolio-snapshot','portfolio-target','snapshot-finance','dashboardRupiah','planAvailable','actualAvailable'])
    assert.ok(!summary.includes(forbidden),'staff summary must not refer to '+forbidden);
});

test('legacy special BA assets remain packaged without exposing retired creation paths',async()=>{
  const root=new URL('../apps/web/',import.meta.url);
  const source=new URL('src/',root);
  const [bast,editor,templates,word,pdf,css,workspace,pkg]=await Promise.all([
    'bast.tsx','bast-ba-editor.tsx','bast-ba-templates.ts','bast-ba-word.ts','bast-ba-pdf.ts','bast-ba.css','document-workspace.tsx'
  ].map(name=>readFile(new URL(name,source),'utf8')).concat(readFile(new URL('../package.json',import.meta.url),'utf8')));
  assert.ok(bast.includes("const templateCategories=['Infrastructure','Software','Managed Service','Lain-lain'] as const"));
  assert.ok(!bast.includes("const baCategory='Berita Acara Khusus'"));
  assert.ok(!bast.includes('<BastBaEditor'));
  assert.ok(bast.includes("const creatableTemplateKeys=templateKeys.filter(id=>id!=='bast2')"));
  assert.ok(bast.includes("if(kind==='bast2'&&opened.bast2)availableTemplates.push('bast2')"));
  assert.ok(editor.includes("formats=['Word','PDF'] as const"));
  assert.ok(templates.includes("'unit-test-checklist': {label:'BA Unit Test Checklist'"));
  assert.ok(word.includes("fetch(import.meta.env.BASE_URL+'ba-templates/'"));
  assert.ok(pdf.includes("source.dataset.baRevision"));
  assert.ok(css.includes('.bast-template-picker{margin:0 0 var(--space-3)}'));
  assert.ok(workspace.includes('pdfBuilder=buildDocumentPdf'));
  assert.equal(JSON.parse(pkg).dependencies['docx-preview'],'0.4.1');
  for(const file of ['fsd','sit','uat','go-live-aplikasi','go-live-pekerjaan','pir','pemeriksaan-perangkat','instalasi','serah-terima-perangkat','unit-test-checklist']){
    const bytes=await readFile(new URL('public/ba-templates/'+file+'.docx',root));
    assert.equal(bytes.subarray(0,2).toString(),'PK',file+' must be a real DOCX package');
  }
});

test('legacy Log Book text tokenizes malformed markup without emitting HTML elements',async ()=>{
  const {legacyLogbookText,legacyNoteEntries}=await bundledCanonical('logbook');
  const original='<p><b>Catatan &amp; pengujian</b><img src="data:image/png;base64,AAAA" alt="a > b"/></p><script>doNotShow()</script><style>doNotShowCSS</style>';
  const text=legacyLogbookText(original);
  assert.ok(text.includes('Catatan & pengujian'));
  assert.ok(text.includes('[Gambar tersimpan di arsip sumber]'));
  assert.ok(!text.includes('doNotShow')&&!text.includes('base64'));
  for(const input of [
    '<scr<script>ipt>alert(1)</scr</script>ipt>',
    '<script>alert(1)','<img src="broken','<sCrIpT x=">">payload</SCRIPT>',
    '&lt;script&gt;alert(1)&lt;/script&gt;','&#60;img src=x onerror=alert(1)&#62;',
    '&#x3c;svg onload=alert(1)&#x3e;','ordinary < comparison > literal',
    '<!-- <script>hidden</script> -->visible',
  ]){
    const output=legacyLogbookText(input);
    assert.ok(!/[<>]/.test(output),'No raw markup brackets: '+input);
  }
  assert.equal(legacyLogbookText('ordinary < comparison > literal'),'ordinary ‹ comparison › literal');
  assert.equal(legacyLogbookText('<p>First</p><p>Second</p>'),'First\n\nSecond');
  const operations={project:{start:'2027-01-01'},report:{weeks:{0:{ket:original}}}};
  assert.equal(legacyNoteEntries(operations,0)[0].result,text);
  assert.equal(operations.report.weeks[0].ket,original,'Original source is not modified');
});