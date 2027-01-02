import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import {Button as UiButton} from './ui';
import {dashboardRupiah,rupiahJuta} from '../../../packages/shared/money-display';
import { FilterChips } from './choice-bar';
import { ColumnSortControls, useColumnSettings, useOrderedColumnSettings } from './column-settings';
import {useDashboardColumnLayout} from './dashboard-column-layout';
import { FilterDock } from './filter-dock';
import { SearchableFilter, SearchableMultiSelect } from './search-select';
import {matchesProjectMetadata,projectMetadataLabels,projectMetadataOptions,type ProjectMetadataField,type ProjectMetadataFilters} from '../../../packages/shared/project-metadata-filters';
import { CheckOptions, matchingChecks } from './searchable-checks';
import { FloatingPopover } from './floating-popover';
import { CountUp } from './count-up';
import { ActionMenu } from './action-menu';
import { FormatIcon } from './download-menu';
import { SettingsSearch } from './settings-search';
import { dashboardProjectLabels, defaultDashboardColumns, snapshotTableColumns, WeeklyReportLink } from './snapshot-table';
import { snapshotDateLabel, sortSnapshotRows } from '../../../packages/shared/snapshot-table';
import { TextInput, Textarea, FormField, Select } from './form-controls';
import { Archive, ChevronLeft, ChevronRight, Eye, FolderOpen, History, Pencil, Search, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type MutableRefObject } from 'react';
import { contractAmount, formatContractValue, parseContractDates, pillars, type Pillar, type ProjectRow, type WeeklyNotes } from '../../../packages/shared/domain';
import { projectDraft, validateProjectDraft, type ProjectCatalog, type ProjectDraft, type ProjectErrors } from '../../../packages/shared/project-entry';
import { projectCustomer, selectProjectRows } from '../../../packages/shared/project-list';
import { downloadFile } from './download';
import { ProjectFields } from './project-fields';
import { DiscardProjectChanges, projectDraftChanged, useProjectEditGuard } from './project-edit-guard';
import { spreadsheetType } from './workspace-workbooks';
import { ProjectImport } from './project-import';
import { ProjectArchive } from './project-archive';
import { Button, ConfirmDialog, api, ApiError, DataTable, dateLabel, Dialog, ErrorBox, Heading, initialTableState, Meter, PendingButton, PendingStatus, Pill, type Column, type TableState } from './ui';

const palette = ['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
export type ProjectListState=TableState&{status:string;pillars:Pillar[];query:string;projectIds:string[]};
export const initialProjectListState:ProjectListState={...initialTableState,status:'',pillars:[],query:'',projectIds:[]};

function ActionIcon({name}:{name:'download'|'upload'|'add'}){
  return <span className={'project-action-icon '+name} aria-hidden="true"/>;
}


import { PortfolioSnapshot, type PortfolioDashboardScope } from './portfolio-snapshot';
import { MonthlyInvoice, SnapshotProjectDetail, type SnapshotDetailContext } from './snapshot-project-detail';
import { ProjectPortfolioFields, ReportStatusField, reportStatusValue, readProjectPortfolioFields, type ProjectPortfolioDetail } from './project-portfolio-fields';
import { snapshotViewRows } from '../../../packages/shared/snapshot-view';
import { CorporateTargetSummary } from './corporate-target-settings';
import { OperationalDashboardSummary } from './operational-dashboard';
import { snapshotConclusionClass, type SnapshotHeader, type SnapshotRow } from '../../../packages/shared/portfolio-snapshot';

export function Projects({dashboard=false,workspaceAdmin=false,userId,projects,workflowProjects,catalog,catalogError,canImport,canManage,financeAccess,dashboardFinanceAccess=false,dashboardTargetAccess=false,globalTargetAccess=false,weeklyReports, reload, notify, openProject, renderDrawer, list, updateList, scroll}: {
  dashboard?:boolean;
  workspaceAdmin?:boolean;
  userId:string; projects:ProjectRow[]; workflowProjects:ProjectRow[]; catalog?:ProjectCatalog;catalogError:string;canImport:boolean; canManage:boolean;financeAccess?:boolean; dashboardFinanceAccess?:boolean; dashboardTargetAccess?:boolean; globalTargetAccess?:boolean; weeklyReports?:boolean; reload:()=>Promise<void>; notify:(text:string)=>void; openProject:(project:ProjectRow)=>void; renderDrawer:(ordered:ProjectRow[],context?:SnapshotDetailContext|null)=>ReactNode;
  list:ProjectListState;updateList:(state:ProjectListState)=>void;scroll:MutableRefObject<number>;
}) {
  const {status,pillars:selected,query:q,sort,projectIds}=list;
  const pickerEnabled=import.meta.env.MODE==='self-hosted';
  const currentProjects=dashboard&&pickerEnabled?workflowProjects:projects;
  const searchAnchor=useRef<HTMLDivElement>(null);
  const searchId=useId();
  const [searchOpen,setSearchOpen]=useState(false);
  const [metadataFilters,setMetadataFilters]=useState<ProjectMetadataFilters>({});
  const [metadataOpen,setMetadataOpen]=useState(false);
  const selectedIds=new Set(projectIds);
  const projectOptions=currentProjects.map(project=>({value:project.id,label:project.detail.name,detail:project.id}));
  const pickedProjects=projectOptions.filter(option=>selectedIds.has(option.value));
  const query=selectedIds.size?'':q.trim();
  const [portfolioImport,setPortfolioImport]=useState<File|null>(null);
  const hasPortfolio=import.meta.env.MODE==='self-hosted'&&Boolean(dashboard||financeAccess);
  const showPortfolio=dashboard&&hasPortfolio;
  const dashboardFinancialRead=Boolean(financeAccess||dashboard&&dashboardFinanceAccess);
  const adminDashboard=showPortfolio&&sessionStorage.getItem('shockwave:dashboard-layout')!=='standard';
  const scopedDashboard=dashboard&&pickerEnabled&&!financeAccess;
  const formatAmount=(value:number|null)=>dashboard?dashboardRupiah(value,adminDashboard):rupiahJuta(value);
  const [portfolioDownloadTarget,setPortfolioDownloadTarget]=useState<HTMLDivElement|null>(null);
  const [portfolioScope,setPortfolioScope]=useState<PortfolioDashboardScope>({ready:false,projectIds:null,detailContext:null,importPeriod:null});
  const [drawerSource,setDrawerSource]=useState<'operational'|'snapshot'>('operational');
  const [creation,setCreation]=useState({version:0,previousIds:[] as string[]});
  const focusedCreation=useRef(0);
  const showOperational=!showPortfolio||!portfolioScope.ready;
  async function reloadOperationalProjects(){
    const previousIds=projects.map(project=>project.id);
    await reload();
    updateList({...list,status:'',pillars:[],query:'',projectIds:[],page:1});
    setSearchOpen(false);
    setCreation(value=>({version:value.version+1,previousIds}));
  }
  // Dashboard opens the same permission-scoped destination as its eye action.
  // Master Proyek and rows without an accessible operational project keep their read-only fallback.
  function goToOperationalDetail(id:string){
    if(!dashboard||!weeklyReports||!workflowProjects.some(project=>project.id===id))return false;
    window.location.hash='operations/'+encodeURIComponent(id)+'/detail';
    return true;
  }
  function openOperationalDetail(project:ProjectRow){if(goToOperationalDetail(project.id))return;setDrawerSource('operational');openProject(project)}
  function openSnapshotDetail(id:string){
    if(goToOperationalDetail(id))return;
    const project=projects.find(row=>row.id===id);
    if(project){setDrawerSource('snapshot');openProject(project)}
    else notify('Detail proyek tidak tersedia atau akses ditolak.');
  }
  function renderProjectDetails(ordered:ProjectRow[]){
    const context=hasPortfolio?portfolioScope.detailContext:null;
    if(drawerSource!=='snapshot'||!portfolioScope.ready)return renderDrawer(ordered,context);
    const byId=new Map(projects.map(project=>[project.id,project]));
    const seen=new Set<string>();
    const snapshotOrder=(portfolioScope.projectIds??[]).flatMap(id=>{
      const project=byId.get(id);
      if(!project||seen.has(project.id))return [];
      seen.add(project.id);return [project];
    });
    return renderDrawer(snapshotOrder,context);
  }
  function filter(change:Partial<ProjectListState>){updateList({...list,...change,page:1})}
  function togglePillar(pillar:Pillar){
    filter({pillars:selected.includes(pillar)?selected.filter(value=>value!==pillar):[...selected,pillar]});
  }
  useLayoutEffect(()=>{
    window.scrollTo(0,scroll.current);
    function remember(){scroll.current=window.scrollY}
    window.addEventListener('scroll',remember,{passive:true});
    return ()=>window.removeEventListener('scroll',remember);
  },[scroll]);
  const [overlay,setOverlay]=useState<'add'|'import'|'archive'>();
  const archiveAllowed=import.meta.env.MODE==='self-hosted'&&canImport;
  const [remove,setRemove]=useState<ProjectRow>();
  const [removePending,setRemovePending]=useState(false);
  const [removeError,setRemoveError]=useState('');
  const removalInFlight=useRef(false);
  const [exporting,setExporting]=useState(false);
  const exportPending=useRef(false);
  const [rollover,setRollover]=useState<{count:number;replaced:number;token:string}>();
  const [rolloverBusy,setRolloverBusy]=useState(false);
  const [rolloverError,setRolloverError]=useState('');
  const rolloverWork=useRef(false);
  const [rolloverStale,setRolloverStale]=useState(false);
  const rolloverAllowed=dashboard&&import.meta.env.MODE==='self-hosted'&&canManage&&financeAccess;
  const hasWeeklyNotes=projects.some(p=>Boolean(p.weeklyNotes?.currentWeek.trim()));
  async function moveWeeklyNotes(){
    if(rolloverWork.current||rolloverStale)return;
    rolloverWork.current=true;setRolloverBusy(true);setRolloverError('');
    try{
      if(rollover){
        const result=await api<{count:number}>('/projects/weekly-notes/rollover','POST',{token:rollover.token});
        setRollover(undefined);
        try{await reload();notify('Keterangan '+result.count+' proyek dipindahkan.')}
        catch{notify('Keterangan dipindahkan. Muat ulang untuk memperbarui daftar.')}
      }else{
        const impact=await api<{count:number;replaced:number;token:string}>('/projects/weekly-notes/rollover');
        if(impact.count)setRollover(impact);
        else{await reload();notify('Belum ada keterangan saat ini untuk dipindahkan.')}
      }
    }catch(e){
      setRolloverError((e as Error).message);
      if (rollover && (e instanceof ApiError) && (e.status === 409)) setRolloverStale(true);
    }finally{rolloverWork.current=false;setRolloverBusy(false)}
  }
  const active=currentProjects.filter(p=>p.status==='Aktif').length;
  const complete=currentProjects.filter(p=>p.status==='Selesai').length;
  const recorded=currentProjects.filter(p=>p.actualAvailable);
  const planned=currentProjects.filter(p=>p.planAvailable);
  const paired=recorded.filter(p=>p.planAvailable);
  const actual=recorded.reduce((sum,p)=>sum+p.actual,0);
  const plan=planned.reduce((sum,p)=>sum+p.plan,0);
  const pairedPlan=paired.reduce((sum,p)=>sum+p.plan,0);
  const realization=pairedPlan>0?Math.round(100*paired.reduce((sum,p)=>sum+p.actual,0)/pairedPlan):null;
  const composition=pillars.map(pillar=>recorded.filter(p=>p.pillar===pillar));
  const params=new URLSearchParams();
  if(status)params.set('status',status);
  for(const pillar of pillars)if(selected.includes(pillar))params.append('pillar',pillar);
  if(query)params.set('q',query);
  if(sort.id){params.set('sort',sort.id);params.set('direction',sort.direction===-1?'desc':'asc')}
  const filtered=selectProjectRows(currentProjects,params,true).filter(project=>(!selectedIds.size||selectedIds.has(project.id))&&matchesProjectMetadata(project,metadataFilters));
  useEffect(()=>{
    if(!creation.version||focusedCreation.current===creation.version)return;
    if(!showOperational){if(portfolioScope.importPeriod)focusedCreation.current=creation.version;return}
    const previousIds=new Set(creation.previousIds);
    const index=filtered.findIndex(project=>!previousIds.has(project.id));
    if(index<0)return;
    focusedCreation.current=creation.version;
    updateList({...list,page:Math.floor(index/list.size)+1});
  },[creation,showOperational,portfolioScope.importPeriod,filtered,list,updateList]);
  const filters=params.toString();
  const metadataActive=Object.values(metadataFilters).some(values=>Boolean(values?.length));
  const hasFilters=Boolean(status||selected.length||q.trim()||projectIds.length||metadataActive);
  function updateMetadataFilter(field:ProjectMetadataField,values:string[]){setMetadataFilters(previous=>({...previous,[field]:values}));updateList({...list,page:1})}
  const activeChoices=[
    ...(query?[{key:'q',label:'Pencarian: '+query,remove:()=>filter({query:''})}]:[]),
    ...pickedProjects.map(option=>({key:'project-'+option.value,label:'Proyek: '+option.label,remove:()=>filter({projectIds:projectIds.filter(id=>id!==option.value)})})),
    ...(status?[{key:'status',label:'Status: '+status,remove:()=>filter({status:''})}]:[]),
    ...selected.map(pillar=>({key:'pillar-'+pillar,label:'Pilar: '+pillar,remove:()=>togglePillar(pillar)})),
    ...(Object.keys(projectMetadataLabels) as ProjectMetadataField[]).flatMap(field=>(metadataFilters[field]??[]).map(value=>({key:'metadata-'+field+'-'+value,label:projectMetadataLabels[field]+': '+value,remove:()=>updateMetadataFilter(field,(metadataFilters[field]??[]).filter(item=>item!==value))}))),
  ];
  const defaultStatus=useRef<HTMLButtonElement>(null);
  function clear(){
    setSearchOpen(false);
    setMetadataFilters({});
    filter({status:initialProjectListState.status,pillars:initialProjectListState.pillars,query:'',projectIds:[]});
    defaultStatus.current?.focus({preventScroll:true});
  }
  async function exportProjects(kind:'data'|'template'='data'){
    if(exportPending.current)return;
    exportPending.current=true;
    setExporting(true);
    try{
      if(kind==='template'){
        await (await import('./project-workbook')).downloadMasterProjectTemplate(portfolioScope.importPeriod?.year??new Date().getFullYear(),catalog);
        return;
      }
      if(import.meta.env.MODE==='self-hosted'){
        const workbook=await import('./project-workbook');
        if(financeAccess&&!dashboard&&portfolioScope.detailContext)await workbook.downloadMasterProjectTemplate(portfolioScope.detailContext.period.year,catalog,filtered,portfolioScope.detailContext.rows);
        else if(financeAccess)await workbook.downloadProjectRows(filtered);
        else await workbook.downloadOperationalProjectRows(filtered);
        return;
      }
      const response=await fetch('/api/v1/projects/export.xlsx?'+filters);
      if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!==spreadsheetType)
        throw new Error('Ekspor Excel gagal. Coba lagi.');
      const file=await response.blob();
      if(!file.size)throw new Error('File Excel kosong. Coba lagi.');
      downloadFile(file,'Proyek-Shockwave.xlsx');
    }catch(error){notify((error as Error).message)}
    finally{exportPending.current=false;setExporting(false)}
  }
  const columns: Column<ProjectRow>[]=[
    {id:'number',label:'No', className:'col-number',render:(_,index)=><span className="muted row-number">{index+1}</span>},
    {id:'name',label:'Proyek',className:'col-project',sortable:true,render:p=><><button className="table-link" onClick={()=>openOperationalDetail(p)}>{p.detail.name}</button><small className="block muted">{p.id}</small></>},
    {id:'pillar',label:'Pilar',className:'col-pillar',sortable:true,render:p=><div className="pillar-cell"><i style={{background:palette[pillars.indexOf(p.pillar)]}}/><div>{p.pillar}<small>{p.sub}</small></div></div>},
    {id:'customer',label:'Pelanggan',className:'col-customer',sortable:true,render:p=><span title={projectCustomer(p)||undefined}>{projectCustomer(p)||'—'}</span>},
    {id:'pm',label:'PM',className:'col-pm',sortable:true,render:p=><span className="project-ellipsis" title={p.detail.pm||undefined}>{p.detail.pm||'—'}</span>},
    {id:'subpillar',label:'Subpilar',sortable:true,render:p=>p.sub||'—'},
    {id:'sales',label:'Sales',sortable:true,render:p=>p.detail.sales||'—'},
    ...(financeAccess?[{id:'billing',label:'Penagihan',sortable:true,render:(p:ProjectRow)=>p.detail.billing||'—'}]:[]),
    {id:'start',label:'Periode awal',sortable:true,render:p=>p.contractDates?dateLabel(p.contractDates[0],'short'):'—'},
    {id:'note',label:'Keterangan SPK / PKS',sortable:true,render:p=>p.detail.notes||'—'},
    ...(projects.some(p=>p.weeklyNotes)?[
      {id:'last-week',label:'Keterangan Minggu Lalu',sortable:true,render:(p:ProjectRow)=><span className="preserve-lines">{p.weeklyNotes?.lastWeek||'—'}</span>},
      {id:'current-week',label:'Keterangan Saat Ini',sortable:true,render:(p:ProjectRow)=><span className="preserve-lines">{p.weeklyNotes?.currentWeek||'—'}</span>},
    ]:[]),
    {id:'end',label:'Berakhir',className:'col-end',sortable:true,render:p=>dateLabel(p.end,'month')},
    ...(!dashboard?[{id:'revenue',label:import.meta.env.MODE==='self-hosted'?'Pendapatan operasional':'Pendapatan 2026',className:'col-revenue',sortable:true,render:(p:ProjectRow)=><div className="row-revenue"><div><strong>{p.actualAvailable?formatAmount(p.actual):'—'}</strong>{p.actualAvailable&&p.planAvailable&&p.plan>0&&<span>{p.percent}%</span>}</div>
      {p.actualAvailable&&p.planAvailable&&p.plan>0&&<Meter value={p.percent}/>}
      <small>{p.planAvailable?'Prognosa '+formatAmount(p.plan):'Prognosa belum tersedia'}</small></div>}]:[]),
    {id:'status',label:'Status',className:'col-status',sortable:true,render:p=><Pill dot tone={p.status==='Aktif'?'green':'neutral'}>{p.status}</Pill>},
    ...(archiveAllowed?[{id:'archive',label:'Tindakan',render:(p:ProjectRow)=><Button type="button" className="icon-button" aria-label={'Arsipkan '+p.detail.name} title="Arsipkan proyek" onClick={()=>{setRemoveError('');setRemove(p)}}><Archive size={16} aria-hidden="true"/></Button>}]:[]),
    {id:'open',label:dashboard?'Aksi':'',className:'col-open',render:p=>dashboard&&weeklyReports&&workflowProjects.some(project=>project.id===p.id)?<WeeklyReportLink id={p.id} name={p.detail.name}/>:
      <UiButton className="icon-button row-arrow" onClick={()=>openOperationalDetail(p)} aria-label={'Lihat '+p.detail.name} title="Lihat proyek">{dashboard?<Eye size={17}/>:<ChevronRight size={17}/>}</UiButton>},
  ];
  const columnSettings=useColumnSettings(columns,['name','open','archive'],userId,'projects');
  const fallbackColumns:Column<ProjectRow>[]=[
    ...columns.filter(column=>!['weekly-action','open'].includes(column.id)).map(column=>{
      switch(column.id){
        case 'name':return {...column,label:dashboardProjectLabels.name,render:(p:ProjectRow)=><button type="button" className="table-link" onClick={()=>openOperationalDetail(p)}>{p.detail.name}</button>};
        case 'customer':return {...column,label:dashboardProjectLabels.customer};
        case 'start':return {...column,render:(p:ProjectRow)=>snapshotDateLabel(p.contractDates?.[0],true,true)};
        case 'end':return {...column,label:'Periode akhir',render:(p:ProjectRow)=>snapshotDateLabel(p.contractDates?.[1]??p.end,true,true)};
        case 'note':case 'last-week':case 'current-week':return {...column,className:'col-portfolio-note'};
        default:return column;
      }
    }),
    {id:'code',label:'Nomor proyek',sortable:true,render:row=>row.code??row.id},
    {id:'owner',label:dashboardProjectLabels.owner,sortable:true,render:row=>row.ownerDepartment?.code??'—'},
    {id:'open',label:'Aksi',className:'col-table-actions',render:row=><div className="row-actions">
      {weeklyReports&&workflowProjects.some(project=>project.id===row.id)?<WeeklyReportLink id={row.id} name={row.detail.name}/>:
      <Button type="button" className="icon-button" onClick={()=>openOperationalDetail(row)} aria-label={'Lihat '+row.detail.name} title="Lihat proyek"><Eye size={17}/></Button>}
    </div>},
  ];
  const fallbackDefaults=defaultDashboardColumns.map(id=>id==='detail'?'open':id==='note'?'current-week':id);
  const dashboardLayout=useDashboardColumnLayout(userId);
  const adminColumns=useOrderedColumnSettings(fallbackColumns.map(column=>({...column,label:dashboardLayout.label(column.id,column.label)})),['number','name','open'],fallbackDefaults,userId,'projects');
  const conclusionByProject=new Map(portfolioScope.detailContext?.rows.map(row=>[row.project_id,snapshotConclusionClass(row.source_values[30])]));
  // Preserve operational master rows, joining only workbook data already gated by finance access and project authorization.
  const masterWorkbookRows=new Map<string,SnapshotRow>();
  if(financeAccess)for(const row of portfolioScope.detailContext?.rows??[]){if(row.project_id&&!masterWorkbookRows.has(row.project_id))masterWorkbookRows.set(row.project_id,row)}
  const masterWorkbookColumns=financeAccess?snapshotTableColumns({openDetail:()=>{},linkedAvailable:()=>false,year:portfolioScope.detailContext?.period.year,admin:true}).filter(column=>['division','contract','actual','docs','conclusion','project-risk','contract-note'].includes(column.id)||column.id.startsWith('invoice-')):[];
  const masterColumns:Column<ProjectRow>[]=[
    columns.find(column=>column.id==='number')!,
    {id:'name',label:dashboardProjectLabels.name,className:'col-project',sortable:true,render:p=><button className="table-link" onClick={()=>openOperationalDetail(p)}>{p.detail.name}</button>},
    {id:'code',label:'Nomor proyek',sortable:true,render:p=>p.code??p.id},
    {id:'owner-department',label:dashboardProjectLabels.owner,sortable:true,render:p=>p.ownerDepartment?.code??'—'},
    ...['customer','pillar','subpillar','start','end','status','sales','pm',...(financeAccess?['billing','revenue']:[]),'last-week','current-week','note'].flatMap(id=>fallbackColumns.filter(column=>column.id===id)).map(column=>column.id==='pm'?{...column,label:'Project Manager'}:column.id==='billing'?{...column,label:dashboardProjectLabels.billing}:column),
    ...masterWorkbookColumns.map(({id,label,className,render}):Column<ProjectRow>=>({id,label,className,sortable:true,render:(project,index)=>{const row=masterWorkbookRows.get(project.id);return row?render(row,index):'-'}})),
    {id:'open',label:'Tindakan',className:'col-table-actions',render:p=><div className="row-actions">
      <Button type="button" className="icon-button" aria-label={'Buka detail '+p.detail.name} title={canManage?'Ubah proyek':'Lihat detail proyek'} onClick={event=>{event.stopPropagation();openOperationalDetail(p)}}>
        {canManage?<Pencil size={17} aria-hidden="true"/>:<Eye size={17} aria-hidden="true"/>}
      </Button>
      {archiveAllowed&&<Button type="button" className="icon-button" aria-label={'Arsipkan '+p.detail.name} title="Arsipkan proyek" onClick={event=>{event.stopPropagation();setRemoveError('');setRemove(p)}}><Archive size={16} aria-hidden="true"/></Button>}
    </div>},
  ];
  const masterColumnSettings=useOrderedColumnSettings(masterColumns,['number','name','open'],masterColumns.map(column=>column.id),userId,'master-projects');
  const masterRows=masterWorkbookColumns.some(column=>column.id===sort.id)?(()=>{
    const workbookOrder=sortSnapshotRows([...masterWorkbookRows.values()],sort,true);
    const ranks=new Map(workbookOrder.map((row,index)=>[row.project_id,index]));
    return [...filtered].sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity));
  })():filtered;
  // One set of controls for both portfolio views; move it above the scoped
  // summary so staff and administrators have the same dashboard hierarchy.
  const dashboardFilters=<><div className="table-toolbar">
        <div className="project-filter-groups">
          <div className="project-filter-group"><span>Status</span><FilterChips label="Status" choices={[
            {id:'',label:'Semua',count:currentProjects.length},{id:'Aktif',label:'Aktif',count:active},{id:'Selesai',label:'Selesai',count:complete}
          ]} value={status} defaultButton={defaultStatus} onChange={value=>filter({status:value})}/></div>
          <div role="group" aria-label="Pilar" className="project-filter-group"><span>Pilar</span><div className="chips">
          {pillars.map((value,index)=><button type="button" className={'chip pillar-chip '+(selected.includes(value)?'filter-selected':'')} key={value} onClick={()=>togglePillar(value)} aria-pressed={selected.includes(value)}><i style={{background:palette[index]}}/>{value}</button>)}
          </div></div>
          <button type="button" className="subtle-button" disabled={!hasFilters} aria-hidden={!hasFilters||undefined} onClick={clear}>Reset filter</button>
        </div>
        <div className="search-box" ref={searchAnchor} tabIndex={-1}>
          <Search size={16} aria-hidden="true"/>
          <TextInput type="search" placeholder="Cari proyek…" value={q} aria-label="Cari dalam daftar proyek"
            aria-controls={pickerEnabled&&searchOpen?searchId:undefined}
            onFocus={()=>{if(pickerEnabled)setSearchOpen(true)}}
            onClick={()=>{if(pickerEnabled)setSearchOpen(true)}}
            onKeyDown={event=>{
              if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSearchOpen(false)}
              if(event.key==='ArrowDown'&&pickerEnabled){
                event.preventDefault();
                if(searchOpen)document.getElementById(searchId)?.querySelector<HTMLInputElement>('input')?.focus();
                else setSearchOpen(true);
              }
            }}
            onChange={event=>{filter({query:event.target.value});if(pickerEnabled)setSearchOpen(true)}}/>
          {q&&<UiButton type="button" className="icon-button" onClick={()=>filter({query:''})} aria-label="Hapus pencarian" title="Hapus pencarian"><X size={13}/></UiButton>}
          {pickerEnabled&&searchOpen&&<FloatingPopover anchor={searchAnchor} onDismiss={()=>setSearchOpen(false)} className="portfolio-multi-options" id={searchId} label="Pilihan proyek operasional">
            <CheckOptions options={matchingChecks(projectOptions,q)} selected={projectIds} change={value=>filter({projectIds:value})} narrowed={Boolean(q.trim())}/>
          </FloatingPopover>}
        </div>
      </div>
      {!financeAccess&&<div className="portfolio-metadata-filter"><Button type="button" className="button" aria-expanded={metadataOpen} onClick={()=>setMetadataOpen(value=>!value)}>Filter metadata {metadataActive?'(aktif)':''}</Button><div className="portfolio-filter-grid" hidden={!metadataOpen}>{(Object.keys(projectMetadataLabels) as ProjectMetadataField[]).map(field=><div className="field" key={field}><span>{projectMetadataLabels[field]}</span><SearchableMultiSelect label={'Filter '+projectMetadataLabels[field]} options={projectMetadataOptions(currentProjects,field).map(value=>({id:value,label:value}))} value={metadataFilters[field]??[]} onChange={values=>updateMetadataFilter(field,values)}/></div>)}</div></div>}
      {financeAccess&&pickedProjects.length>0&&<div className="chips padded" role="group" aria-label="Proyek operasional terpilih">
        {pickedProjects.map(option=><button key={option.value} type="button" className="chip filter-selected" aria-label={'Lepas Proyek: '+option.label} onClick={()=>filter({projectIds:projectIds.filter(id=>id!==option.value)})}>{option.label} <X size={12} aria-hidden="true"/></button>)}
      </div>}
      </>;
  const operationalExport=dashboard?<PendingButton className="button" pending={exporting?'Menyiapkan Excel…':undefined}
    onClick={()=>void exportProjects()}><FormatIcon format="Excel"/> Ekspor Excel</PendingButton>:<>
      <PendingStatus hidden message={exporting?'Menyiapkan Excel…':undefined}/>
      <ActionMenu label="Excel" triggerLabel={exporting?'Menyiapkan Excel…':undefined} busy={exporting} icon={<FormatIcon format="Excel"/>} items={[
        ...(canImport?[{id:'import',label:'Impor Excel',icon:<ActionIcon name="upload"/>,disabled:!catalog,run:()=>setOverlay('import')}]:[]),
        {id:'data',label:hasFilters?'Unduh data proyek terfilter (.xlsx)':'Unduh data proyek (.xlsx)',icon:<FormatIcon format="Excel"/>,run:()=>void exportProjects()},
        {id:'template',label:'Unduh template kosong (.xlsx)',icon:<FormatIcon format="Excel"/>,run:()=>void exportProjects('template')},
      ]}/>
  </>;
  const rolloverAction=rolloverAllowed?<PendingButton className="button" disabled={!hasWeeklyNotes||Boolean(rollover)||rolloverBusy}
    pending={rolloverBusy&&!rollover?'Memeriksa keterangan…':undefined} onClick={()=>void moveWeeklyNotes()}><History size={16} aria-hidden="true"/> Pindahkan semua ke minggu lalu</PendingButton>:null;
  return <>
    {!adminDashboard&&<Heading title={dashboard?'Dashboard':'Proyek'} description={dashboard?(scopedDashboard?'Pantau status dan perkembangan proyek sesuai hak akses.':'Pantau portofolio proyek, realisasi pendapatan, dan status kontrak.'):undefined} actions={<>
      {showPortfolio?<div className="heading-actions" ref={setPortfolioDownloadTarget}/>:operationalExport}
      {dashboard&&canImport&&<Button className="button" disabled={!catalog} onClick={()=>setOverlay('import')}><ActionIcon name="upload"/> Impor Excel</Button>}
      {dashboard&&archiveAllowed&&<Button type="button" className="button" onClick={()=>setOverlay('archive')}>Arsip proyek</Button>}
      {canManage&&<Button className="button primary" disabled={!catalog} onClick={()=>setOverlay('add')}><ActionIcon name="add"/> Tambah Proyek</Button>}
    </>}/>}
    {catalogError&&<ErrorBox message={'Referensi proyek gagal dimuat. '+catalogError}/>}
    {rolloverError&&!rollover&&<ErrorBox message={rolloverError}/>}
    {showPortfolio&&globalTargetAccess&&!adminDashboard&&!portfolioScope.ready&&<CorporateTargetSummary/>}
    {hasPortfolio&&<PortfolioSnapshot showDashboard={dashboard} workspaceAdmin={workspaceAdmin} financeAccess={dashboardFinancialRead} fullFinanceAccess={Boolean(financeAccess)} dashboardTargetAccess={dashboard&&dashboardTargetAccess||globalTargetAccess} globalTargetAccess={globalTargetAccess} adminDashboard={adminDashboard} weeklyReports={weeklyReports} projects={projects} workflowProjects={workflowProjects} creationVersion={creation.version} previousProjectIds={creation.previousIds} onDashboardScope={setPortfolioScope} reloadProjects={reload} importFile={portfolioImport} closeImport={()=>setPortfolioImport(null)} downloadTarget={portfolioDownloadTarget} userId={userId} canImport={canImport} canOpenOperational={id=>projects.some(row=>row.id===id)} openOperational={openSnapshotDetail} archiveProject={archiveAllowed?id=>{const project=projects.find(row=>row.id===id);if(project){setRemoveError('');setRemove(project)}}:undefined} tableActions={rolloverAction}/>}
    {showOperational&&<div className={scopedDashboard?'snapshot-portfolio-page scoped-operational-dashboard':'operational-project-content'}>
    {scopedDashboard&&<>
      <UiCard layout="existing" className="panel portfolio-controls" aria-label="Filter dashboard operasional"><UiCardContent layout="existing">{dashboardFilters}</UiCardContent></UiCard>
      <OperationalDashboardSummary rows={filtered} totalInScope={currentProjects.length} showHero={!adminDashboard}/>
    </>}
    {dashboard&&!scopedDashboard&&<UiCard layout="existing" className="panel project-overview" aria-label="Ringkasan proyek operasional">
      <UiCardContent layout="existing"><div className="revenue-main">
        <div className="revenue-label">{import.meta.env.MODE==='self-hosted'?'Realisasi operasional · Bukan snapshot workbook':'Realisasi pendapatan · Seluruh portofolio 2026'}</div>
        <div className="hero-number"><CountUp value={recorded.length?actual:null} format={formatAmount}/></div>
        <div className="secondary">Prognosa <strong><CountUp value={planned.length?plan:null} format={formatAmount}/></strong></div>
        {actual>0&&<div className="composition" aria-hidden="true">{composition.map((items,index)=>{
          const total=items.reduce((sum,p)=>sum+p.actual,0);
          return total>0&&<span key={pillars[index]} style={{width:(100*total/actual)+'%',background:palette[index]}}/>;
        })}</div>}
        <div className="composition-labels">{composition.map((items,index)=><div key={pillars[index]}>
          <i style={{background:palette[index]}}/><span>{pillars[index]}</span><strong><CountUp value={items.length?items.reduce((sum,p)=>sum+p.actual,0):null} format={formatAmount}/></strong></div>)}</div>
      </div>
      <div className="overview-stats">
        <button className="overview-stat" onClick={()=>filter({status:status==='Aktif'?'':'Aktif'})} aria-pressed={status==='Aktif'}><span>Proyek aktif</span><strong><CountUp value={active}/></strong><small>Dari {currentProjects.length} proyek</small></button>
        <button className="overview-stat" onClick={()=>filter({status:status==='Selesai'?'':'Selesai'})} aria-pressed={status==='Selesai'}><span>Proyek selesai</span><strong><CountUp value={complete}/></strong><small>Dari {currentProjects.length} proyek</small></button>
        <div className="overview-stat static-stat"><span>Capaian prognosa</span><strong className="blue-text"><CountUp value={realization} format={value=>value+'%'}/></strong><small>Untuk proyek dengan realisasi dan prognosa</small></div>
      </div></UiCardContent>
    </UiCard>}
    <UiCard layout="existing" id={adminDashboard?'admin-dashboard-projects':undefined} className={scopedDashboard||adminDashboard?'panel padded portfolio-workbook-list':dashboard?'panel projects-panel':'panel padded portfolio-workbook-list master-projects-panel'} aria-label="Daftar proyek">
      <UiCardHeader as="div" layout="existing" className="table-heading spaced split"><div><h2 tabIndex={adminDashboard?-1:undefined}>{adminDashboard?'Data proyek':'Daftar proyek'}</h2>{dashboard&&<p role="status">{filtered.length} dari {currentProjects.length} proyek dalam hasil</p>}</div>
        <div className="heading-actions">
          {adminDashboard&&<div className="heading-actions no-print">{operationalExport}</div>}
          {scopedDashboard&&columnSettings.control}
          {!dashboard&&masterColumnSettings.control}
          {rolloverAction}
        </div>
      </UiCardHeader>
      <UiCardContent layout="existing">{!dashboard&&<div className="standard-table-toolbar"><SettingsSearch label="Cari proyek" placeholder="Cari nama, kode, pelanggan, atau PM." value={q} change={query=>filter({query})} count={filtered.length} total={currentProjects.length}/><div className="standard-table-filters">
        <SearchableFilter label="Filter status proyek" value={status} onChange={value=>filter({status:value})} emptyLabel="Semua status" options={['Aktif','Selesai'].map(label=>({id:label,label}))}/>
        <SearchableMultiSelect label="Filter pilar proyek" options={pillars.map(value=>({id:value,label:value}))} value={selected} onChange={values=>filter({pillars:values.filter((value):value is Pillar=>pillars.some(pillar=>pillar===value))})}/>
        {hasFilters&&<Button type="button" className="subtle-button" onClick={clear}>Reset filter</Button>}
      </div></div>}
      {dashboard&&!scopedDashboard&&<>{dashboardFilters}{adminDashboard?<div className="project-table-toolbar">
        <ColumnSortControls columns={adminColumns.visible} sort={list.sort} change={sort=>updateList({...list,sort,page:1})}/>{adminColumns.control}<Button type="button" className="button" disabled={!dashboardLayout.customized} onClick={dashboardLayout.reset}>Reset lebar kolom</Button>
      </div>:columnSettings.control}</>}
      <DataTable rows={dashboard?filtered:masterRows} columnLayout={dashboard&&adminDashboard?dashboardLayout:undefined} dashboardControls={adminDashboard||!dashboard} moveColumn={adminDashboard?adminColumns.move:dashboard?undefined:masterColumnSettings.move} columns={adminDashboard?adminColumns.visible:dashboard?columnSettings.visible:masterColumnSettings.visible} rowKey={row=>row.id} rowClass={dashboard?undefined:row=>conclusionByProject.get(row.id)??''} onRowClick={openOperationalDetail} state={list}
        stickyHeader onStateChange={table=>updateList({...list,...table})}
        empty={<><FolderOpen size={26}/><strong>{currentProjects.length?(query?'Proyek tidak ditemukan':'Tidak ada proyek yang sesuai'):'Belum ada proyek'}</strong>
          <span>{currentProjects.length?(query?'Coba kata kunci lain.':'Coba kombinasi status atau pilar lain.'):'Proyek yang ditambahkan akan tampil di sini.'}</span>
          {currentProjects.length?(query?<Button className="button" onClick={()=>filter({query:''})}>Hapus pencarian</Button>:hasFilters&&<Button className="button" onClick={clear}>Reset filter</Button>):
          <div className="heading-actions">{dashboard&&canImport&&catalog&&<Button className="button" onClick={()=>setOverlay('import')}>Impor Excel</Button>}
            {canManage&&catalog&&<Button className="button primary" onClick={()=>setOverlay('add')}>Tambah Proyek</Button>}</div>}</>}/></UiCardContent>
    </UiCard>
    </div>}
    {renderProjectDetails(dashboard?filtered:masterRows)}
    {rollover&&<ConfirmDialog title="Pindahkan semua ke minggu lalu?"
      object={rollover.count+' proyek akan diperbarui. Keterangan minggu lalu pada '+rollover.replaced+' proyek akan diganti.'}
      consequence="Aksi mencakup seluruh proyek yang dapat Anda edit, termasuk di luar hasil filter. Keterangan Saat Ini akan dipindahkan ke minggu lalu dan dikosongkan."
      confirmLabel={rolloverStale?'Periksa ulang':'Pindahkan semua'} error={rolloverError} pending={rolloverBusy?'Memindahkan keterangan…':undefined}
      onCancel={()=>{if(!rolloverWork.current){setRollover(undefined);setRolloverError('');setRolloverStale(false)}}}
      onConfirm={()=>{if(rolloverStale){setRollover(undefined);setRolloverError('');setRolloverStale(false)}else void moveWeeklyNotes()}}/>}
    {dashboard&&!financeAccess&&<FilterDock choices={activeChoices} label="Filter aktif proyek" resetLabel="Reset semua filter proyek" reset={clear}/>}
    {catalog&&overlay==='add'&&<ProjectForm showWeeklyNotes={hasPortfolio} catalog={catalog} close={()=>setOverlay(undefined)} saved={async()=>{
      try{await reloadOperationalProjects();notify('Proyek ditambahkan.')}
      catch{notify('Proyek tersimpan. Daftar belum diperbarui.')}
      finally{setOverlay(undefined)}
    }}/>}
    {dashboard&&archiveAllowed&&overlay==='archive'&&<ProjectArchive close={()=>setOverlay(undefined)} reload={reload} notify={notify}/>}
    {archiveAllowed&&remove&&<ConfirmDialog title="Hapus proyek dari daftar?" object={remove.detail.name}
      consequence="Proyek dipindahkan ke Arsip proyek. Dokumen dan histori tidak dihapus. Administrator dapat memulihkan proyek dari arsip."
      confirmLabel="Pindahkan ke arsip" danger error={removeError} pending={removePending?'Memindahkan proyek…':undefined}
      onCancel={()=>{if(!removalInFlight.current)setRemove(undefined)}} onConfirm={async()=>{
        if(removalInFlight.current)return;
        removalInFlight.current=true;setRemovePending(true);setRemoveError('');
        try{
          await api('/projects/'+encodeURIComponent(remove.id),'DELETE');
          setRemove(undefined);
          try{await reload();notify('Proyek dipindahkan ke arsip.')}catch{notify('Proyek diarsipkan. Muat ulang untuk melihat perubahan.')}
        }catch(e){setRemoveError((e as Error).message)}finally{removalInFlight.current=false;setRemovePending(false)}
      }}/>}
    {catalog&&overlay==='import'&&<ProjectImport openPortfolio={hasPortfolio&&canImport?file=>{setOverlay(undefined);setPortfolioImport(file)}:undefined} portfolioYear={portfolioScope.importPeriod?.year} catalog={catalog} projects={projects} close={()=>setOverlay(undefined)} reload={reloadOperationalProjects} notify={notify}/>}
  </>;
}

function validateForm(form:HTMLFormElement,draft:ProjectDraft,catalog:ProjectCatalog,previous?:ProjectRow){
  const result=validateProjectDraft(draft,catalog,previous);
  for(const field of ['start','end'] as const){
    if(form.querySelector<HTMLInputElement>('[data-date-name="'+field+'"]')?.validity.customError)result.errors[field]='Masukkan tanggal dengan format HH/BB/TTTT.';
  }
  const invalid=Object.keys(result.errors)[0];
  if(invalid)(form.querySelector<HTMLElement>('[data-date-name="'+invalid+'"]')??form.elements.namedItem(invalid) as HTMLElement|null)?.focus();
  return result.errors;
}

function ProjectForm({catalog,close,saved,showWeeklyNotes}: {showWeeklyNotes:boolean;catalog:ProjectCatalog;close:()=>void;saved:()=>Promise<void>}) {
  const [draft,setDraft]=useState(()=>projectDraft());
  const [errors,setErrors]=useState<ProjectErrors>({});
  const [error,setError]=useState('');
  const [phase,setPhase]=useState<'save'|'refresh'>();
  const busy=Boolean(phase);
  const status=phase==='save'?'Menyimpan proyek…':phase==='refresh'?'Memperbarui daftar…':undefined;
  const [baseline]=useState(()=>projectDraft());
  const [savedAlready,setSaved]=useState(false);
  const [invalidDates,setInvalidDates]=useState({start:false,end:false});
  const pending=useRef(false);
  const nameField=useRef<HTMLInputElement>(null);
  const dirty=!savedAlready&&(invalidDates.start||invalidDates.end||projectDraftChanged(baseline,draft));
  const guard=useProjectEditGuard(dirty,()=>pending.current,close);
  const exit=()=>guard.exit(close);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending.current||guard.confirming)return;
    const validation=validateForm(event.currentTarget,draft,catalog);
    setErrors(validation);
    if(Object.keys(validation).length)return;
    pending.current=true;setPhase('save');setError('');
    try{await api('/projects','POST',draft);setSaved(true);setPhase('refresh');await saved();}
    catch(error){setError((error as Error).message)}
    finally{pending.current=false;setPhase(undefined)}
  }
  return <Dialog restoreFocus title="Tambah Proyek" initialFocus={nameField} close={exit} className="project-modal">
    <form className="project-drawer-form" onSubmit={submit} noValidate>
      <UiDialogContent className="">
        <ProjectFields showWeeklyNotes={showWeeklyNotes} draft={draft} errors={errors} catalog={catalog} disabled={busy} nameField={nameField}
          onInvalidDate={(key,invalid)=>setInvalidDates(previous=>({...previous,[key]:invalid}))}
          update={(key,value)=>{setDraft(previous=>({...previous,[key]:value}));setErrors(previous=>({...previous,[key]:undefined}));setError('')}}/>
        {error&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className="project-drawer-footer">
        <Button type="button" className="button" disabled={busy} onClick={exit}>Batal</Button>
        <PendingStatus hidden message={status}/><PendingButton className="button primary" pending={status}>Simpan proyek</PendingButton>
      </UiDialogFooter>
    </form>
    <DiscardProjectChanges name={draft.name.trim()||'Proyek baru'} guard={guard}/>
  </Dialog>;
}

function ProjectFacts({title, facts}: {title:string;facts:Array<[string,ReactNode]>}) {
  return <section className="project-facts">
    <h3>{title}</h3>
    <dl className="detail-grid">{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
  </section>;
}

export function ProjectDrawer({project:rawProject, ordered, catalog, canManage, canEditWeeklyNotes=canManage, close, navigate, saved, snapshot, dashboard=false, whole=false, financeDetail=false,scopedFinanceEdit=false,directEdit=false}: {
  project:ProjectRow;
  ordered:ProjectRow[];
  catalog?:ProjectCatalog;
  canManage:boolean;
  canEditWeeklyNotes?:boolean;
  close:()=>void;
  navigate:(project:ProjectRow)=>void;
  saved:(project:ProjectRow)=>void;
  snapshot?:{row:SnapshotRow;period:SnapshotHeader}|null;
  dashboard?:boolean;
  whole?:boolean;
  financeDetail?:boolean;scopedFinanceEdit?:boolean;directEdit?:boolean;
}) {
  const formatAmount=(value:number|bigint|string|null)=>dashboard?dashboardRupiah(value,whole):rupiahJuta(value);
  const [draft,setDraft] = useState<ProjectDraft|null>(null);
  const [projectCode,setProjectCode]=useState('');
  const [subpillar,setSubpillar]=useState('');
  const [portfolioChanged,setPortfolioChanged]=useState(false);
  const [portfolioAttempt,setPortfolioAttempt]=useState(0);
  const [scopedEdit,setScopedEdit]=useState<{id:string;detail?:{value:string;billing:string;notes:string;weeklyNotes:WeeklyNotes};error?:string}>();
  const scopedRecord=scopedEdit?.id===rawProject.id?scopedEdit:undefined;
  const scopeFields=scopedFinanceEdit?scopedRecord?.detail:undefined;
  const project=scopeFields?{...rawProject,detail:{...rawProject.detail,value:scopeFields.value,billing:scopeFields.billing,notes:scopeFields.notes},weeklyNotes:scopeFields.weeklyNotes}:rawProject;
  useEffect(()=>{
    if(!scopedFinanceEdit)return;
    let live=true;
    api<{value:string;billing:string;notes:string;weeklyNotes:WeeklyNotes}>('/projects/'+rawProject.id+'/operations-edit-detail').then(detail=>{if(live)setScopedEdit({id:rawProject.id,detail})}).catch(error=>{if(live)setScopedEdit({id:rawProject.id,error:error.message})});
    return ()=>{live=false};
  },[scopedFinanceEdit,rawProject.id,portfolioAttempt]);
  const [portfolioResponse,setPortfolioResponse]=useState<{id:string;record:ProjectPortfolioDetail|null;error?:string}>();
  const [weeklyDraft,setWeeklyDraft]=useState<WeeklyNotes|null>(null);
  const weeklyBaseline=useRef<WeeklyNotes|null>(null);
  const baseline=useRef<ProjectDraft|null>(null);
  const [invalidDates,setInvalidDates]=useState({start:false,end:false});
  const [errors,setErrors] = useState<ProjectErrors>({});
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [savedId,setSavedId] = useState<string|null>(null);
  const pending = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const identity = useRef<HTMLHeadingElement>(null);
  const editing = draft !== null||weeklyDraft!==null;
  const weeklyDirty=Boolean(weeklyDraft&&weeklyBaseline.current&&
    (weeklyDraft.lastWeek!==weeklyBaseline.current.lastWeek||weeklyDraft.currentWeek!==weeklyBaseline.current.currentWeek));
  const basicsChanged=projectCode!==(project.code??'')||subpillar!==project.sub;
  const dirty=weeklyDirty||Boolean(draft&&baseline.current&&
    (basicsChanged||portfolioChanged||invalidDates.start||invalidDates.end||projectDraftChanged(baseline.current,draft)));
  const guard=useProjectEditGuard(dirty,()=>pending.current,close);
  const index = ordered.findIndex(row=>row.id===project.id);
  const detail = project.detail;
  const compact=dashboard&&whole;
  const contractDates=compact?(project.contractDates??parseContractDates(detail.period)):null;
  const contractPeriod=contractDates?contractDates.map(date=>snapshotDateLabel(date,true)).join(' s/d '):detail.period||'—';
  const portfolioResult=portfolioResponse?.id===project.id?portfolioResponse:undefined;
  const record=portfolioResult?.record;
  const [reportStatusDraft,setReportStatusDraft]=useState<{key:string;value:string}>();
  const reportStatusKey=record?project.id+':'+record.period.id+':'+record.version:'';
  const displayedReportStatus=reportStatusDraft?.key===reportStatusKey?reportStatusDraft.value:reportStatusValue(record?.row.source_values[24]);
  useEffect(()=>{if(!draft)setReportStatusDraft(undefined)},[draft]);
  const financial=record&&(record.row.source_row||record.version)
    ?{row:snapshotViewRows([record.row],[project],true,true)[0],period:record.period}
    :snapshot;
  useEffect(()=>{
    if(!financeDetail)return;
    let live=true;
    api<ProjectPortfolioDetail|null>('/projects/'+project.id+'/portfolio-detail').then(record=>{
      if(live)setPortfolioResponse({id:project.id,record});
    }).catch(error=>{
      if(live)setPortfolioResponse({id:project.id,record:null,error:(error as Error).message});
    });
    return ()=>{live=false};
  },[financeDetail,project.id,portfolioAttempt]);

  useEffect(()=>{
    if(draft) nameField.current?.focus({preventScroll:true});
    else identity.current?.focus({preventScroll:true});
  },[editing,project.id]);

  const autoStarted=useRef(false);
  useEffect(()=>{
    if(!directEdit||autoStarted.current||!canManage||!catalog||(financeDetail&&!portfolioResult)||(scopedFinanceEdit&&!scopeFields)||portfolioResult?.error)return;
    autoStarted.current=true;
    setProjectCode(project.code??'');setSubpillar(project.sub);baseline.current=projectDraft(project);setDraft(baseline.current);
  },[directEdit,canManage,catalog,financeDetail,portfolioResult,scopedFinanceEdit,scopeFields,project]);

  function toView() {
    if(directEdit){close();return;}
    baseline.current=null;
    weeklyBaseline.current=null;
    setWeeklyDraft(null);
    setDraft(null);
    setPortfolioChanged(false);
    setInvalidDates({start:false,end:false});
    setErrors({});
    setError('');
  }

  function update<K extends keyof ProjectDraft>(key:K,value:ProjectDraft[K]) {
    setDraft(previous=>previous && {...previous,[key]:value});
    setErrors(previous=>({...previous,[key]:undefined}));
    setError('');
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!draft||!catalog||!canManage||pending.current||guard.confirming) return;
    const validation=validateForm(event.currentTarget,draft,catalog,project);
    setErrors(validation);
    if(Object.keys(validation).length)return;
    if(!event.currentTarget.reportValidity())return;
    if(!dirty){toView();return;}
    const portfolio=portfolioChanged&&record?readProjectPortfolioFields(event.currentTarget,record):undefined;
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const updated=await api<ProjectRow>('/projects/'+project.id,'PATCH',{...draft,
        projectCode:projectCode!==project.code?projectCode.trim():undefined,subpillar:subpillar!==project.sub?subpillar:undefined,
        portfolio,weeklyBaseline:baseline.current&&{lastWeek:baseline.current.lastWeek,currentWeek:baseline.current.currentWeek}});
      saved(updated);
      if(portfolio||scopedFinanceEdit){setPortfolioResponse(undefined);setScopedEdit(undefined);setPortfolioAttempt(value=>value+1);}
      setSavedId(updated.id);
      toView();
    } catch(e){
      setError((e as Error).message);
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }

  async function submitWeekly(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!weeklyDraft||!weeklyBaseline.current||!project.weeklyNotes||!canEditWeeklyNotes||pending.current||guard.confirming)return;
    if(!weeklyDirty){toView();return}
    pending.current=true;setBusy(true);setError('');
    try{
      const updated=await api<WeeklyNotes>('/projects/'+project.id+'/weekly-notes','PATCH',{...weeklyDraft,weeklyBaseline:weeklyBaseline.current});
      saved({...project,weeklyNotes:updated});setSavedId(project.id);toView();
    }catch(e){setError((e as Error).message)}
    finally{pending.current=false;setBusy(false)}
  }

  const weeklyNotesSection=project.weeklyNotes&&<section className="project-facts" aria-label="Keterangan mingguan"><h3>Keterangan mingguan</h3>
    <dl className="detail-grid"><div><dt>Keterangan Minggu Lalu</dt><dd className="preserve-lines">{project.weeklyNotes.lastWeek||'—'}</dd></div>
    <div><dt>Keterangan Saat Ini</dt><dd className="preserve-lines">{project.weeklyNotes.currentWeek||'—'}</dd></div></dl>
    {canEditWeeklyNotes&&!scopedFinanceEdit&&<Button type="button" className="button" onClick={()=>{
      if(!project.weeklyNotes)return;
      setSavedId(null);weeklyBaseline.current={...project.weeklyNotes};setWeeklyDraft({...weeklyBaseline.current});
    }}>Ubah keterangan mingguan</Button>}
  </section>;

  return <Dialog restoreFocus title={weeklyDraft?'Ubah keterangan mingguan':editing||directEdit?'Ubah detail proyek':'Detail proyek'} className={directEdit||editing&&!weeklyDraft?'project-modal project-edit-modal':'drawer project-drawer '+(editing?'project-drawer-edit':'project-drawer-view')} close={()=>guard.exit(close)}>
    {weeklyDraft?<form className="project-drawer-form motion-project-mode" onSubmit={submitWeekly}>
      <UiDialogContent className="fields">
        <h3>{detail.name}</h3><p className="muted">Perubahan disimpan pada proyek operasional, tanpa mengubah file Excel atau arsip workbook.</p>
        <FormField label="Keterangan Minggu Lalu"><Textarea name="lastWeek" aria-label="Keterangan Minggu Lalu" autoFocus grow="paragraph" maxLength={16000} value={weeklyDraft.lastWeek} disabled={busy} onChange={e=>setWeeklyDraft({...weeklyDraft,lastWeek:e.target.value})}/></FormField>
        <FormField label="Keterangan Saat Ini"><Textarea name="currentWeek" aria-label="Keterangan Saat Ini" grow="paragraph" maxLength={16000} value={weeklyDraft.currentWeek} disabled={busy} onChange={e=>setWeeklyDraft({...weeklyDraft,currentWeek:e.target.value})}/></FormField>
        {error&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className="project-drawer-footer"><Button type="button" className="button" disabled={busy} onClick={()=>guard.exit(toView)}>Batal</Button>
        <PendingButton className="button primary" pending={busy?'Menyimpan keterangan…':undefined}>Simpan keterangan</PendingButton></UiDialogFooter>
    </form>:draft&&catalog ? <form className="project-drawer-form motion-project-mode" onSubmit={submit} noValidate>
      <UiDialogContent className="">
        {import.meta.env.MODE==='self-hosted'&&<fieldset className="field-grid project-edit-fields" disabled={busy}>
          <FormField label="Nomor proyek" required><TextInput name="projectCode" required pattern={'.*\\S.*'} maxLength={200} value={projectCode} onChange={event=>setProjectCode(event.target.value)}/></FormField>
          <FormField label="Subpilar"><TextInput name="subpillar" maxLength={100} value={subpillar} onChange={event=>setSubpillar(event.target.value)}/></FormField>
        </fieldset>}
        <ProjectFields operational={directEdit} reportStatusControl={directEdit&&financeDetail?<ReportStatusField record={record} value={displayedReportStatus} disabled={busy} onChange={value=>{setReportStatusDraft({key:reportStatusKey,value});setPortfolioChanged(true)}}/>:undefined} showWeeklyNotes={Boolean(project.weeklyNotes)} draft={draft} errors={errors} catalog={catalog} disabled={busy} previous={project} nameField={nameField} update={update}
          onInvalidDate={(key,invalid)=>setInvalidDates(previous=>({...previous,[key]:invalid}))}/>
        {record&&<ProjectPortfolioFields operational={directEdit} reportStatus={displayedReportStatus} record={record} projectStart={draft.start} projectStatus={draft.status} disabled={busy} onChange={()=>setPortfolioChanged(true)}/>}
        {error&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className="project-drawer-footer">
          <Button type="button" className="button" disabled={busy} onClick={()=>guard.exit(toView)}>Batal</Button>
          <PendingStatus hidden message={busy?'Menyimpan perubahan…':undefined}/>
          <PendingButton className="button primary" pending={busy?'Menyimpan perubahan…':undefined}>Simpan perubahan</PendingButton>
      </UiDialogFooter>
    </form> : directEdit?<><UiDialogContent className="fields">
      {portfolioResult?.error?<ErrorBox message={portfolioResult.error}/>:scopedRecord?.error?<ErrorBox message={scopedRecord.error}/>:!canManage?<ErrorBox message="Anda tidak memiliki izin ubah detail proyek."/>:<PendingStatus message="Memuat form detail proyek."/>}
      {(portfolioResult?.error||scopedRecord?.error)&&<Button type="button" className="button" onClick={()=>{setPortfolioResponse(undefined);setScopedEdit(undefined);setPortfolioAttempt(n=>n+1)}}>Muat ulang</Button>}
    </UiDialogContent><UiDialogFooter className=""><Button type="button" className="button" onClick={close}>Batal</Button></UiDialogFooter></>:<>
      <UiDialogContent className="project-detail motion-project-mode">
        <div className="muted" role="status">{savedId===project.id&&'Detail proyek diperbarui.'}</div>
        <div className="project-identity" key={project.id}><div className="detail-tags">
          <span className="project-id">{project.code??financial?.row.project_code??project.id} · {project.pillar}</span>
          <Pill tone={project.status==='Aktif'?'green':'neutral'} dot>{project.status}</Pill>
          {project.entrySource&&<Pill>{project.entrySource==='excel'?'Excel':'Manual'}</Pill>}
        </div><h2 ref={identity} tabIndex={-1}>{detail.name}</h2></div>
        {dashboard&&canEditWeeklyNotes&&weeklyNotesSection}
        <ProjectFacts title="Informasi utama" facts={[
          ...(compact?[[dashboardProjectLabels.name,detail.name] as [string,ReactNode]]:[]),
          [compact?dashboardProjectLabels.customer:'Pelanggan',projectCustomer(project)||'—'],['Project Manager',detail.pm||'—'],
          ['Subpilar',project.sub||'—'],
          ...(!financial&&import.meta.env.MODE==='self-hosted'?[[compact?dashboardProjectLabels.owner:'Department pemegang proyek',project.ownerDepartment?.code??'—'] as [string,ReactNode]]:[]),
          ...(import.meta.env.MODE==='self-hosted'?[['Unit PM (master saat ini)',project.pmUnit?project.pmUnit.name+' ('+project.pmUnit.code+')':'—']]:[]),
          ['Periode kontrak',contractPeriod],['Nilai kontrak keseluruhan',contractAmount(detail.value)===null?formatContractValue(detail.value):<span className={compact?'project-value-numeric':undefined}>{formatAmount(contractAmount(detail.value))}</span>],
        ]}/>
        {scopedFinanceEdit&&!scopedRecord&&<p className="muted" role="status">Memuat detail keuangan proyek.</p>}
        {scopedRecord?.error&&<ErrorBox message={scopedRecord.error}/>}
        {financeDetail&&!portfolioResult&&!financial&&<p className="muted" role="status">Memuat invoice proyek…</p>}
        {portfolioResult?.error&&!financial&&<div><ErrorBox message={portfolioResult.error}/><Button type="button" className="button" onClick={()=>setPortfolioAttempt(value=>value+1)}>Muat ulang invoice</Button></div>}
        {financial?<SnapshotProjectDetail row={financial.row} period={financial.period} linked embedded dashboard={dashboard} whole={whole}/>:<section className={'project-facts'+(compact?' project-detail-numeric':'')}>
          <h3>{import.meta.env.MODE==='self-hosted'?'Pendapatan operasional':'Pendapatan 2026'}</h3>
          <dl className="detail-grid"><div><dt>Realisasi tahunan</dt><dd><strong>{project.actualAvailable?formatAmount(project.actual):'Belum tersedia'}</strong>
            {project.actualAvailable&&project.planAvailable&&project.plan>0&&' · '+project.percent+'%'}</dd></div>
            <div><dt>Prognosa tahunan</dt><dd>{project.planAvailable?formatAmount(project.plan):'Belum tersedia'}</dd></div></dl>
          {project.actualAvailable&&project.planAvailable&&project.plan>0&&<Meter value={project.percent}/>}
          {record&&<MonthlyInvoice year={record.period.year} values={record.row.monthly_amounts} dashboard={dashboard} whole={whole}/>}
        </section>}
        {(!dashboard||!canEditWeeklyNotes)&&weeklyNotesSection}
        <ProjectFacts title="Informasi tambahan" facts={[
          ['Sales',detail.sales||'—'],['Ketentuan penagihan',detail.billing||'—'],
          ['Jumlah sumber daya',detail.resourceCount===''?'—':detail.resourceCount],['Catatan SPK / PKS',detail.notes||'—'],
        ]}/>
      </UiDialogContent>
      <UiDialogFooter className="project-drawer-footer">
        {index>=0&&<nav className="project-drawer-nav" aria-label="Navigasi detail proyek">
          <UiButton type="button" className="icon-button" aria-label="Proyek sebelumnya" title="Sebelumnya" disabled={index===0} onClick={()=>{setSavedId(null);navigate(ordered[index-1])}}><ChevronLeft size={18}/></UiButton>
          <span aria-live="polite">{index+1} dari {ordered.length}</span>
          <UiButton type="button" className="icon-button" aria-label="Proyek berikutnya" title="Berikutnya" disabled={index===ordered.length-1} onClick={()=>{setSavedId(null);navigate(ordered[index+1])}}><ChevronRight size={18}/></UiButton>
        </nav>}
        <Button className="button" onClick={close}>Tutup</Button>
        {canManage&&<Button className="button primary" disabled={!catalog||(financeDetail&&!portfolioResult)||(scopedFinanceEdit&&!scopeFields)} onClick={()=>{
          setSavedId(null);setProjectCode(project.code??'');setSubpillar(project.sub);baseline.current=projectDraft(project);setDraft(baseline.current);
        }}>Ubah detail</Button>}
      </UiDialogFooter>
    </>}
    <DiscardProjectChanges name={detail.name} guard={guard}/>
  </Dialog>;
}

