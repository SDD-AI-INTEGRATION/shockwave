import {DialogContent as UiDialogContent,Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogFooter as UiDialogFooter} from './restyle-components';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Signature } from './signature';
import { lessonAnswers, lessonCounts, lessonDataSchema, lessonDateValid, lessonDateLabel, lessonFinalErrors, lessonSeed, lessonToday,
  moveLessonEntry, moveLessonQuestion, type LessonCategory, type LessonData, type LessonIndex, type LessonItem,
  type LessonProject, type LessonRecord, type LessonStatus, type LessonWrite } from '../../../packages/shared/lesson-learned';
import { Button, ConfirmDialog, Dialog, Empty, ErrorBox, Heading, Meter, PendingStatus, Pill, api, ApiError, dateLabel, type User } from './ui';
import { TextInput, Textarea, FieldLabel, FormField, Select } from './form-controls';
import { DateInput } from './date-input';
import { SearchableSelect } from './search-select';
import { DocumentWorkspace, DocumentEditorFooter, DocumentPreview } from './document-workspace';
import { useProjectEditGuard } from './project-edit-guard';
import { DownloadMenu, type DownloadFormat } from './download-menu';
import { SessionDocumentLogo, useDocumentLogo } from './document-branding';
import { printDocument } from './document-export';
import { downloadLesson, LessonPaper } from './lesson-learned-document';
import { NavIcon } from './nav-icon';
import { ArrowDown, ArrowUp, ArrowRightLeft, ChevronDown, FileText, FolderOpen, Pencil, Plus, RotateCcw } from 'lucide-react';

import { ActionMenu } from './action-menu';
import { LoadingArea } from './loading-list';
import { matchesSettingsSearch, SettingsSearch } from './settings-search';
import './lesson-learned.css';

const endpoint='/documents/lesson-learned';
const answerSymbols={YES:String.fromCharCode(0x2713),NO:String.fromCharCode(0x2715),NA:String.fromCharCode(0x2212)};
const answerLabels={YES:'Ya',NO:'Tidak',NA:'N/A'};
const statusLabel=(status:LessonStatus)=>status==='FINAL'?'Terbit':'Draf';
const blank=():LessonData=>({
  projectId:'',projectName:'',preparedByName:'',projectManagerName:'',documentDate:lessonToday(),place:'',signatureMode:'manager',numberMode:'Otomatis',number:'',categories:lessonSeed(),description:'',layout:{font:'Arial',size:11,margin:25.4,showLogo:false},
});
type EditorState={id:string;data:LessonData;record?:LessonRecord;initial:LessonData};
type Confirmation={title:string;object:string;consequence:string;label:string;run:()=>void;danger?:boolean};
const canCreate=(user:User)=>user.lessonPermissions?.create??user.role!=='VIEWER';
const errorMessage=(error:unknown)=>(error as Error).message||'Terjadi kesalahan. Coba lagi.';

export function LessonLearned({user,notify}:{user:User;notify:(message:string)=>void}){
  const [index,setIndex]=useState<LessonIndex>();
  const [editor,setEditor]=useState<EditorState|undefined>(()=>{
    if(!canCreate(user))return undefined;
    const data=blank();
    return {id:crypto.randomUUID(),data,initial:data};
  });
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const active=useRef(false);
  const request=useRef(false);
  const [remove,setRemove]=useState<LessonIndex['records'][number]>();
  const [removeError,setRemoveError]=useState('');
  const [archiveOpen,setArchiveOpen]=useState(false);
  const canDelete=user.lessonPermissions?.delete??user.role==='SUPER_ADMIN';
  const [query,setQuery]=useState('');

  async function load(){
    if(request.current)return;
    request.current=true;
    setBusy('Memuat dokumen…');setError('');
    try{
      const result=await api<LessonIndex>(endpoint);
      if(active.current)setIndex(result);
    }catch(error){if(active.current)setError(errorMessage(error))}
    finally{request.current=false;if(active.current)setBusy('')}
  }
  useEffect(()=>{
    active.current=true;void load();
    return ()=>{active.current=false};
  },[]);
  function start(){
    const data=blank();
    setEditor({id:crypto.randomUUID(),data,initial:data});
  }
  async function open(id:string){
    if(request.current)return;
    request.current=true;
    setError('');setBusy('Membuka dokumen…');
    try{
      const record=await api<LessonRecord>(endpoint+'/'+id);
      if(active.current){setEditor({id,data:record.data,initial:record.data,record});setArchiveOpen(false)}
    }catch(error){if(active.current)setError(errorMessage(error))}
    finally{request.current=false;if(active.current)setBusy('')}
  }
  function showArchive(){
    setArchiveOpen(true);
    void load();
  }
  if(editor&&!index)return <section className="lesson-module"><Heading title="Lesson Learned"/>
    {error?<><ErrorBox message={error}/><Button className="button" onClick={()=>void load()}>Coba lagi</Button></>:<PendingStatus message="Memuat proyek dan dokumen…"/>}
  </section>;
  const allRecords=index?.records??[];
  const records=allRecords.filter(row=>matchesSettingsSearch(query,row.projectName,row.preparedByName,row.documentDate,
    lessonDateLabel(row.documentDate),statusLabel(row.status),dateLabel(row.updatedAt,'short'),row.number));

  function renderArchive(openRecord:(id:string)=>void){
    return archiveOpen&&<Dialog title="Arsip dokumen" restoreFocus close={()=>{if(!request.current)setArchiveOpen(false)}}>
      <UiDialogContent className="fields">
        {!busy&&!error&&<SettingsSearch label="Cari arsip Lesson Learned" placeholder="Cari proyek, penyusun, tanggal, atau status"
          value={query} change={setQuery} count={records.length} total={allRecords.length}/>}
        {busy||error?<LoadingArea message={busy||'Memuat arsip dokumen…'} error={error} retry={()=>void load()}/>:
          records.length?records.map(row=><div className="history-row" key={row.id}>
            <Button type="button" className="table-link" onClick={()=>openRecord(row.id)}>
              <FileText size={16} aria-hidden="true"/> {row.projectName||'Lesson Learned'}
              <small className="block muted">{statusLabel(row.status)} · {dateLabel(row.updatedAt,'short')}{row.number?' · '+row.number:''}</small>
            </Button>
            {canDelete&&<Button type="button" className="icon-button danger-text" aria-label={'Hapus '+(row.projectName||'dokumen Lesson Learned')}
              onClick={()=>{setRemoveError('');setRemove(row)}}><NavIcon name="trash"/></Button>}
          </div>):<Empty>{allRecords.length?'Dokumen Lesson Learned tidak ditemukan.':'Belum ada dokumen tersimpan.'}</Empty>}
      </UiDialogContent>
    </Dialog>;
  }

  return <>
    {editor&&index?<LessonEditor key={editor.id} first={editor} projects={index.projects} user={user}
      notify={notify} archive={showArchive} archiveCount={index.records.length} onSaved={saved=>setIndex(previous=>previous&&{...previous,records:[{id:saved.id,status:saved.status,updatedAt:saved.updatedAt,finalizedAt:saved.finalizedAt,projectId:saved.data.projectId,projectName:saved.data.projectName,preparedByName:saved.data.preparedByName,documentDate:saved.data.documentDate,number:saved.data.number},...previous.records.filter(row=>row.id!==saved.id)]})} createNew={start} renderArchive={renderArchive} openArchived={id=>void open(id)}/>:
      <section className="lesson-module">
        <Heading title="Lesson Learned" actions={<>
          <Button className="button" disabled={Boolean(busy)} onClick={showArchive}><FolderOpen size={16} aria-hidden="true"/> Arsip dokumen {index?'('+index.records.length+')':''}</Button>
          {canCreate(user)&&<Button className="button primary" disabled={!index?.projects.length||Boolean(busy)} onClick={start}>
            <RotateCcw size={16} aria-hidden="true"/> Lesson Learned Baru
          </Button>}
        </>}/>
        {renderArchive(id=>void open(id))}
      </section>}
    {remove&&<ConfirmDialog title="Hapus dokumen" object={remove.projectName||'Lesson Learned'} consequence="Dokumen akan dikeluarkan dari arsip."
      confirmLabel="Hapus dokumen" deleteAction error={removeError} pending={busy||undefined}
      onCancel={()=>{if(!request.current)setRemove(undefined)}} onConfirm={async()=>{
        if(request.current)return;
        request.current=true;setBusy('Menghapus…');setRemoveError('');
        try{
          await api(endpoint+'/'+remove.id,'DELETE');
          setIndex(previous=>previous&&{...previous,records:previous.records.filter(row=>row.id!==remove.id)});
          setRemove(undefined);notify('Dokumen dihapus dari arsip.');
        }catch(error){setRemoveError(errorMessage(error))}
        finally{request.current=false;setBusy('')}
      }}/>}
  </>;
}

function LessonEditor({first,projects,user,notify,archive,archiveCount,onSaved,createNew,renderArchive,openArchived}:{first:EditorState;projects:LessonProject[];user:User;
  notify:(message:string)=>void;archive:()=>void;archiveCount:number;onSaved:(saved:LessonRecord)=>void;createNew:()=>void;
  renderArchive:(openRecord:(id:string)=>void)=>ReactNode;openArchived:(id:string)=>void}){
  const [state,setState]=useState(first);
  const [logoPreviewOverride,setLogoPreviewOverride]=useState<boolean>();
  const [error,setError]=useState('');
  const [errors,setErrors]=useState<string[]>([]);
  const [invalidPaths,setInvalidPaths]=useState<string[]>([]);
  const [dateInvalid,setDateInvalid]=useState(false);
  const [fieldEpoch,setFieldEpoch]=useState(0);
  const [conflict,setConflict]=useState(false);
  const [saving,setSaving]=useState('');
  const [exporting,setExporting]=useState(false);
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const [projectChange,setProjectChange]=useState<LessonProject>();
  const [notice,setNotice]=useState('');
  const [answerPrompts,setAnswerPrompts]=useState<Record<string,string>>({});
  const pending=useRef(false);
  const exportPending=useRef(false);
  const lastAttempt=useRef<LessonWrite>();
  const paper=useRef<HTMLElement>(null);
  const title=useRef<HTMLHeadingElement>(null);
  const [structure,setStructure]=useState(false);
  const [collapsed,setCollapsed]=useState<Set<string>>(()=>new Set());
  const {record,data}=state;
  const managerOnly=data.signatureMode==='manager';
  const sessionLogo=useDocumentLogo('lesson-learned');
  const readonly=record?.status==='FINAL'||!(record?(user.lessonPermissions?.update??user.role!=='VIEWER'):canCreate(user));
  const dirty=!readonly&&(dateInvalid||JSON.stringify(data)!==JSON.stringify(state.initial));
  const guard=useProjectEditGuard(dirty||Boolean(saving)||exporting,()=>pending.current||exportPending.current,()=>{});
  const counts=lessonCounts(data.categories);
  const needsReview=(item:LessonItem)=>item.answer&&Object.hasOwn(answerPrompts,item.id)&&answerPrompts[item.id]!==item.prompt;
  const pendingReviews=data.categories.flatMap(category=>category.items).some(needsReview);
  const canOutput=record&&!dirty&&!saving;
  const schemaResult=lessonDataSchema.safeParse(data);
  const numberMissing=data.numberMode==='Manual'&&(!data.number?.trim()||data.number.trim().length>160);
  const regularIssues=[
    {id:'ll-number',label:'Isi nomor manual (maksimal 160 karakter)',missing:numberMissing},
    {id:'ll-project',label:'Pilih proyek',missing:!data.projectId},
    {id:managerOnly?'ll-project':'ll-projectName',label:'Isi nama proyek',missing:!data.projectName.trim()},
    {id:'ll-preparedByName',label:'Isi nama penyusun',missing:!managerOnly&&!data.preparedByName.trim()},
    {id:'ll-document-date',label:'Isi tanggal dokumen yang valid',missing:dateInvalid||!lessonDateValid(data.documentDate)},
    {id:managerOnly?'ll-project':'ll-projectManagerName',label:'Isi nama Project Manager',missing:!data.projectManagerName.trim()},
  ].filter(item=>item.missing);
  const invalidStructure=!schemaResult.success&&schemaResult.error.issues.some(issue=>issue.path[0]==='categories');
  const ready=!readonly&&!dateInvalid&&!pendingReviews&&!numberMissing&&schemaResult.success&&lessonFinalErrors(data).length===0;
  const logo=record&&(record.status==='FINAL'||!managerOnly)?record.logo:sessionLogo;
  const showDocumentLogo=logoPreviewOverride??data.layout?.showLogo===true;

  useEffect(()=>title.current?.focus(),[]);
  function focus(id:string,fallback?:string){
    requestAnimationFrame(()=>{
      const target=(document.getElementById(id)??(fallback?document.getElementById(fallback):null));
      target?.focus();
    });
  }
  function jumpToAnswer(review=false){
    const match=(item:LessonItem)=>review?needsReview(item):!item.answer;
    const group=data.categories.find(category=>category.items.some(match));
    const item=group?.items.find(match);
    if(!group||!item)return;
    if(collapsed.has(group.id))toggleCategory(group.id);
    focus('ll-answer-'+item.id);
  }
  function patch(partial:Partial<LessonData>){
    if(readonly||pending.current||exportPending.current)return;
    setState(previous=>({...previous,data:{...previous.data,...partial}}));
  }
  function changeSignature(key:'prepared'|'manager',value:string){
    if(readonly||pending.current||exportPending.current)return;
    setState(current=>({...current,data:{...current.data,signatures:{...current.data.signatures,[key]:value}}}));
  }
  function categories(next:LessonCategory[]){patch({categories:next})}
  function category(id:string,change:(category:LessonCategory)=>LessonCategory){
    categories(data.categories.map(value=>value.id===id?change(value):value));
  }
  function acknowledge(id:string){
    setAnswerPrompts(previous=>{
      if(!Object.hasOwn(previous,id))return previous;
      const next={...previous};delete next[id];return next;
    });
  }
  function question(parent:string,id:string,partial:Partial<LessonItem>){
    const before=data.categories.find(value=>value.id===parent)?.items.find(item=>item.id===id);
    if(before?.answer&&partial.prompt!==undefined){
      setAnswerPrompts(previous=>Object.hasOwn(previous,id)?previous:{...previous,[id]:before.prompt});
    }
    if(partial.answer!==undefined)acknowledge(id);
    category(parent,value=>({...value,items:value.items.map(item=>item.id===id?{...item,...partial}:item)}));
  }
  function chooseProject(id:string){
    const project=projects.find(value=>value.id===id);
    if(!project||project.id===data.projectId)return;
    if(!data.projectId){patch({projectId:id,projectName:project.name,projectManagerName:project.pm,...(managerOnly?{preparedByName:project.pm}:{})});return}
    setProjectChange(project);
  }
  function confirmProjectChange(){
    if(!projectChange)return;
    const next={...data,projectId:projectChange.id,number:record?'':data.number,signatures:undefined,signatureMode:'manager' as const,
      projectName:projectChange.name,projectManagerName:projectChange.pm,preparedByName:projectChange.pm};
    if(record){
      setState({id:crypto.randomUUID(),data:next,initial:data});
      lastAttempt.current=undefined;
      setError('');setConflict(false);setErrors([]);setInvalidPaths([]);
    }else patch(next);
    setProjectChange(undefined);
  }
  function addCategory(){
    const id=crypto.randomUUID();
    categories([...data.categories,{id,name:'',items:[]}]);focus('ll-category-'+id);
  }
  function addRow(parent:LessonCategory){
    const id=crypto.randomUUID();
    category(parent.id,value=>({...value,items:[...value.items,{id,prompt:'',answer:null}]}));focus('ll-item-'+id);
  }
  function deleteCategory(value:LessonCategory,index:number){
    setConfirmation({title:'Hapus kategori',object:value.name||'Kategori tanpa nama',
      consequence:value.items.length?value.items.length+' pertanyaan beserta jawabannya akan dihapus.':'Kategori kosong ini akan dihapus.',
      label:'Hapus kategori',danger:true,run:()=>{
        const next=data.categories.filter(category=>category.id!==value.id);
        categories(next);focus('ll-category-'+(next[index]?.id??next[index-1]?.id),'ll-add-category');
      }});
  }
  function deleteRow(parent:LessonCategory,item:LessonItem,index:number){
    setConfirmation({title:'Hapus pertanyaan',object:item.prompt||'Pertanyaan kosong',consequence:'Pertanyaan dan jawabannya akan dihapus.',
      label:'Hapus pertanyaan',danger:true,run:()=>{
        const next=parent.items.filter(value=>value.id!==item.id);
        category(parent.id,value=>({...value,items:next}));
        focus('ll-item-'+(next[index]?.id??next[index-1]?.id),'ll-add-'+parent.id);
      }});
  }
  function orderCategories(from:number,to:number){
    const next=moveLessonEntry(data.categories,from,to);
    if(next===data.categories)return;
    categories(next);setNotice('Kategori dipindahkan ke urutan '+(to+1)+'.');
  }
  function orderRows(parent:LessonCategory,from:number,to:number){
    const next=moveLessonEntry(parent.items,from,to);
    if(next===parent.items)return;
    category(parent.id,value=>({...value,items:next}));setNotice('Pertanyaan dipindahkan ke urutan '+(to+1)+' di kategori ini.');
  }
  function toggleCategory(id:string){
    setCollapsed(current=>{
      const next=new Set(current);
      if(next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  }
  function moveRow(source:string,target:string,id:string){
    const next=moveLessonQuestion(data.categories,source,target,id);
    if(next===data.categories)return;
    if(collapsed.has(target))toggleCategory(target);
    categories(next);setNotice('Pertanyaan dipindahkan ke '+(data.categories.find(category=>category.id===target)?.name||'kategori tanpa nama')+'.');focus('ll-item-'+id);
  }
  function check(target:LessonStatus){
    const result=lessonDataSchema.safeParse(data);
    const validation=result.success?[]:result.error.issues.map(issue=>issue.message);
    setInvalidPaths(result.success?[]:result.error.issues.map(issue=>issue.path.join('.')));
    if(pendingReviews)validation.push('Tinjau jawaban pada pertanyaan yang redaksinya diubah.');
    if(dateInvalid)validation.push('Tanggal dokumen tidak valid.');
    if(target==='FINAL')validation.push(...lessonFinalErrors(data));
    setErrors([...new Set(validation)]);
    if(validation.length){if(invalidStructure)setStructure(true);focus('ll-validation');return false}
    return true;
  }
  async function save(target:LessonStatus){
    if(pending.current||readonly||!check(target))return;
    pending.current=true;setSaving(target==='FINAL'?'Menerbitkan…':'Menyimpan…');setError('');setConflict(false);
    const candidate={expectedVersion:record?.version??0, data,status:target};
    const previous=lastAttempt.current;
    const attempt=previous&&previous.expectedVersion===candidate.expectedVersion&&previous.status===target&&JSON.stringify(previous.data)===JSON.stringify(data)
      ?previous:{...candidate,requestId:crypto.randomUUID()};
    lastAttempt.current=attempt;
    try{
      const saved=await api<LessonRecord>(endpoint+'/'+state.id,'PUT',attempt);
      setState({id:saved.id,record:saved,data:saved.data,initial:saved.data});onSaved(saved);
      setConfirmation(undefined);lastAttempt.current=undefined;
      notify(target==='FINAL'?'Lesson Learned diterbitkan.':'Draf Lesson Learned disimpan.');
    }catch(error){
      setError(errorMessage(error));setConflict(error instanceof ApiError&&error.status===409);
      setConfirmation(undefined);focus('ll-save-error');
    }finally{pending.current=false;setSaving('')}
  }
  function reloadVersion(){
    setConfirmation({title:'Muat versi tersimpan',object:data.projectName||'Lesson Learned',
      consequence:'Jika versi terbaru berhasil dimuat, isian lokal akan diganti.',label:'Muat versi terbaru',run:()=>{
        setConfirmation(undefined);
        if(pending.current)return;
        pending.current=true;setSaving('Memuat versi…');
        void api<LessonRecord>(endpoint+'/'+state.id).then(latest=>{
          setState({id:latest.id,record:latest,data:latest.data,initial:latest.data});
          setFieldEpoch(value=>value+1);setDateInvalid(false);setAnswerPrompts({});setConflict(false);setError('');setErrors([]);setInvalidPaths([]);
          lastAttempt.current=undefined;
        }).catch(error=>setError(errorMessage(error))).finally(()=>{pending.current=false;setSaving('')});
      }});
  }
  async function output(format?:DownloadFormat){
    if(!canOutput||!paper.current||exportPending.current)return;
    exportPending.current=true;setExporting(true);setError('');
    const name='Lesson Learned - '+(record.data.projectName||record.id).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-')+(record.status==='DRAFT'?' - Draf':'');
    try{
      if(format)await downloadLesson(format,{...record.data,layout:{font:record.data.layout?.font??'Arial',size:record.data.layout?.size??11,margin:25.4,showLogo:showDocumentLogo}},logo,paper.current,name);
      else await printDocument(paper.current,name);
    }catch(error){setError(errorMessage(error));focus('ll-save-error')}
    finally{exportPending.current=false;setExporting(false)}
  }
  const controlsDisabled=readonly||Boolean(saving)||exporting;
  const invalid=(path:string)=>invalidPaths.some(value=>value===path);
  let ordinal=0;
  return <section className="lesson-module">

    <div>
    <Heading title="Lesson Learned" description="Pilih proyek untuk menyusun checklist dan mencatat pembelajaran dari pelaksanaan proyek." actions={<>
      <Button className="button" onClick={archive} disabled={Boolean(saving)||exporting}><FolderOpen size={16} aria-hidden="true"/> Arsip dokumen ({archiveCount})</Button>
      {canCreate(user)&&projects.length>0&&<Button className="button primary" disabled={Boolean(saving)||exporting} onClick={()=>guard.exit(createNew)}><RotateCcw size={16} aria-hidden="true"/> Lesson Learned Baru</Button>}
    </>}/>

    {error&&<div id="ll-save-error" tabIndex={-1}><ErrorBox message={error}/>
      {conflict&&<Button className="button" onClick={reloadVersion}>Muat versi terbaru</Button>}
    </div>}
    {errors.length>0&&<div id="ll-validation" className="error-box" tabIndex={-1} role="alert">
      <strong>Periksa isian dokumen</strong><ul>{errors.map(message=><li key={message}>{message}</li>)}</ul>
    </div>}
    <DocumentWorkspace userId={user.id} className="lesson-workspace" preview={
      <DocumentPreview paper={paper} toolbar={<><Pill tone={record?.status==='FINAL'?'green':'neutral'}>{record?statusLabel(record.status):'Draf baru'}</Pill>
        <label className="check"><input data-slot="checkbox" type="checkbox" checked={showDocumentLogo}
          onChange={event=>readonly?setLogoPreviewOverride(event.target.checked):patch({layout:{font:data.layout?.font??'Arial',size:data.layout?.size??11,margin:25.4,showLogo:event.target.checked}})}/> Tampilkan logo</label>
        {!readonly&&<span className="muted">{ready?'Siap terbit':counts.answered+'/'+counts.total+' terjawab'+(numberMissing?' · Nomor belum lengkap':regularIssues.length?' · '+regularIssues.length+' isian belum lengkap':'')}</span>}</>}
        actions={<><DownloadMenu available={['Word','Excel','PDF']} disabled={!canOutput} busy={exporting} download={format=>void output(format)}/>
          <Button className="button" disabled={!canOutput||exporting} onClick={()=>void output()}>Cetak</Button></>}>
        <LessonPaper data={{...data,layout:{font:data.layout?.font??'Arial',size:data.layout?.size??11,margin:25.4,showLogo:showDocumentLogo}}} logo={logo} paper={paper}/>
      </DocumentPreview>
    }>
      <div className="lesson-editor document-editor-cards">
        <UiCard layout="existing" className="panel padded document-field-card">
          <UiCardHeader as="h3" layout="existing" ref={title} tabIndex={-1}>Informasi Dokumen</UiCardHeader>
          <UiCardContent layout="existing"><fieldset disabled={controlsDisabled} className="field-grid clean-fieldset assignment-fields">
            <FormField label="Penomoran"><Select searchable searchLabel="Penomoran" placeholder="Pilih penomoran" value={data.numberMode??'Otomatis'} onChange={event=>patch({numberMode:event.currentTarget.value as 'Otomatis'|'Manual',...(event.currentTarget.value==='Otomatis'?{number:''}:{})})}><option>Otomatis</option><option>Manual</option></Select></FormField>
            {data.numberMode==='Manual'&&<FormField label="Nomor dokumen" required><TextInput id="ll-number" value={data.number??''} maxLength={160} placeholder="Isi nomor dokumen" aria-required="true" onChange={event=>patch({number:event.target.value})}/></FormField>}
            <FormField label="Tempat" className={data.numberMode==='Manual'?'span-full':''}><TextInput id="ll-place" value={data.place??''} maxLength={160} placeholder="Isi tempat" onChange={event=>patch({place:event.target.value})}/></FormField>
            <FormField label="Tanggal dokumen" required className="span-full"><DateInput id="ll-document-date" key={fieldEpoch} label="Tanggal dokumen" value={data.documentDate} aria-required="true"
                onValue={documentDate=>patch({documentDate})} onInvalidDraft={setDateInvalid}/></FormField>
          </fieldset></UiCardContent>
        </UiCard>
        <UiCard layout="existing" className="card lesson-card document-field-card"><UiCardHeader as="h3" layout="existing">Informasi Proyek</UiCardHeader><UiCardContent layout="existing"><div className="lesson-identity-grid"><div className="lesson-span"><FieldLabel label="Proyek terkait" required/>
              <SearchableSelect id="ll-project" label="Proyek terkait" options={projects.map(project=>({id:project.id,label:project.name,keywords:[project.id,project.pm].join(' ')}))}
                value={data.projectId} legacyLabel={data.projectName} emptyLabel="Pilih proyek" required disabled={controlsDisabled} onChange={chooseProject}/>
            </div>
            {!managerOnly&&([
              ['projectName','Nama proyek','Modernisasi layanan TI',220],
              ['preparedByName','Disusun oleh','Nama penyusun',160],
              ['projectManagerName','Project Manager','Nama manajer proyek',160],
            ] as const).map(([key,label,placeholder,max])=><label key={key}><FieldLabel label={label} required/>
              <TextInput id={'ll-'+key} value={data[key]} placeholder={placeholder} maxLength={max} readOnly={controlsDisabled} aria-required="true"
                onChange={event=>patch({[key]:event.target.value})}/>
            </label>)}
            {managerOnly&&data.projectId&&!data.projectManagerName&&<p className="muted lesson-span">Project Manager belum ditetapkan pada data master proyek.</p>}
            </div></UiCardContent></UiCard>
        <UiCard layout="existing" className="card lesson-card document-field-card" id="ll-checklist" tabIndex={-1}>
          <UiCardHeader as="div" layout="existing" className="split lesson-checklist-title">
            <h3>Checklist</h3>
            {!readonly&&<Button type="button" className="icon-button" disabled={controlsDisabled} aria-pressed={structure} aria-label={structure?'Selesai edit struktur':'Edit struktur checklist'} title={structure?'Selesai edit struktur':'Edit struktur checklist'}
              onClick={()=>setStructure(value=>!value)}><Pencil size={15} aria-hidden="true"/></Button>}
          </UiCardHeader>
          <UiCardContent layout="existing"><div className="lesson-counts"><strong>{counts.answered} dari {counts.total} terjawab</strong>
            {!readonly&&counts.unanswered>0&&<Button className="table-link" onClick={()=>jumpToAnswer()}>Ke pertanyaan belum terisi</Button>}
          </div>
          <Meter value={counts.progress*100}/>
          <div className="sr-only" role="status">{notice}</div>
          {!data.categories.length&&<Empty>Belum ada kategori.</Empty>}
          {data.categories.map((value,index)=>{
            const count=lessonCounts([value]);
            const expanded=!collapsed.has(value.id);
            const contentId='ll-category-content-'+value.id;
            return <section className="lesson-category record-group" key={value.id} aria-label={value.name||'Kategori '+(index+1)}>
              <div className="lesson-category-heading">
                <Button type="button" className="icon-button record-toggle" aria-expanded={expanded} aria-controls={contentId}
                  aria-label={(expanded?'Tutup ':'Buka ')+(value.name||'kategori '+(index+1))} onClick={()=>toggleCategory(value.id)}><ChevronDown size={17} aria-hidden="true"/></Button>
                {structure?<FormField label="Nama kategori" required><TextInput aria-required="true" id={'ll-category-'+value.id} aria-label={'Nama kategori '+(index+1)} value={value.name} maxLength={160}
                  aria-invalid={invalid('categories.'+index+'.name')||undefined} readOnly={controlsDisabled} placeholder="Nama kategori"
                  onChange={event=>category(value.id,category=>({...category,name:event.target.value}))}/></FormField>:
                  <strong className="lesson-category-name">{value.name||'Kategori tanpa nama'}</strong>}
                <span className="muted">{count.answered} dari {count.total} terjawab</span>
                {structure&&!readonly&&<div className="lesson-row-actions">
                  <OrderButtons name="kategori" disabled={controlsDisabled} index={index} length={data.categories.length} move={to=>orderCategories(index,to)}/>
                  <Button className="icon-button danger" disabled={controlsDisabled} title="Hapus kategori" aria-label={'Hapus kategori '+(value.name||index+1)} onClick={()=>deleteCategory(value,index)}><NavIcon name="trash"/></Button>
                </div>}
              </div>
              <div className="record-details" id={contentId} hidden={!expanded}>
              {!value.items.length?<Empty>Belum ada pertanyaan.</Empty>:<ol className="lesson-question-list">
                {value.items.map((item,row)=>{
                  const number=++ordinal;
                  const promptId='ll-item-'+item.id;
                  return <li key={item.id} className="lesson-question" data-answer={item.answer??undefined}>
                    <span className="lesson-question-number" aria-hidden="true">{number}.</span>
                    {structure?<FormField label={'Pertanyaan '+number} required><Textarea aria-required="true" id={promptId} aria-label={'Pertanyaan '+number} value={item.prompt} maxLength={1500}
                      readOnly={controlsDisabled} rows={3} placeholder="Tuliskan pertanyaan" aria-invalid={invalid('categories.'+index+'.items.'+row+'.prompt')||undefined}
                      onChange={event=>question(value.id,item.id,{prompt:event.target.value})}/></FormField>:
                      <p id={promptId} className="lesson-question-prompt">{item.prompt||'Pertanyaan belum ditulis'}</p>}
                    {readonly?<span className="lesson-question-answer" data-choice={item.answer??undefined} title={item.answer?answerLabels[item.answer]:undefined} aria-label={item.answer?answerLabels[item.answer]:'Belum terisi'}>{item.answer?answerSymbols[item.answer]:'Belum terisi'}</span>:
                      <div className="lesson-question-answer">
                        <fieldset className="lesson-answer-options" disabled={controlsDisabled} aria-describedby={promptId}>
                          <legend><FieldLabel label={'Jawaban pertanyaan '+number} required/></legend>
                          {lessonAnswers.map(([answer],index)=><label className="lesson-answer-option" key={answer} data-choice={answer} title={answerLabels[answer]}>
                            <input data-slot="radio" type="radio" id={index===0?'ll-answer-'+item.id:undefined} name={'ll-answer-'+item.id}
                              aria-label={answerLabels[answer]} required={index===0} checked={item.answer===answer} onChange={()=>question(value.id,item.id,{answer})}/>
                            <span aria-hidden="true">{answerSymbols[answer]}</span>
                          </label>)}
                        </fieldset>
                        {item.answer?<Button className="table-link" disabled={controlsDisabled} aria-label={'Kosongkan jawaban pertanyaan '+number}
                          onClick={()=>{question(value.id,item.id,{answer:null});focus('ll-answer-'+item.id)}}>Kosongkan</Button>:<small className="muted">Belum terisi</small>}
                        {needsReview(item)&&<><small role="status">Redaksi berubah. Tinjau jawaban ini.</small>
                          <Button type="button" className="button compact" disabled={controlsDisabled} onClick={()=>{acknowledge(item.id);focus('ll-answer-'+item.id)}}>Pertahankan jawaban</Button></>}
                      </div>}
                    {structure&&!readonly&&<div className="lesson-row-actions lesson-structure-actions">
                      <OrderButtons name={'pertanyaan '+number} disabled={controlsDisabled} index={row} length={value.items.length} move={to=>orderRows(value,row,to)}/>
                      {data.categories.length>1&&<ActionMenu compact disabled={controlsDisabled} label={'Pindahkan pertanyaan '+number}
                        icon={<ArrowRightLeft size={15} aria-hidden="true"/>} items={data.categories.flatMap((target,i)=>target.id===value.id?[]:[{
                          id:target.id,label:(i+1)+'. '+(target.name||'Kategori tanpa nama'),icon:null,run:()=>moveRow(value.id,target.id,item.id),
                        }])}/>}
                      <Button className="icon-button danger" title="Hapus pertanyaan" aria-label={'Hapus pertanyaan '+number} disabled={controlsDisabled} onClick={()=>deleteRow(value,item,row)}><NavIcon name="trash"/></Button>
                    </div>}
                  </li>;
                })}
              </ol>}
              {structure&&!readonly&&<Button id={'ll-add-'+value.id} className="button record-add" disabled={controlsDisabled||counts.total>=300} onClick={()=>addRow(value)}><Plus size={16} aria-hidden="true"/> Tambah baris</Button>}
              </div>
            </section>;
          })}
          {structure&&!readonly&&<Button id="ll-add-category" className="button record-add" disabled={controlsDisabled||data.categories.length>=100} onClick={addCategory}><Plus size={16} aria-hidden="true"/> Tambah kategori</Button>}</UiCardContent>
        </UiCard>
        <UiCard layout="existing" className="card lesson-card document-field-card">
          <UiCardHeader as="h3" layout="existing"><label htmlFor="ll-description">Deskripsi Lesson Learned</label></UiCardHeader>
          <UiCardContent layout="existing"><Textarea id="ll-description" grow="paragraph" placeholder="Tuliskan pembelajaran dari pelaksanaan proyek." value={data.description}
            maxLength={24000} readOnly={controlsDisabled} onChange={event=>patch({description:event.target.value})}/></UiCardContent>
        </UiCard>
      {!readonly&&<UiCard layout="existing" className="card lesson-card document-field-card"><UiCardHeader as="h3" layout="existing">Penandatanganan</UiCardHeader><UiCardContent layout="existing"><div className="signature-grid">
        {(managerOnly?([['manager','Project Manager']] as const):([['prepared','Penyusun'],['manager','Project Manager']] as const)).map(([key,label])=><Signature key={key} label={label}
          disabled={controlsDisabled||managerOnly&&!data.projectManagerName} value={data.signatures?.[key]??''} change={value=>changeSignature(key,value)}/>)}
      </div></UiCardContent></UiCard>}
        <UiCard layout="existing" className="panel padded document-field-card document-logo-card"><UiCardHeader as="h3" layout="existing">Logo Dokumen</UiCardHeader><UiCardContent layout="existing"><label className="check"><input data-slot="checkbox" type="checkbox" checked={showDocumentLogo} onChange={event=>readonly?setLogoPreviewOverride(event.target.checked):patch({layout:{font:data.layout?.font??'Arial',size:data.layout?.size??11,margin:25.4,showLogo:event.target.checked}})}/> Tampilkan Logo</label>{!readonly&&(!record||managerOnly)&&!user.demo&&(user.lessonPermissions?.update??user.role!=='VIEWER')&&<SessionDocumentLogo scope="lesson-learned" disabled={controlsDisabled}/>}</UiCardContent></UiCard>
        {!readonly&&<UiCard layout="existing" className="card lesson-card document-field-card">
          <UiCardContent layout="existing"><div id="ll-readiness" className="lesson-readiness" tabIndex={-1} aria-live="polite">
            <h3>Kesiapan terbit</h3>
            {ready?<Pill tone="green">Siap terbit</Pill>:<ul>
              {regularIssues.map(issue=><li key={issue.id}><Button className="table-link" onClick={()=>focus(issue.id)}>{issue.label}</Button></li>)}
              {!counts.total&&<li><Button className="table-link" onClick={()=>{setStructure(true);focus('ll-checklist')}}>Tambahkan minimal satu pertanyaan</Button></li>}
              {counts.unanswered>0&&<li><Button className="table-link" onClick={()=>jumpToAnswer()}>{counts.unanswered} pertanyaan belum terisi</Button></li>}
              {invalidStructure&&<li><Button className="table-link" onClick={()=>{setStructure(true);focus('ll-checklist')}}>Periksa nama kategori dan teks pertanyaan</Button></li>}
              {pendingReviews&&<li><Button className="table-link" onClick={()=>jumpToAnswer(true)}>Tinjau jawaban yang redaksinya berubah</Button></li>}
            </ul>}
          </div></UiCardContent>
        </UiCard>}
      </div>
      {!readonly&&<DocumentEditorFooter status={<span role="status">{error?'Belum tersimpan':saving||(!data.projectId?'Pilih proyek untuk menyimpan':ready?'Siap terbit':dirty?'Perubahan belum disimpan':record?'Draf tersimpan':'Draf baru')}</span>}>
        <Button className="button" pending={saving==='Menyimpan…'?saving:undefined}
          disabled={!data.projectId||Boolean(record&&!dirty)||Boolean(saving)||exporting} onClick={()=>void save('DRAFT')}>{error?'Coba simpan lagi':'Simpan draf'}</Button>
        <Button className="button primary" disabled={!ready||Boolean(saving)||exporting||user.approvalAccess===false&&!user.staffPmo}
          aria-describedby={user.approvalAccess===false&&!user.staffPmo?'ll-approval-permission':'ll-readiness'} pending={saving==='Menerbitkan…'?saving:undefined} onClick={()=>{
          if(check('FINAL'))setConfirmation({title:'Terbitkan Lesson Learned',object:data.projectName,
            consequence:'Isian akan disimpan sebagai dokumen terbit yang terkunci dan tersedia di arsip.',label:'Terbitkan dokumen',run:()=>void save('FINAL')});
        }}>Terbitkan</Button>
        {user.approvalAccess===false&&!user.staffPmo&&<p id="ll-approval-permission" className="muted space-small">Penerbitan Lesson Learned memerlukan hak persetujuan.</p>}
      </DocumentEditorFooter>}
    </DocumentWorkspace>
    </div>
    {renderArchive(id=>guard.exit(()=>openArchived(id)))}
    {projectChange&&<Dialog title="Ganti proyek terkait" className="lesson-project-dialog" close={()=>setProjectChange(undefined)} restoreFocus>
      <div className="lesson-project-dialog-content">
        <div className="lesson-project-route"><div><small>Proyek saat ini</small><strong>{projects.find(value=>value.id===data.projectId)?.name||data.projectName}</strong></div>
          <span aria-hidden="true">→</span><div><small>Proyek tujuan</small><strong>{projectChange.name}</strong></div></div>
        <p>Checklist, deskripsi, dan tanggal tetap ada. Penyusun dan Project Manager mengikuti proyek tujuan. Tanda tangan perlu diisi ulang.</p>
        {record&&<p className="lesson-project-copy-note">Perubahan akan disiapkan sebagai draf baru yang belum disimpan. Tekan Simpan draf setelah mengganti proyek. Draf lama tetap di arsip.</p>}
        <p className="muted">Nama proyek dan Project Manager mengikuti data proyek tujuan: {projectChange.pm||'belum ditetapkan'}. </p>
      </div>
      <UiDialogFooter className=""><Button className="button" onClick={()=>setProjectChange(undefined)}>Batal</Button>
        <Button className="button primary" onClick={confirmProjectChange}>{record?'Lanjutkan sebagai draf baru':'Ganti proyek'}</Button></UiDialogFooter>
    </Dialog>}
    {confirmation&&<ConfirmDialog title={confirmation.title} object={confirmation.object} consequence={confirmation.consequence}
      confirmLabel={confirmation.label} cancelLabel="Batal" danger={confirmation.danger} deleteAction={confirmation.danger}
      pending={saving||undefined} onCancel={()=>{if(!pending.current)setConfirmation(undefined)}} onConfirm={()=>{
        if(pending.current)return;
        if(confirmation.title!=='Terbitkan Lesson Learned')setConfirmation(undefined);
        confirmation.run();
      }}/>}
    {guard.confirming&&<ConfirmDialog title="Buang perubahan Lesson Learned" object={data.projectName||'Checklist baru'}
      consequence="Isian yang belum disimpan akan dibuang." confirmLabel="Buang perubahan" cancelLabel="Lanjutkan edit" danger
      onCancel={guard.continueEditing} onConfirm={guard.discardChanges}/>}
  </section>;
}

function OrderButtons({name,index,length,disabled,move}:{name:string;index:number;length:number;disabled:boolean;move:(to:number)=>void}){
  return <>
    <Button className="icon-button" disabled={disabled} aria-disabled={index===0||undefined} title="Naikkan urutan" aria-label={'Naikkan urutan '+name} onClick={()=>move(index-1)}><ArrowUp size={15}/></Button>
    <Button className="icon-button" disabled={disabled} aria-disabled={index===length-1||undefined} title="Turunkan urutan" aria-label={'Turunkan urutan '+name} onClick={()=>move(index+1)}><ArrowDown size={15}/></Button>
  </>;
}
