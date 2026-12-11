import {rupiahJuta} from '../../../packages/shared/money-display';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import './portfolio-snapshot.css';
import {createPortal} from 'react-dom';
import {ChevronDown,ChevronLeft,ChevronRight,Search,X} from 'lucide-react';
import {FilterChips} from './choice-bar';
import {CheckOptions,matchingChecks} from './searchable-checks';
import {FloatingPopover} from './floating-popover';
import {ActionMenu} from './action-menu';
import {SearchableMultiSelect} from './search-select';
import {FilterDock} from './filter-dock';
import {SnapshotTargetChart} from './snapshot-target-chart';
import {SnapshotRiskChart,matchesSnapshotRisk,type SnapshotRiskCategory} from './snapshot-risk-chart';
import {SnapshotInvoiceChart,matchesSnapshotInvoice} from './snapshot-invoice-chart';
import {SnapshotPillarChart,matchesSnapshotPillar,sameSnapshotPillar,snapshotPillarLabel,type SnapshotPillarDrill} from './snapshot-pillar-chart';
import {SnapshotOperationalChart,matchesSnapshotStatus,sameSnapshotStatus,snapshotStatusLabel,type SnapshotStatusDrill} from './snapshot-operational-chart';
import {SnapshotPeriodChart,matchesSnapshotPeriod,snapshotPeriodLabel,type SnapshotPeriodChoice} from './snapshot-period-chart';
import {useColumnSettings} from './column-settings';
import {FormatIcon} from './download-menu';
import {api,Button,ErrorBox,PendingButton,Dialog,DataTable,initialTableState} from './ui';
import {snapshotTableColumns} from './snapshot-table';
import {sortSnapshotRows} from '../../../packages/shared/snapshot-table';
import {dashboardViewRows,dashboardReportRows,dashboardCohortCounts,dashboardRowKey,isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {buildSnapshotWorkbook} from './snapshot-workbook';
import {SnapshotProjectDetail,type SnapshotDetailContext} from './snapshot-project-detail';
export {MonthlyInvoice} from './snapshot-project-detail';
import {FormField,TextInput,Select} from './form-controls';
import {downloadFile} from './download';
import {readColumns,spreadsheetType,workbookText} from './workspace-workbooks';
import {projectDataHeaders,projectDataSheet,portfolioWorkbookRowMax,portfolioWorkbookMetadataMax,snapshotFilters,snapshotConclusion,snapshotConclusionClass,snapshotTotal,snapshotForecast,snapshotOutstanding,snapshotTargetProgress,snapshotPmCandidates,snapshotOperationalCategory,snapshotOwnerLabel,snapshotPillarValue,snapshotMatchesQuery,sumKnown,type SnapshotHeader,type SnapshotReport,type SnapshotSource,type SnapshotRow,type PublicationPreview} from '../../../packages/shared/portfolio-snapshot';
import {cumulativeTarget,targetAmountRequiresReview,months,type PortfolioTargetInfo,type PortfolioPeriod} from '../../../packages/shared/corporate-target';
import {pillars,type ProjectRow} from '../../../packages/shared/domain';
const summaryPillarColors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
// The summary states its unit once; preserve the exact Rupiah formatter and rounding.
const summaryAmount=(amount:bigint|null)=>rupiahJuta(amount).replace(/ juta$/,'');

const labels={project:'ID proyek',pillar:'Pilar',status:'Status proyek',customer:'Pelanggan',pm:'PM',sales:'Sales',division:'Divisi',subpillar:'Subpilar',billing:'Penagihan',docs:'Dokumen',owner:'Unit',conclusion:'Conclusion'};
type Filter=keyof typeof labels;
type SnapshotFilters=Partial<Record<Filter,string[]>>;
type SnapshotDrill={kind:'risk';value:SnapshotRiskCategory}|{kind:'invoice';value:number}|{kind:'pillar';value:SnapshotPillarDrill}|{kind:'status';value:SnapshotStatusDrill}|{kind:'period';value:SnapshotPeriodChoice};
function drillMatches(row:SnapshotRow,drill:SnapshotDrill,cutoff:number){
  if(isNativeDashboardRow(row)&&['risk','invoice','period'].includes(drill.kind))return false;
  switch(drill.kind){
    case 'risk':return matchesSnapshotRisk(row,drill.value);
    case 'invoice':return matchesSnapshotInvoice(row,drill.value);
    case 'pillar':return matchesSnapshotPillar(row,drill.value);
    case 'status':return matchesSnapshotStatus(row,drill.value);
    case 'period':return matchesSnapshotPeriod(row,drill.value,cutoff);
  }
}
function drillLabel(drill:SnapshotDrill,cutoff:number){
  switch(drill.kind){
    case 'risk':return 'Risiko · '+drill.value;
    case 'invoice':return 'Invoice · '+months[drill.value];
    case 'pillar':return snapshotPillarLabel(drill.value);
    case 'status':return snapshotStatusLabel(drill.value);
    case 'period':return 'BA · '+snapshotPeriodLabel(drill.value,cutoff);
  }
}
function sameDrill(a:SnapshotDrill|undefined,b:SnapshotDrill){
  if(!a||a.kind!==b.kind)return false;
  if(a.kind==='pillar'&&b.kind==='pillar')return sameSnapshotPillar(a.value,b.value);
  if(a.kind==='status'&&b.kind==='status')return sameSnapshotStatus(a.value,b.value);
  return a.value===b.value;
}
const filterGroups:{label:string;fields:Filter[]}[]=[
  {label:'Informasi proyek',fields:['project','customer','division','subpillar']},
  {label:'Penagihan dan dokumen',fields:['billing','docs','conclusion']},
  {label:'Unit dan penanggung jawab',fields:['owner','pm','sales']},
];
function eligiblePMRows(rows:SnapshotRow[],filters:SnapshotFilters){
  return snapshotPmCandidates(rows,filters.division,filters.owner);
}
function changeSnapshotFilter(rows:SnapshotRow[],previous:SnapshotFilters,field:Filter,values:string[]):SnapshotFilters{
  const next={...previous,[field]:values};
  if(field==='division'||field==='owner'){
    const available=new Set(eligiblePMRows(rows,next).map(row=>snapshotFilterValue('pm',row)));
    next.pm=previous.pm?.filter(value=>available.has(value));
    if(next.owner?.length)next.sales=[];
  }
  return next;
}
async function parseWorkbook(file:File){
  if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('Pilih .xlsx maksimal 5 MB.');
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
  const sheet=book.getWorksheet(projectDataSheet);
  if(!sheet)throw Error('Lembar Data proyek tidak ditemukan.');
  const header=sheet.getRow(1).values as unknown[];
  const years=header.flatMap(v=>{const y=/^kontrak porsi (20\d{2})$/i.exec(String(v??'').trim());return y?[Number(y[1])]:[]});
  if(years.length!==1)throw Error('Gunakan tepat satu judul Kontrak porsi YYYY.');
  const names=header.map(v=>String(v??'').trim().toLowerCase());
  const last=names.includes('keterangan minggu lalu'),current=names.includes('keterangan saat ini'),legacy=names.includes('keterangan');
  const contractNotes=names.includes('catatan spk / pks');
  if(last!==current||((last||current)&&legacy)||(contractNotes&&!last))throw Error('Gunakan Keterangan lama atau kedua kolom keterangan mingguan v133, bukan campuran.');
  const headers=projectDataHeaders(years[0],last,contractNotes),indices=readColumns(sheet,headers);
  if(new Set(indices).size!==headers.length||headers.some(h=>header.filter(v=>String(v??'').trim().toLowerCase()===h.toLowerCase()).length!==1))throw Error('Judul kolom duplikat.');
  const rows:SnapshotSource[]=[],codes=new Set<string>();
  sheet.eachRow({includeEmpty:false},(row,n)=>{
    if(n===1)return;
    const cells=indices.map(i=>row.getCell(i));
    if(cells.every(c=>!c.text.trim()))return;
    if(rows.length>=portfolioWorkbookRowMax)throw Error('Maksimal '+portfolioWorkbookRowMax+' baris.');
    const values=cells.map((c,i)=>{
      const text=workbookText(c);
      if(!text)return null;
      if(text.length>4000)throw Error('Teks terlalu panjang pada '+c.address);
      if(i>=10&&i<=23){
        if(typeof c.value!=='number'||!Number.isFinite(c.value)||Math.abs(c.value)>1e9)throw Error('Baris '+n+': '+headers[i]+' harus angka tetap (juta Rupiah).');
        const rupiah=c.value*1000000;
        if(!Number.isSafeInteger(Math.round(rupiah))||Math.abs(rupiah-Math.round(rupiah))>Math.max(1e-6,Math.abs(rupiah)*Number.EPSILON*2)||(i===10&&c.value<0))throw Error('Nilai Rupiah tidak valid di '+c.address);
        return c.value;
      }
      if(c.value instanceof Date)return c.value.toISOString().slice(0,10);
      return i===1||i===2?text:typeof c.value==='number'||typeof c.value==='boolean'?c.value:text;
    });
    const code=String(values[1]??'').trim().normalize('NFKC').toLocaleLowerCase('id');
    if(!code||code.length>200||!String(values[2]??'').trim()||String(values[2]).length>500||codes.has(code))throw Error('Baris '+n+': nomor/nama tidak valid atau nomor proyek duplikat.');
    codes.add(code);rows.push({row:n,values});
  });
  if(!rows.length)throw Error('Workbook kosong.');
  if(new TextEncoder().encode(JSON.stringify({year:years[0],rows})).length>portfolioWorkbookMetadataMax)throw Error('Metadata melebihi batas aman 1 MB. Snapshot harus tetap lengkap.');
  return {year:years[0],rows};
}
async function downloadWorkbook(year:number,rows:SnapshotRow[],month:number,revision:number,target:PortfolioTargetInfo|undefined,active:boolean){
  const book=await buildSnapshotWorkbook(year,rows,month,revision,target,active);
  const buffer=await book.xlsx.writeBuffer();
  downloadFile(new Blob([new Uint8Array(buffer)],{type:spreadsheetType}),'Portfolio-'+year+'-'+month+'-r'+revision+'.xlsx');
}
async function downloadTemplate(year:number){
  await (await import('./project-workbook')).downloadMasterProjectTemplate(year);
}
export type PortfolioDashboardScope={ready:boolean;projectIds:string[]|null;detailContext:SnapshotDetailContext|null;importPeriod:PortfolioPeriod|null};
export function PortfolioSnapshot({importFile,closeImport,userId,projects,workflowProjects,creationVersion,previousProjectIds,canImport,canOpenOperational,openOperational,archiveProject,downloadTarget,reloadProjects,onDashboardScope,tableActions}:{tableActions?:ReactNode;projects:ProjectRow[];workflowProjects:ProjectRow[];creationVersion:number;previousProjectIds:string[];importFile:File|null;closeImport:()=>void;userId:string;canImport:boolean;canOpenOperational:(id:string)=>boolean;openOperational:(id:string)=>void;archiveProject?:(id:string)=>void;downloadTarget:HTMLElement|null;reloadProjects:()=>Promise<void>;onDashboardScope:(scope:PortfolioDashboardScope)=>void}){
  const [periods,setPeriods]=useState<SnapshotHeader[]>();
  const [selection,setSelection]=useState('');
  const [report,setReport]=useState<SnapshotReport>();
  const [target,setTarget]=useState<PortfolioTargetInfo>();
  const [filters,setFilters]=useState<SnapshotFilters>({});
  const [search,setSearch]=useState('');
  const [searchOpen,setSearchOpen]=useState(false);
  const searchAnchor=useRef<HTMLDivElement>(null);
  const searchId=useId();
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const [drill,setDrill]=useState<SnapshotDrill>();
  const resultHeading=useRef<HTMLHeadingElement>(null);
  const advancedId=useId();
  const [error,setError]=useState('');
  const [targetError,setTargetError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [exporting,setExporting]=useState(false);
  const [detailRow,setDetailRow]=useState<number>();
  const [table,setTable]=useState(initialTableState);
  const [pendingCreation,setPendingCreation]=useState<Set<string>|null>(null);
  const detailIdentity=useRef<HTMLHeadingElement>(null);
  const authorizedProjectIds=useMemo(()=>new Set(projects.map(project=>project.id)),[projects]);
  useEffect(()=>{
    let live=true;setError('');
    api<SnapshotHeader[]>('/projects/portfolio-periods').then(rows=>{if(live){setPeriods(rows);setSelection(p=>rows.some(r=>r.id===p)?p:rows.find(r=>r.is_active)?.id??'current')}}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[attempt]);
  const selected=periods?.find(p=>p.id===selection);
  const importPeriod=useMemo(()=>{const period=periods?.find(p=>p.is_active);return period?{year:period.year,month:period.month}:null},[periods]);
  const previousCreation=useRef(creationVersion);
  useEffect(()=>{
    if(previousCreation.current===creationVersion)return;
    previousCreation.current=creationVersion;
    const current=periods?.find(period=>period.is_active);
    setSelection(current?.id??'current');
    setPendingCreation(new Set(previousProjectIds));
    setFilters({});setSearch('');setSearchOpen(false);setDrill(undefined);setDetailRow(undefined);setTable(previous=>({...previous,page:1}));
  },[creationVersion,periods,previousProjectIds]);
  const year=selected?.year,month=selected?.month,revision=selected?.revision;
  useEffect(()=>{
    setReport(undefined);setTarget(undefined);setTargetError('');setError('');setFilters({});setSearch('');setSearchOpen(false);setDrill(undefined);setDetailRow(undefined);
    if(year===undefined||month===undefined||revision===undefined)return;
    let live=true;const query='?year='+year+'&month='+month;
    void api<SnapshotReport>('/projects/portfolio-snapshot'+query+'&revision='+revision)
      .then(r=>{if(live)setReport(r)})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:'Laporan portofolio gagal dimuat.')});
    void api<PortfolioTargetInfo>('/projects/portfolio-target'+query)
      .then(t=>{if(live)setTarget(t)})
      .catch(e=>{if(live)setTargetError(e instanceof Error?e.message:'Target korporat gagal dimuat.')});
    return ()=>{live=false};
  },[year,month,revision,attempt]);
  function linkedAvailable(row:SnapshotRow){
    return Boolean(row.project_id&&canOpenOperational(row.project_id));
  }
  function openDetail(row:SnapshotRow){
    if(row.project_id&&linkedAvailable(row)){setDetailRow(undefined);openOperational(row.project_id);return}
    if(canImport&&report?.scope==='all'){setDetailRow(row.source_row);return}
    // Never resolve an unavailable UUID by workbook name or code.
    if(row.project_id)openOperational(row.project_id);
  }
  const cutoff=report?.snapshot?.month??12;
  const columns=snapshotTableColumns({openDetail,openWorkbook:row=>setDetailRow(row.source_row),linkedAvailable,archiveProject,cutoff});
  const columnSettings=useColumnSettings(columns,['code','name','conclusion','detail'],userId,'snapshot');
  const ready=report?.snapshot?.id===selection;
  // The API already applies project ACL; all downstream consumers use this same base.
  const rawRows=useMemo(()=>ready?(report?.rows??[]).filter(row=>Boolean(row.project_id)||(canImport&&report?.scope==='all')):[],[ready,report,canImport]);
  const active=Boolean(ready&&selected?.is_active);
  const all=useMemo(()=>dashboardViewRows(rawRows,workflowProjects,active,projects),[rawRows,workflowProjects,projects,active]);
  const reportRows=useMemo(()=>dashboardReportRows(all),[all]);
  const cohort=useMemo(()=>dashboardCohortCounts(all),[all]);
  const query=filters.project?.length?'':search.trim();
  const scope=useMemo(()=>all.filter(row=>snapshotMatchesQuery(row,query)&&(Object.keys(filters) as Filter[]).every(k=>!filters[k]?.length||filters[k]!.includes(snapshotFilterValue(k,row)))),[all,query,filters]);
  const matches=useMemo(()=>drill?scope.filter(row=>drillMatches(row,drill,cutoff)):scope,[scope,drill,cutoff]);
  const rows=useMemo(()=>sortSnapshotRows(matches,table.sort),[matches,table.sort]);
  const financialRows=useMemo(()=>dashboardReportRows(rows),[rows]);
  const financialScope=useMemo(()=>dashboardReportRows(scope),[scope]);
  useEffect(()=>{setTable(previous=>previous.page===1?previous:{...previous,page:1})},[filters,query,drill,selection]);
  useEffect(()=>{
    if(!pendingCreation)return;
    if(periods&&!periods.some(period=>period.is_active)){setPendingCreation(null);return}
    if(!active)return;
    const index=sortSnapshotRows(all,table.sort).findIndex(row=>row.project_id&&!pendingCreation.has(row.project_id));
    setPendingCreation(null);
    if(index>=0)setTable(previous=>({...previous,page:Math.floor(index/previous.size)+1}));
  },[pendingCreation,active,all,table.sort,periods]);
  useEffect(()=>{if(detailRow!==undefined)detailIdentity.current?.focus({preventScroll:true})},[detailRow]);
  // Drawer navigation follows the visible table; finance context remains the
  // report's real source rows, including when a current project has no report.
  const hasReport=Boolean(ready&&report?.snapshot);
  const activeProjectIds=useMemo(()=>hasReport?[...new Set(rows.flatMap(row=>row.project_id&&authorizedProjectIds.has(row.project_id)?[row.project_id]:[]))]:null,[hasReport,rows,authorizedProjectIds]);
  const detailContext=useMemo<SnapshotDetailContext|null>(()=>{
    if(!ready||!report?.snapshot)return null;
    const source=new Map(rawRows.map(row=>[row.source_row,row]));
    return {period:{...report.snapshot,is_active:active},rows:financialRows.filter(row=>row.project_id&&authorizedProjectIds.has(row.project_id)).map(row=>source.get(row.source_row)!)};
  },[ready,report?.snapshot,rawRows,financialRows,authorizedProjectIds,active]);
  useEffect(()=>{onDashboardScope({ready:hasReport,projectIds:activeProjectIds,detailContext,importPeriod})},[hasReport,activeProjectIds,detailContext,importPeriod,onDashboardScope]);
  const activeDrillLabel=drill?drillLabel(drill,cutoff):undefined;
  function clearDrill(){setDrill(undefined);setDetailRow(undefined)}
  function chooseDrill(choice:SnapshotDrill){
    setDrill(previous=>sameDrill(previous,choice)?undefined:choice);
    setDetailRow(undefined);
    resultHeading.current?.focus({preventScroll:true});
    resultHeading.current?.scrollIntoView({block:'start'});
  }
  function updateFilter(field:Filter,values:string[]){clearDrill();setFilters(previous=>changeSnapshotFilter(all,previous,field,values))}
  function resetFilters(){clearDrill();setFilters({});setSearch('');setSearchOpen(false)}
  function changeSearch(value:string){clearDrill();setSearch(value)}
  const activeChoices=(Object.keys(labels) as Filter[]).flatMap(field=>(filters[field]??[]).map(value=>({
    key:JSON.stringify([field,value]),label:labels[field]+': '+(field==='project'?String(all.find(row=>dashboardRowKey(row)===value)?.source_values[2]??value):snapshotDisplay(field,value)),
    remove:()=>updateFilter(field,(filters[field]??[]).filter(item=>item!==value)),
  })));
  if(query)activeChoices.unshift({key:'query',label:'Pencarian: '+query,remove:()=>changeSearch('')});
  if(activeDrillLabel)activeChoices.push({key:'chart',label:activeDrillLabel,remove:clearDrill});
  const advancedCount=filterGroups.flatMap(group=>group.fields).filter(field=>filters[field]?.length).length;
  function renderFilter(field:Filter){
    const candidates=field==='pm'?eligiblePMRows(all,filters):all;
    const options=field==='project'?all.map(row=>({id:dashboardRowKey(row),label:String(row.source_values[2]??'').trim()||row.project_code,keywords:row.project_code})).sort((a,b)=>a.label.localeCompare(b.label,'id',{numeric:true})||a.id.localeCompare(b.id,'id',{numeric:true})):
      [...new Set(candidates.map(row=>snapshotFilterValue(field,row)).filter(Boolean))].sort((a,b)=>field==='billing'?b.localeCompare(a,'id'):a.localeCompare(b,'id')).map(value=>({id:value,label:snapshotDisplay(field,value)}));
    return <div key={field} className="field"><span>{labels[field]}</span><SearchableMultiSelect label={'Filter '+labels[field]} value={filters[field]??[]} onChange={values=>updateFilter(field,values)} options={options}/></div>;
  }
  const detailRows=financialRows.filter(row=>linkedAvailable(row)||(canImport&&report?.scope==='all'));
  const detailIndex=detailRows.findIndex(row=>row.source_row===detailRow);
  const detail=detailIndex<0?undefined:rawRows.find(row=>row.source_row===detailRow&&(linkedAvailable(row)||(canImport&&report?.scope==='all')));
  const detailLinked=detail?linkedAvailable(detail):false;
  const actual=snapshotTotal(financialRows,'actual_amount'),contract=snapshotTotal(financialRows,'contract_amount');
  // C309: show the same ACL-filtered workbook totals in one summary panel.
  const pillarRows=financialRows.map(row=>({row,pillar:snapshotPillarValue(row.source_values[snapshotFilters.pillar])}));
  const hasPillarFilter=Boolean(filters.pillar?.length||drill?.kind==='pillar');
  const pillarSummary=pillars.flatMap((pillar,index)=>{
    const entries=pillarRows.filter(item=>item.pillar===pillar).map(item=>item.row);
    return hasPillarFilter&&!entries.length?[]:[{pillar,color:summaryPillarColors[index],value:snapshotTotal(entries,'actual_amount')}];
  });
  const unclassified=pillarRows.some(item=>!item.pillar);
  const showComposition=financialRows.length>0&&(!activeChoices.length||hasPillarFilter);
  const showCompositionBar=showComposition&&actual!==null&&actual>0n&&!unclassified&&financialRows.every(row=>row.actual_amount!==null&&BigInt(row.actual_amount)>=0n);
  const outstanding=snapshotOutstanding(financialRows);
  const incompleteBalance=financialRows.some(r=>r.contract_amount===null||r.actual_amount===null);
  const forecast=ready&&report?.snapshot?snapshotForecast(financialRows,report.snapshot.month):null;
  const cumulative=ready&&target?.target?BigInt(cumulativeTarget(target.target,target.period.month)):null;
  const annual=ready&&target?.target?BigInt(target.target.amount):null;
  const completeActual=financialRows.length>0&&financialRows.every(r=>r.actual_amount!==null);
  const corporateScope=ready&&report?.scope==='all';
  const fullScope=corporateScope&&!activeChoices.length;
  const corporateActual=corporateScope&&reportRows.length>0&&reportRows.every(row=>row.actual_amount!==null)?snapshotTotal(reportRows,'actual_amount'):null;
  // Site v133 keeps corporate achievement stable when project filters change.
  // Only a complete admin report can supply the full corporate numerator.
  const targetNeedsReview=targetAmountRequiresReview(corporateActual,annual);
  const progress=snapshotTargetProgress(reportRows,Boolean(corporateScope)&&!targetNeedsReview,targetNeedsReview?null:annual,targetNeedsReview?null:cumulative);
  const projectOptions=all.map(row=>({value:dashboardRowKey(row),label:String(row.source_values[2]??'').trim()||row.project_code,detail:row.project_code}));
  const statusChoices=[{id:'',label:'Semua',count:all.length},...['Aktif','Selesai'].map(status=>({id:status,label:status,count:all.filter(row=>snapshotFilterValue('status',row)===status).length}))];
  const percent=(value:number|null)=>value===null?'—':value.toLocaleString('id-ID')+'%';
  const currentProjectRows=useMemo(()=>{const byId=new Map(projects.map(project=>[project.id,project]));return [...new Set(rows.flatMap(row=>row.project_id?[row.project_id]:[]))].flatMap(id=>{const project=byId.get(id);return project?[project]:[]})},[rows,projects]);
  async function exportRows(kind:'data'|'template'|'projects'){
    if(exporting||(kind==='data'&&(!ready||!report?.snapshot||!financialRows.length)))return;
    setExporting(true);setError('');
    try{
      if(kind==='template'){await downloadTemplate(importPeriod?.year??new Date().getFullYear());return}
      if(kind==='projects'){if(active)await (await import('./project-workbook')).downloadProjectRows(currentProjectRows);return}
      if(report?.snapshot)await downloadWorkbook(report.snapshot.year,financialRows,report.snapshot.month,report.snapshot.revision,target,active);
    }catch(e){setError((e as Error).message)}finally{setExporting(false)}
  }
  const periodSelector=periods?.length?<FormField className="field" label="Periode snapshot"><Select aria-label="Periode snapshot" value={selection} onChange={e=>setSelection(e.target.value)}>{!periods.some(period=>period.is_active)&&<option value="current">Proyek saat ini · laporan aktif belum tersedia</option>}{periods.map(p=><option key={p.id} value={p.id}>{months[p.month-1]} {p.year} · revisi {p.revision}</option>)}</Select></FormField>:null;
  return <section className="snapshot-portfolio-page" aria-label="Snapshot portofolio keuangan">
    {downloadTarget&&createPortal(
<ActionMenu label="Unduh Excel" triggerLabel={exporting?'Menyiapkan Excel…':undefined} busy={exporting} icon={<FormatIcon format="Excel"/>} items={[
        {id:'data',label:activeChoices.length?'Data laporan terfilter (.xlsx)':'Data laporan (.xlsx)',icon:<FormatIcon format="Excel"/>,disabled:!ready||!financialRows.length,run:()=>void exportRows('data')},
        ...(active?[{id:'projects',label:'Daftar proyek saat ini (Rupiah)',icon:<FormatIcon format="Excel"/>,disabled:!currentProjectRows.length,run:()=>void exportRows('projects')}]:[]),
        {id:'template',label:'Template kosong (.xlsx)',icon:<FormatIcon format="Excel"/>,run:()=>void exportRows('template')},
      ]}/>,
      downloadTarget
    )}
    {error&&<><ErrorBox message={error}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi</Button></>}
    {targetError&&<><ErrorBox message={'Target korporat tidak tersedia: '+targetError+' Data laporan tetap dapat digunakan.'}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi target</Button></>}
    {!periods?<p role="status">Memuat snapshot…</p>:periods.length===0?<EmptyPortfolio canImport={canImport}/>:<>
      {ready&&report?.snapshot?<>
        <div className="panel portfolio-controls">
          <div className="portfolio-filter-toolbar">
            <div className="portfolio-search-controls">
              <div className="search-box" ref={searchAnchor} tabIndex={-1}>
                <Search size={16} aria-hidden="true"/>
                <TextInput type="search" aria-label="Cari proyek portofolio" placeholder="Cari proyek…" value={search}
                  aria-expanded={searchOpen} aria-controls={searchOpen?searchId:undefined}
                  onFocus={()=>setSearchOpen(true)} onClick={()=>setSearchOpen(true)}
                  onChange={event=>{changeSearch(event.target.value);setSearchOpen(true)}}
                  onKeyDown={event=>{
                    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSearchOpen(false)}
                    if(event.key==='ArrowDown'&&searchOpen){event.preventDefault();document.getElementById(searchId)?.querySelector<HTMLInputElement>('input')?.focus()}
                  }}/>
                {search&&<button type="button" className="icon-button" aria-label="Hapus pencarian portofolio" onClick={()=>changeSearch('')}><X size={13}/></button>}
                {searchOpen&&<FloatingPopover id={searchId} anchor={searchAnchor} onDismiss={()=>setSearchOpen(false)} className="portfolio-multi-options" label="Pilihan proyek portofolio">
                  <CheckOptions options={matchingChecks(projectOptions,search)} selected={filters.project??[]} change={value=>updateFilter('project',value)} narrowed={Boolean(search.trim())}/>
                </FloatingPopover>}
              </div>
            </div>
            <div className="portfolio-filter-actions">
              <Button className="button portfolio-filter-toggle" aria-expanded={advancedOpen} aria-controls={advancedId} onClick={()=>setAdvancedOpen(open=>!open)}>
                Filter lanjutan {advancedCount>0&&<span className="portfolio-filter-count" aria-label={advancedCount+' filter lanjutan aktif'}>{advancedCount}</span>}<ChevronDown size={15} aria-hidden="true"/>
              </Button>
              <Button type="button" aria-label="Reset filter portofolio" disabled={!activeChoices.length} onClick={resetFilters}>Reset filter</Button>
            </div>
          </div>
          <div className="project-filter-groups portfolio-quick-chips">
            <div className="project-filter-group"><span>Status</span><FilterChips label="Status portofolio" choices={statusChoices}
              value={filters.status?.length===1?filters.status[0]:''} onChange={value=>updateFilter('status',value?[value]:[])}/></div>
            <div className="project-filter-group" role="group" aria-label="Pilar portofolio"><span>Pilar</span><div className="chips">{pillars.map((value,index)=>{
              const selected=filters.pillar?.includes(value)??false;
              return <button key={value} type="button" className={'chip pillar-chip '+(selected?'filter-selected':'')} aria-pressed={selected}
                onClick={()=>updateFilter('pillar',selected?(filters.pillar??[]).filter(item=>item!==value):[...(filters.pillar??[]),value])}><i style={{background:summaryPillarColors[index]}}/>{value}</button>
            })}</div></div>
          </div>
          <div id={advancedId} className="portfolio-filter-grid" hidden={!advancedOpen}>
            {filterGroups.map(group=><fieldset className="portfolio-filter-section" key={group.label}>
              <legend>{group.label}</legend>
              {group.fields.filter(field=>field!=='sales'||!filters.owner?.length).map(renderFilter)}
              {group.label==='Informasi proyek'&&<>{renderFilter('pillar')}{renderFilter('status')}</>}
            </fieldset>)}
          </div>
        </div>
        <header className="snapshot-report-heading">
          <div className="snapshot-report-title"><h2>Ringkasan portofolio</h2><p role="status">{scope.length} dari {all.length} proyek dalam cakupan</p><p role="status" aria-label="Cakupan laporan keuangan">{financialScope.length} dari {scope.length} baris tampilan berasal dari laporan keuangan{active&&scope.length>financialScope.length?' · sisanya proyek operasional tanpa angka laporan':''}</p></div>
          <div className="snapshot-report-period">
            {periodSelector}
            <span className={'snapshot-report-state'+(active?'':' historical')} role="status">{active?'Versi workbook aktif':periods.some(p=>p.is_active)?'Revisi historis · bukan versi aktif':'Revisi tersedia · tidak ada versi aktif dalam cakupan Anda'}</span>
          </div>
        </header>
        {active&&<p className="muted" role="status" aria-label="Rekonsiliasi cakupan proyek">Cakupan yang dapat diakses: {cohort.workbook} baris workbook ({cohort.linkedWorkbook} terhubung UUID, {cohort.unlinkedWorkbook} belum terhubung) + {cohort.currentOnly} proyek operasional di luar workbook = {cohort.total} baris daftar. Perbedaan dari Sites bisa berasal dari dataset atau hak akses; tidak ada baris yang dihapus otomatis.</p>}
        <details className="snapshot-report-context">
          <summary>Tentang laporan</summary>
          <p>Realisasi mengikuti periode laporan yang dipilih. Pembayaran termin ditampilkan terpisah. {report.scope==='visible'?'Laporan hanya memuat proyek yang dapat Anda akses.':'Laporan memuat seluruh baris portofolio.'} Target dan pembayaran menggunakan data saat ini. {active?'Daftar juga memuat proyek aktif yang belum tercakup laporan. Nilai laporannya ditampilkan sebagai — dan tidak menambah nominal atau mengubah capaian korporat. Identitas dan keterangan proyek terhubung mengikuti data proyek saat ini.':'Revisi historis mempertahankan data dan daftar proyek pada saat diimpor.'} Ekspor Data laporan hanya memuat baris laporan; Daftar proyek saat ini mengekspor proyek terhubung dalam Rupiah.</p>
        </details>
        <FilterDock choices={activeChoices} label="Filter aktif portofolio" resetLabel="Reset semua filter portofolio" reset={resetFilters}/>
        <section className="panel project-overview snapshot-portfolio-summary" aria-label={'Ringkasan '+report.snapshot.year}>
          <header className="snapshot-portfolio-summary-heading"><h3>Ringkasan {report.snapshot.year}</h3><span>{fullScope?'Seluruh portofolio · ':''}Nominal dalam Rp juta</span></header>
          <div className={'revenue-main'+(activeChoices.length&&!showComposition?' portfolio-revenue-centered':'')}>
            <div data-portfolio-metric aria-live="polite">
              <div className="revenue-label">Realisasi s.d. {months[report.snapshot.month-1]} {report.snapshot.year}</div>
              <p className="hero-number"><strong title={rupiahJuta(actual)}>{summaryAmount(actual)}</strong></p>
            </div>
            {activeChoices.length>0&&<ul className="portfolio-active-filters" aria-label="Filter ringkasan aktif">{activeChoices.map(choice=><li key={choice.key}>{choice.label}</li>)}</ul>}
            {showCompositionBar&&<div className="composition" aria-hidden="true">{pillarSummary.map(({pillar,color,value})=>
              <span key={pillar} style={{width:Number((value??0n)*10000n/actual!)/100+'%',background:color}}/>)}</div>}
            {showComposition&&<div className="composition-labels" role="group" aria-label="Realisasi per pilar dalam cakupan">
              {pillarSummary.map(({pillar,color,value})=><div key={pillar}><i style={{background:color}} aria-hidden="true"/><span>{pillar}</span><strong title={rupiahJuta(value)}>{summaryAmount(value)}</strong></div>)}
            </div>}
            {unclassified&&<p className="muted">Sebagian proyek belum terpetakan ke tiga pilar; realisasi total tetap mencakup seluruh baris dalam cakupan.</p>}
          </div>
          <div className="overview-stats">
            <div className="overview-stat" data-portfolio-metric><span>Target korporat</span><small>Target tahunan {report.snapshot.year}</small><p><strong title={rupiahJuta(annual)}>{summaryAmount(annual)}</strong></p></div>
            <div className="overview-stat" data-portfolio-metric><span>Capaian target periode (cakupan lengkap)</span><p><strong className="blue-text">{percent(progress.period)}</strong></p>{corporateScope&&activeChoices.length>0&&<small>Seluruh portofolio · tidak mengikuti filter</small>}</div>
            <div className="overview-stat" data-portfolio-metric><span>Nilai kontrak untuk {report.snapshot.year}</span><p><strong title={rupiahJuta(contract)}>{summaryAmount(contract)}</strong></p></div>
            <div className="overview-stat" data-portfolio-metric><span>BA yang dikejar</span><p><strong title={rupiahJuta(outstanding)}>{summaryAmount(outstanding)}</strong></p><small>Total sisa positif per proyek{incompleteBalance?' · sebagian data belum tersedia':''}</small></div>
          </div>
          <div className="field-grid snapshot-portfolio-secondary">
            <div data-portfolio-metric><small>Target kumulatif s.d. {months[report.snapshot.month-1]} {report.snapshot.year}</small><p><strong title={rupiahJuta(cumulative)}>{targetNeedsReview?'—':summaryAmount(cumulative)}</strong></p></div>
            <div data-portfolio-metric><small>Capaian target tahunan (cakupan lengkap)</small><p><strong>{percent(progress.annual)}</strong></p></div>
            <div data-portfolio-metric><small>Prognosa bulan setelah cutoff</small><p><strong title={rupiahJuta(forecast)}>{summaryAmount(forecast)}</strong></p></div>
          </div>
        </section>
        {targetNeedsReview&&<div role="alert" className="panel padded"><strong>Periksa satuan target korporat</strong><p>Realisasi laporan lebih dari 1.000 kali nilai target tahunan yang tersimpan. API dan database menggunakan Rupiah penuh, sedangkan dashboard memakai Rp juta. Nilai target tidak diubah otomatis. Verifikasi target tahun {report.snapshot.year} di pengaturan keuangan; persentase capaian dan pembagian target disembunyikan sampai nilainya dikonfirmasi.</p></div>}
        {annual===null&&<p className="muted">Target korporat tahun {report.snapshot.year} belum ditetapkan oleh administrator.</p>}
        {!corporateScope&&<p className="muted">Capaian korporat tidak tersedia pada cakupan akses sebagian.</p>}
        {corporateScope&&corporateActual===null&&<p className="muted">Realisasi portofolio belum lengkap; capaian korporat tidak dihitung.</p>}
        {!completeActual&&financialRows.length>0&&<p className="muted">Realisasi sebagian baris hasil filter belum tersedia.</p>}
        <div className="snapshot-dashboard-charts">
        {target?.target&&!targetNeedsReview&&<SnapshotTargetChart target={target.target} cutoff={cutoff} actual={corporateActual} fullScope={Boolean(corporateScope)} achievement={progress.period}/>}
        <SnapshotRiskChart scope={financialScope} active={drill?.kind==='risk'?drill.value:undefined} choose={value=>chooseDrill({kind:'risk',value})}/>
        <SnapshotPeriodChart scope={financialScope} cutoff={cutoff} active={drill?.kind==='period'?drill.value:undefined} choose={value=>chooseDrill({kind:'period',value})}/>
        <SnapshotInvoiceChart scope={financialScope} year={report.snapshot.year} active={drill?.kind==='invoice'?drill.value:undefined} choose={value=>chooseDrill({kind:'invoice',value})}/>
        <SnapshotPillarChart scope={scope} active={drill?.kind==='pillar'?drill.value:undefined} choose={value=>chooseDrill({kind:'pillar',value})}/>
        <SnapshotOperationalChart scope={scope} isActiveReport={active} active={drill?.kind==='status'?drill.value:undefined} choose={value=>chooseDrill({kind:'status',value})}/>
        </div>
        <div className="panel padded portfolio-workbook-list">
          <div className="snapshot-table-heading">
            <div className="snapshot-table-title">
              <h3 ref={resultHeading} tabIndex={-1} aria-label="Daftar proyek">Daftar proyek</h3>
              <div className="portfolio-result-scope">
                <p role="status">{rows.length} dari {scope.length} proyek dalam hasil{activeDrillLabel?' · '+activeDrillLabel:''}</p>
                {activeDrillLabel&&<button type="button" className="chip filter-selected" onClick={clearDrill} aria-label={'Hapus filter grafik '+activeDrillLabel}>{activeDrillLabel} <X size={13} aria-hidden="true"/></button>}
              </div>
            </div>
            <div className="snapshot-table-actions">{columnSettings.control}{active&&tableActions}</div>
          </div>
          <p className="snapshot-table-unit">Jan–Des menampilkan nilai invoice per bulan dalam Rp juta. {rows.length-financialRows.length>0&&<>{rows.length-financialRows.length} proyek belum tercakup laporan; nilai keuangannya —. </>}Data laporan mengekspor {financialRows.length} baris laporan sesuai filter.</p>
          <details className="snapshot-monthly-totals">
            <summary>Ringkasan invoice bulanan</summary>
            <div className="table-scroll"><table aria-label="Prognosa per bulan"><thead><tr>{months.map(m=><th key={m}>{m}</th>)}</tr></thead><tbody><tr>{months.map((m,i)=><td key={m}>{rupiahJuta(sumKnown(financialRows.map(r=>r.monthly_amounts[i])))}</td>)}</tr></tbody></table></div>
          </details>
        <DataTable stickyHeader rows={rows} state={table} onStateChange={setTable} onRowClick={openDetail} rowClass={r=>isNativeDashboardRow(r)?'':snapshotConclusionClass(r.source_values[30])} rowKey={dashboardRowKey} searchKey={JSON.stringify([filters,query,drill])} empty="Tidak ada baris sesuai filter." columns={columnSettings.visible}/>
        </div>
        {detail&&<Dialog title="Detail proyek workbook" className="drawer project-drawer project-drawer-view" restoreFocus close={()=>setDetailRow(undefined)}>
          <div className="dialog-content project-detail portfolio-drawer motion-project-mode">
            <SnapshotProjectDetail key={report.snapshot.id+':'+detail.source_row} row={detail} period={report.snapshot} linked={detailLinked} identityRef={detailIdentity}/>
          </div>
          <div className="dialog-actions project-drawer-footer"><nav className="project-drawer-navigation" aria-label="Navigasi detail workbook">
            <Button type="button" className="icon-button" aria-label="Proyek workbook sebelumnya" disabled={detailIndex<=0} onClick={()=>setDetailRow(detailRows[detailIndex-1]?.source_row)}><ChevronLeft size={16}/></Button>
            <span aria-live="polite">{detailIndex+1} dari {detailRows.length}</span>
            <Button type="button" className="icon-button" aria-label="Proyek workbook berikutnya" disabled={detailIndex>=detailRows.length-1} onClick={()=>setDetailRow(detailRows[detailIndex+1]?.source_row)}><ChevronRight size={16}/></Button>
          </nav><Button type="button" className="button" onClick={()=>setDetailRow(undefined)}>Tutup</Button>
            {detailLinked&&detail.project_id&&<Button type="button" className="button primary" onClick={()=>openDetail(detail)}>Buka proyek operasional</Button>}
          </div>
        </Dialog>}
      </>:<>{periodSelector}{selection==='current'?<p role="status">Daftar di bawah menampilkan proyek saat ini. Pilih revisi historis untuk melihat laporan yang tersedia.</p>:<p role="status">Memuat snapshot periode…</p>}</>}
    </>}
    {canImport&&importFile&&<SnapshotImport initialFile={importFile} periods={periods??[]} close={closeImport} saved={(id,integrated)=>{closeImport();setSelection(id);setAttempt(v=>v+1);if(integrated)void reloadProjects().catch(()=>setError('Workbook tersimpan. Muat ulang untuk memperbarui daftar proyek.'))}}/>}
  </section>;
}
// A missing workbook is not a zero-valued financial report. Keep the
// reference dashboard structure visible without inventing data or sharing
// the existence of an inaccessible administrator-only publication.
function EmptyPortfolio({canImport}:{canImport:boolean}){
  const metrics=['Realisasi pendapatan','Target korporat','Capaian target periode','Nilai kontrak','BA yang dikejar'];
  const panels=['Pembagian target','Risiko penagihan menurut Conclusion','BA per periode','Invoice bulanan workbook','Proyek per pilar dan subpilar','Status operasional'];
  return <section className="portfolio-empty-dashboard" aria-label="Portofolio tanpa snapshot">
    <div className="panel padded portfolio-empty-notice"><strong>Belum ada snapshot workbook.</strong><p>{canImport?'Impor Excel Master Project untuk menampilkan laporan portofolio lengkap. File asli dan seluruh baris akan diverifikasi sebelum publikasi.':'Belum ada data workbook dalam cakupan akses Anda.'}</p></div>
    <div className="panel padded portfolio-empty-metrics">{metrics.map(label=><div key={label}><span>{label}</span><strong aria-label="Belum tersedia">—</strong></div>)}</div>
    <div className="snapshot-dashboard-charts">{panels.map(title=><section key={title} className="panel padded portfolio-empty-chart" aria-label={title}><h3>{title}</h3><p>Belum tersedia</p><div className="portfolio-empty-track" aria-hidden="true"/></section>)}</div>
  </section>;
}

function snapshotFilterValue(field:Filter,row:SnapshotRow){
  if(field==='project')return dashboardRowKey(row);
  if(field==='conclusion'&&isNativeDashboardRow(row))return '';
  if(field==='status')return snapshotOperationalCategory('status',row.source_values[24]);
  const raw=row.source_values[snapshotFilters[field]];
  if(field==='billing'||field==='docs')return snapshotOperationalCategory(field,raw);
  if(field==='pillar')return snapshotPillarValue(raw)??String(raw??'').trim();
  return field==='conclusion'?snapshotConclusion(raw):field==='owner'?snapshotOwnerLabel(raw):String(raw??'').trim();
}
function snapshotDisplay(field:Filter,value:string){
  const code=value.trim().toUpperCase();
  if(field==='docs'&&code==='LKP')return 'Lengkap';
  if(field==='billing')return code==='Y'?'Ya':code==='N'?'Tidak':value;
  return value;
}

function SnapshotImport({initialFile,periods,close,saved}:{initialFile:File;periods:SnapshotHeader[];close:()=>void;saved:(id:string,integrated:boolean)=>void}){
  const activePeriod=periods.find(period=>period.is_active);
  const [data,setData]=useState<{year:number;rows:SnapshotSource[];file:File}>();
  const [month,setMonth]=useState(activePeriod?.month??0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [impact,setImpact]=useState<PublicationPreview>();
  const [checking,setChecking]=useState(false);
  const [previewAttempt,setPreviewAttempt]=useState(0);
  const [integrateProjects,setIntegrateProjects]=useState(false);
  const [approveNameMatches,setApproveNameMatches]=useState(false);
  const reconciliation=impact?.reconciliation;
  const integrationBlocked=integrateProjects&&(!reconciliation||reconciliation.conflicts>0||(reconciliation.review>0&&!approveNameMatches));
  useEffect(()=>{
    setImpact(undefined);setConfirmed(false);setApproveNameMatches(false);
    if(!data||!month){setChecking(false);return;}
    let live=true;setChecking(true);setError('');
    void api<PublicationPreview>('/projects/portfolio-publication-preview','POST',{year:data.year,month,rows:data.rows,integrateProjects})
      .then(result=>{if(live)setImpact(result)})
      .catch(e=>{if(live)setError(e.message)})
      .finally(()=>{if(live)setChecking(false)});
    return ()=>{live=false};
  },[data,month,previewAttempt,integrateProjects]);
  async function choose(file:File|undefined){
    setData(undefined);setImpact(undefined);setConfirmed(false);setError('');if(!file)return;
    setBusy(true);try{const parsed=await parseWorkbook(file);setMonth(activePeriod&&parsed.year===activePeriod.year?activePeriod.month:0);setData({...parsed,file})}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  useEffect(()=>{void choose(initialFile)},[initialFile]);
  async function save(){
    if(!data||!month||!impact||!confirmed||busy||checking||integrationBlocked)return;
    setBusy(true);setError('');
    try{
      const {file,...preview}=data;
      const metadata=new TextEncoder().encode(JSON.stringify({...preview,month,integrateProjects,approveNameMatches,expectedSnapshotId:impact.expectedSnapshotId,
        expectedActiveSnapshotId:impact.expectedActiveSnapshotId,previewToken:impact.token}));
      const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,metadata.length);
      const response=await fetch('/api/v1/projects/portfolio-snapshot/import',{method:'POST',headers:{
        'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name),'X-Shockwave-Request':'1',
      },body:new Blob([prefix,metadata,file])});
      const result=await response.json().catch(()=>null);
      if(response.status===409){setImpact(undefined);setConfirmed(false)}
      if(!response.ok||!result?.snapshot?.id)throw Error(typeof result?.message==='string'?result.message:'Snapshot dan file asli gagal disimpan.');
      saved(result.snapshot.id,integrateProjects);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function template(){
    setBusy(true);setError('');
    try{await downloadTemplate(data?.year??activePeriod?.year??new Date().getFullYear())}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Dialog title="Impor Excel" close={()=>{if(!busy)close()}} restoreFocus>
    <div className="dialog-content fields">
      <p>Gunakan lembar Data proyek format v122 atau v133, maksimal {portfolioWorkbookRowMax} baris dan 5 MB, dengan angka dalam juta Rupiah. Excel asli diperiksa pemindai dan diverifikasi terhadap pratinjau. Publikasi menyimpan versi workbook aktif dan histori. Pilih integrasi untuk menjadikan workbook ini daftar proyek aktif seluruh modul dan memperbarui antrean rapat draft. Publikasi tanpa integrasi hanya memperbarui laporan keuangan; daftar aktif modul tetap mengikuti integrasi terakhir. Nilai kontrak keseluruhan, target, termin dan hak akses existing tidak ditimpa.</p>
      <div className="heading-actions"><Button disabled={busy} onClick={()=>void template()}>Unduh template Master Project</Button></div>
      <FormField label="Workbook snapshot"><TextInput type="file" accept=".xlsx" aria-label="Workbook snapshot" disabled={busy} onChange={e=>void choose(e.target.files?.[0])}/></FormField>
      <FormField label="Bulan cutoff"><Select aria-label="Bulan cutoff" disabled={busy} value={month} onChange={e=>{const next=Number(e.target.value);if(next===month)return;setMonth(next);setImpact(undefined);setConfirmed(false)}}><option value={0}>Pilih bulan cutoff</option>{months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</Select></FormField>
      <label><input type="checkbox" checked={integrateProjects} disabled={busy} onChange={e=>{setImpact(undefined);setConfirmed(false);setApproveNameMatches(false);setIntegrateProjects(e.target.checked)}}/> Integrasikan proyek operasional dan daftar aktif seluruh modul</label>
      {data&&<><p>{data.rows.length} baris valid · tahun {data.year}.</p>
        {!month&&<p role="status">Pilih bulan cutoff untuk tahun {data.year} sebelum memeriksa publikasi.</p>}
        {checking?<p role="status">Memeriksa versi aktif dan perbandingan…</p>:impact?<section className="project-facts" aria-label="Dampak publikasi">
          <h3>Pratinjau publikasi · {months[month-1]} {data.year} · revisi {impact.nextRevision}</h3>
          <p>{impact.active?'Versi aktif sebelumnya: '+months[impact.active.month-1]+' '+impact.active.year+' · revisi '+impact.active.revision:'Belum ada versi workbook aktif.'}</p>
          <p><strong>{impact.added} baru · {impact.updated} berubah · {impact.removed} keluar dari workbook aktif · {impact.unchanged} tetap.</strong></p>
          <p>Seluruh revisi lama dan proyek operasional dipertahankan. Proyek di luar workbook tidak diarsipkan otomatis.</p>
          {reconciliation&&<section aria-label="Rekonsiliasi proyek operasional">
            <h4>Rekonsiliasi proyek operasional</h4>
            <p>Daftar ini menggantikan pilihan proyek aktif di Rapat Korporat, Penunjukan PM, WBS, BAST, MOM, Risk, Lesson Learned, dan Asisten. Review proyek yang keluar disimpan pada rapat draft dan dipulihkan jika UUID yang sama kembali. Rapat final dan dokumen tersimpan tetap tersedia.</p>
            <p><strong>{reconciliation.linked} terhubung · {reconciliation.review} perlu persetujuan UUID · {reconciliation.created} proyek baru · {reconciliation.conflicts} konflik</strong></p>
            <div className="table-scroll"><table><thead><tr><th>Kode workbook</th><th>Proyek</th><th>Tindakan</th><th>UUID / kode existing</th><th>Catatan</th></tr></thead><tbody>{reconciliation.rows.map(row=><tr key={row.row}><td>{row.code}</td><td>{row.name}</td><td>{{link:'Hubungkan',review:'Konfirmasi relasi',create:'Buat proyek',conflict:'Konflik'}[row.action]}</td><td>{row.projectId?row.projectCode+' · '+row.projectId:'—'}</td><td>{row.messages.join(' ')}</td></tr>)}</tbody></table></div>
            {reconciliation.conflicts>0&&<ErrorBox message="Selesaikan konflik data sebelum menerbitkan dengan integrasi."/>}
            {reconciliation.review>0&&<label><input type="checkbox" checked={approveNameMatches} disabled={busy||checking||reconciliation.conflicts>0} onChange={e=>{setConfirmed(false);setApproveNameMatches(e.target.checked)}}/> Saya menyetujui semua relasi UUID berkode berbeda yang tercantum di atas.</label>}
          </section>}
        </section>:<Button type="button" disabled={busy||!month} onClick={()=>setPreviewAttempt(n=>n+1)}>Periksa ulang publikasi</Button>}<div className="table-scroll"><table><thead><tr><th>No project</th><th>Nama</th><th>Realisasi (Rp juta)</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.row}><td>{String(r.values[1])}</td><td>{String(r.values[2])}</td><td>{typeof r.values[11]==='number'?rupiahJuta(Math.round(r.values[11]*1_000_000)):'—'}</td></tr>)}</tbody></table></div><label><input type="checkbox" checked={confirmed} disabled={busy||checking||!impact} onChange={e=>setConfirmed(e.target.checked)}/> Saya telah memeriksa periode, seluruh baris sumber, dan dampak penggantian workbook aktif.</label></>}
      {error&&<ErrorBox message={error}/>}
    </div><div className="dialog-actions"><Button disabled={busy} onClick={close}>Batal</Button><PendingButton disabled={!data||!month||!impact||!confirmed||busy||checking||integrationBlocked} pending={busy?'Memproses…':undefined} onClick={()=>void save()}>Simpan snapshot</PendingButton></div>
  </Dialog>;
}


