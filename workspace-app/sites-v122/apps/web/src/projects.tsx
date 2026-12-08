import { initialWorkbookPeriod, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import { ActionMenu } from './action-menu';
import { projectImportTemplate } from './project-workbook';
import { FilterChips } from './choice-bar';
import { FormatIcon } from './download-menu';
import { TextInput } from './form-controls';
import { ChevronDown, ChevronLeft, ChevronRight, FolderOpen, Search, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type MutableRefObject } from 'react';
import { formatContractValue, parseContractDates, pillars, type Pillar, type ProjectRow } from '../../../packages/shared/domain';
import { projectDraft, validateProjectDraft, type ProjectCatalog, type ProjectDraft, type ProjectErrors } from '../../../packages/shared/project-entry';
import { projectCustomer, selectProjectRows } from '../../../packages/shared/project-list';
import { downloadFile } from './download';
import { ProjectFields } from './project-fields';
import { DiscardProjectChanges, projectDraftChanged, useProjectEditGuard } from './project-edit-guard';
import { spreadsheetType } from './workspace-workbooks';
import { ProjectArchive } from './project-migration';
import { projectDataColumns, protectedProject, sourceText, workbookAmount } from '../../../packages/shared/workbook-migration';
import { ProjectImport } from './project-import';
import { collectionConclusion, PortfolioFiltersPanel, ProjectFinancePreview, ProjectPortfolio, portfolioDisplayValue, portfolioFields, portfolioValue, previewFinance, projectInvoiceMonths,
  type PortfolioDrill, type PortfolioField, type PortfolioFilters } from './project-portfolio';
import { Button, ConfirmDialog, api, DataTable, dateLabel, Dialog, ErrorBox, Heading, initialTableState, Meter, PendingButton, PendingStatus, Pill, rupiah, type Column, type TableState } from './ui';

const palette = ['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
export type ProjectListState=TableState&{status:string;pillars:Pillar[];query:string};
export const initialProjectListState:ProjectListState={...initialTableState,status:'',pillars:[],query:''};

function ActionIcon({name}:{name:'download'|'upload'|'add'}){
  return <span className={'project-action-icon '+name} aria-hidden="true"/>;
}

export function Projects({projects,catalog,catalogError,canImport,canManage, reload, notify, openProject, renderDrawer, list, updateList, scroll}: {
  projects:ProjectRow[]; catalog?:ProjectCatalog;catalogError:string;canImport:boolean; canManage:boolean; reload:()=>Promise<void>; notify:(text:string)=>void; openProject:(project:ProjectRow)=>void; renderDrawer:(ordered:ProjectRow[])=>ReactNode;
  list:ProjectListState;updateList:(state:ProjectListState)=>void;scroll:MutableRefObject<number>;
}) {
  const {status,pillars:selected,query:q,sort}=list;
  const [advanced,setAdvanced]=useState<PortfolioFilters>({});
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const advancedId=useId();
  const [drill,setDrill]=useState<PortfolioDrill>();
  const listHeading=useRef<HTMLHeadingElement>(null);
  function chooseDrill(choice:PortfolioDrill){
    setDrill(drill?.key===choice.key?undefined:choice);
    updateList({...list,page:1});
    listHeading.current?.focus({preventScroll:true});
    listHeading.current?.scrollIntoView({block:'start'});
  }
  function changeAdvanced(field:PortfolioField,value:string){
    setAdvanced(previous=>({...previous,[field]:value}));
    setDrill(undefined);
    updateList({...list,page:1});
  }
  function filter(change:Partial<ProjectListState>){setDrill(undefined);updateList({...list,...change,page:1})}
  function togglePillar(pillar:Pillar){
    filter({pillars:selected.includes(pillar)?selected.filter(value=>value!==pillar):[...selected,pillar]});
  }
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
  const [remove,setRemove]=useState<ProjectRow>();
  const [removePending,setRemovePending]=useState(false);
  const [removeError,setRemoveError]=useState('');
  const [exporting,setExporting]=useState(false);
  const exportPending=useRef(false);
  const active=projects.filter(p=>p.status==='Aktif').length;
  const complete=projects.filter(p=>p.status==='Selesai').length;
  const query=q.trim();
  const selectedPillars=pillars.filter(pillar=>selected.includes(pillar));
  const advancedEntries=(Object.keys(portfolioFields) as PortfolioField[]).flatMap(field=>{
    const value=advanced[field];
    return value?[{field,value}]:[];
  });
  const activeFilters=[
    ...(query?['Pencarian: '+query]:[]),
    ...(status?['Status: '+status]:[]),
    ...selectedPillars.map(pillar=>'Pilar: '+pillar),
    ...advancedEntries.map(({field,value})=>portfolioFields[field]+': '+portfolioDisplayValue(field,value)),
    ...(drill?['Grafik: '+drill.label]:[]),
  ];
  const params=new URLSearchParams();
  if(status) params.set('status',status);
  for(const pillar of selectedPillars)params.append('pillar',pillar);
  if(query)params.set('q',query);
  if(sort.id){params.set('sort',sort.id);params.set('direction',sort.direction===-1?'desc':'asc')}
  const baseRows=selectProjectRows(projects,params,true);
  const hasAdvanced=advancedEntries.length>0;
  const scoped=hasAdvanced ? baseRows.filter(project=>advancedEntries.every(({field,value})=>
    portfolioValue(project,field)===value)) : baseRows;
  const filtered=drill?scoped.filter(drill.matches):scoped;
  if(hasAdvanced||(drill)){
    params.set('projectIds',filtered.map(project=>project.id).join(','));
  }
  const filters=params.toString();
  const defaultStatus=useRef<HTMLButtonElement>(null);
  function clear(){
    setAdvanced({});
    filter({status:initialProjectListState.status,pillars:initialProjectListState.pillars,query:''});
    defaultStatus.current?.focus({preventScroll:true});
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
    {id:'contract-share',label:'Kontrak porsi '+(portfolioTarget?.period.year??2026),className:'col-portfolio-amount',render:p=>{
      const value=p.migrationSource?workbookAmount(p.migrationSource,10):previewFinance(p)?.contract;
      return typeof value==='number'?rupiah(value):sourceText(value)||'—';
    }},
    {id:'actual-period',label:'Realisasi '+(portfolioTarget?.period.year??2026),className:'col-portfolio-amount',render:p=>{
      const value=p.migrationSource?workbookAmount(p.migrationSource,11):previewFinance(p)?.actual;
      return typeof value==='number'?rupiah(value):sourceText(value)||'—';
    }},
    ...projectInvoiceMonths.map((month,index)=>({
      id:'invoice-'+index,label:month,className:'col-portfolio-amount',render:(p:ProjectRow)=>{
        const value=p.migrationSource?workbookAmount(p.migrationSource,12+index):previewFinance(p)?.months[index];
        return typeof value==='number'?rupiah(value):sourceText(value)||'—';
      },
    })),
    {id:'status',label:'Status',className:'col-status',sortable:true,render:p=><Pill dot tone={p.status==='Aktif'?'green':'neutral'}>{p.status}</Pill>},
    ...(['billing','docs','sales','pm','owner'] as const).map(field=>({
      id:field,label:portfolioFields[field],sortable:field==='pm',
      render:(p:ProjectRow)=>portfolioDisplayValue(field,portfolioValue(p,field))||'—',
    })),
    {id:'conclusion',label:'Conclusion',render:p=>p.migrationSource?sourceText(p.migrationSource.values[30])||'—':collectionConclusion(p)},
    {id:'note',label:'Keterangan SPK / PKS',className:'col-portfolio-note',render:p=>p.detail.notes||'—'},
    {id:'revenue',label:'Realisasi & prognosa '+(portfolioTarget?.period.year??2026),className:'col-revenue',sortable:true,render:p=><div className="row-revenue">
      <div><strong>{p.actualAvailable?rupiah(p.actual):'—'}</strong>
        {p.actualAvailable&&p.planAvailable&&p.plan>0&&<span>{p.percent}%</span>}</div>
      {p.actualAvailable&&p.planAvailable&&p.plan>0&&<Meter value={p.percent}/>}
      <small>{p.planAvailable?'Prognosa '+rupiah(p.plan):'Prognosa belum tersedia'}</small>
    </div>},
  ];
  if(canImport)columns.push({id:'migration-actions',label:'Tinjau / aksi',className:'no-print',render:p=><div className="heading-actions">
    {p.migrationSource&&<Button className="button compact" onClick={()=>openProject(p)}>
      Lihat detail
    </Button>}
    {!protectedProject(p)&&<Button className="button compact danger-text" onClick={()=>{setRemoveError('');setRemove(p)}}>Hapus</Button>}
  </div>});
  const quickFilters=<div className="project-filter-groups">
    <div className="project-filter-group"><span>Status</span><FilterChips label="Status" choices={[
      {id:'',label:'Semua',count:projects.length},{id:'Aktif',label:'Aktif',count:active},{id:'Selesai',label:'Selesai',count:complete}
    ]} value={status} defaultButton={defaultStatus} onChange={value=>filter({status:value})}/></div>
    <div role="group" aria-label="Pilar" className="project-filter-group">
      <span>Pilar</span><div className="chips">
        {pillars.map((value,index)=><button type="button" className={'chip pillar-chip '+(selected.includes(value)?'filter-selected':'')} key={value}
          onClick={()=>togglePillar(value)} aria-pressed={selected.includes(value)}><i style={{background:palette[index]}}/>{value}</button>)}
      </div>
    </div>
  </div>;
  const searchBox=<div className="search-box">
    <Search size={16}/><TextInput type="search" placeholder="Cari proyek…" value={q}
      onChange={e=>filter({query:e.target.value})} aria-label="Cari dalam daftar proyek"/>
    {q&&<button type="button" className="icon-button" onClick={()=>filter({query:''})} aria-label="Hapus pencarian" title="Hapus pencarian"><X size={13}/></button>}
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
      <div className="table-heading">
        <div>
          <h2 ref={listHeading} tabIndex={-1}>Daftar proyek</h2>
          <p role="status">{filtered.length} dari {projects.length} proyek dalam hasil{drill?' · '+drill.label:''}</p>
          <p>Jan–Des menampilkan nilai invoice yang belum ditagihkan.</p>
        </div>
      </div>
      <DataTable rows={filtered} columns={columns} rowKey={row=>row.id} onRow={openProject} state={list}
        stickyHeader onStateChange={table=>updateList({...list,...table})} renderAfter={renderDrawer}
        empty={<><FolderOpen size={26}/><strong>{projects.length?(q.trim()?'Proyek tidak ditemukan':'Tidak ada proyek yang sesuai'):'Belum ada proyek'}</strong>
          <span>{projects.length?(q.trim()?'Coba kata kunci lain.':'Coba kombinasi status atau pilar lain.'):'Proyek yang ditambahkan akan tampil di sini.'}</span>
          {projects.length?(q.trim()?<Button className="button" onClick={()=>filter({query:''})}>Hapus pencarian</Button>:(activeFilters.length>0)&&<Button className="button" onClick={clear}>Reset filter</Button>):
          <div className="heading-actions">{canImport&&catalog&&<Button className="button" onClick={()=>setOverlay('import')}>Impor Excel</Button>}
            {canManage&&catalog&&<Button className="button primary" onClick={()=>setOverlay('add')}>Tambah proyek</Button>}</div>}</>}/>
    </section>
    {catalog&&overlay==='add'&&<ProjectForm catalog={catalog} close={()=>setOverlay(undefined)} saved={async()=>{
      try{await reload();notify('Proyek ditambahkan.')}
      catch{notify('Proyek tersimpan. Daftar belum diperbarui.')}
      finally{setOverlay(undefined)}
    }}/>}
    {overlay==='archive'&&<ProjectArchive close={()=>setOverlay(undefined)} reload={reload} notify={notify}/>}
    {remove&&<ConfirmDialog title="Hapus proyek dari daftar?" object={remove.detail.name+' · '+(sourceText(remove.migrationSource?.values[1])||remove.id)}
      consequence="Proyek dipindahkan ke Arsip proyek. Dokumen dan histori tidak dihapus. Kamu bisa memulihkan proyek dari arsip."
      confirmLabel="Pindahkan ke arsip" danger onCancel={()=>{if(!removePending)setRemove(undefined)}} error={removeError}
      pending={removePending?'Memindahkan proyek…':undefined}
      onConfirm={async()=>{
        if(removePending)return;
        setRemovePending(true);setRemoveError('');
        try{
          await api('/projects/'+remove.id,'DELETE');
          setRemove(undefined);
          try{await reload();notify('Proyek dipindahkan ke arsip.')}catch{notify('Proyek diarsipkan. Muat ulang untuk melihat perubahan.')}
        }catch(e){setRemoveError((e as Error).message)}finally{setRemovePending(false)}
      }}/>}
    {catalog&&overlay==='import'&&<ProjectImport catalog={catalog} projects={projects} activePeriod={portfolioTarget?.period} close={()=>setOverlay(undefined)} reload={async()=>{await reload();await loadPortfolioTarget()}} notify={notify}/>}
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
  const legacyNotes=workbook&&workbook.values.length>projectDataColumns.length?[
    ['Keterangan minggu lalu',sourceText(workbook.values[31])],
    ['Keterangan saat ini',sourceText(workbook.values[32])],
  ].filter(([,value])=>value&&value!==detail.notes) as Array<[string,string]>:[];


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
    if(!draft||!catalog||!canManage||pending.current||guard.confirming) return;
    const validation=validateForm(event.currentTarget,draft,catalog,project);
    setErrors(validation);
    if(Object.keys(validation).length)return;
    if(!dirty){toView();return;}
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const updated=await api<ProjectRow>('/projects/'+project.id,'PATCH',draft);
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

  return <Dialog restoreFocus title={editing?'Ubah detail proyek':'Detail proyek'} className={'drawer project-drawer '+(editing?'project-drawer-edit':'project-drawer-view')} close={()=>guard.exit(close)}>
    {draft&&catalog ? <form className="project-drawer-form motion-project-mode" onSubmit={submit} noValidate>
      <div className="dialog-content">
        <ProjectFields draft={draft} errors={errors} catalog={catalog} disabled={busy} previous={project} nameField={nameField} update={update}
          onInvalidDate={(key,invalid)=>setInvalidDates(previous=>({...previous,[key]:invalid}))}/>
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
          ['Periode kontrak',detail.period||'—'],['Nilai kontrak keseluruhan',formatContractValue(detail.value)],
          ...(workbook?[
            ['Alias',workbookValue(3)],['Divisi',workbookValue(5)],['Subpilar',workbookValue(7)],['Unit pemegang proyek',workbookValue(29)],
          ] as Array<[string,ReactNode]>:[]),
        ]}/>
        {!workbook&&<section className="project-facts">
          <h3>Pendapatan 2026</h3>
          <dl className="detail-grid"><div><dt>Realisasi tahunan</dt><dd><strong>{project.actualAvailable?rupiah(project.actual):'Belum tersedia'}</strong>
            {project.actualAvailable&&project.planAvailable&&project.plan>0&&' · '+project.percent+'%'}</dd></div>
            <div><dt>Prognosa tahunan</dt><dd>{project.planAvailable?rupiah(project.plan):'Belum tersedia'}</dd></div></dl>
          {project.actualAvailable&&project.planAvailable&&project.plan>0&&<Meter value={project.percent}/>}
        </section>}
        {(workbook||portfolioPreview)&&<ProjectFinancePreview project={project}/>}
        <ProjectFacts title="Informasi tambahan" facts={[
          ['Sales',detail.sales||'—'],['Ketentuan penagihan',workbook&&/^[YN]$/i.test(detail.billing.trim())?'—':detail.billing||'—'],
          ['Jumlah sumber daya',detail.resourceCount===''?'—':detail.resourceCount],['Catatan SPK / PKS',detail.notes||'—'],...legacyNotes,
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
        {canManage&&<Button className="button primary" disabled={!catalog} onClick={()=>{setSavedId(null);baseline.current=projectDraft(project);setDraft(baseline.current)}}>Ubah detail</Button>}
      </div>
    </>}
    <DiscardProjectChanges name={detail.name} guard={guard}/>
  </Dialog>;
}
