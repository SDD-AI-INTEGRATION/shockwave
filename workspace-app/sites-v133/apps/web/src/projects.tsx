import { formatRupiah, formatRupiahMillionsCompact, formatRupiahMillions } from '../../../packages/shared/money';
import { initialWorkbookPeriod, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import { ActionMenu } from './action-menu';
import { projectImportTemplate } from './project-workbook';
import { CheckOptions, matchingChecks, SearchableChecks } from './searchable-checks';
import { FilterChips } from './choice-bar';
import { FloatingPopover } from './floating-popover';
import { FormatIcon } from './download-menu';
import { FormField, Textarea, TextInput } from './form-controls';
import { ChevronDown, ChevronLeft, ChevronRight, FolderOpen, History, Search, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type MutableRefObject } from 'react';
import { formatContractValue, parseContractDates, pillars, type Pillar, type ProjectRow } from '../../../packages/shared/domain';
import { projectDraft, validateProjectDraft, type ProjectCatalog, type ProjectDraft, type ProjectErrors } from '../../../packages/shared/project-entry';
import { projectCustomer, selectProjectRows } from '../../../packages/shared/project-list';
import { downloadFile } from './download';
import { ProjectFields } from './project-fields';
import { DiscardProjectChanges, projectDraftChanged, useProjectEditGuard } from './project-edit-guard';
import { spreadsheetType } from './workspace-workbooks';
import { ProjectArchive } from './project-migration';
import { projectWeeklyNotes, sourceText, workbookAmount } from '../../../packages/shared/workbook-migration';
import { ProjectImport } from './project-import';
import { collectionConclusion, PortfolioFiltersPanel, ProjectFinancePreview, ProjectPortfolio, portfolioDisplayValue, portfolioFields, portfolioFilterValues, portfolioOwnerLabel, portfolioValue, previewFinance, projectInvoiceAmount, projectInvoiceMonths,
  type PortfolioDrill, type PortfolioField, type PortfolioFilters } from './project-portfolio';
import { Button, ConfirmDialog, api, DataTable, dateLabel, Dialog, ErrorBox, Heading, initialTableState, Meter, PendingButton, PendingStatus, Pill, type Column, type TableState } from './ui';

const palette = ['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
export type ProjectListState=TableState&{status:string;pillars:Pillar[];query:string};
export const initialProjectListState:ProjectListState={...initialTableState,status:'',pillars:[],query:''};

function ActionIcon({name}:{name:'download'|'upload'|'add'}){
  return <span className={'project-action-icon '+name} aria-hidden="true"/>;
}

export function Projects({projects,catalog,catalogError,canImport,canManage, reload, notify, openProject, renderDrawer, list, updateList, scroll, userId}: {
  projects:ProjectRow[]; userId:string; catalog?:ProjectCatalog;catalogError:string;canImport:boolean; canManage:boolean; reload:()=>Promise<void>; notify:(text:string)=>void; openProject:(project:ProjectRow)=>void; renderDrawer:(ordered:ProjectRow[])=>ReactNode;
  list:ProjectListState;updateList:(state:ProjectListState)=>void;scroll:MutableRefObject<number>;
}) {
  const {status,pillars:selected,query:q,sort}=list;
  const [advanced,setAdvanced]=useState<PortfolioFilters>({});
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const advancedId=useId();
  const [drill,setDrill]=useState<PortfolioDrill>();
  const [selectedProjects,setSelectedProjects]=useState<string[]>([]);
  const searchAnchor=useRef<HTMLDivElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const [searchOpen,setSearchOpen]=useState(false);
  const searchId=useId();
  const [filtersExpanded,setFiltersExpanded]=useState(false);
  const columnsKey='shockwave:project-columns:'+userId;
  const [hiddenColumns,setHiddenColumns]=useState<string[]>(()=>{
    try {
      const saved:unknown=JSON.parse(localStorage.getItem(columnsKey)??'[]');
      return Array.isArray(saved)?saved.filter(value=>typeof value==='string'):[];
    }catch{return []}
  });
  const listHeading=useRef<HTMLHeadingElement>(null);
  function chooseDrill(choice:PortfolioDrill){
    setDrill(drill?.key===choice.key?undefined:choice);
    updateList({...list,page:1});
    listHeading.current?.focus({preventScroll:true});
    listHeading.current?.scrollIntoView({block:'start'});
  }
  function changeAdvanced(field:PortfolioField,value:string[]){
    setAdvanced(previous=>{
      const next={...previous,[field]:value};
      if(field==='division'||field==='owner'){
        const available=new Set(portfolioFilterValues(projects,'pm',next.division,next.owner));
        next.pm=previous.pm?.filter(pm=>available.has(pm));
        if(next.owner?.length)next.sales=[];
      }
      return next;
    });
    setDrill(undefined);
    updateList({...list,page:1});
  }
  function filter(change:Partial<ProjectListState>){setDrill(undefined);updateList({...list,...change,page:1})}
  useLayoutEffect(()=>{
    window.scrollTo(0,scroll.current);
    function remember(){scroll.current=window.scrollY}
    window.addEventListener('scroll',remember,{passive:true});
    return ()=>window.removeEventListener('scroll',remember);
  },[scroll]);
  const [portfolioTarget,setPortfolioTarget]=useState<PortfolioTargetInfo>();
  const [targetError,setTargetError]=useState('');
  async function loadPortfolioTarget(){
    setTargetError('');
    try{setPortfolioTarget(await api<PortfolioTargetInfo>('/projects/portfolio-target'))}
    catch(e){setTargetError((e as Error).message)}
  }
  useEffect(()=>{void loadPortfolioTarget()},[]);
  const [overlay,setOverlay]=useState<'add'|'import'|'archive'>();
  const [exporting,setExporting]=useState(false);
  const exportPending=useRef(false);
  const [rollover,setRollover]=useState<{count:number;replaced:number;token:string}>();
  const [rolloverError,setRolloverError]=useState('');
  const [rolloverBusy,setRolloverBusy]=useState(false);
  const rolloverWork=useRef(false);
  const hasWeeklyNotes=projects.some(project=>projectWeeklyNotes(project).currentWeek.trim());
  async function moveWeeklyNotes(){
    if(rolloverWork.current)return;
    rolloverWork.current=true;
    setRolloverBusy(true);setRolloverError('');
    try{
      if(rollover){
        const result=await api<{count:number}>('/projects/weekly-notes/rollover','POST',{token:rollover.token});
        setRollover(undefined);
        try{await reload();notify('Keterangan '+result.count+' proyek dipindahkan.')}
        catch{notify('Keterangan dipindahkan. Muat ulang untuk memperbarui daftar.')}
      }else{
        const impact=await api<NonNullable<typeof rollover>>('/projects/weekly-notes/rollover');
        if(impact.count)setRollover(impact);
        else notify('Belum ada keterangan saat ini untuk dipindahkan.');
      }
    }catch(e){setRolloverError((e as Error).message)}
    finally{rolloverWork.current=false;setRolloverBusy(false)}
  }
  const statuses=['Aktif','Selesai'].filter(value=>status.split(',').includes(value));
  const projectOptions=projects.map(project=>({value:project.id,label:project.detail.name,detail:sourceText(project.migrationSource?.values[1])||project.id}));
  const pickedProjects=projectOptions.filter(option=>selectedProjects.includes(option.value));
  const query=pickedProjects.length?'':q.trim();
  function pickProjects(value:string[]){
    setSelectedProjects(value);
    setDrill(undefined);
    updateList({...list,page:1});
  }
  const selectedPillars=pillars.filter(pillar=>selected.includes(pillar));
  const advancedEntries=(Object.keys(portfolioFields) as PortfolioField[]).flatMap(field=>{
    const value=advanced[field];
    return value?.length?[{field,value}]:[];
  });
  const activeChoices=[
    ...(query?[{key:'q',label:'Pencarian: '+query,remove:()=>filter({query:''})}]:[]),
    ...pickedProjects.map(option=>({key:'project-'+option.value,label:'Proyek: '+option.label,remove:()=>pickProjects(selectedProjects.filter(value=>value!==option.value))})),
    ...statuses.map(value=>({key:'status-'+value,label:'Status: '+value,remove:()=>filter({status:statuses.filter(item=>item!==value).join(',')})})),
    ...selectedPillars.map(pillar=>({key:'pillar-'+pillar,label:'Pilar: '+pillar,remove:()=>filter({pillars:selected.filter(value=>value!==pillar)})})),
    ...advancedEntries.flatMap(({field,value})=>value.map(item=>({key:field+'-'+item,label:portfolioFields[field]+': '+portfolioDisplayValue(field,item),remove:()=>changeAdvanced(field,value.filter(option=>option!==item))}))),
    ...(drill?[{key:'chart',label:'Grafik: '+drill.label,remove:()=>setDrill(undefined)}]:[]),
  ];
  const activeFilters=activeChoices.map(item=>item.label);
  const params=new URLSearchParams();
  if(statuses.length===1) params.set('status',statuses[0]);
  for(const pillar of selectedPillars)params.append('pillar',pillar);
  if(query)params.set('q',query);
  if(sort.id){params.set('sort',sort.id);params.set('direction',sort.direction===-1?'desc':'asc')}
  const baseRows=selectProjectRows(projects,params,true);
  const hasAdvanced=advancedEntries.length>0;
  const picks=new Set(pickedProjects.map(option=>option.value));
  const scoped=baseRows.filter(project=>(!picks.size||picks.has(project.id))&&
    advancedEntries.every(({field,value})=>value.includes(portfolioValue(project,field))));
  const filtered=drill?scoped.filter(drill.matches):scoped;
  if(hasAdvanced||drill||picks.size){
    params.set('projectIds',filtered.map(project=>project.id).join(','));
  }
  const filters=params.toString();
  function clear(){
    setSelectedProjects([]);
    setSearchOpen(false);
    setFiltersExpanded(false);
    setAdvanced({});
    filter({status:initialProjectListState.status,pillars:initialProjectListState.pillars,query:''});
    searchInput.current?.focus({preventScroll:true});
    setSearchOpen(false);

  }
  async function exportProjects(kind:'data'|'template'){
    if(exportPending.current)return;
    exportPending.current=true;
    setExporting(true);
    try{
      if(kind==='template'){await projectImportTemplate(portfolioTarget?.period.year??initialWorkbookPeriod.year);return;}
      const response=await fetch('/api/v1/projects/export.xlsx?'+filters);
      if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!==spreadsheetType)
        throw new Error('Ekspor Excel gagal. Coba lagi.');
      const file=await response.blob();
      if(!file.size)throw new Error('File Excel kosong. Coba lagi.');
      downloadFile(file,'Proyek-Shockwave.xlsx');
    }catch(error){notify((error as Error).message)}
    finally{exportPending.current=false;setExporting(false)}
  }
  const columns:Column<ProjectRow>[] = [
    {id:'number',label:'No', className:'col-number',render:(_,index)=><span className="muted row-number">{index+1}</span>},
    {id:'name',label:'Nama proyek',className:'col-project',sortable:true,
      render:p=><button className="table-link" onClick={()=>openProject(p)}>{p.detail.name}</button>},
    {id:'project-id',label:'Nomor proyek',render:p=>sourceText(p.migrationSource?.values[1])||p.id},
    {id:'alias',label:'Alias',render:p=>sourceText(p.migrationSource?.values[3])||'—'},
    {id:'customer',label:'Pelanggan',className:'col-customer',sortable:true,render:p=><span title={projectCustomer(p)||undefined}>{projectCustomer(p)||'—'}</span>},
    {id:'division',label:'Divisi',render:p=>sourceText(p.migrationSource?.values[5])||portfolioValue(p,'division')||'—'},
    {id:'pillar',label:'Pilar',className:'col-pillar',sortable:true,render:p=><span className="pillar-cell"><i style={{background:palette[pillars.indexOf(p.pillar)]}}/>{p.pillar}</span>},
    {id:'subpillar',label:'Subpilar',render:p=>p.sub||'—'},
    {id:'start',label:'Periode awal',render:p=>dateLabel((p.contractDates??parseContractDates(p.detail.period))?.[0]??null,'short')},
    {id:'end',label:'Periode akhir',className:'col-end',sortable:true,render:p=>dateLabel((p.contractDates??parseContractDates(p.detail.period))?.[1]??p.end,'short')},
    {id:'contract-share',label:'Kontrak porsi '+(portfolioTarget?.period.year??2026)+' (Rp juta)',className:'col-portfolio-amount',render:p=>{
      const value=p.migrationSource?workbookAmount(p.migrationSource,10):previewFinance(p)?.contract;
      return <ProjectTableAmount value={value??null}/>;
    }},
    {id:'actual-period',label:'Realisasi '+(portfolioTarget?.period.year??2026)+' (Rp juta)',className:'col-portfolio-amount',render:p=>{
      const value=p.migrationSource?workbookAmount(p.migrationSource,11):previewFinance(p)?.actual;
      return <ProjectTableAmount value={value??null}/>;
    }},
    ...projectInvoiceMonths.map((month,index)=>({
      id:'invoice-'+index,label:month,className:'col-portfolio-amount',render:(p:ProjectRow)=>{
        const value=projectInvoiceAmount(p,index);
        return <ProjectTableAmount value={value}/>;
      },
    })),
    {id:'status',label:'Status',className:'col-status',sortable:true,render:p=><Pill dot tone={p.status==='Aktif'?'green':'neutral'}>{p.status}</Pill>},
    ...(['billing','docs','sales','pm','owner'] as const).map(field=>({
      id:field,label:portfolioFields[field],sortable:field==='pm',
      render:(p:ProjectRow)=>portfolioDisplayValue(field,portfolioValue(p,field))||'—',
    })),
    {id:'conclusion',label:'Conclusion',render:p=>collectionConclusion(p)},
    {id:'note',label:'Keterangan SPK / PKS',className:'col-portfolio-note',render:p=>p.detail.notes||'—'},
    {id:'last-week',label:'Keterangan Minggu Lalu',className:'col-portfolio-note',sortable:true,render:p=>projectWeeklyNotes(p).lastWeek||'—'},
    {id:'current-week',label:'Keterangan Saat Ini',className:'col-portfolio-note',sortable:true,render:p=>projectWeeklyNotes(p).currentWeek||'—'},
    {id:'revenue',label:'Realisasi & prognosa '+(portfolioTarget?.period.year??2026)+' (Rp juta)',className:'col-revenue',sortable:true,render:p=><div className="row-revenue">
      <div><strong>{p.actualAvailable?<ProjectTableAmount value={p.actual}/>: '—'}</strong>
        {p.actualAvailable&&p.planAvailable&&p.plan>0&&<span>{p.percent}%</span>}</div>
      {p.actualAvailable&&p.planAvailable&&p.plan>0&&<Meter value={p.percent}/>}
      <small>{p.planAvailable?'Prognosa '+formatRupiahMillionsCompact(p.plan):'Prognosa belum tersedia'}</small>
    </div>},
  ];
  const columnOptions=columns.filter(column=>column.id!=='name').map(column=>({value:column.id,label:column.label,
    detail:column.id.startsWith('invoice-')?'Invoice bulanan':undefined}));
  const columnSelection=columnOptions.filter(option=>!hiddenColumns.includes(option.value)).map(option=>option.value);
  function changeColumns(value:string[]){
    const visible=new Set(value);
    const hidden=columnOptions.filter(option=>!visible.has(option.value)).map(option=>option.value);
    setHiddenColumns(hidden);
    try{localStorage.setItem(columnsKey,JSON.stringify(hidden))}catch{}
  }
  const active=projects.filter(project=>project.status==='Aktif').length;
  const complete=projects.filter(project=>project.status==='Selesai').length;
  const quickFilters=<div className="project-filter-groups">
    <div className="project-filter-group"><span>Status</span><FilterChips label="Status" choices={[
      {id:'',label:'Semua',count:projects.length},{id:'Aktif',label:'Aktif',count:active},{id:'Selesai',label:'Selesai',count:complete}
    ]} value={statuses.length===1?statuses[0]:''} onChange={value=>filter({status:value})}/></div>
    <div role="group" aria-label="Pilar" className="project-filter-group">
      <span>Pilar</span><div className="chips">
        {pillars.map((value,index)=><button type="button" className={'chip pillar-chip '+(selected.includes(value)?'filter-selected':'')} key={value}
          onClick={()=>filter({pillars:selected.includes(value)?selected.filter(item=>item!==value):[...selected,value]})}
          aria-pressed={selected.includes(value)}><i style={{background:palette[index]}}/>{value}</button>)}
      </div>
    </div>
  </div>;
  const searchBox=<div className="search-box" ref={searchAnchor}>
    <Search size={16} aria-hidden="true"/><TextInput ref={searchInput} type="search" placeholder="Cari proyek…" value={q}
      onFocus={()=>setSearchOpen(true)} onClick={()=>setSearchOpen(true)}
      onKeyDown={event=>{
        if(event.key==='Escape')setSearchOpen(false);
        if(event.key==='ArrowDown'&&searchOpen){
          event.preventDefault();
          searchAnchor.current?.querySelector<HTMLInputElement>('.portfolio-multi-options input')?.focus();
        }
      }}
      onChange={e=>{filter({query:e.target.value});setSearchOpen(true)}} aria-label="Cari dalam daftar proyek"
      aria-expanded={searchOpen} aria-controls={searchOpen?searchId:undefined}/>
    {q&&<button type="button" className="icon-button" onClick={()=>filter({query:''})} aria-label="Hapus pencarian" title="Hapus pencarian"><X size={13}/></button>}
    {searchOpen&&<FloatingPopover anchor={searchAnchor} onDismiss={()=>setSearchOpen(false)} className="portfolio-multi-options" id={searchId} label="Pilihan proyek">
      <CheckOptions options={matchingChecks(projectOptions,q)} selected={selectedProjects} change={pickProjects} narrowed={Boolean(q.trim())}/>
    </FloatingPopover>}
  </div>;
  return <>
    <Heading title="Proyek" description="Pantau portofolio proyek, realisasi pendapatan, dan status kontrak." actions={<>
      <PendingStatus hidden message={exporting?'Menyiapkan Excel…':undefined}/>
      <ActionMenu label="Unduh Excel" triggerLabel={exporting?'Menyiapkan Excel…':undefined} busy={exporting} icon={<FormatIcon format="Excel"/>} items={[
        {id:'data',label:activeFilters.length?'Data proyek terfilter (.xlsx)':'Data proyek (.xlsx)',icon:<FormatIcon format="Excel"/>,run:()=>void exportProjects('data')},
        {id:'template',label:'Template kosong (.xlsx)',icon:<FormatIcon format="Excel"/>,run:()=>void exportProjects('template')},
      ]}/>
      {canImport&&<>
        <Button className="button" disabled={!catalog} onClick={()=>setOverlay('import')}><ActionIcon name="upload"/> Impor Excel</Button>
        <Button className="button" onClick={()=>setOverlay('archive')}>Arsip proyek</Button>
      </>}
      {canManage&&<Button className="button primary" disabled={!catalog} onClick={()=>setOverlay('add')}><ActionIcon name="add"/> Tambah proyek</Button>}
    </>}/>
    {catalogError&&<ErrorBox message={'Referensi proyek gagal dimuat. '+catalogError}/>}
    <div className="panel portfolio-controls">
      <div className="portfolio-filter-toolbar">
        {searchBox}
        <div className="portfolio-filter-actions">
          <Button className="button portfolio-filter-toggle" aria-expanded={advancedOpen} aria-controls={advancedId}
            onClick={()=>setAdvancedOpen(open=>!open)}>
            Filter lanjutan {hasAdvanced&&<span className="portfolio-filter-count" aria-label={advancedEntries.length+' filter lanjutan aktif'}>{advancedEntries.length}</span>}
            <ChevronDown size={15} aria-hidden="true"/>
          </Button>
          <Button className="button" disabled={!activeFilters.length} onClick={clear}>Reset filter</Button>
        </div>
      </div>
      {quickFilters}
      <PortfolioFiltersPanel id={advancedId} open={advancedOpen} projects={projects} filters={advanced} change={changeAdvanced}/>
    </div>
    {targetError&&<ErrorBox message={'Target korporat gagal dimuat. '+targetError}/>}
    <ProjectPortfolio targetInfo={portfolioTarget} projects={projects} scope={scoped} results={filtered}
      activeFilters={activeFilters}
      hasPillarFilter={selected.length>0||Boolean(drill?.key.startsWith('pillar-'))} drill={drill} choose={chooseDrill}/>
    <section className="panel projects-panel portfolio-list-complete" aria-label="Daftar proyek">
      <div className="table-heading spaced split">
        <div>
          <h2 ref={listHeading} tabIndex={-1}>Daftar proyek</h2>
          <div className="portfolio-result-scope">
            <p role="status">{filtered.length} dari {scoped.length} proyek dalam hasil{drill?' · '+drill.label:''}</p>
            {drill&&<button type="button" className="chip filter-selected" onClick={()=>chooseDrill(drill)}
              aria-label={'Hapus filter grafik '+drill.label}>{drill.label} <X size={13} aria-hidden="true"/></button>}
          </div>
          <p>Jan–Des menampilkan nilai invoice yang belum ditagihkan dalam Rp juta.</p>
        </div>
        <div className="heading-actions">
        <SearchableChecks label="Atur kolom" options={columnOptions} selected={columnSelection} change={changeColumns} showLabel={false} reset={()=>changeColumns(columnOptions.map(option=>option.value))}/>
        {canManage&&<PendingButton className="button" disabled={!hasWeeklyNotes||Boolean(rollover)}
          pending={rolloverBusy&&!rollover?'Memeriksa keterangan…':undefined} onClick={()=>void moveWeeklyNotes()}>
          <History size={16} aria-hidden="true"/> Pindahkan semua ke minggu lalu
        </PendingButton>}
        </div>
      </div>
      {rolloverError&&!rollover&&<div className="padded"><ErrorBox message={rolloverError}/></div>}
      <DataTable rows={filtered} columns={columns.filter(column=>column.id==='name'||!hiddenColumns.includes(column.id))} rowKey={row=>row.id} onRow={openProject} state={list}
        rowClass={project=>({'Merah':'portfolio-risk-red','Kuning':'portfolio-risk-yellow','Hijau':'portfolio-risk-green'}[collectionConclusion(project)]??'')}
        stickyHeader onStateChange={table=>updateList({...list,...table})} renderAfter={renderDrawer}
        empty={<><FolderOpen size={26}/><strong>{projects.length?(q.trim()?'Proyek tidak ditemukan':'Tidak ada proyek yang sesuai'):'Belum ada proyek'}</strong>
          <span>{projects.length?(q.trim()?'Coba kata kunci lain.':'Coba kombinasi status atau pilar lain.'):'Proyek yang ditambahkan akan tampil di sini.'}</span>
          {projects.length?(q.trim()?<Button className="button" onClick={()=>filter({query:''})}>Hapus pencarian</Button>:(activeFilters.length>0)&&<Button className="button" onClick={clear}>Reset filter</Button>):
          <div className="heading-actions">{canImport&&catalog&&<Button className="button" onClick={()=>setOverlay('import')}>Impor Excel</Button>}
            {canManage&&catalog&&<Button className="button primary" onClick={()=>setOverlay('add')}>Tambah proyek</Button>}</div>}</>}/>
    </section>
    {rollover&&<ConfirmDialog title="Pindahkan semua ke minggu lalu?"
      object={rollover.count+' proyek akan diperbarui. Keterangan minggu lalu pada '+rollover.replaced+' proyek akan diganti.'}
      consequence="Aksi ini mencakup proyek di luar hasil filter. Setelah dipindahkan, Keterangan Saat Ini pada proyek tersebut akan dikosongkan."
      confirmLabel="Pindahkan semua" error={rolloverError} pending={rolloverBusy?'Memindahkan keterangan…':undefined}
      onCancel={()=>{setRollover(undefined);setRolloverError('')}} onConfirm={()=>void moveWeeklyNotes()}/>}
    {catalog&&overlay==='add'&&<ProjectForm catalog={catalog} close={()=>setOverlay(undefined)} saved={async()=>{
      try{await reload();notify('Proyek ditambahkan.')}
      catch{notify('Proyek tersimpan. Daftar belum diperbarui.')}
      finally{setOverlay(undefined)}
    }}/>}
    {overlay==='archive'&&<ProjectArchive close={()=>setOverlay(undefined)} reload={reload} notify={notify}/>}
    {activeChoices.length>0&&<aside className="panel portfolio-filter-dock" aria-label="Filter aktif">
      <div><strong>Filter aktif · {activeChoices.length}</strong><Button className="button compact" onClick={clear}>Reset filter</Button></div>
      <div className="chips">{activeChoices.slice(0,filtersExpanded?undefined:3).map(item=><button key={item.key} type="button" className="chip filter-selected"
        onClick={item.remove} aria-label={'Lepas '+item.label}>{item.label} <X size={12} aria-hidden="true"/></button>)}
        {activeChoices.length>3&&<button type="button" className="chip" aria-expanded={filtersExpanded} onClick={()=>setFiltersExpanded(value=>!value)}>
          {filtersExpanded?'Ringkas':'+'+(activeChoices.length-3)}
        </button>}
      </div>
    </aside>}
    {catalog&&overlay==='import'&&<ProjectImport catalog={catalog} projects={projects} activePeriod={portfolioTarget?.period} close={()=>setOverlay(undefined)} reload={async()=>{await reload();await loadPortfolioTarget()}} notify={notify}/>}
  </>;
}

function ProjectTableAmount({value}:{value:number|null}){
  if(value===null)return <>—</>;
  if(value<0&&value>-5000)return <details className="portfolio-money-note" onClick={event=>event.stopPropagation()}>
    <summary aria-label={'Nilai asli '+formatRupiah(value)}>≈ Rp 0 <span aria-hidden="true">ⓘ</span></summary>
    <small>Nilai asli {formatRupiah(value)} sebelum pembulatan ke juta rupiah.</small>
  </details>;
  return <>{formatRupiahMillionsCompact(value)}</>;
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

function ProjectForm({catalog,close,saved}: {catalog:ProjectCatalog;close:()=>void;saved:()=>Promise<void>}) {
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
  return <Dialog restoreFocus title="Tambah proyek" initialFocus={nameField} close={exit} className="project-modal">
    <form className="project-drawer-form" onSubmit={submit} noValidate>
      <div className="dialog-content">
        <ProjectFields draft={draft} errors={errors} catalog={catalog} disabled={busy} nameField={nameField}
          onInvalidDate={(key,invalid)=>setInvalidDates(previous=>({...previous,[key]:invalid}))}
          update={(key,value)=>{setDraft(previous=>({...previous,[key]:value}));setErrors(previous=>({...previous,[key]:undefined}));setError('')}}/>
        {error&&<ErrorBox message={error}/>}
      </div>
      <div className="dialog-actions project-drawer-footer">
        <Button type="button" className="button" disabled={busy} onClick={exit}>Batal</Button>
        <PendingStatus hidden message={status}/><PendingButton className="button primary" pending={status}>Simpan proyek</PendingButton>
      </div>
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

export function ProjectDrawer({project, ordered, catalog, canManage, close, navigate, saved, portfolioPreview=false, canViewImportIssues=false}: {
  project:ProjectRow;
  ordered:ProjectRow[];
  catalog?:ProjectCatalog;
  canManage:boolean;
  portfolioPreview?:boolean;
  canViewImportIssues?:boolean;
  close:()=>void;
  navigate:(project:ProjectRow)=>void;
  saved:(project:ProjectRow)=>void;
}) {
  const [draft,setDraft] = useState<ProjectDraft|null>(null);
  const baseline=useRef<ProjectDraft|null>(null);
  const [invalidDates,setInvalidDates]=useState({start:false,end:false});
  const [errors,setErrors] = useState<ProjectErrors>({});
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [savedId,setSavedId] = useState<string|null>(null);
  const pending = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const identity = useRef<HTMLHeadingElement>(null);
  const editing = draft !== null;
  const dirty=Boolean(draft&&baseline.current&&
    (invalidDates.start||invalidDates.end||projectDraftChanged(baseline.current,draft)));
  const guard=useProjectEditGuard(dirty,()=>pending.current,close);
  const index = ordered.findIndex(row=>row.id===project.id);
  const detail = project.detail;
  const workbook=project.migrationSource;
  const workbookValue=(column:number)=>sourceText(workbook?.values[column])||'—';
  const weeklyNotes=projectWeeklyNotes(project);

  useEffect(()=>{
    if(editing) nameField.current?.focus({preventScroll:true});
    else identity.current?.focus({preventScroll:true});
  },[editing,project.id]);

  function toView() {
    baseline.current=null;
    setDraft(null);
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
    if(!draft||(!catalog&&!workbook)||!canManage||pending.current||guard.confirming) return;
    const validation=workbook?{}:validateForm(event.currentTarget,draft,catalog!,project);
    setErrors(validation);
    if(Object.keys(validation).length)return;
    if(!dirty){toView();return;}
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const updated=await api<ProjectRow>('/projects/'+project.id,'PATCH',{...(workbook?{lastWeek:draft.lastWeek,currentWeek:draft.currentWeek}:draft),weeklyBaseline:{lastWeek:baseline.current?.lastWeek??'',currentWeek:baseline.current?.currentWeek??''}});
      saved(updated);
      setSavedId(updated.id);
      toView();
    } catch(e){
      setError((e as Error).message);
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }

  return <Dialog restoreFocus title={editing?(workbook?'Ubah informasi operasional':'Ubah detail proyek'):'Detail proyek'} className={'drawer project-drawer '+(editing?'project-drawer-edit':'project-drawer-view')} close={()=>guard.exit(close)}>
    {draft&&(catalog||workbook) ? <form className="project-drawer-form motion-project-mode" onSubmit={submit} noValidate>
      <div className="dialog-content">
        {workbook?<div className="fields">
          <p className="muted">Perbarui data dari Excel melalui Impor Excel.</p>
          <FormField label="Keterangan Minggu Lalu"><Textarea autoFocus value={draft.lastWeek??''} disabled={busy} maxLength={16000}
            onChange={event=>update('lastWeek',event.target.value)}/></FormField>
          <FormField label="Keterangan Saat Ini"><Textarea value={draft.currentWeek??''} disabled={busy} maxLength={16000}
            onChange={event=>update('currentWeek',event.target.value)}/></FormField>
        </div>:catalog&&<ProjectFields draft={draft} errors={errors} catalog={catalog} disabled={busy} previous={project} nameField={nameField} update={update}
          onInvalidDate={(key,invalid)=>setInvalidDates(previous=>({...previous,[key]:invalid}))}/>}
        {error&&<ErrorBox message={error}/>}
      </div>
      <div className="dialog-actions project-drawer-footer">
          <Button type="button" className="button" disabled={busy} onClick={()=>guard.exit(toView)}>Batal</Button>
          <PendingStatus hidden message={busy?'Menyimpan perubahan…':undefined}/>
          <PendingButton className="button primary" pending={busy?'Menyimpan perubahan…':undefined}>Simpan perubahan</PendingButton>
      </div>
    </form> : <>
      <div className="dialog-content project-detail motion-project-mode">
        <div className="muted" role="status">{savedId===project.id&&'Detail proyek diperbarui.'}</div>
        <div className="project-identity" key={project.id}><div className="detail-tags">
          <span className="project-id">{sourceText(workbook?.values[1])||project.id} · {project.pillar}</span>
          <Pill tone={project.status==='Aktif'?'green':'neutral'} dot>{project.status}</Pill>
          {project.entrySource&&<Pill>{project.entrySource==='excel'?'Excel':'Manual'}</Pill>}
        </div><h2 ref={identity} tabIndex={-1}>{detail.name}</h2></div>
        <ProjectFacts title="Informasi utama" facts={[
          ['Pelanggan',projectCustomer(project)||'—'],['Project Manager',detail.pm||'—'],
          ['Periode kontrak',detail.period||'—'],['Nilai kontrak keseluruhan',formatContractValue(detail.value,formatRupiahMillions)],
          ...(workbook?[
            ['Alias',workbookValue(3)],['Divisi',workbookValue(5)],['Subpilar',workbookValue(7)],['Unit pemegang proyek',portfolioOwnerLabel(workbookValue(29))],
          ] as Array<[string,ReactNode]>:[]),
        ]}/>
        {!workbook&&<section className="project-facts">
          <h3>Pendapatan 2026</h3>
          <dl className="detail-grid"><div><dt>Realisasi tahunan</dt><dd><strong>{project.actualAvailable?formatRupiahMillions(project.actual):'Belum tersedia'}</strong>
            {project.actualAvailable&&project.planAvailable&&project.plan>0&&' · '+project.percent+'%'}</dd></div>
            <div><dt>Prognosa tahunan</dt><dd>{project.planAvailable?formatRupiahMillions(project.plan):'Belum tersedia'}</dd></div></dl>
          {project.actualAvailable&&project.planAvailable&&project.plan>0&&<Meter value={project.percent}/>}
        </section>}
        {(workbook||portfolioPreview)&&<ProjectFinancePreview project={project}/>}
        <ProjectFacts title="Informasi tambahan" facts={[
          ['Sales',detail.sales||'—'],['Ketentuan penagihan',workbook&&/^[YN]$/i.test(detail.billing.trim())?'—':detail.billing||'—'],
          ['Jumlah sumber daya',detail.resourceCount===''?'—':detail.resourceCount],['Catatan SPK / PKS',detail.notes||'—'],
        ]}/>
        <ProjectFacts title="Keterangan mingguan" facts={[
          ['Keterangan Minggu Lalu',weeklyNotes.lastWeek||'—'],['Keterangan Saat Ini',weeklyNotes.currentWeek||'—'],
        ]}/>
        {portfolioPreview&&canViewImportIssues&&!!workbook?.issues.length&&
          <p className="project-facts muted" role="status"><strong>Anomali workbook:</strong> {workbook.issues.join(' · ')}</p>}
      </div>
      <div className="dialog-actions project-drawer-footer">
        {index>=0&&<nav className="project-drawer-nav" aria-label="Navigasi detail proyek">
          <button type="button" className="icon-button" aria-label="Proyek sebelumnya" title="Sebelumnya" disabled={index===0} onClick={()=>{setSavedId(null);navigate(ordered[index-1])}}><ChevronLeft size={18}/></button>
          <span aria-live="polite">{index+1} dari {ordered.length}</span>
          <button type="button" className="icon-button" aria-label="Proyek berikutnya" title="Berikutnya" disabled={index===ordered.length-1} onClick={()=>{setSavedId(null);navigate(ordered[index+1])}}><ChevronRight size={18}/></button>
        </nav>}
        <Button className="button" onClick={close}>Tutup</Button>
        {canManage&&<Button className="button primary" disabled={!catalog&&!workbook} onClick={()=>{setSavedId(null);baseline.current=projectDraft(project);setDraft(baseline.current)}}>{workbook?'Ubah informasi operasional':'Ubah detail'}</Button>}
      </div>
    </>}
    <DiscardProjectChanges name={detail.name} guard={guard}/>
  </Dialog>;
}
