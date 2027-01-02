import {Card as UiCard,CardContent as UiCardContent,CardHeader as UiCardHeader,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import {Button as UiButton} from './ui';
import {dashboardRupiah,rupiahJuta} from '../../../packages/shared/money-display';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import './portfolio-snapshot.css';
import {createPortal} from 'react-dom';
import {ChevronDown,ChevronLeft,ChevronRight,Maximize2,Minimize2,Search,X} from 'lucide-react';
import {AdminDashboardHero,AdminDashboardSummary,AdminPillarCharts,AdminProjectRisk,adminDashboardDrillLabel,matchesAdminDashboardDrill,sameAdminDashboardDrill,type AdminDashboardDrill} from './admin-dashboard';
import {FilterChips} from './choice-bar';
import {CheckOptions,matchingChecks,SearchableChecks} from './searchable-checks';
import {FloatingPopover} from './floating-popover';
import {FilterDock} from './filter-dock';
import {SnapshotTargetChart} from './snapshot-target-chart';
import {CorporateTargetSummary} from './corporate-target-settings';
import {SnapshotRiskChart,matchesSnapshotRisk,snapshotRiskCategories,type SnapshotRiskCategory} from './snapshot-risk-chart';
import {SnapshotPillarChart,matchesSnapshotPillar,sameSnapshotPillar,snapshotPillarLabel,type SnapshotPillarDrill} from './snapshot-pillar-chart';
import {SnapshotOperationalChart,matchesSnapshotStatus,sameSnapshotStatus,snapshotStatusLabel,type SnapshotStatusDrill} from './snapshot-operational-chart';
import {SnapshotPeriodChart,matchesSnapshotPeriod,snapshotCalendarPeriod,snapshotPeriodAmount,snapshotPeriodLabel,type SnapshotPeriodChoice} from './snapshot-period-chart';
import {SnapshotInvoiceChart,matchesSnapshotInvoice} from './snapshot-invoice-chart';
import {useColumnSettings,useOrderedColumnSettings} from './column-settings';
import {useDashboardColumnLayout} from './dashboard-column-layout';
import {FormatIcon} from './download-menu';
import {api,Button,ErrorBox,PendingButton,Dialog,DataTable,dashboardTableState,initialTableState} from './ui';
import {defaultDashboardColumns,snapshotTableColumns} from './snapshot-table';
import {sortSnapshotRows,snapshotProjectAge,snapshotAgeRisk} from '../../../packages/shared/snapshot-table';
import {dashboardViewRows,dashboardReportRows,dashboardCohortCounts,dashboardRowKey,isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {buildSnapshotTableWorkbook,buildSnapshotWorkbook} from './snapshot-workbook';
import {SnapshotProjectDetail,type SnapshotDetailContext} from './snapshot-project-detail';
export {MonthlyInvoice} from './snapshot-project-detail';
import {FormField,TextInput,Select} from './form-controls';
import {downloadFile} from './download';
import {readColumns,spreadsheetType,workbookText} from './workspace-workbooks';
import {monitoringProjectHeaders,projectDataHeaders,projectDataSheet,portfolioWorkbookRowMax,portfolioWorkbookMetadataMax,snapshotFilters,snapshotConclusionClass,snapshotTotal,snapshotForecast,snapshotOutstanding,snapshotTargetProgress,snapshotPmCandidates,snapshotDashboardCategory,snapshotOperationalCategory,snapshotOwnerDepartment,snapshotPillarValue,snapshotMatchesQuery,sumKnown,type SnapshotHeader,type SnapshotReport,type SnapshotSource,type SnapshotRow,type PublicationPreview,type ImportResolution} from '../../../packages/shared/portfolio-snapshot';
import {cumulativeTarget,targetAmountRequiresReview,months,type PortfolioTargetInfo,type PortfolioPeriod} from '../../../packages/shared/corporate-target';
import {pillars,type ProjectRow} from '../../../packages/shared/domain';
const summaryPillarColors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];


const labels={project:'ID proyek',pillar:'Pilar',status:'Status proyek',customer:'Pelanggan',pm:'Project Manager',sales:'Sales',division:'Divisi',subpillar:'Subpilar',billing:'Status penagihan',docs:'Kelengkapan dokumen',owner:'Department pemegang proyek',conclusion:'Usia Proyek',risk:'Risk','operational-status':'Stat Opr'};
type Filter=keyof typeof labels;
type SnapshotFilters=Partial<Record<Filter,string[]>>;
type SnapshotDrill={kind:'risk';value:SnapshotRiskCategory}|{kind:'pillar';value:SnapshotPillarDrill}|{kind:'status';value:SnapshotStatusDrill}|{kind:'period';value:SnapshotPeriodChoice}|{kind:'invoice';value:number}|{kind:'admin';value:AdminDashboardDrill};
function drillMatches(row:SnapshotRow,drill:SnapshotDrill,month:number,financeAccess=true){
  if(isNativeDashboardRow(row)&&(['period','invoice'].includes(drill.kind)||financeAccess&&drill.kind==='risk'))return false;
  switch(drill.kind){
    case 'risk':return financeAccess?matchesSnapshotRisk(row,drill.value):snapshotProjectAge(row)===drill.value;
    case 'pillar':return matchesSnapshotPillar(row,drill.value);
    case 'status':return matchesSnapshotStatus(row,drill.value);
    case 'period':return matchesSnapshotPeriod(row,drill.value,month);
    case 'invoice':return matchesSnapshotInvoice(row,drill.value);
    case 'admin':return matchesAdminDashboardDrill(row,drill.value);
  }
}
function drillLabel(drill:SnapshotDrill,year:number,month:number){
  switch(drill.kind){
    case 'risk':return 'Risiko · '+drill.value;
    case 'pillar':return snapshotPillarLabel(drill.value);
    case 'status':return snapshotStatusLabel(drill.value);
    case 'period':return 'BA · '+snapshotPeriodLabel(drill.value,year,month);
    case 'invoice':return 'BA · '+months[drill.value]+' '+year;
    case 'admin':return adminDashboardDrillLabel(drill.value);
  }
}
function sameDrill(a:SnapshotDrill|undefined,b:SnapshotDrill){
  if(!a||a.kind!==b.kind)return false;
  if(a.kind==='pillar'&&b.kind==='pillar')return sameSnapshotPillar(a.value,b.value);
  if(a.kind==='status'&&b.kind==='status')return sameSnapshotStatus(a.value,b.value);
  if(a.kind==='admin'&&b.kind==='admin')return sameAdminDashboardDrill(a.value,b.value);
  return a.value===b.value;
}
function tableDrillMetric(rows:SnapshotRow[],drill:SnapshotDrill,month:number){
  if(drill.kind==='risk')return {label:'BA positif',value:snapshotOutstanding(rows)};
  if(drill.kind==='period')return {label:'Nilai BA',value:snapshotPeriodAmount(rows,drill.value,month)};
  if(drill.kind==='invoice')return {label:'Nilai BA',value:sumKnown(rows.map(row=>row.monthly_amounts[drill.value]??null))};
  const contract=snapshotTotal(rows,'contract_amount');
  if(drill.kind==='admin'&&drill.value.kind==='pillar-metric'&&drill.value.metric==='potential-revenue'){
    const actual=snapshotTotal(rows,'actual_amount');
    return {label:'Potensi revenue',value:contract===null&&actual===null?null:(contract??0n)-(actual??0n)};
  }
  return {label:'Kontrak porsi',value:contract};
}
const referenceFilterOrder:Filter[]=['customer','division','pillar','subpillar','status','billing','docs','sales','pm','owner','conclusion','risk','operational-status'];
const referenceFilterLabels:Partial<Record<Filter,string>>={customer:'Cust',division:'Div',subpillar:'Sub',status:'Stat Proy',billing:'Stat Tagih',docs:'Dok',pm:'PM',owner:'Dept',conclusion:'Usia'};
const filterGroups:{label:string;fields:Filter[]}[]=[
  {label:'Informasi proyek',fields:['customer','division','subpillar']},
  {label:'Status dan risiko',fields:['billing','docs','conclusion','risk']},
  {label:'Department dan penanggung jawab',fields:['owner','pm','sales']},
];
function eligiblePMRows(rows:SnapshotRow[],filters:SnapshotFilters){
  return snapshotPmCandidates(rows,filters.division,filters.owner);
}
function changeSnapshotFilter(rows:SnapshotRow[],previous:SnapshotFilters,field:Filter,values:string[],reference=false):SnapshotFilters{
  const next={...previous,[field]:values};
  if(field==='division'||field==='owner'){
    const available=new Set(eligiblePMRows(rows,next).map(row=>snapshotFilterValue('pm',row)));
    next.pm=previous.pm?.filter(value=>available.has(value));
    if(!reference&&next.owner?.length)next.sales=[];
  }
  if(reference&&field==='pillar'){const options=new Set(rows.filter(row=>!values.length||values.includes(snapshotFilterValue('pillar',row))).map(row=>snapshotFilterValue('subpillar',row)));next.subpillar=previous.subpillar?.filter(value=>options.has(value));}
  return next;
}
async function parseWorkbook(file:File){
  if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('Pilih .xlsx maksimal 5 MB.');
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
  const sheet=book.getWorksheet(projectDataSheet);
  if(!sheet)throw Error('Lembar Data proyek tidak ditemukan.');
  const header=sheet.getRow(1).values as unknown[];
  const years=header.flatMap(v=>{const y=/^(?:kontrak|kont) porsi (20\d{2})$/i.exec(String(v??'').trim());return y?[Number(y[1])]:[]});
  if(years.length!==1)throw Error('Gunakan tepat satu judul Kontrak porsi YYYY.');
  const names=header.map(v=>String(v??'').trim().toLowerCase());
  const last=names.includes('keterangan minggu lalu'),current=names.includes('keterangan saat ini'),legacy=names.includes('keterangan');
  const contractNotes=names.includes('catatan spk / pks');
  if(last!==current||((last||current)&&legacy)||(contractNotes&&!last))throw Error('Gunakan Keterangan lama atau kedua kolom keterangan mingguan v133, bukan campuran.');
  const modern=names.includes('risk')&&names.includes('project desc');
  const headers=modern?monitoringProjectHeaders(years[0]):projectDataHeaders(years[0],last,contractNotes);
  const indices=modern?headers.map((h,i)=>{
    const matches=names.flatMap((name,n)=>name===h.toLowerCase()?[n]:[]);
    if(matches.length>1||(!matches.length&&i!==3&&i!==33))throw Error('Kolom '+h+' tidak ditemukan atau duplikat.');
    return matches[0]??-1;
  }):readColumns(sheet,headers);
  if(!modern&&(new Set(indices).size!==headers.length||headers.some(h=>header.filter(v=>String(v??'').trim().toLowerCase()===h.toLowerCase()).length!==1)))throw Error('Judul kolom duplikat.');
  const rows:SnapshotSource[]=[],codes=new Set<string>();
  sheet.eachRow({includeEmpty:false},(row,n)=>{
    if(n===1)return;
    const cells=indices.map(i=>i<0?null:row.getCell(i));
    if(cells.every(c=>!c?.text.trim()))return;
    if(rows.length>=portfolioWorkbookRowMax)throw Error('Maksimal '+portfolioWorkbookRowMax+' baris.');
    const values=cells.map((c,i)=>{
      if(!c)return null;
      const text=workbookText(c);
      if(!text)return null;
      if(text.length>4000)throw Error('Teks terlalu panjang pada '+c.address);
      if(i>=10&&i<=23){
        if(typeof c.value!=='number'||!Number.isFinite(c.value)||Math.abs(c.value)>1e9)throw Error('Baris '+n+': '+headers[i]+' harus angka tetap (juta Rupiah).');
        const rupiah=c.value*1000000;
        if(!Number.isSafeInteger(Math.round(rupiah))||(!modern&&Math.abs(rupiah-Math.round(rupiah))>Math.max(1e-6,Math.abs(rupiah)*Number.EPSILON*2))||(i===10&&c.value<0))throw Error('Nilai Rupiah tidak valid di '+c.address);
        return c.value;
      }
      if(c.value instanceof Date)return c.value.toISOString().slice(0,10);
      return i===1||i===2?text:typeof c.value==='number'||typeof c.value==='boolean'?c.value:text;
    });
    if(modern&&(!['merah','kuning','hijau',''].includes(String(values[30]??'').toLowerCase())||!['perlu atensi','bau',''].includes(String(values[34]??'').toLowerCase())))throw Error('Baris '+n+': Usia Proyek atau Risk tidak valid.');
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
  const catalog=await api<import('../../../packages/shared/project-entry').ProjectCatalog>('/projects/catalog');
  await (await import('./project-workbook')).downloadMasterProjectTemplate(year,catalog);
}
export type PortfolioDashboardScope={ready:boolean;projectIds:string[]|null;detailContext:SnapshotDetailContext|null;importPeriod:PortfolioPeriod|null};
export function PortfolioSnapshot({showDashboard=true,workspaceAdmin=false,weeklyReports,importFile,closeImport,userId,projects,workflowProjects,creationVersion,previousProjectIds,canImport,canOpenOperational,openOperational,archiveProject,downloadTarget,reloadProjects,onDashboardScope,tableActions,financeAccess=true,fullFinanceAccess=financeAccess,globalTargetAccess=false,dashboardTargetAccess=globalTargetAccess,adminDashboard=false}:{showDashboard?:boolean;workspaceAdmin?:boolean;financeAccess?:boolean;fullFinanceAccess?:boolean;dashboardTargetAccess?:boolean;globalTargetAccess?:boolean;weeklyReports?:boolean;tableActions?:ReactNode;projects:ProjectRow[];workflowProjects:ProjectRow[];creationVersion:number;previousProjectIds:string[];importFile:File|null;closeImport:()=>void;userId:string;canImport:boolean;canOpenOperational:(id:string)=>boolean;openOperational:(id:string)=>void;archiveProject?:(id:string)=>void;downloadTarget:HTMLElement|null;reloadProjects:()=>Promise<void>;onDashboardScope:(scope:PortfolioDashboardScope)=>void;adminDashboard?:boolean}){
  const [periods,setPeriods]=useState<SnapshotHeader[]>();
  const [selection,setSelection]=useState('');
  const [report,setReport]=useState<SnapshotReport>();
  const [target,setTarget]=useState<PortfolioTargetInfo>();
  const [filters,setFilters]=useState<SnapshotFilters>({});
  const [search,setSearch]=useState('');
  const [searchOpen,setSearchOpen]=useState(false);
  const searchAnchor=useRef<HTMLDivElement>(null);
  const searchId=useId();
  const [advancedOpen,setAdvancedOpen]=useState(adminDashboard);
  const [fullTable,setFullTable]=useState(false);
  const [drill,setDrill]=useState<SnapshotDrill>();
  const resultHeading=useRef<HTMLHeadingElement>(null);
  const fullToggle=useRef<HTMLButtonElement>(null);
  const advancedId=useId();
  const [error,setError]=useState('');
  const [targetError,setTargetError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState('');
  const [detailRow,setDetailRow]=useState<number>();
  const [table,setTable]=useState(()=>adminDashboard?dashboardTableState:initialTableState);
  const [pendingCreation,setPendingCreation]=useState<Set<string>|null>(null);
  const detailIdentity=useRef<HTMLHeadingElement>(null);
  const authorizedProjectIds=useMemo(()=>new Set(projects.map(project=>project.id)),[projects]);
  useEffect(()=>{
    let live=true;setError('');
    api<SnapshotHeader[]>('/projects/portfolio-periods').then(rows=>{if(live){setPeriods(rows);setSelection(rows.find(r=>r.is_active)?.id??'current')}}).catch(e=>{if(live)setError(e.message)});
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
    if(dashboardTargetAccess)void api<PortfolioTargetInfo>('/projects/portfolio-target'+query)
      .then(t=>{if(live)setTarget(t)})
      .catch(e=>{if(live)setTargetError(e instanceof Error?e.message:'Target korporat gagal dimuat.')});
    return ()=>{live=false};
  },[year,month,revision,attempt,dashboardTargetAccess]);
  const canReadUnlinked=report?.scope==='all';
  function linkedAvailable(row:SnapshotRow){
    return Boolean(row.project_id&&canOpenOperational(row.project_id));
  }
  function openDetail(row:SnapshotRow){
    if(row.project_id&&linkedAvailable(row)){setDetailRow(undefined);openOperational(row.project_id);return}
    if(canReadUnlinked){setDetailRow(row.source_row);return}
    // Never resolve an unavailable UUID by workbook name or code.
    if(row.project_id)openOperational(row.project_id);
  }
  const cutoff=report?.snapshot?.month??12;
  const {year:calendarYear,month:calendarMonth}=snapshotCalendarPeriod();
  const hasCalendarYear=report?.snapshot?.year===calendarYear;
  const activeDrill=drill?.kind==='period'&&!hasCalendarYear&&(!adminDashboard||drill.value!=='year')?undefined:drill;
  const dashboardLayout=useDashboardColumnLayout(userId,adminDashboard?(report?.snapshot?.year??calendarYear):undefined);
  const columns=snapshotTableColumns({openDetail,linkedAvailable,archiveProject,year:report?.snapshot?.year,admin:adminDashboard,weeklyReportAvailable:weeklyReports?id=>workflowProjects.some(project=>project.id===id):undefined}).filter(column=>(financeAccess||!['contract','actual','billing'].includes(column.id)&&!column.id.startsWith('invoice-'))&&(fullFinanceAccess||!['contract-note','last-week','note'].includes(column.id))).map(column=>adminDashboard?{...column,label:dashboardLayout.label(column.id,column.label)}:column);
  if(adminDashboard){const order=[...defaultDashboardColumns.slice(0,-3),...Array.from({length:12},(_,i)=>'invoice-'+i),'contract-note','last-week','note','detail'];columns.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));}
  const basicColumns=useColumnSettings(columns,['name','detail'],userId,'snapshot');
  const orderedColumns=useOrderedColumnSettings(columns,['number','name','detail'],defaultDashboardColumns,userId,'snapshot');
  const columnSettings=adminDashboard?orderedColumns:basicColumns;
  const sortVisible=!table.sort.id||columnSettings.visible.some(column=>column.id===table.sort.id);
  const tableSort=adminDashboard&&!sortVisible?initialTableState.sort:table.sort;
  const ready=report?.snapshot?.id===selection;
  // The API already applies project ACL; all downstream consumers use this same base.
  const rawRows=useMemo(()=>ready?(report?.rows??[]).filter(row=>Boolean(row.project_id)||canReadUnlinked):[],[ready,report,canReadUnlinked]);
  const active=Boolean(ready&&selected?.is_active);
  const all=useMemo(()=>dashboardViewRows(rawRows,workflowProjects,active,projects),[rawRows,workflowProjects,projects,active]);
  const reportRows=useMemo(()=>dashboardReportRows(all),[all]);
  const cohort=useMemo(()=>dashboardCohortCounts(all),[all]);
  const pmOptions=new Set(all.map(row=>snapshotFilterValue('pm',row)).filter(value=>value&&value!=='-'&&value!=='—'));
  const hidePM=adminDashboard&&!workspaceAdmin&&pmOptions.size===1;
  useEffect(()=>{if(hidePM&&filters.pm?.length)setFilters(previous=>({...previous,pm:[]}))},[hidePM,filters.pm?.length]);
  const query=filters.project?.length?'':search.trim();
  const scope=useMemo(()=>{
    const candidates=filters.owner?.length&&filters.pm?.length?eligiblePMRows(all,filters):all;
    return candidates.filter(row=>snapshotMatchesQuery(row,query)&&(Object.keys(filters) as Filter[]).every(k=>!filters[k]?.length||filters[k]!.includes(snapshotFilterValue(k,row))));
  },[all,query,filters]);
  const matches=useMemo(()=>activeDrill?scope.filter(row=>drillMatches(row,activeDrill,calendarMonth,financeAccess)):scope,[scope,activeDrill,calendarMonth,financeAccess]);
  const rows=useMemo(()=>sortSnapshotRows(matches,tableSort,adminDashboard),[matches,tableSort,adminDashboard]);
  const financialRows=useMemo(()=>dashboardReportRows(rows),[rows]);
  const financialScope=useMemo(()=>dashboardReportRows(scope),[scope]);
  useEffect(()=>{setTable(previous=>previous.page===1?previous:{...previous,page:1})},[filters,query,drill,selection]);
  useEffect(()=>{
    if(adminDashboard&&!sortVisible)setTable(previous=>({...previous,page:1,sort:initialTableState.sort}));
  },[adminDashboard,sortVisible]);
  useEffect(()=>{
    if(!fullTable)return;
    const exit=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog[open]'))return;
      setFullTable(false);
      fullToggle.current?.focus({preventScroll:true});
    };
    document.addEventListener('keydown',exit);
    return ()=>document.removeEventListener('keydown',exit);
  },[fullTable]);
  useEffect(()=>{
    if(!pendingCreation)return;
    if(periods&&!periods.some(period=>period.is_active)){setPendingCreation(null);return}
    if(!active)return;
    const index=sortSnapshotRows(all,table.sort,adminDashboard).findIndex(row=>row.project_id&&!pendingCreation.has(row.project_id));
    setPendingCreation(null);
    if(index>=0)setTable(previous=>({...previous,page:Math.floor(index/previous.size)+1}));
  },[pendingCreation,active,all,table.sort,periods,adminDashboard]);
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
  const activeDrillLabel=activeDrill?drillLabel(activeDrill,adminDashboard?(year??calendarYear):calendarYear,calendarMonth):undefined;
  function clearDrill(){setDrill(undefined);setDetailRow(undefined)}
  function chooseDrill(choice:SnapshotDrill){
    setDrill(previous=>sameDrill(previous,choice)?undefined:choice);
    setDetailRow(undefined);
    resultHeading.current?.focus({preventScroll:true});
    resultHeading.current?.scrollIntoView({block:'start'});
  }
  function updateFilter(field:Filter,values:string[]){clearDrill();setFilters(previous=>changeSnapshotFilter(all,previous,field,values,adminDashboard))}
  function resetFilters(){clearDrill();setFilters({});setSearch('');setSearchOpen(false)}
  function changeSearch(value:string){clearDrill();setSearch(value)}
  function toggleFullTable(){
    setFullTable(value=>!value);
    requestAnimationFrame(()=>{
      fullToggle.current?.focus({preventScroll:true});
      resultHeading.current?.scrollIntoView({block:'start'});
    });
  }
  const activeChoices=(Object.keys(labels) as Filter[]).flatMap(field=>(filters[field]??[]).map(value=>({
    key:JSON.stringify([field,value]),label:(adminDashboard?referenceFilterLabels[field]??labels[field]:labels[field])+': '+(field==='project'?String(all.find(row=>dashboardRowKey(row)===value)?.source_values[2]??value):snapshotDisplay(field,value,adminDashboard)),
    remove:()=>updateFilter(field,(filters[field]??[]).filter(item=>item!==value)),
  })));
  if(query)activeChoices.unshift({key:'query',label:'Pencarian: '+query,remove:()=>changeSearch('')});
  if(activeDrillLabel)activeChoices.push({key:'chart',label:activeDrillLabel,remove:clearDrill});
  const flatFields:Filter[]=referenceFilterOrder;
  const advancedCount=(adminDashboard?flatFields:filterGroups.flatMap(group=>group.fields)).filter(field=>filters[field]?.length).length;
  function renderFilter(field:Filter){
    if(field==='billing'&&!financeAccess||field==='pm'&&hidePM)return null;
    const candidates=field==='pm'?eligiblePMRows(all,filters):adminDashboard&&field==='subpillar'&&filters.pillar?.length?all.filter(row=>filters.pillar!.includes(snapshotFilterValue('pillar',row))):all;
    const values=[...new Set(candidates.map(row=>snapshotFilterValue(field,row)).filter(value=>value&&value!=='—'))];
    const options=values.sort((a,b)=>field==='billing'?b.localeCompare(a,'id'):a.localeCompare(b,'id')).map(value=>({value,label:snapshotDisplay(field,value,adminDashboard)}));
    return <SearchableChecks key={field} label={adminDashboard?referenceFilterLabels[field]??labels[field]:labels[field]} selected={filters[field]??[]} change={selected=>updateFilter(field,selected)} options={options}/>;
  }
  const detailRows=financialRows.filter(row=>linkedAvailable(row)||canReadUnlinked);
  const detailIndex=detailRows.findIndex(row=>row.source_row===detailRow);
  const detail=detailIndex<0?undefined:rawRows.find(row=>row.source_row===detailRow&&(linkedAvailable(row)||canReadUnlinked));
  const detailLinked=detail?linkedAvailable(detail):false;
  const actual=snapshotTotal(financialRows,'actual_amount'),contract=snapshotTotal(financialRows,'contract_amount');
  // C309: show the same ACL-filtered workbook totals in one summary panel.
  const pillarRows=financialRows.map(row=>({row,pillar:snapshotPillarValue(row.source_values[snapshotFilters.pillar])}));
  const hasPillarFilter=Boolean(filters.pillar?.length||drill?.kind==='pillar');
  const pillarSummary:{pillar:string;color:string;value:bigint|null}[]=pillars.flatMap((pillar,index)=>{
    const entries=pillarRows.filter(item=>item.pillar===pillar).map(item=>item.row);
    return hasPillarFilter&&!entries.length?[]:[{pillar,color:summaryPillarColors[index],value:snapshotTotal(entries,'actual_amount')}];
  });
  const unclassified=pillarRows.filter(item=>!item.pillar).map(item=>item.row);
  if(unclassified.length) pillarSummary.push({pillar:'Belum terpetakan',color:'var(--muted)',value:snapshotTotal(unclassified,'actual_amount')});
  const showComposition=financialRows.length>0&&(!activeChoices.length||hasPillarFilter);
  const showCompositionBar=showComposition&&actual!==null&&actual>0n&&pillarSummary.every(({value})=>(value??0n)>=0n);
  const outstanding=snapshotOutstanding(financialRows);
  const incompleteBalance=financialRows.some(r=>r.contract_amount===null||r.actual_amount===null);
  const forecast=ready&&report?.snapshot?snapshotForecast(financialRows,report.snapshot.month):null;
  const cumulative=ready&&target?.target?BigInt(cumulativeTarget(target.target,target.period.month)):null;
  const annual=ready&&target?.target?BigInt(target.target.amount):null;
  const corporateScope=ready&&report?.scope==='all';
  const fullScope=corporateScope&&!activeChoices.length;
  const recordedCorporate=corporateScope?reportRows.filter(row=>row.actual_amount!==null):[];
  const corporateActual=snapshotTotal(recordedCorporate,'actual_amount');
  const missingCorporate=corporateScope?reportRows.length-recordedCorporate.length:0;
  const targetNeedsReview=targetAmountRequiresReview(corporateActual,annual);
  const progress=snapshotTargetProgress(recordedCorporate,Boolean(corporateScope)&&!targetNeedsReview,annual,cumulative);
  const projectOptions=all.map(row=>({value:dashboardRowKey(row),label:String(row.source_values[2]??'').trim()||row.project_code,detail:adminDashboard&&row.source_values[3]?row.project_code+' · '+row.source_values[3]:row.project_code}));
  const statuses=adminDashboard?[...new Set(['Aktif','Selesai',...all.map(row=>snapshotFilterValue('status',row))])]:['Aktif','Selesai'];
  const statusChoices=[{id:'',label:'Semua',count:all.length},...statuses.map(status=>({id:status,label:status,count:all.filter(row=>snapshotFilterValue('status',row)===status).length}))];
  const percent=(value:number|null)=>value===null?'—':value.toLocaleString('id-ID')+'%';
  async function exportRows(mode:'report'|'view'='report'){
    if(exporting||!ready||!report?.snapshot||(mode==='view'?!rows.length:!fullFinanceAccess||!financialRows.length))return;
    setExporting(true);setExportError('');
    try{
      if(mode==='view'){
        const book=await buildSnapshotTableWorkbook(rows,columnSettings.visible,adminDashboard?dashboardLayout.align:undefined);
        const buffer=await book.xlsx.writeBuffer();
        downloadFile(new Blob([new Uint8Array(buffer)],{type:spreadsheetType}),'Data-proyek.xlsx');
        return;
      }
      await downloadWorkbook(report.snapshot.year,financialRows,report.snapshot.month,report.snapshot.revision,target,active);
    }catch(e){if(adminDashboard)setExportError((e as Error).message);else setError((e as Error).message)}finally{setExporting(false)}
  }
  const importDialog=canImport&&importFile?<SnapshotImport initialFile={importFile} periods={periods??[]} close={closeImport} saved={(_id,integrated)=>{closeImport();setAttempt(v=>v+1);if(integrated)void reloadProjects().catch(()=>setError('Workbook tersimpan. Muat ulang untuk memperbarui daftar proyek.'))}}/>:null;
  if(!showDashboard)return importDialog;
  const chosenAdmin=drill?.kind==='admin'?drill.value:undefined;
  const chooseAdmin=(value:AdminDashboardDrill)=>chooseDrill({kind:'admin',value});
  const pillarChart=<SnapshotPillarChart scope={scope} showContract={adminDashboard&&financeAccess} active={drill?.kind==='pillar'?drill.value:undefined} choose={value=>chooseDrill({kind:'pillar',value})}/>;
  const billingRiskChart=<SnapshotRiskChart financeAccess={financeAccess} scope={financeAccess?financialScope:scope} whole={adminDashboard} active={drill?.kind==='risk'?drill.value:undefined} choose={value=>chooseDrill({kind:'risk',value})}/>;
  const scopeContract=snapshotTotal(financialScope,'contract_amount');
  const drillMetric=adminDashboard&&financeAccess&&activeDrill?tableDrillMetric(financialRows,activeDrill,calendarMonth):null;
  const filterDock=<FilterDock choices={activeChoices} label="Filter aktif portofolio" resetLabel="Reset semua filter portofolio" reset={resetFilters}/>;
  const exportControl=<PendingButton className="button no-print" pending={exporting?'Menyiapkan Excel…':undefined}
    disabled={!ready||!(fullFinanceAccess?financialRows.length:rows.length)} onClick={()=>void exportRows(fullFinanceAccess?'report':'view')}><FormatIcon format="Excel"/> Ekspor Excel</PendingButton>;
  return <section className={'snapshot-portfolio-page'+(adminDashboard?' admin-dashboard':'')+(fullTable?' admin-dashboard-full-table':'')} aria-label="Snapshot portofolio keuangan">
    {adminDashboard&&<AdminDashboardHero/>}
    {downloadTarget&&financeAccess&&createPortal(exportControl,downloadTarget)}
    {error&&<><ErrorBox message={error}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi</Button></>}
    {targetError&&<><ErrorBox message={'Target korporat tidak tersedia: '+targetError+' Data laporan tetap dapat digunakan.'}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi target</Button></>}
    {!periods?<p role="status">Memuat snapshot…</p>:periods.length===0?<EmptyPortfolio canImport={canImport} admin={Boolean(adminDashboard)} workspaceAdmin={workspaceAdmin} globalTargetAccess={globalTargetAccess}/>:<>
      {ready&&report?.snapshot?<>
        <UiCard as="div" layout="existing" className="panel portfolio-controls">
          <UiCardContent layout="existing"><div className="portfolio-filter-toolbar standard-table-toolbar">
            <div className="portfolio-search-controls standard-table-search-inline">
              <div className="search-box" ref={searchAnchor} tabIndex={-1}>
                <Search size={16} aria-hidden="true"/>
                <TextInput type="search" aria-label="Cari proyek portofolio" placeholder={adminDashboard?'Nomor, nama proyek…':'Cari proyek…'} value={search}
                  aria-expanded={searchOpen} aria-controls={searchOpen?searchId:undefined}
                  onFocus={()=>setSearchOpen(true)} onClick={()=>setSearchOpen(true)}
                  onChange={event=>{changeSearch(event.target.value);setSearchOpen(true)}}
                  onKeyDown={event=>{
                    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSearchOpen(false)}
                    if(event.key==='ArrowDown'&&searchOpen){event.preventDefault();document.getElementById(searchId)?.querySelector<HTMLInputElement>('input')?.focus()}
                  }}/>
                {search&&<UiButton type="button" className="icon-button" aria-label="Hapus pencarian portofolio" onClick={()=>changeSearch('')}><X size={13}/></UiButton>}
                {searchOpen&&<FloatingPopover id={searchId} anchor={searchAnchor} onDismiss={()=>setSearchOpen(false)} className="portfolio-multi-options" label="Pilihan proyek portofolio">
                  <CheckOptions options={matchingChecks(projectOptions,search)} selected={filters.project??[]} change={value=>updateFilter('project',value)} narrowed={Boolean(search.trim())}/>
                </FloatingPopover>}
              </div>
              <small className="muted" role="status">{rows.length} dari {all.length} hasil</small>
            </div>
            <div className="portfolio-filter-actions standard-table-filters">
              {!adminDashboard&&<div className="project-filter-group dashboard-status-filter"><span>Status proyek</span><FilterChips label="Status portofolio" choices={statusChoices}
                value={filters.status?.length===1?filters.status[0]:''} onChange={value=>updateFilter('status',value?[value]:[])}/></div>}
              <Button className="button portfolio-filter-toggle" aria-expanded={advancedOpen} aria-controls={advancedId} onClick={()=>setAdvancedOpen(open=>!open)}>
                {adminDashboard?'Filter proyek':'Filter lanjutan'} {advancedCount>0&&<span className="portfolio-filter-count" aria-label={advancedCount+' filter lanjutan aktif'}>{advancedCount}</span>}<ChevronDown size={15} aria-hidden="true"/>
              </Button>
              <Button type="button" className="button" aria-label="Reset filter portofolio" disabled={!activeChoices.length} onClick={resetFilters}>Reset filter</Button>
            </div>
          </div>
          {!adminDashboard&&<div className="project-filter-groups portfolio-quick-chips">
            <div className="project-filter-group" role="group" aria-label="Pilar portofolio"><span>Pilar</span><div className="chips">{pillars.map((value,index)=>{
              const selected=filters.pillar?.includes(value)??false;
              return <button key={value} type="button" className={'chip pillar-chip '+(selected?'filter-selected':'')} aria-pressed={selected}
                onClick={()=>updateFilter('pillar',selected?(filters.pillar??[]).filter(item=>item!==value):[...(filters.pillar??[]),value])}><i style={{background:summaryPillarColors[index]}}/>{value}</button>
            })}</div></div>
          </div>}
          <div id={advancedId} className={"portfolio-filter-grid"+(adminDashboard?" portfolio-flat-filters":"")} hidden={!advancedOpen}>
            {adminDashboard?flatFields.map(renderFilter):filterGroups.map(group=><fieldset className="portfolio-filter-section" key={group.label}>
              <legend>{group.label}</legend>
              {group.fields.filter(field=>field!=='sales'||!filters.owner?.length).map(renderFilter)}
            </fieldset>)}
          </div></UiCardContent>
        </UiCard>
        {adminDashboard&&filterDock}
        <div className="admin-dashboard-summary-content">
        <div id={adminDashboard?'admin-dashboard-summary':undefined} tabIndex={adminDashboard?-1:undefined} className="dashboard-summary-anchor"><p className="visually-hidden" role="status">{(adminDashboard?scope:rows).length} dari {all.length} proyek dalam cakupan</p></div>
        {!adminDashboard&&filterDock}
        {adminDashboard?<AdminDashboardSummary scope={scope} financial={financialScope} year={report.snapshot.year} annual={annual} scoped={!corporateScope} active={chosenAdmin} choose={chooseAdmin}/>:
        <UiCard layout="existing" className="panel project-overview snapshot-portfolio-summary" aria-label={'Ringkasan '+report.snapshot.year}>
          <UiCardHeader as="header" layout="existing" className="snapshot-portfolio-summary-heading"><h3>Ringkasan {report.snapshot.year}</h3><span>{fullScope?'Seluruh portofolio · ':''}Skala 10⁶</span></UiCardHeader>
          <UiCardContent layout="existing"><div className={'revenue-main'+(activeChoices.length&&!showComposition?' portfolio-revenue-centered':'')}>
            <div className="revenue-label">Realisasi s.d. {months[report.snapshot.month-1]} {report.snapshot.year}</div>
            <div data-portfolio-metric aria-live="polite">
              <div className="hero-number">{dashboardRupiah(actual)}</div>
              {activeChoices.length>0&&<ul className="portfolio-active-filters" aria-label="Filter ringkasan aktif">{activeChoices.map(choice=><li key={choice.key}>{choice.label}</li>)}</ul>}
            </div>
            {showCompositionBar&&<div className="composition" aria-hidden="true">{pillarSummary.map(({pillar,color,value})=>
              <span key={pillar} style={{width:Number(value??0n)/Number(actual)*100+'%',background:color}}/>)}</div>}
            {showComposition&&<div className="composition-labels" role="group" aria-label="Realisasi per pilar dalam cakupan">
              {pillarSummary.map(({pillar,color,value})=><div key={pillar}><i style={{background:color}} aria-hidden="true"/><span>{pillar}</span><strong>{dashboardRupiah(value)}</strong></div>)}
            </div>}
          </div>
          <div className="overview-stats">
            <div className="overview-stat" data-portfolio-metric><span>Target korporat</span><strong>{dashboardRupiah(annual)}</strong><small>{progress.annual===null?'Target '+report.snapshot.year:'Capaian tahunan '+percent(progress.annual)}</small></div>
            <div className="overview-stat" data-portfolio-metric><span>Capaian target periode</span><strong className="blue-text">{percent(progress.period)}</strong><small>{!targetNeedsReview&&cumulative!==null?dashboardRupiah(cumulative)+' s.d. '+months[report.snapshot.month-1]:'Target belum tersedia'}{corporateScope&&activeChoices.length>0&&' · seluruh portofolio'}</small></div>
            <div className="overview-stat" data-portfolio-metric><span>Nilai kontrak untuk {report.snapshot.year}</span><strong>{dashboardRupiah(contract)}</strong></div>
            <div className="overview-stat" data-portfolio-metric><span>BA yang dikejar</span><strong>{dashboardRupiah(outstanding)}</strong><small>Total sisa positif per proyek{incompleteBalance?' · sebagian data belum tersedia':''}</small></div>
          </div></UiCardContent>
        </UiCard>}
        {targetNeedsReview&&<UiCard as="div" layout="existing" role="alert" className="panel padded"><UiCardContent layout="existing"><strong>Periksa satuan target korporat</strong><p>Realisasi laporan lebih dari 1.000 kali nilai target tahunan yang tersimpan. Verifikasi nilai target Rupiah penuh untuk tahun {report.snapshot.year} di pengaturan keuangan agar capaian dan pembagian target dapat ditampilkan.</p></UiCardContent></UiCard>}
        {dashboardTargetAccess&&annual===null&&<p className="muted">Target korporat tahun {report.snapshot.year} belum ditetapkan oleh administrator.</p>}
        {corporateScope&&corporateActual===null&&<p className="muted">Belum ada realisasi portofolio yang tercatat.</p>}
        {corporateActual!==null&&missingCorporate>0&&<p className="muted">Capaian korporat memakai realisasi yang tercatat untuk {recordedCorporate.length} dari {reportRows.length} proyek. {missingCorporate} proyek belum memiliki nilai realisasi.</p>}
        <div className="snapshot-dashboard-charts">
        {(!adminDashboard||workspaceAdmin)&&target?.target&&!targetNeedsReview?<SnapshotTargetChart target={target.target} cutoff={cutoff} actual={corporateActual} fullScope={Boolean(corporateScope)} achievement={progress.period} whole={adminDashboard}/>:adminDashboard&&workspaceAdmin?<UiCard layout="existing" className="panel padded portfolio-empty-chart" aria-label="Pembagian target"><UiCardHeader as="h3" layout="existing">Pembagian target</UiCardHeader><UiCardContent layout="existing"><p>Belum tersedia</p><div className="portfolio-empty-track" aria-hidden="true"/></UiCardContent></UiCard>:null}
        {adminDashboard?<div className="admin-dashboard-chart-pair admin-dashboard-risk-charts">{billingRiskChart}<AdminProjectRisk scope={scope} year={report.snapshot.year} financeAccess={financeAccess} active={chosenAdmin} choose={chooseAdmin}/></div>:billingRiskChart}
        <SnapshotPeriodChart scope={financeAccess&&(hasCalendarYear||adminDashboard)?financialScope:[]} year={adminDashboard?report.snapshot.year:calendarYear} month={calendarMonth}
          hasYear={hasCalendarYear} active={activeDrill?.kind==='period'?activeDrill.value:undefined} choose={value=>chooseDrill({kind:'period',value})} contract={adminDashboard?scopeContract:undefined}/>
        {adminDashboard?<>
          <SnapshotInvoiceChart scope={financialScope} year={report.snapshot.year} active={drill?.kind==='invoice'?drill.value:undefined} choose={value=>chooseDrill({kind:'invoice',value})} contract={scopeContract}/>
          <AdminPillarCharts scope={scope} year={report.snapshot.year} active={chosenAdmin} choose={chooseAdmin}>{pillarChart}</AdminPillarCharts>
        </>:pillarChart}
        <SnapshotOperationalChart financeAccess={financeAccess} scope={scope} isActiveReport={active} showContract={adminDashboard&&financeAccess} active={drill?.kind==='status'?drill.value:undefined} choose={value=>chooseDrill({kind:'status',value})}/>
        </div>
        </div>
        <UiCard as="div" layout="existing" id={adminDashboard?'admin-dashboard-projects':undefined} className="panel padded portfolio-workbook-list">
          <UiCardContent layout="existing"><div className="snapshot-table-heading">
            <div className="snapshot-table-title">
              <h3 ref={resultHeading} tabIndex={-1}>{adminDashboard?'Data proyek':'Daftar proyek'}</h3>
              <div className="portfolio-result-scope">
                <p role="status">{rows.length} dari {scope.length} proyek dalam hasil{activeDrillLabel?' · '+activeDrillLabel:''}{drillMetric&&<> · {drillMetric.label} {dashboardRupiah(drillMetric.value,true)}</>}</p>
                {activeDrillLabel&&<button type="button" className="chip filter-selected" onClick={clearDrill} aria-label={'Hapus filter grafik '+activeDrillLabel}>{activeDrillLabel} <X size={13} aria-hidden="true"/></button>}
              </div>
            </div>
            <div className="snapshot-table-actions">{adminDashboard&&<>
              <PendingButton className="button no-print" pending={exporting?'Menyiapkan Excel.':undefined} disabled={!ready||!rows.length} onClick={()=>void exportRows('view')}><FormatIcon format="Excel"/> Ekspor Excel</PendingButton>
              <Button type="button" ref={fullToggle} className="button no-print" aria-pressed={fullTable} onClick={toggleFullTable}>{fullTable?<Minimize2 size={16}/>:<Maximize2 size={16}/>} {fullTable?'Kembali ke dashboard':'Lihat full view'}</Button>
              <Button type="button" className="button no-print" disabled={!dashboardLayout.customized} onClick={dashboardLayout.reset}>Reset lebar kolom</Button>
            </>}{columnSettings.control}{active&&tableActions}</div>
          </div>
          {exportError&&<ErrorBox message={exportError}/>}
          {adminDashboard&&<div className="project-table-toolbar">
            <ul className="project-table-conclusion" aria-label="Arti warna Usia Proyek">{snapshotRiskCategories.map(({label,description})=><li key={label}><strong className={snapshotConclusionClass(label)}>{label}</strong><span>{description}</span></li>)}</ul>
          </div>}
          <DataTable stickyHeader columnLayout={adminDashboard?dashboardLayout:undefined} dashboardControls={adminDashboard} moveColumn={adminDashboard?orderedColumns.move:undefined} rows={rows} state={table} onStateChange={setTable} onRowClick={openDetail} rowClass={r=>snapshotConclusionClass(snapshotProjectAge(r))} rowKey={dashboardRowKey} searchKey={JSON.stringify([filters,query,drill])} empty="Tidak ada baris sesuai filter." columns={columnSettings.visible}/></UiCardContent>
        </UiCard>
        <details className="snapshot-report-context">
          <summary>Tentang laporan dan cakupan data</summary>
          {financeAccess&&<p role="status" aria-label="Cakupan laporan keuangan">{financialScope.length} dari {scope.length} proyek dalam cakupan memiliki baris laporan keuangan. Prognosa setelah cut-off: <strong>{dashboardRupiah(forecast,adminDashboard)}</strong>.</p>}
          {active&&<p role="status" aria-label="Rekonsiliasi cakupan proyek">Cakupan yang dapat diakses: {cohort.workbook} baris workbook ({cohort.linkedWorkbook} terhubung, {cohort.unlinkedWorkbook} belum terhubung) dan {cohort.currentOnly} proyek di luar workbook.</p>}
          <p>Realisasi mengikuti laporan aktif. {report.scope==='visible'?'Laporan hanya memuat proyek yang dapat Anda akses.':'Laporan memuat seluruh baris portofolio.'} Identitas dan keterangan proyek terhubung mengikuti data proyek saat ini.</p>
        </details>
        {detail&&<Dialog title="Detail proyek" className="drawer project-drawer project-drawer-view" restoreFocus close={()=>setDetailRow(undefined)}>
          <UiDialogContent className="project-detail portfolio-drawer motion-project-mode">
            <SnapshotProjectDetail key={report.snapshot.id+':'+detail.source_row} row={detail} period={report.snapshot} linked={detailLinked} identityRef={detailIdentity} dashboard whole={adminDashboard}/>
          </UiDialogContent>
          <UiDialogFooter className="project-drawer-footer"><nav className="project-drawer-navigation" aria-label="Navigasi detail workbook">
            <Button type="button" className="icon-button" aria-label="Proyek workbook sebelumnya" disabled={detailIndex<=0} onClick={()=>setDetailRow(detailRows[detailIndex-1]?.source_row)}><ChevronLeft size={16}/></Button>
            <span aria-live="polite">{detailIndex+1} dari {detailRows.length}</span>
            <Button type="button" className="icon-button" aria-label="Proyek workbook berikutnya" disabled={detailIndex>=detailRows.length-1} onClick={()=>setDetailRow(detailRows[detailIndex+1]?.source_row)}><ChevronRight size={16}/></Button>
          </nav><Button type="button" className="button" onClick={()=>setDetailRow(undefined)}>Tutup</Button>
            {detailLinked&&detail.project_id&&<Button type="button" className="button primary" onClick={()=>openDetail(detail)}>Buka proyek operasional</Button>}
          </UiDialogFooter>
        </Dialog>}
      </>:selection==='current'?<EmptyPortfolio canImport={canImport} admin={Boolean(adminDashboard)} workspaceAdmin={workspaceAdmin} globalTargetAccess={globalTargetAccess}/>:!error&&<p role="status">Memuat laporan aktif…</p>}
    </>}
    {importDialog}
  </section>;
}
// A missing workbook is not a zero-valued financial report. Keep the
// reference dashboard structure visible without inventing data or sharing
// the existence of an inaccessible administrator-only publication.
function EmptyPortfolio({canImport,admin,workspaceAdmin,globalTargetAccess}:{canImport:boolean;admin:boolean;workspaceAdmin:boolean;globalTargetAccess:boolean}){
  const metrics=admin?['Target korporat','Kontrak porsi','Realisasi pendapatan','Total proyek']:
    ['Realisasi pendapatan','Target korporat','Capaian target periode','Nilai kontrak','BA yang dikejar'];
  const panels=[...(!admin||workspaceAdmin?['Pembagian target']:[]),'Usia Proyek',...(admin?['Risk','Potensi revenue bulan ini hingga akhir tahun','Potensi revenue per bulan']:['BA per periode']),'Proyek per pilar dan subpilar','Status proyek','Status penagihan','Kelengkapan dokumen'];
  return <section id={admin?'admin-dashboard-summary':undefined} className="portfolio-empty-dashboard" aria-label="Portofolio tanpa snapshot">
    <UiCard as="div" layout="existing" className="panel padded portfolio-empty-notice"><UiCardContent layout="existing"><strong>Belum ada snapshot workbook.</strong><p>{canImport?'Impor Excel Master Project melalui menu Pengaturan → Master → Proyek untuk menampilkan laporan portofolio.':'Belum ada data workbook dalam cakupan akses Anda.'}</p></UiCardContent></UiCard>
    {admin&&workspaceAdmin&&globalTargetAccess&&<CorporateTargetSummary whole/>}
    <UiCard as="div" layout="existing" className="panel padded portfolio-empty-metrics"><UiCardContent layout="existing">{metrics.map(label=><div key={label}><span>{label}</span><strong aria-label="Belum tersedia">—</strong></div>)}</UiCardContent></UiCard>
    <div className="snapshot-dashboard-charts">{panels.map(title=><UiCard layout="existing" key={title} className="panel padded portfolio-empty-chart" aria-label={title}><UiCardHeader as="h3" layout="existing">{title}</UiCardHeader><UiCardContent layout="existing"><p>Belum tersedia</p><div className="portfolio-empty-track" aria-hidden="true"/></UiCardContent></UiCard>)}</div>
  </section>;
}

function snapshotFilterValue(field:Filter,row:SnapshotRow){
  if(field==='project')return dashboardRowKey(row);
  if(field==='conclusion')return snapshotProjectAge(row);
  if(field==='risk')return snapshotAgeRisk(row);
  if(field==='operational-status')return row.operational_status??'Belum tersedia';
  if(field==='status')return snapshotOperationalCategory('status',row.source_values[24]);
  const raw=row.source_values[snapshotFilters[field as keyof typeof snapshotFilters]];
  if(field==='billing'||field==='docs')return snapshotOperationalCategory(field,raw);
  if(field==='pillar')return snapshotPillarValue(raw)??String(raw??'').trim();
  return field==='owner'?snapshotOwnerDepartment(row):String(raw??'').trim();
}
function snapshotDisplay(field:Filter,value:string,compact=false){
  if(compact&&(field==='billing'||field==='docs'))return snapshotDashboardCategory(field,value);
  const code=value.trim().toUpperCase();
  if(field==='docs'&&code==='LKP')return 'Lengkap';
  if(field==='billing')return code==='Y'?'Ya':code==='N'?'Tidak':value;
  return value;
}

export function SnapshotImport({initialFile,periods,expectedYear,close,saved}:{initialFile?:File;periods:SnapshotHeader[];expectedYear?:number;close:()=>void;saved:(id:string,integrated:boolean)=>void}){
  const activePeriod=periods.find(period=>period.is_active);
  const calendar=snapshotCalendarPeriod();
  const referenceYear=calendar.year-1;
  const referencePeriod=periods.filter(period=>period.year===referenceYear).sort((a,b)=>b.month-a.month||b.revision-a.revision)[0];
  const automaticMonth=(year:number)=>year<calendar.year?12:year>calendar.year?1:calendar.month;
  const [data,setData]=useState<{year:number;rows:SnapshotSource[];file:File}>();
  const [month,setMonth]=useState(expectedYear===undefined?activePeriod?.month??0:automaticMonth(expectedYear));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [impact,setImpact]=useState<PublicationPreview>();
  const [checking,setChecking]=useState(false);
  const [previewAttempt,setPreviewAttempt]=useState(0);
  const [integrateProjects,setIntegrateProjects]=useState(false);
  const [approveNameMatches,setApproveNameMatches]=useState(false);
  const [reconciliationFilter,setReconciliationFilter]=useState<'all'|'link'|'review'|'create'|'conflict'>('all');
  const [newCustomer,setNewCustomer]=useState<{row:number;name:string;code:string;shortName:string}>();
  const [resolutions,setResolutions]=useState<ImportResolution[]>([]);
  const [pendingResolutions,setPendingResolutions]=useState<ImportResolution[]>([]);
  const dirty=JSON.stringify(pendingResolutions)!==JSON.stringify(resolutions);
  const reconciliation=impact?.reconciliation;
  function selectResolution(row:number,field:Exclude<keyof ImportResolution,'row'>,id:string){
    setConfirmed(false);setApproveNameMatches(false);
    setPendingResolutions(old=>{
      const next={...old.find(r=>r.row===row),row,[field]:id||undefined};
      return [...old.filter(r=>r.row!==row),...(Object.values(next).filter(v=>v!==undefined).length>1?[next]:[])].sort((a,b)=>a.row-b.row);
    });
  }
  const integrationBlocked=dirty||integrateProjects&&(!reconciliation||reconciliation.conflicts>0||(reconciliation.review>0&&!approveNameMatches));
  useEffect(()=>{
    setImpact(undefined);setConfirmed(false);setApproveNameMatches(false);setReconciliationFilter('all');
    if(!data||!month){setChecking(false);return;}
    let live=true;setChecking(true);setError('');
    void api<PublicationPreview>('/projects/portfolio-publication-preview','POST',{year:data.year,month,rows:data.rows,integrateProjects,resolutions})
      .then(result=>{if(live)setImpact(result)})
      .catch(e=>{if(live)setError(e.message)})
      .finally(()=>{if(live)setChecking(false)});
    return ()=>{live=false};
  },[data,month,previewAttempt,integrateProjects,resolutions]);
  async function createMissingCustomer(){
    if(!newCustomer||!newCustomer.name.trim()||!newCustomer.code.trim()||busy||checking)return;
    setBusy(true);setError('');setConfirmed(false);setApproveNameMatches(false);
    try{
      const result=await api<{entries:{id:string;kind:string;code:string;name:string;active:boolean}[]}>('/workspace/master','POST',{
        kind:'customer',name:newCustomer.name.trim(),code:newCustomer.code.trim(),shortName:newCustomer.shortName.trim(),userId:'',unitId:''
      });
      const entry=result.entries.find(e=>e.kind==='customer'&&e.active&&e.code.toLowerCase()===newCustomer.code.trim().toLowerCase());
      if(!entry)throw Error('Customer tersimpan, tetapi referensi belum ditemukan. Periksa ulang.');
      const next=[...pendingResolutions.filter(r=>r.row!==newCustomer.row),{...pendingResolutions.find(r=>r.row===newCustomer.row),row:newCustomer.row,customerId:entry.id}].sort((a,b)=>a.row-b.row);
      setPendingResolutions(next);setResolutions(next);setNewCustomer(undefined);setPreviewAttempt(n=>n+1);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function choose(file:File|undefined){
    setData(undefined);setImpact(undefined);setConfirmed(false);setResolutions([]);setPendingResolutions([]);setNewCustomer(undefined);setError('');if(!file)return;
    setBusy(true);try{const parsed=await parseWorkbook(file);if(expectedYear!==undefined&&parsed.year!==expectedYear)throw Error('Workbook tahun '+parsed.year+' tidak sesuai dengan baris Target Korporat '+expectedYear+'. Pilih workbook tahun '+expectedYear+'.');setMonth(expectedYear!==undefined?automaticMonth(parsed.year):activePeriod&&parsed.year===activePeriod.year?activePeriod.month:0);if(parsed.rows[0]?.values.length===35)setIntegrateProjects(true);else if(expectedYear!==undefined)setIntegrateProjects(false);setData({...parsed,file})}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  useEffect(()=>{void choose(initialFile)},[initialFile]);
  async function save(){
    if(!data||!month||!impact||!confirmed||busy||checking||integrationBlocked||expectedYear!==undefined&&data.year!==expectedYear)return;
    setBusy(true);setError('');
    try{
      const {file,...preview}=data;
      const metadata=new TextEncoder().encode(JSON.stringify({...preview,month,integrateProjects,resolutions,approveNameMatches,expectedSnapshotId:impact.expectedSnapshotId,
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
    try{await downloadTemplate(expectedYear??data?.year??activePeriod?.year??new Date().getFullYear())}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function downloadReference(){
    if(!referencePeriod||busy)return;
    setBusy(true);setError('');
    try{
      const history=await api<{entries:{id:string;year:number;month:number;revision:number;file_name:string|null}[]}>('/projects/master-project-history');
      const source=history.entries.find(entry=>entry.id===referencePeriod.id&&entry.year===referenceYear);
      if(!source?.file_name)throw Error('File Excel asli tahun '+referenceYear+' untuk revisi terbaru belum tersedia.');
      const response=await fetch('/api/v1/projects/master-project-history/'+encodeURIComponent(source.id)+'/file',{cache:'no-store'});
      if(!response.ok||response.headers.get('Content-Type')!==spreadsheetType)throw Error('File referensi tidak dapat diunduh.');
      downloadFile(await response.blob(),'Master Proyek '+source.year+' - '+months[source.month-1]+' r'+source.revision+'.xlsx');
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Dialog title={expectedYear===undefined?'Impor Excel':'Impor dan konfirmasi laporan '+expectedYear} close={()=>{if(!busy)close()}} restoreFocus className="project-modal project-import">
    <UiDialogContent className="fields snapshot-import-content">
      {expectedYear!==undefined&&<p><strong>Tahun laporan: {expectedYear}</strong>. File harus memiliki header kontrak porsi tahun ini. Dashboard tidak berubah sebelum Anda mengonfirmasi publikasi.</p>}
      <p>Gunakan lembar Data proyek format v122 atau v133, maksimal {portfolioWorkbookRowMax} baris dan 5 MB, dengan angka dalam juta Rupiah. Excel asli diperiksa pemindai dan diverifikasi terhadap pratinjau. Publikasi menyimpan versi workbook aktif dan histori. {expectedYear===undefined?'Pilih integrasi untuk menjadikan workbook ini daftar proyek aktif seluruh modul dan memperbarui antrean rapat draft. Publikasi tanpa integrasi hanya memperbarui laporan keuangan; daftar aktif modul tetap mengikuti integrasi terakhir.':'Mode integrasi ditentukan oleh format workbook, dan seluruh dampaknya diperlihatkan sebelum konfirmasi.'} Nilai kontrak keseluruhan, target, termin dan hak akses existing tidak ditimpa.</p>
      <div className="heading-actions corporate-year-reference"><Button type="button" className="button" disabled={busy} onClick={()=>void template()}>Unduh template Master Project</Button>{expectedYear!==undefined&&<Button type="button" className="button" disabled={busy||!referencePeriod} onClick={()=>void downloadReference()}>Unduh Master Proyek {referenceYear} (referensi)</Button>}</div>
      {expectedYear!==undefined&&<small className="muted">{referencePeriod?'Referensi asli '+months[referencePeriod.month-1]+' '+referenceYear+' revisi '+referencePeriod.revision+'. Gunakan template tahun tujuan dan isi data relevan; realisasi lama tidak disalin otomatis.':'Belum ada laporan untuk referensi tahun '+referenceYear+'.'}</small>}
      <div className="snapshot-import-setup"><FormField label="Workbook snapshot"><TextInput className="snapshot-import-file" type="file" accept=".xlsx" aria-label="Workbook snapshot" disabled={busy} onChange={e=>void choose(e.target.files?.[0])}/></FormField>
      {expectedYear===undefined?<FormField label="Bulan cutoff"><Select searchable aria-label="Bulan cutoff" disabled={busy} value={month} onChange={e=>{const next=Number(e.target.value);if(next===month)return;setMonth(next);setImpact(undefined);setConfirmed(false)}}><option value={0}>Pilih bulan cutoff</option>{months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</Select><small className="muted">Periode laporan yang diwakili workbook, bukan tanggal impor.</small></FormField>:<div className="corporate-year-import-info"><small>Periode laporan otomatis (WIB)</small><strong>{months[month-1]} {expectedYear}</strong><small className="muted">Bulan berjalan untuk tahun ini; Desember untuk tahun lalu, Januari untuk tahun mendatang.</small></div>}</div>
      {expectedYear===undefined?<label className="design-checkbox snapshot-import-check"><input data-slot="checkbox" type="checkbox" checked={integrateProjects} disabled={busy||data?.rows[0]?.values.length===35} onChange={e=>{setImpact(undefined);setConfirmed(false);setApproveNameMatches(false);setIntegrateProjects(e.target.checked)}}/><span>Integrasikan proyek operasional dan daftar aktif seluruh modul</span></label>:<div className="corporate-year-import-info" aria-label="Mode integrasi proyek"><strong>{data?(integrateProjects?'Integrasi proyek: otomatis untuk format monitoring':'Publikasi laporan saja (format lama)'):'Mode integrasi mengikuti format workbook'}</strong><small className="muted">Template monitoring wajib mencocokkan dan memperbarui data proyek berdasarkan nomor proyek. Stat Opr proyek existing tetap dikelola melalui Operasional. Periksa dampak serta konflik sebelum konfirmasi terbit. Format lama hanya memperbarui laporan; data operasional tetap.</small></div>}
      {data&&<><p>{data.rows.length} baris valid · tahun {data.year}.</p>
        {!month&&<p role="status">Pilih bulan cutoff untuk tahun {data.year} sebelum memeriksa publikasi.</p>}
        {checking?<p role="status">Memeriksa versi aktif dan perbandingan…</p>:impact?<section className="project-facts" aria-label="Dampak publikasi">
          <h3>Pratinjau publikasi · {months[month-1]} {data.year} · revisi {impact.nextRevision}</h3>
          <p>{impact.active?'Versi aktif sebelumnya: '+months[impact.active.month-1]+' '+impact.active.year+' · revisi '+impact.active.revision:'Belum ada versi workbook aktif.'}</p>
          <p><strong>{impact.added} baru · {impact.updated} berubah · {impact.removed} keluar dari workbook aktif · {impact.unchanged} tetap.</strong></p>
          <p>Seluruh revisi lama dan proyek operasional dipertahankan. Proyek di luar workbook tidak diarsipkan otomatis.</p>
          {reconciliation&&<section aria-label="Rekonsiliasi proyek operasional">
            <h4>Rekonsiliasi proyek operasional</h4>
            <p>{data.rows[0]?.values.length===35?'Impor memperbarui proyek yang cocok dan menambah nomor baru. Stat Opr proyek existing dipertahankan. Proyek lama di luar file tetap tersedia pada modul; histori, dokumen dan WBS tidak dihapus.':'Daftar ini menggantikan pilihan proyek aktif di Rapat Korporat, Penunjukan PM, WBS, BAST, MOM, Risk, Lesson Learned, dan Asisten. Review proyek yang keluar disimpan pada rapat draft dan dipulihkan jika UUID yang sama kembali. Rapat final dan dokumen tersimpan tetap tersedia.'}</p>
            <p><strong>{reconciliation.linked} terhubung · {reconciliation.review} perlu persetujuan UUID · {reconciliation.created} proyek baru · {reconciliation.conflicts} konflik</strong></p>
            <div className="heading-actions" role="group" aria-label="Filter hasil rekonsiliasi">
              {([{id:'all',label:'Semua',count:reconciliation.rows.length},{id:'link',label:'Perbarui / Hubungkan',count:reconciliation.linked},{id:'review',label:'Perlu konfirmasi',count:reconciliation.review},{id:'create',label:'Data baru',count:reconciliation.created},{id:'conflict',label:'Konflik',count:reconciliation.conflicts}] as const).map(item=><Button key={item.id} className={'button'+(reconciliationFilter===item.id?' primary':'')} aria-pressed={reconciliationFilter===item.id} onClick={()=>setReconciliationFilter(item.id)}>{item.label} ({item.count})</Button>)}
            </div>
            <DataTable rows={reconciliation.rows.filter(row=>reconciliationFilter==='all'||row.action===reconciliationFilter)} rowKey={row=>String(row.row)} columns={[
              {id:'code',label:'Kode workbook',sort:row=>row.code,render:row=>row.code},
              {id:'name',label:'Proyek',sort:row=>row.name,render:row=>row.name},
              {id:'actionType',label:'Tindakan',sort:row=>row.action,render:row=>({link:data.rows[0]?.values.length===35?'Perbarui':'Hubungkan',review:data.rows[0]?.values.length===35?'Konfirmasi perubahan nama':'Konfirmasi relasi',create:'Buat proyek',conflict:'Konflik'}[row.action])},
              {id:'existing',label:'UUID / kode existing',sort:row=>row.projectCode??'',render:row=>row.projectId?row.projectCode+' · '+row.projectId:'-'},
              {id:'note',label:'Catatan',sort:row=>row.messages.join(' '),render:row=>row.messages.join(' ')},
              {id:'suggestion',label:'Saran Penyelesaian',sort:row=>row.suggestions?.join(' ')??'',render:row=>row.action==='conflict'?(row.suggestions?.join(' ')||'Periksa data Excel dan master yang terkait sebelum mengimpor.'):'-'}
            ]}/>
            {impact.references&&(reconciliation.conflicts>0||pendingResolutions.length>0)&&<section className="snapshot-import-resolution" aria-label="Penyelesaian konflik">
  <h4>Penyelesaian konflik</h4>
  <p>Pilih referensi master yang benar per proyek. Pilihan tidak menyimpan data. Tekan Periksa Ulang untuk memvalidasi hasil koreksi. Jika customer belum terdaftar, gunakan Tambah Customer Master dan konfirmasi penyimpanan master secara terpisah.</p>
  {reconciliation.rows.filter(row=>row.action==='conflict'||pendingResolutions.some(r=>r.row===row.row)).map(row=>{
    const original=data.rows.find(r=>r.row===row.row)?.values;
    const choice=pendingResolutions.find(r=>r.row===row.row);
    const departments=impact.references!.departments;
    return <div className="snapshot-import-resolution-row" key={row.row}>
      <strong>{row.code} · {row.name}</strong><small>{row.messages.join(' ')}</small>
      <div className="snapshot-import-resolution-grid">
        {([{field:'customerId',label:'Customer',kind:'customer',index:4},{field:'salesId',label:'Sales',kind:'sales',index:27},{field:'pmId',label:'Project Manager',kind:'pm',index:28},{field:'departmentId',label:'Department',kind:'department',index:29}] as const).map(f=><FormField key={f.field} label={f.label}>
          <Select searchable aria-label={f.label+' '+row.code} disabled={busy||checking} value={choice?.[f.field]??''} onChange={e=>selectResolution(row.row,f.field,e.target.value)}>
            <option value="">Sumber: {String(original?.[f.index]??'-')}</option>
            {f.kind==='department'?departments.map(d=><option key={d.id} value={d.id}>{d.code} · {d.name}</option>):impact.references!.entries.filter(e=>e.kind===f.kind).map(e=><option key={e.id} value={e.id}>{e.label}{f.kind==='pm'?' · '+(departments.find(d=>d.id===e.unit_id)?.code??'Tanpa Department'):''}</option>)}
          </Select>
        </FormField>)}
      </div>
      {row.action==='conflict'&&row.suggestions?.some(s=>s.includes('Validasi nama badan usaha'))&&<div className="snapshot-import-new-customer">
        {newCustomer?.row===row.row?<><p>Customer master akan langsung ditambahkan setelah Anda menekan Simpan Customer Master. Data proyek belum diimpor.</p>
          <div className="snapshot-import-resolution-grid">
            <FormField label="Nama Customer"><TextInput value={newCustomer.name} disabled={busy} onChange={e=>setNewCustomer({...newCustomer,name:e.target.value})}/></FormField>
            <FormField label="Kode Customer"><TextInput value={newCustomer.code} disabled={busy} onChange={e=>setNewCustomer({...newCustomer,code:e.target.value})}/></FormField>
            <FormField label="Nama Singkat (opsional)"><TextInput value={newCustomer.shortName} disabled={busy} onChange={e=>setNewCustomer({...newCustomer,shortName:e.target.value})}/></FormField>
          </div>
          <div className="heading-actions"><Button type="button" className="button" disabled={busy} onClick={()=>setNewCustomer(undefined)}>Batal</Button><Button type="button" className="button primary" disabled={busy||checking||!newCustomer.name.trim()||!newCustomer.code.trim()} onClick={()=>void createMissingCustomer()}>Simpan Customer Master</Button></div>
        </>:<Button type="button" className="button" disabled={busy||checking} onClick={()=>setNewCustomer({row:row.row,name:String(original?.[4]??''),code:'',shortName:''})}>Tambah Customer Master</Button>}
      </div>}
    </div>
  })}
  <Button type="button" className="button primary" disabled={busy||checking} onClick={()=>{setConfirmed(false);setApproveNameMatches(false);setResolutions(pendingResolutions);setPreviewAttempt(n=>n+1)}}>Periksa Ulang Konflik</Button>
  {dirty&&<small role="status">Koreksi belum diperiksa. Simpan dinonaktifkan sampai preview diperbarui.</small>}
</section>}
{reconciliation.conflicts>0&&<ErrorBox message="Selesaikan konflik data sebelum menerbitkan dengan integrasi."/>}
            {reconciliation.review>0&&<label className="design-checkbox snapshot-import-check"><input data-slot="checkbox" type="checkbox" checked={approveNameMatches} disabled={busy||checking||dirty||reconciliation.conflicts>0} onChange={e=>{setConfirmed(false);setApproveNameMatches(e.target.checked)}}/><span>Saya menyetujui perubahan nama atau relasi UUID yang tercantum di atas.</span></label>}
          </section>}
        </section>:<Button type="button" className="button" disabled={busy||!month} onClick={()=>setPreviewAttempt(n=>n+1)}>Periksa ulang publikasi</Button>}<section className="snapshot-import-data-review" aria-label="Pratinjau Data Impor"><h3>Pratinjau Data Impor</h3><p className="muted">Periksa seluruh data yang akan disimpan, termasuk koreksi referensi. Geser tabel ke kanan untuk melihat kolom lainnya.</p><DataTable stickyHeader tableClassName="snapshot-import-source-table" rows={data.rows} rowKey={row=>String(row.row)} columns={[
 {id:'code',label:'No project',sort:row=>String(row.values[1]??''),render:row=>String(row.values[1]??'')},
 {id:'name',label:'Nama',sort:row=>String(row.values[2]??''),render:row=>String(row.values[2]??'')},
 {id:'contract',label:'Kontrak porsi',sort:row=>typeof row.values[10]==='number'?row.values[10]:'',render:row=>typeof row.values[10]==='number'?Math.round(row.values[10]*1_000_000).toLocaleString('id-ID'):'-'},
 {id:'actual',label:'Realisasi',sort:row=>typeof row.values[11]==='number'?row.values[11]:'',render:row=>typeof row.values[11]==='number'?Math.round(row.values[11]*1_000_000).toLocaleString('id-ID'):'-'},
 ...(data.rows[0]?.values.length===35?monitoringProjectHeaders(data.year).flatMap((label,index)=>{
    if([0,1,2,10,11].includes(index))return [];
    const money=index>=12&&index<=23;
    return [{id:'value-'+index,label,sort:(row:SnapshotSource)=>money?Number(row.values[index]??0):String(row.values[index]??''),render:(row:SnapshotSource)=>money&&typeof row.values[index]==='number'?Math.round(Number(row.values[index])*1_000_000).toLocaleString('id-ID'):String(reconciliation?.rows.find(r=>r.row===row.row)?.resolvedValues?.[index]??row.values[index]??'-')}];
  }):[])
]}/></section><label className="design-checkbox snapshot-import-check"><input data-slot="checkbox" type="checkbox" checked={confirmed} disabled={busy||checking||!impact||integrationBlocked} onChange={e=>setConfirmed(e.target.checked)}/><span>Saya telah memeriksa periode, seluruh baris sumber, dan dampak penggantian workbook aktif.</span></label></>}
      {error&&<ErrorBox message={error}/>}
    </UiDialogContent><UiDialogFooter className="snapshot-import-actions"><Button type="button" className="button" disabled={busy} onClick={close}>Batal</Button><PendingButton type="button" className="button primary" disabled={!data||!month||!impact||!confirmed||busy||checking||integrationBlocked} pending={busy?'Memproses…':undefined} onClick={()=>void save()}>{expectedYear===undefined?'Simpan snapshot':'Konfirmasi dan terbitkan'}</PendingButton></UiDialogFooter>
  </Dialog>;
}


