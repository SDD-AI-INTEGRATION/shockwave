import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import {Button as UiButton} from './ui';
import { rupiahJuta } from '../../../packages/shared/money-display';
import { matchesSettingsSearch, SettingsSearch } from './settings-search';
import { NavIcon } from './nav-icon';
import { FilterChips } from './choice-bar';
import { defaultDocumentLogo } from './document-logo';
import { useProjectEditGuard } from './project-edit-guard';
import { ShellBack } from './shell-back';
import { FormField, TextInput, Textarea, Select } from './form-controls';
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, FileText, FolderOpen, Info, LockKeyhole, Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { actionStatuses, categoryOptions, contractAmount, formatContractValue, healthOptions, meetingReadiness, previousCondition, reviewText, type Meeting, type ProjectRow, type Review } from '../../../packages/shared/domain';
import { Button, api, FieldLabel, ConfirmDialog, DataTable, dateLabel, Dialog, ErrorBox, Heading, Meter, Pill, PendingButton, TableAction, type User } from './ui';
import { LoadingArea, useLoadingList } from './loading-list';
import { DateInput } from './date-input';
import { ActionMenu } from './action-menu';
import { DocumentPreview } from './document-workspace';
import { DocumentExport } from './document-export';
import { ExecutiveMemoContents, ExecutiveMemoControl, useExecutiveMemo } from './executive-memo';

function addDays(date:string,days:number){
  const day=new Date(date+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+days);
  return day.toISOString().slice(0,10);
}

function jakartaDate(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value).join('-');
}

function currentWeek(){
  const date=jakartaDate();
  const day=new Date(date+'T12:00:00Z').getUTCDay();
  return addDays(date,-((day+6)%7));
}

const meetingMonthLabels=new Intl.DateTimeFormat('id-ID',{month:'short',timeZone:'UTC'});
const meetingMonths=Array.from({length:12},(_,index)=>
  meetingMonthLabels.format(new Date(Date.UTC(2000,index,1))).toLowerCase());
function meetingSearchDate(query:string){
  const text=query.trim().toLowerCase();
  const iso=/^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(text);
  const numeric=/^(\d{1,2})\/(\d{1,2})\/([1-9]\d{3})$/.exec(text);
  const named=/^(\d{1,2})\s+([^\s]+)\s+([1-9]\d{3})$/.exec(text);
  let date=iso?.[0];
  if(numeric)date=numeric[3]+'-'+numeric[2].padStart(2,'0')+'-'+numeric[1].padStart(2,'0');
  if(named){
    const month=meetingMonths.indexOf(named[2])+1;
    if(month)date=named[3]+'-'+String(month).padStart(2,'0')+'-'+named[1].padStart(2,'0');
  }
  if(!date)return undefined;
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===date?date:undefined;
}

function timelineStart(){return addDays(currentWeek(),-14)}
function MeetingTimeline({rows,open,create}:{rows:Meeting[];open:(row:Meeting)=>void;create?:()=>void}){
  const [start,setStart]=useState(timelineStart);
  const today=jakartaDate();
  const weeks=Array.from({length:4},(_,index)=>addDays(start,index*7));
  return <UiCard layout="existing" className="panel padded timeline-card" aria-label="Linimasa rapat">
    <UiCardHeader as="div" layout="existing" className="split"><h2>Linimasa rapat</h2><div className="heading-actions">
      <UiButton type="button" className="icon-button" title="Periode sebelumnya" aria-label="Periode sebelumnya" onClick={()=>setStart(addDays(start,-28))}><ArrowLeft size={16}/></UiButton>
      <Button type="button" className="button" onClick={()=>setStart(timelineStart())}>Minggu ini</Button>
      <UiButton type="button" className="icon-button" title="Periode berikutnya" aria-label="Periode berikutnya" onClick={()=>setStart(addDays(start,28))}><ArrowRight size={16}/></UiButton>
    </div></UiCardHeader>
    <UiCardContent layout="existing"><div className="meeting-timeline" tabIndex={0} role="region" aria-label="Empat minggu linimasa rapat">{weeks.map(week=>{
      const next=addDays(week,7);
      const meetings=rows.filter(row=>row.date>=week&&row.date<next).sort((a,b)=>a.date.localeCompare(b.date));
      const current=today>=week&&today<next;
      return <article key={week} className={'meeting-week'+(current?' current-week':'')}>
        <div className="meeting-week-heading"><strong>{dateLabel(week,'short')} – {dateLabel(addDays(week,6),'short')}</strong>
          {current&&<Pill tone="blue">Minggu ini</Pill>}</div>
        {meetings.length?meetings.map(row=>{
          const stats=meetingReadiness(row);
          return <button key={row.id} type="button" className="meeting-week-entry" onClick={()=>open(row)}>
            <time dateTime={row.date}>{dateLabel(row.date)}</time><strong>{row.title}</strong>
            <span className="meeting-week-meta"><Pill tone={row.status==='final'?'green':'neutral'}>{row.status==='final'?'Final':'Draf'}</Pill>
              <small>{stats.reviewed}/{stats.total} proyek</small></span>
          </button>;
        }):<><p className="muted">Belum ada rapat tercatat</p>
          {current&&create&&<Button type="button" className="button compact" onClick={create}><Plus size={16}/> Buat rapat</Button>}</>}
      </article>;

    })}</div></UiCardContent>
  </UiCard>;
}

const reviewLabels:Record<Review['status'],string>={pending:'Belum ditinjau',updated:'Ada perubahan',none:'Tidak ada perubahan',source:'Arsip sumber'};
const reviewTones:Record<Review['status'],string>={pending:'amber',updated:'green',none:'violet',source:'neutral'};
const healthTones:Record<Review['health'],string>={'Belum dinilai':'neutral','On Track':'green','Needs Attention':'amber',Critical:'red'};
const legacyEdit=(user:User)=>['SUPER_ADMIN','ADMIN_PMO','MANAGER_PMO','NOTULIS'].includes(user.role);
const canEdit=(user:User)=>user.meetingPermissions?.update??legacyEdit(user);
type MeetingProjectOption=ProjectRow & {conclusion?:string};

function MeetingInformation({meeting,editable,put,notify,close}:{meeting:Meeting;editable:boolean;put:(meeting:Meeting)=>void;notify:(message:string)=>void;close:()=>void}){
  const [editing,setEditing]=useState(false);
  const [title,setTitle]=useState(meeting.title);
  const [notes,setNotes]=useState(meeting.notes);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const working=useRef(false);
  const openedVersion=useRef(meeting.version);
  const valid=Boolean(title.trim());
  const dirty=title.trim()!==meeting.title||notes.trim()!==meeting.notes;
  function edit(){
    setTitle(meeting.title);setNotes(meeting.notes);setError('');
    openedVersion.current=meeting.version;setEditing(true);
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(working.current||!valid||!dirty)return;
    working.current=true;setSaving(true);setError('');
    try{
      const updated=await api<Meeting>('/meetings/'+meeting.id,'PATCH',{title,notes,version:openedVersion.current});
      put(updated);setEditing(false);notify('Informasi rapat diperbarui.');
    }catch(failure){setError((failure as Error).message)}
    finally{working.current=false;setSaving(false)}
  }
  const info=<dl className="meeting-info-data">
    <div><dt>Tanggal</dt><dd>{dateLabel(meeting.date)}</dd></div>
    <div><dt>Judul</dt><dd>{meeting.title}</dd></div>
    <div><dt>Catatan</dt><dd className="pre-wrap">{meeting.notes||'—'}</dd></div>
  </dl>;
  return <Dialog title="Informasi rapat" className="meeting-form-dialog" restoreFocus close={()=>{if(!working.current)close()}}>
    {editing?<form onSubmit={save}>
      <UiDialogContent className="fields">
        <FormField label="Judul" required><TextInput autoFocus value={title} onChange={event=>setTitle(event.target.value)} maxLength={300} required readOnly={saving}/></FormField>
        <FormField label="Catatan"><Textarea grow="note" value={notes} onChange={event=>setNotes(event.target.value)} readOnly={saving}/></FormField>
        {error&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className="">
        <Button type="button" className="button" disabled={saving} onClick={()=>setEditing(false)}>Batal</Button>
        <PendingButton type="submit" className="button primary" disabled={!dirty||!valid} pending={saving?'Menyimpan informasi…':undefined}>Simpan</PendingButton>
      </UiDialogFooter>
    </form>:<>
      <UiDialogContent className="">{info}</UiDialogContent>
      {editable&&<UiDialogFooter className=""><Button type="button" className="button primary" onClick={edit}><Pencil size={16} aria-hidden="true"/> Edit</Button></UiDialogFooter>}
    </>}
  </Dialog>;
}

export function Meetings({user,projects,notify,onChange}: {user:User;projects:ProjectRow[];notify:(msg:string)=>void;onChange:(meetings:Meeting[])=>void}) {
  const {items:rows,setItems:setRows,loading,error:loadError,retry}=useLoadingList<Meeting>('/meetings',onChange);
  const [current,setCurrent]=useState('');
  const [focusProject,setFocusProject]=useState('');
  const [mode,setMode]=useState<'list'|'work'|'preview'>('list');
  const [creating,setCreating]=useState(false);
  const [meetingDate,setMeetingDate]=useState('');
  const [projectSelection,setProjectSelection]=useState<string[]>([]);
  const [projectQuery,setProjectQuery]=useState('');
  const [projectPillar,setProjectPillar]=useState('');
  const [projectStatus,setProjectStatus]=useState('');
  const [projectConclusion,setProjectConclusion]=useState('');
  const archiveSearch=useRef<HTMLInputElement>(null);
  const [editing,setEditing]=useState<Meeting|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [query,setQuery]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [invalidMeetingDate,setInvalidMeetingDate]=useState(false);
  const [deleteRow,setDeleteRow]=useState<Meeting|null>(null);
  const editable=canEdit(user);
  const canCreate=user.meetingPermissions?.create??legacyEdit(user);
  const canDelete=user.meetingPermissions?.delete??legacyEdit(user);
  const options=useLoadingList<MeetingProjectOption>('/meetings/project-options');
  const candidates=options.items.filter(project=>(!projectPillar||project.pillar===projectPillar)&&
    (!projectStatus||project.status===projectStatus)&&(!projectConclusion||project.conclusion===projectConclusion)&&
    matchesSettingsSearch(projectQuery,project.code,project.id,project.detail.name,project.detail.customer,project.detail.pm));
  const selectedProjects=new Set(projectSelection);
  const unavailable=projectSelection.filter(id=>!options.items.some(project=>project.id===id));
  function toggleProjects(ids:string[],selected:boolean){
    setProjectSelection(old=>selected?[...new Set([...old,...ids])]:old.filter(id=>!ids.includes(id)));
  }
  const saving=useRef(false);
  function openForm(row:Meeting|null){
    setEditing(row);
    setProjectSelection(row?.projects.map(project=>project.id)??[]);
    setProjectQuery('');setProjectPillar('');setProjectStatus('');setProjectConclusion('');
    setMeetingDate(row?.date??'');
    setInvalidMeetingDate(false);
    options.retry();
    setCreating(true);
    setError('');
  }

  function put(meeting:Meeting) {
    setRows(old=>{
      const updated=[meeting,...old.filter(row=>row.id!==meeting.id)].sort((a,b)=>b.date.localeCompare(a.date));
      queueMicrotask(()=>onChange(updated));
      return updated;
    });
  }
  function open(row:Meeting,view:'work'|'preview',projectId=''){setCurrent(row.id);setFocusProject(projectId);setMode(view);window.scrollTo(0,0)}
  function back(){setMode('list');setError('');window.scrollTo(0,0)}
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(saving.current||invalidMeetingDate||!projectSelection.length||unavailable.length>0||options.loading||options.error)return;
    const data={...Object.fromEntries(new FormData(e.currentTarget)),reviewProjectIds:projectSelection};
    saving.current=true;setBusy(true);setError('');
    try{
      const row=editing?await api<Meeting>('/meetings/'+editing.id,'PATCH',{...data,version:editing.version}):await api<Meeting>('/meetings','POST',data);
      put(row);setCreating(false);setEditing(null);
      if(!editing)open(row,'work');
      notify(editing?'Draf rapat diperbarui.':'Draf rapat dibuat.');
    }
    catch(e){setError((e as Error).message)}finally{saving.current=false;setBusy(false)}
  }
  async function remove(row:Meeting){
    setDeleteRow(null);setError('');
    try{await api('/meetings/'+row.id,'DELETE',{version:row.version});const updated=rows.filter(m=>m.id!==row.id);setRows(updated);onChange(updated);notify('Draf dihapus.')}
    catch(e){setError((e as Error).message)}
  }
  if(loading||loadError)return <>
    <Heading title="Rapat korporat"/>
    <LoadingArea message="Memuat daftar rapat…" error={loadError} retry={retry}/>
  </>;
  const selected=rows.find(row=>row.id===current);
  if(mode==='work'&&selected?.projects.length) return <Workspace key={selected.id} initialProject={focusProject} meeting={selected} history={rows} projects={options.items} user={user} put={put} back={back} preview={id=>open(selected,'preview',id)} notify={notify}/>;
  if(mode!=='list'&&selected) return <MeetingPreview meeting={selected} user={user} back={()=>selected.status==='final'||!selected.projects.length?back():open(selected,'work',focusProject)} reviewProject={id=>open(selected,'work',id)} put={put} notify={notify}/>;
  const dateReady=Boolean(meetingDate)&&!invalidMeetingDate;
  const queryDate=meetingSearchDate(query);
  const projectCodes=new Map(projects.map(project=>[project.id,project.code]));
  const matching=rows.filter(row=>(!statusFilter||row.status===statusFilter)&&(
    row.date===queryDate||
    matchesSettingsSearch(query,row.title,row.date,dateLabel(row.date),row.notulis,
      ...row.projects.flatMap(project=>[project.id,project.code??projectCodes.get(project.id),project.detail.name]))
  ));
  return <><Heading title="Rapat korporat" actions={<>
    <Button className="button" onClick={()=>{setStatusFilter('final');archiveSearch.current?.focus()}}><FolderOpen size={16}/> Arsip rapat</Button>
    {canCreate&&<Button className="button primary" onClick={()=>openForm(null)}><Plus size={17}/> Buat rapat</Button>}
  </>}/>
    {error&&!creating&&<ErrorBox message={error}/>}
    <MeetingTimeline rows={rows} open={row=>open(row,row.status==='final'?'preview':'work')} create={canCreate?()=>openForm(null):undefined}/>
    <UiCard layout="existing" className="panel"><UiCardHeader as="div" layout="existing" className="table-heading spaced"><h2>Daftar rapat</h2></UiCardHeader><UiCardContent layout="existing"><div className="standard-table-toolbar"><SettingsSearch inputRef={archiveSearch} label="Cari rapat" placeholder="Cari judul, tanggal, notulis, atau proyek" value={query} change={setQuery} count={matching.length} total={rows.length}/><div className="standard-table-filters"><FilterChips label="Status rapat" choices={[{id:'',label:'Semua'},{id:'draft',label:'Draf'},{id:'final',label:'Final'}]}
          value={statusFilter} onChange={setStatusFilter}/></div></div>
    <DataTable rows={matching} rowKey={row=>row.id} searchKey={query+'|'+statusFilter} columns={[
      {id:'date',label:'Tanggal',sort:r=>r.date,render:r=><strong>{dateLabel(r.date,'short')}</strong>},
      {id:'title',label:'Judul',sort:r=>r.title,render:r=><><button className="table-link" onClick={()=>open(r,r.status==='final'?'preview':'work')}>{r.title}</button><small className="block muted">{r.projects.length} proyek</small></>},
      {id:'status',label:'Status',sort:r=>r.status,render:r=><Pill tone={r.status==='final'?'green':'neutral'} dot>{r.status==='final'?'Final':'Draf'}</Pill>},
      {id:'review',label:'Tinjauan',sort:r=>r.projects.filter(p=>p.review.status!=='pending').length,render:r=>{const done=r.projects.filter(p=>p.review.status!=='pending').length;return <div className="meeting-meter"><small>{done} / {r.projects.length}</small>{r.status==='draft'&&r.projects.length>done&&<small>{r.projects.length-done} proyek belum ditinjau</small>}<Meter value={r.projects.length?100*done/r.projects.length:0}/></div>}},
      {id:'ref',label:'Referensi',sort:r=>r.previousDate??'',render:r=>dateLabel(r.previousDate,'short')},
      {id:'actions',label:'Tindakan',render:r=>{
        const final=r.status==='final';
        const stats=meetingReadiness(r);
        const preview=final||stats.ready;
        const reason=final?'Rapat final terkunci.':!canDelete?'Grup Anda tidak dapat menghapus rapat.':rows.some(row=>row.previousId===r.id)?'Rapat dipakai sebagai referensi.':rows.length<=1?'Rapat terakhir tidak dapat dihapus.':'';
        return <div className="row-actions">
          <TableAction label={final?'Lihat dokumen':stats.ready?'Tinjau dokumen':stats.reviewed?'Lanjutkan tinjauan':'Mulai tinjauan'} onClick={()=>open(r,preview?'preview':'work')}>
            {preview?<FileText size={17} aria-hidden="true"/>:<ClipboardCheck size={17} aria-hidden="true"/>}
          </TableAction>
          <ActionMenu compact label="Tindakan lainnya" items={[
            ...(!final?[
              {id:'preview',label:'Pratinjau dokumen',icon:<FileText size={16} aria-hidden="true"/>,run:()=>open(r,'preview')},
              {id:'edit',label:'Ubah rapat',icon:<Pencil size={16} aria-hidden="true"/>,disabled:!editable,run:()=>openForm(r)},
            ]:[]),
            {id:'delete',label:'Hapus draf',icon:<NavIcon name="trash"/>,disabled:Boolean(reason),disabledReason:reason,danger:true,run:()=>setDeleteRow(r)},
          ]}/>
        </div>;
      }},
    ]} empty="Belum ada rapat yang cocok."/></UiCardContent></UiCard>
    {creating&&<Dialog restoreFocus title={editing?'Ubah rapat':'Buat rapat'} className="meeting-form-dialog" close={()=>{if(!busy)setCreating(false)}}>
      <form onSubmit={create}>
        <UiDialogContent className="fields">
          <FormField label="Tanggal rapat" required><DateInput label="Tanggal rapat" name="date" value={meetingDate} onValue={setMeetingDate} onInvalidDraft={setInvalidMeetingDate} readOnly={Boolean(editing&&rows.some(row=>row.previousId===editing.id))} required/></FormField>
          <FormField label="Judul" required><TextInput name="title" placeholder="Tinjauan Portofolio November" defaultValue={editing?.title??'Rapat Korporat'} required maxLength={300}/></FormField>
          <FormField label="Notulis"><TextInput name="notulis" defaultValue={editing?.notulis} maxLength={150}/></FormField>
          <FormField label="Catatan"><Textarea name="notes" grow="note" placeholder="Bahas persiapan UAT dan risiko jadwal." defaultValue={editing?.notes}/></FormField>
          <fieldset className="meeting-project-picker">
            <legend><FieldLabel label="Proyek yang ditinjau" required/></legend>
            <TextInput type="search" aria-label="Cari proyek" placeholder="Cari nama, kode, pelanggan, atau PM…" value={projectQuery} onChange={e=>setProjectQuery(e.target.value)}/>
            <div className="field-grid">
              {([
                ['Pilar','pillar',projectPillar,setProjectPillar],['Status','status',projectStatus,setProjectStatus],
                ['Conclusion','conclusion',projectConclusion,setProjectConclusion],
              ] as const).map(([label,key,value,change])=><FormField label={label} key={key}><Select value={value} onChange={e=>change(e.target.value)}>
                <option value="">Semua</option>{[...new Set(options.items.map(item=>item[key]).filter(Boolean))].sort().map(item=><option key={item}>{item}</option>)}
              </Select></FormField>)}
            </div>
            <div className="split"><span role="status">{projectSelection.length} proyek dipilih · {candidates.length} cocok</span>
              <div className="heading-actions">
                <Button type="button" className="button compact" disabled={busy||!candidates.some(project=>!selectedProjects.has(project.id))}
                  onClick={()=>toggleProjects(candidates.map(project=>project.id),true)}>Tambah semua hasil</Button>
                <Button type="button" className="button compact" disabled={busy||!candidates.some(project=>selectedProjects.has(project.id))}
                  onClick={()=>toggleProjects(candidates.map(project=>project.id),false)}>Keluarkan semua hasil</Button>
              </div>
            </div>
            {!options.loading&&!options.error&&unavailable.length>0&&<div className="split">
              <span>Proyek sudah tidak tersedia · {unavailable.join(', ')}</span>
              <Button type="button" className="button compact" disabled={busy} onClick={()=>toggleProjects(unavailable,false)}>Keluarkan dari pilihan</Button>
            </div>}
            {options.loading||options.error?<LoadingArea message="Memuat daftar proyek…" error={options.error} retry={options.retry}/>:
              <div className="meeting-project-results">{candidates.length?candidates.map(project=><label key={project.id} className="check">
                <input data-slot="checkbox" type="checkbox" disabled={busy} checked={selectedProjects.has(project.id)} onChange={e=>toggleProjects([project.id],e.target.checked)}/>
                <span><strong>{project.detail.name}</strong><small className="block muted">{project.code||project.id} · {project.pillar} · {project.status}{project.conclusion&&' · '+project.conclusion}</small></span>
              </label>):<p className="muted">Tidak ada proyek yang cocok.</p>}</div>}
          </fieldset>
          {error&&<ErrorBox message={error}/>}
        </UiDialogContent>
        <UiDialogFooter className=""><Button className="button" type="button" disabled={busy} onClick={()=>setCreating(false)}>Batal</Button><PendingButton type="submit" className="button primary" disabled={!dateReady||!projectSelection.length||unavailable.length>0||options.loading||Boolean(options.error)} pending={busy?'Menyimpan rapat…':undefined}>{editing?'Simpan perubahan':'Buat rapat'}</PendingButton></UiDialogFooter>
      </form>
    </Dialog>}
    {deleteRow&&<ConfirmDialog title="Hapus draf rapat" object={deleteRow.title} consequence="Draf dan seluruh tinjauan proyek dalam rapat ini akan dihapus." confirmLabel="Hapus draf" deleteAction onCancel={()=>setDeleteRow(null)} onConfirm={()=>remove(deleteRow)}/>}
  </>;
}

function Workspace({meeting,history,projects,initialProject,user,put,back,preview,notify}: {meeting:Meeting;history:Meeting[];projects:MeetingProjectOption[];initialProject:string;user:User;put:(m:Meeting)=>void;back:()=>void;preview:(id:string)=>void;notify:(text:string)=>void}) {
  const portfolio=new Map(projects.map(project=>[project.id,project]));
  const isRed=(id:string)=>{
    const project=portfolio.get(id);
    return /^merah$/i.test(project?.conclusion?.trim()??'');
  };
  const firstRed=meeting.projects.findIndex(project=>isRed(project.id));
  const [index,setIndex]=useState(()=>{
    const selected=meeting.projects.findIndex(project=>project.id===initialProject);
    return selected>=0?selected:Math.max(0,firstRed);
  });
  const [filter,setFilter]=useState(()=>!initialProject&&firstRed>=0?'red':'all');
  const [query,setQuery]=useState('');
  const [error,setError]=useState('');
  const [info,setInfo]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [saveState,setSaveState]=useState('');
  const [conflict,setConflict]=useState(false);
  const project=meeting.projects[index]??meeting.projects[0];
  const [current,setCurrent]=useState<Review>(project.review);
  const projectHeading=useRef<HTMLHeadingElement>(null);
  const historyEntries=history.filter(row=>row.date<meeting.date)
    .sort((a,b)=>b.date.localeCompare(a.date))
    .flatMap(row=>{
      const item=row.projects.find(entry=>entry.id===project.id&&entry.review.status!=='pending');
      if(!item)return [];
      const text=reviewText(item.review,item.previousText).trim();
      const health=item.review.status==='none'?previousCondition(item):item.review.health;
      return [{id:row.id,title:row.title,date:row.date,text,health,unchanged:item.review.status==='none'}];
    }).slice(0,4);
  const previousHealth=previousCondition(project);
  const conditionChanged=current.status==='updated'&&current.health!==previousHealth;
  const conditionTone=healthTones[current.health];
  const latest = useRef(meeting);
  const path='/meetings/'+meeting.id;
  useEffect(()=>{latest.current=meeting},[meeting]);
  const readiness=meetingReadiness(meeting);
  const own=user.role==='PM'&&project.detail.pm.trim().toLowerCase()===user.name.trim().toLowerCase();
  const editable=meeting.status==='draft'&&(canEdit(user)||!user.meetingPermissions&&own);
  const dirty=current!==project.review && saveState!=='Tersimpan';
  const working=useRef(false);
  const revision=useRef(0);
  const guard=useProjectEditGuard(dirty,()=>working.current,()=>{});
  function update(input:Partial<Review>) {
    revision.current++;
    setCurrent(value=>({...value,...input,status:'updated'}));
    if(!working.current)setSaveState('Perubahan belum disimpan');
    setError('');
  }
  async function save(review=current,force=false){
    if(!editable||working.current)return false;
    if(!force&&!dirty)return true;
    const at=revision.current;
    working.current=true;setSaveState('Menyimpan…');setError('');setConflict(false);
    try{
      const result=await api<Meeting>(path+'/projects/'+project.id,'PATCH',{version:latest.current.version,review});
      latest.current=result;put(result);
      if(revision.current!==at){
        setSaveState('Perubahan belum disimpan');
        return false;
      }
      setCurrent(result.projects.find(row=>row.id===project.id)?.review??review);
      setSaveState('Tersimpan');
      return true;
    } catch(e){setSaveState('Gagal menyimpan');setError((e as Error).message);setConflict((e as Error).message.includes('diubah pengguna lain'));return false}
    finally{working.current=false}
  }
  useEffect(()=>{
    if(!editable||!dirty||guard.confirming||saveState==='Gagal menyimpan'||saveState==='Menyimpan…'||saveState.startsWith('Versi server')) return;
    const timer=setTimeout(()=>void save(),1500);
    return ()=>clearTimeout(timer);
  },[current,dirty,editable,saveState,guard.confirming]);
  async function reloadLatest() {
    try {
      const fresh=(await api<Meeting[]>('/meetings')).find(row=>row.id===meeting.id);
      if(!fresh) {setError('Draf rapat sudah tidak tersedia.');return;}
      latest.current=fresh;
      put(fresh);
      if(fresh.status==='final'){preview(project.id);return;}
      setConflict(false);setError('');setSaveState('Versi server dimuat. Isian Anda siap disimpan kembali.');
    } catch(e) {setError((e as Error).message)}
  }
  async function move(next:number){
    if(next===index||next<0||next>=meeting.projects.length||working.current)return;
    if(dirty&&!await save())return;
    setIndex(next);setCurrent(latest.current.projects[next].review);setSaveState('');setError('');
    requestAnimationFrame(()=>projectHeading.current?.focus());
  }
  async function leave(action:()=>void){if(!working.current&&(!dirty||await save()))action()}
  async function unchanged(){setConfirm(false);if(await save({...current,status:'none'},true))notify('Proyek ditandai tanpa perubahan.')}
  function markUnchanged(){
    if(current.status==='none'||working.current)return;
    const hasDraft=current.summary.trim()||current.items.some(item=>item.text.trim())||
      current.actions.some(action=>!action.carried&&(action.text.trim()||action.pic.trim()||action.due))||
      (current.health!=='Belum dinilai'&&current.health!==previousCondition(project));
    if(hasDraft)setConfirm(true);else void unchanged();
  }
  const updatesPanel=useRef<HTMLDivElement>(null);
  const actionsPanel=useRef<HTMLDivElement>(null);
  const newCard=useRef<'update'|'action'>();
  useLayoutEffect(()=>{
    if(!newCard.current)return;
    const panel=newCard.current==='update'?updatesPanel:actionsPanel;
    newCard.current=undefined;
    Array.from(panel.current?.querySelectorAll('textarea')??[]).at(-1)?.focus();
  },[current.items.length,current.actions.length]);

  function addCard(kind:'update'|'action',clickCount:number){
    if(!editable||clickCount>1)return;
    newCard.current=kind;
    if(kind==='update')update({items:[...current.items,{category:categoryOptions[0],text:''}]});
    else update({actions:[...current.actions,{text:'',pic:'',due:'',status:'Belum dimulai'}]});
  }
  return <>
    <ShellBack label="Daftar rapat" onClick={()=>leave(back)}/><div className="back-line"><span role="status" className="muted">{saveState}</span></div>
    <Heading title={meeting.title} description={<>{dateLabel(meeting.date)} <Pill>Draf</Pill></>} actions={<><Button type="button" className="button" onClick={()=>leave(()=>setInfo(true))}><Info size={16} aria-hidden="true"/> Informasi rapat</Button><Button className="button primary" disabled={saveState==='Menyimpan…'} onClick={()=>leave(()=>preview(project.id))}><FileText size={16}/> Pratinjau dokumen</Button></>}/>
    <UiCard layout="existing" className="panel padded review-progress"><UiCardContent layout="existing"><div><h2>{readiness.reviewed} dari {readiness.total} proyek ditinjau</h2><div className="heading-actions">{readiness.ready?<Pill dot tone="green">Siap difinalkan</Pill>:readiness.incomplete.length>0&&
      <Pill dot tone="amber">{readiness.incomplete.length} perlu dilengkapi</Pill>}<strong>{readiness.total?Math.round(100*readiness.reviewed/readiness.total):0}%</strong></div></div>
    <Meter value={readiness.total?100*readiness.reviewed/readiness.total:0}/></UiCardContent></UiCard>
    {error&&<ErrorBox message={error}/>}
    {conflict&&<div className="heading-actions conflict-actions"><Button className="button" onClick={reloadLatest}>Muat versi terbaru, pertahankan isian</Button></div>}
    <div className="review-layout">
    <UiCard as="aside" layout="existing" className="panel review-queue">
      <UiCardHeader as="div" layout="existing" className="split"><h3 tabIndex={-1}>Antrean proyek</h3><span className="muted review-count">{readiness.reviewed}/{readiness.total}</span></UiCardHeader>
      <UiCardContent layout="existing"><label className="search-box"><Search size={15}/><TextInput placeholder="Cari proyek…" aria-label="Cari proyek dalam antrean" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <div className="chips">{[['red','Merah',meeting.projects.filter(p=>isRed(p.id)).length],['all','Semua',readiness.total],['pending','Belum',readiness.pending.length],['updated','Ada perubahan',readiness.updated],['none','Tidak ada perubahan',readiness.unchanged]].map(([key,label,count])=><button key={key} onClick={()=>setFilter(String(key))} aria-pressed={filter===key} className={'chip '+(filter===key?'selected':'')}>{label}<span>{count}</span></button>)}</div>
      <div className="queue-list">{meeting.projects.map((p,i)=>({p,i})).filter(({p})=>(filter==='all'||filter===p.review.status||filter==='red'&&isRed(p.id))&&p.detail.name.toLowerCase().includes(query.toLowerCase())).map(({p,i})=>
        <button key={p.id} aria-current={i===index?'true':undefined} className={i===index?'current':undefined} data-reviewed={p.review.status!=='pending'} onClick={()=>move(i)}>
          {p.review.status==='pending'?<i className="review-dot" aria-hidden="true"/>:<Check className="review-check" size={15} aria-hidden="true"/>}<span><strong>{p.detail.name}</strong><small>{reviewLabels[p.review.status]}{isRed(p.id)&&' · Merah'}</small></span>
        </button>)}</div></UiCardContent>
    </UiCard>
    <UiCard as="aside" layout="existing" className="panel padded reference-panel" aria-label="Rapat sebelumnya">
      <UiCardHeader as="h3" layout="existing">Riwayat peninjauan</UiCardHeader>
      <UiCardContent layout="existing">{historyEntries.length?historyEntries.slice(0,3).map((entry,index)=>{
        const older=historyEntries[index+1];
        const same=entry.unchanged||Boolean(entry.text&&older&&entry.text.replace(/\s+/g,' ')===older.text.replace(/\s+/g,' ')&&entry.health===older.health);
        return <section key={entry.id} className="review-history-entry">
          <h4>{entry.title}</h4>
          <p>{dateLabel(entry.date,'short')} · <Pill tone={healthTones[entry.health]}>{entry.health}</Pill></p>
          {same&&<Pill tone="violet">Sama dengan sebelumnya</Pill>}
          <p className="pre-wrap">{entry.text||'Belum ada catatan.'}</p>
        </section>;
      }):<p className="pre-wrap">{project.previousText||'Belum ada riwayat untuk proyek ini.'}</p>}
      <h3>Perubahan minggu ini</h3>
      {conditionChanged&&<div className="review-condition" role="status"><small>Kondisi berubah</small><span>{previousHealth} <ArrowRight size={14}/> <Pill tone={conditionTone} dot>{current.health}</Pill></span></div>}
      {current.status==='updated'?<p className="pre-wrap">{reviewText({...current,health:'Belum dinilai'},project.previousText)||'Belum ada uraian.'}</p>:<p><Pill tone={reviewTones[current.status]}>{reviewLabels[current.status]}</Pill></p>}</UiCardContent>
    </UiCard>
    <UiCard layout="existing" className="panel review-editor"><UiCardContent layout="existing"><div className="review-editor-body"><div className="padded"><Pill tone={current.status==='updated'?'green':current.status==='none'?'violet':'neutral'}>{reviewLabels[current.status]}</Pill><h2 className="space-small" ref={projectHeading} tabIndex={-1}>{project.detail.name}</h2><p className="muted project-lock"><LockKeyhole size={13}/> {project.detail.customer||'—'} · PM {project.detail.pm||'—'} · {project.id}</p><dl className="detail-grid review-contract">{[['Periode',project.detail.period],['Nilai kontrak',contractAmount(project.detail.value)===null?formatContractValue(project.detail.value):rupiahJuta(contractAmount(project.detail.value))],['Sales',project.detail.sales],['Catatan SPK / PKS',project.detail.notes]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl></div>
    <div className="padded form-section fields"><div className="split"><h3>Ringkasan status</h3>{editable&&<Button className="button review-unchanged" aria-pressed={project.review.status==='none'}
      onClick={markUnchanged} disabled={current.status==='none'||saveState==='Menyimpan…'}><Check size={16} aria-hidden="true"/> Tidak ada perubahan</Button>}</div><label>Kondisi<Select searchable searchLabel="Kondisi" value={current.health} onChange={e=>update({health:e.target.value as Review['health']})} disabled={!editable}>{healthOptions.map(option=><option key={option}>{option}</option>)}</Select></label><label>Ringkasan<Textarea grow="paragraph" maxLength={16000} placeholder="Pengujian selesai. UAT dijadwalkan pada 27 November." value={current.summary} onChange={e=>update({summary:e.target.value})} readOnly={!editable}/><small className="muted">{current.summary.length} karakter</small></label></div>
    <div className="padded form-section fields" ref={updatesPanel}><div className="split"><h3>Pembaruan proyek</h3>{editable&&<Button type="button" className="button compact" onMouseDown={event=>{if(event.detail>1)event.preventDefault()}} onClick={event=>addCard('update',event.detail)}><Plus size={15} aria-hidden="true"/> Tambah pembaruan</Button>}</div>{current.items.length===0&&<p className="muted">Belum ada pembaruan.</p>}{current.items.map((item,i)=><div className="row-editor fields" key={i}><label>Kategori<Select searchable searchLabel="Kategori" value={item.category} onChange={e=>update({items:current.items.map((v,n)=>n===i?{...v,category:e.target.value as typeof item.category}:v)})} disabled={!editable}>{categoryOptions.map(v=><option key={v}>{v}</option>)}</Select></label><label>Uraian<Textarea placeholder="Konfirmasi jadwal pengujian dengan pelanggan" value={item.text} readOnly={!editable} onChange={e=>update({items:current.items.map((v,n)=>n===i?{...v,text:e.target.value}:v)})}/></label>{editable&&<button className="subtle-button danger-text" onClick={()=>update({items:current.items.filter((_,n)=>n!==i)})}><NavIcon name="trash"/> Hapus</button>}</div>)}</div>
    <div className="padded form-section fields" ref={actionsPanel}><div className="split"><h3>Tindak lanjut</h3>{editable&&<Button type="button" className="button compact" onMouseDown={event=>{if(event.detail>1)event.preventDefault()}} onClick={event=>addCard('action',event.detail)}><Plus size={15} aria-hidden="true"/> Tambah tindak lanjut</Button>}</div>{current.actions.length===0&&<p className="muted">Belum ada tindak lanjut.</p>}{current.actions.map((item,i)=>{
      function edit(values:Partial<typeof item>){update({actions:current.actions.map((v,n)=>n===i?{...v,...values,carried:false}:v)})}
      return <div className="row-editor field-grid" key={i}><label className="span-full">Uraian<Textarea placeholder="Konfirmasi jadwal pengujian dengan pelanggan" value={item.text} readOnly={!editable} onChange={e=>edit({text:e.target.value})}/></label><label>PIC<TextInput placeholder="Dimas Saputra" value={item.pic} readOnly={!editable} onChange={e=>edit({pic:e.target.value})}/></label><label>Target<DateInput label="Target" value={item.due} readOnly={!editable} onValue={due=>edit({due})}/></label><label>Status<Select searchable searchLabel="Status" value={item.status} disabled={!editable} onChange={e=>edit({status:e.target.value as typeof item.status})}>{actionStatuses.map(v=><option key={v}>{v}</option>)}</Select></label>{editable&&<button className="subtle-button danger-text" onClick={()=>update({actions:current.actions.filter((_,n)=>n!==i)})}><NavIcon name="trash"/> Hapus</button>}</div>
    })}</div>
    </div><div className="padded editor-footer"><div className="heading-actions review-navigation"><Button className="button" disabled={index===0||saveState==='Menyimpan…'} onClick={()=>move(index-1)}><ArrowLeft size={15}/> Sebelumnya</Button><Button className="button" disabled={index===meeting.projects.length-1||saveState==='Menyimpan…'} onClick={()=>move(index+1)}>Berikutnya <ArrowRight size={15}/></Button></div><div className="heading-actions review-save-actions">{editable&&<PendingButton className="button" disabled={!dirty} pending={saveState==='Menyimpan…'?saveState:undefined} onClick={()=>save()}>{saveState==='Gagal menyimpan'?'Coba simpan lagi':'Simpan'}</PendingButton>}{editable&&<Button className="button primary" disabled={index===meeting.projects.length-1||saveState==='Menyimpan…'} onClick={()=>move(index+1)}>Simpan &amp; lanjut <ArrowRight size={15}/></Button>}</div></div></UiCardContent></UiCard>
    </div>
    {guard.confirming&&<ConfirmDialog title="Buang perubahan tinjauan" object={project.detail.name}
      consequence="Isian terbaru yang belum tersimpan akan dibuang." cancelLabel="Lanjutkan edit" confirmLabel="Buang perubahan" danger
      onCancel={guard.continueEditing} onConfirm={guard.discardChanges}/>}
    {confirm&&<ConfirmDialog title="Tandai tanpa perubahan" object={project.detail.name} consequence="Isian pembaruan akan dihapus. Tindak lanjut bawaan tetap tersimpan." confirmLabel="Tandai tanpa perubahan" onConfirm={unchanged} onCancel={()=>setConfirm(false)}/>}
    {info&&<MeetingInformation meeting={meeting} editable={canEdit(user)} put={next=>{
      latest.current=next;put(next);setCurrent(next.projects[index].review);
    }} notify={notify} close={()=>setInfo(false)}/>}
  </>;
}

function ReviewBadges({project,legacy}: {project:Meeting['projects'][number];legacy:boolean}){
  const {review}=project;
  const health=review.status==='none'?previousCondition(project):review.health;
  return <div className={legacy?'preview-status-badges':'document-review-status'}>
    <Pill tone={reviewTones[review.status]} dot>{legacy&&review.status==='none'?'Sama / belum ada update':legacy&&review.status==='updated'?'Pembaruan':reviewLabels[review.status]}</Pill>
    {(review.status==='updated'||review.status==='none')&&health!=='Belum dinilai'&&<Pill tone={healthTones[health]}>{health}</Pill>}
  </div>;
}

function MeetingPreview({meeting,user,back,reviewProject,put,notify}:{
  meeting:Meeting;user:User;back:()=>void;reviewProject:(id:string)=>void;put:(m:Meeting)=>void;notify:(text:string)=>void;
}) {
  const [kind,setKind]=useState('summary');
  const [confirm,setConfirm]=useState(false);
  const [error,setError]=useState('');
  const [finalizing,setFinalizing]=useState(false);
  const [finalizeError,setFinalizeError]=useState('');
  const working=useRef(false);
  function closeConfirmation(){
    if(!working.current){setConfirm(false);setFinalizeError('')}
  }
  const stats=meetingReadiness(meeting);
  const [info,setInfo]=useState(false);
  const final=meeting.status==='final';
  const legacy=final&&!meeting.finalizedWithoutSourceVerification;
  const executive=useExecutiveMemo(meeting);
  const memo=final&&executive.state.status==='ready'&&executive.state.memo.sourceVersion===meeting.version?executive.state.memo:null;
  const showMemo=Boolean(memo&&kind==='memo');
  const title=showMemo?'Memo Eksekutif':'Ringkasan Rapat Korporat';
  const metadata=[meeting.title,dateLabel(meeting.date),
    ...(meeting.notulis?['Notulis: '+meeting.notulis]:[]),
    ...(meeting.notes?[meeting.notes]:[])];
  const tableHead=['No','Proyek','Tindak lanjut rapat lalu','Status & tindak lanjut s.d. '+dateLabel(meeting.date,'short')];
  const projectNotes=(p:Meeting['projects'][number])=>[
    [p.code,p.detail.name].filter(Boolean).join(' · '),'Pelanggan: '+(p.detail.customer||'—'),'Periode: '+(p.detail.period||'—'),'PM: '+(p.detail.pm||'—'),
    'Nilai: '+formatContractValue(p.detail.value),'Penagihan: '+(p.detail.billing||'—'),...(legacy&&p.verification?['Perlu verifikasi']:[]),
  ].join('\n');
  const reviewBody=(p:Meeting['projects'][number])=>p.review.status==='updated'?reviewText({...p.review,health:'Belum dinilai'},p.previousText):reviewText(p.review,p.previousText);
  const paper=useRef<HTMLElement>(null);
  async function finalize(){
    if(working.current||!stats.ready||final||!canEdit(user)||user.approvalAccess===false)return;
    working.current=true;setFinalizing(true);setFinalizeError('');
    try{
      put(await api<Meeting>('/meetings/'+meeting.id+'/finalize','POST',{version:meeting.version}));
      setConfirm(false);notify('Rapat difinalkan dan dikunci.');
    }catch(e){setFinalizeError((e as Error).message)}
    finally{working.current=false;setFinalizing(false)}
  }
  return <div className="print-scope">
    <ShellBack label={final?'Daftar rapat':'Ruang kerja'} onClick={back}/>
    <div className="no-print"><Heading title="Pratinjau dokumen" actions={<Button type="button" className="button" onClick={()=>setInfo(true)}><Info size={16} aria-hidden="true"/> Informasi rapat</Button>} description={<>{dateLabel(meeting.date)} <Pill tone={final?'green':'neutral'} dot>{final?'Final':'Draf'}</Pill></>}/></div>
    {error&&<ErrorBox message={error}/>}
    <div className="preview-layout meeting-preview-layout">
      <DocumentPreview key={title} paper={paper} toolbar={memo?<div className="document-switch" role="group" aria-label="Jenis dokumen">
          <button type="button" aria-pressed={!showMemo} onClick={()=>setKind('summary')}>Tabel ringkasan</button>
          <button type="button" aria-pressed={showMemo} onClick={()=>setKind('memo')}>Memo eksekutif</button>
        </div>:undefined} actions={<DocumentExport paper={paper} name={'Rapat-'+meeting.date+'-'+(showMemo?'Memo':'Ringkasan')} onError={setError}/>}>
        <article ref={paper} className={'paper'+(legacy?'':' formal-paper')}>
          <img className="paper-logo" src={defaultDocumentLogo} alt="Swadharma Duta Data"/>
          <h2>{title}</h2>
          <div className="paper-meta">{metadata.map((line,i)=><p key={i}>{line}</p>)}</div>
          {showMemo&&memo?<ExecutiveMemoContents memo={memo} meeting={meeting}/>:
            <table className="meeting-paper-table"><thead><tr>{tableHead.map(label=><th key={label}>{label}</th>)}</tr></thead>
              <tbody>{meeting.projects.map(p=><tr key={p.id}><td>{p.number}</td><td>{projectNotes(p)}</td><td>{p.previousText||'—'}</td>
                <td><ReviewBadges project={p} legacy={legacy}/><p className="pre-wrap">{reviewBody(p)}</p></td></tr>)}</tbody></table>}
          <footer className="paper-footer">Dokumen internal PMO · {final?'Final':'Draf'}</footer>
        </article>
      </DocumentPreview>
      <UiCard as="aside" layout="existing" className="panel padded no-print readiness-panel">
        <UiCardHeader as="div" layout="existing" className="split"><h2>Kesiapan dokumen</h2><Pill tone={final||stats.ready?'green':'amber'}>{final?'Dikunci':stats.ready?'Siap':'Belum siap'}</Pill></UiCardHeader>
        <UiCardContent layout="existing"><p className="readiness-metric"><strong>{stats.reviewed}/{stats.total}</strong> proyek ditinjau</p>
        <Meter value={stats.total?100*stats.reviewed/stats.total:0}/>
        {!final&&!stats.ready&&<div className="readiness-group">
          {!stats.total&&<p className="muted">Belum ada proyek untuk ditinjau.</p>}
          {stats.pending.length>0&&<details open><summary>{stats.pending.length} belum ditinjau</summary><ul>{stats.pending.map(p=><li key={p.id}><button className="table-link" onClick={()=>reviewProject(p.id)}>{p.label}</button></li>)}</ul></details>}
          {stats.incomplete.length>0&&<details open><summary>{stats.incomplete.length} perlu dilengkapi</summary><ul>{stats.incomplete.map(p=><li key={p.id}><button className="table-link" onClick={()=>reviewProject(p.id)}>{p.label}</button><small className="block muted">{p.problems.join(' ')}</small></li>)}</ul></details>}
        </div>}
        {final&&<ExecutiveMemoControl state={executive.state} sending={executive.sending} canGenerate={canEdit(user)}
          refresh={executive.refresh} generate={async()=>{if(await executive.generate()){setKind('memo');notify('Memo eksekutif tersedia.')}}}/>}
        {!final&&canEdit(user)&&<>
          <Button className="button primary space-top" disabled={!stats.ready||finalizing||user.approvalAccess===false} onClick={()=>setConfirm(true)}><LockKeyhole size={15}/> Finalkan rapat</Button>
          {user.approvalAccess===false&&<p className="muted space-small">Finalisasi memerlukan hak persetujuan.</p>}
          {!stats.ready&&<p className="muted space-small">Selesaikan seluruh tinjauan proyek sebelum finalisasi.</p>}
        </>}</UiCardContent>
      </UiCard>
    </div>
    {info&&<MeetingInformation meeting={meeting} editable={!final&&canEdit(user)} put={put} notify={notify} close={()=>setInfo(false)}/>}
    {confirm&&<ConfirmDialog title="Finalkan rapat" object={meeting.title}
      consequence="Seluruh tinjauan proyek akan dikunci. Dokumen rapat menjadi arsip final."
      confirmLabel="Finalkan rapat" pending={finalizing?'Memfinalkan rapat…':undefined} error={finalizeError}
      onCancel={closeConfirmation} onConfirm={()=>void finalize()}/>}
  </div>;
}
