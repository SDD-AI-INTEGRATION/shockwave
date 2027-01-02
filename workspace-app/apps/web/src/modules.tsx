import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent,CardFooter as UiCardFooter,DialogFooter as UiDialogFooter} from './restyle-components';
import {Button as UiButton} from './ui';
import {SafeDocumentLogo} from './safe-document-logo';
import { Signature } from './signature';
import { TabWorkspace } from './choice-bar';
import { NavIcon } from './nav-icon';
import { ActionMenu } from './action-menu';
import { FormatIcon } from './download-menu';
import { FieldLabel, FormField, TextInput, Textarea, Select } from './form-controls';
import { Camera, ChevronLeft, ChevronRight, FileUp, FilePlus2, FileText, FolderOpen, Plus, RotateCcw, Save } from 'lucide-react';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { pillarOptions, resolvePillar, type ProjectRow } from '../../../packages/shared/domain';
import { momCustomerApprovals, momApprovalSignatureKey, type MomCustomerApproval, type MomFollowup as Follow } from '../../../packages/shared/mom-sample';
import { ApiError, Button, api, ConfirmDialog, dateLabel, Dialog, Empty, ErrorBox, Heading, Pill, type User } from './ui';
import { assignedManager, operationWeights, type DocumentDirectory } from '../../../packages/shared/document-workflow';
import { AttendeeFields, OutcomeField } from './mom-editors';
import { MomDocumentContents, momNumber, momSteps as steps } from './mom-document';
import { paperLayout } from './document-layout';
import { PaperFacts } from './paper-facts';
import { defaultLayout, type DocumentLayout } from '../../../packages/shared/document-layout';
import { matchesSettingsSearch, SettingsSearch } from './settings-search';
import { LoadingArea, useLoadingList, usePagedLoadingList } from './loading-list';
import { DateInput } from './date-input';
import { DocumentExport, DocumentPrint } from './document-export';
import { downloadFile } from './download';
import { DocumentEditorFooter, DocumentPreview, DocumentReadiness, DocumentWorkspace } from './document-workspace';
import { defaultDocumentLogo, documentImage } from './document-logo';
import { SessionDocumentLogo, useDocumentLogo } from './document-branding';
import { SearchableSelect } from './search-select';
import { useProjectEditGuard } from './project-edit-guard';
import { isRiskVisible, normalizeRiskImpacts, riskRowsChanged, RiskMap, RiskMapDocument, RiskRegister, riskTone, type Risk } from './risk-register';
import { WeeklyGantt, WeeklyReportPreview, type Metrics } from './weekly-report';
import { useWeeklyLogbook, WeeklyLogbook } from './weekly-logbook';
import { OperationsArchive, type OperationsArchiveLocation } from './operations-archive';
import './operations-detail.css';
import './operations-report-ui.css';
import { OperationsProjectDetail, useScopedOperationsDetail } from './operations-project-detail';

type Kind = 'assignment'|'risk'|'mom';
type DocData = {
  fields:Record<string,string>; projectId:string; logo:string; photos:string[]; signatures:Record<string,string>;
  risks:Risk[]; followups:Follow[]; customerApprovals?:MomCustomerApproval[]; layout?:DocumentLayout;
};
type Saved<T> = {id:string;updated:string;version:number;data:T};
type Input = [key:string,label:string,type?:string];

const settings: Record<Kind,{title:string; description:string; docTitle:string; add:string}> = {
  assignment:{title:'Penunjukan PM',description:'Siapkan dan terbitkan surat penunjukan manajer proyek.',docTitle:'Surat Penunjukan Project Manager',add:'Penunjukan PM Baru'},
  risk:{title:'Daftar Risiko',description:'Identifikasi risiko proyek dan tetapkan tindak lanjut.',docTitle:'Manajemen Risiko – Penilaian Risiko',add:'Daftar Risiko Baru'},
  mom:{title:'Notulen Rapat',description:'Susun notulen rapat dengan lampiran, tindak lanjut, dan persetujuan.',docTitle:'Notulen Rapat',add:'Notulen Rapat Baru'},
};
const today=()=>new Date().toISOString().slice(0,10);
const classificationLabel=(value:string)=>value==='Small'?'Kecil':value==='Big'?'Besar':value;
const assignmentFields:Input[] = [['projectName','Nama proyek'],['projectNo','Nomor proyek'],['customer','Pelanggan'],['classification','Klasifikasi','select:Small,Sedang,Big'],['pm','Nama manajer proyek'],['pmTitle','Jabatan PM'],['pmUnit','Department'],['signerTitle','Jabatan'],['signerDepartment','Department'],['numberMode','Penomoran','select:Otomatis,Manual'],['number','Nomor surat'],['place','Tempat surat'],['date','Tanggal surat','date']];
const riskHeaderFields:Input[]=[['numberMode','Penomoran','select:Otomatis,Manual'],['number','Nomor daftar risiko'],['place','Tempat surat'],['date','Tanggal surat','date']];
const documentExamples:Record<string,string>={
  projectName:'Pengembangan Portal Layanan',projectNo:'P014',customer:'PT Contoh Dokumen 01',
  classification:'Sedang',pm:'PM Dokumen Contoh 01',pmTitle:'Manajer Proyek',pmUnit:'Software Development',
  numberMode:'Manual',number:'014/PM/DEMO/XI/2026',place:'Jakarta',date:'24/11/2026',
  author:'Tim PMO',division:'PMO',purpose:'Tinjauan progres proyek mingguan',start:'09:00',end:'10:30',
  location:'Ruang Rapat Melati, Lantai 3',online:'https://meet.example.com/tinjauan-proyek',internal:'Tim PMO dan tim operasi',
  columns:'2',revisionDate:'26/11/2026',revisionMode:'Tampilkan',revisionNote:'Masukan dikirim paling lambat pukul 16.00 WIB.',
  closing:'Tindak lanjut dibahas pada rapat berikutnya.',signDate:'24/11/2026',writer:'Karyawan Contoh 01',writerTitle:'Analis PMO',
  manager:'PM Dokumen Contoh 01',managerTitle:'Manajer PMO',approval:'Tampilkan',approvalLabel:'Persetujuan pelanggan',
  company:'PT Contoh Dokumen 01',approver1:'Sales Dokumen Contoh 01',approver2:'Karyawan Contoh 01',
  letterhead:'PT Swadharma Duta Data',address:'Alamat Demo 01, Jakarta',contact:'pmo@example.com',
};
function plusWorkingDays(value:string) {
  const date=new Date(value+'T12:00:00Z');
  if(!Number.isFinite(date.getTime()))return '';
  for(let count=0;count<2;){
    date.setUTCDate(date.getUTCDate()+1);
    if(date.getUTCDay()>0&&date.getUTCDay()<6) count++;
  }
  return date.toISOString().slice(0,10);
}

function initial(kind:Kind, user:User):DocData {
  const defaults:Record<Kind,Record<string,string>>={
    assignment:{signerId:'',numberMode:'Otomatis',place:'Jakarta'},
    risk:{author:'',authorId:'',authorMode:'project-pm',numberMode:'Otomatis'},
    mom:{momLayout:'modern-v2',division:'PMO',numberMode:'Otomatis',columns:'2',revisionMode:'Tampilkan',revisionDate:plusWorkingDays(today()),writer:user.name,managerTitle:'Manager PMO',place:'Jakarta',approval:'Sembunyikan',approvalLabel:'Persetujuan pelanggan',letterhead:'PT Swadharma Duta Data',closing:'Demikian notulen ini dibuat sebagai catatan dan tindak lanjut rapat.'},
  };
  return {fields:{date:today(),...defaults[kind]},projectId:'',logo:'',photos:[],signatures:{},risks:[],followups:[],layout:{font:'Arial',size:11,margin:25.4,showLogo:false}};
}
const id=()=>crypto.randomUUID();

export function Documents({kind,projects,allProjects=projects,user,notify}: {kind:Kind;projects:ProjectRow[];allProjects?:ProjectRow[];user:User;notify:(message:string)=>void}) {
  const info=settings[kind];
  const sessionLogo=useDocumentLogo(kind);
  const endpoint='/documents/'+kind;
  const {items:directoryRows,loading:directoryLoading,error:directoryError,retry:retryDirectory}=useLoadingList<DocumentDirectory>(
    kind==='mom'?undefined:'/document-directory'
  );
  const directory=directoryRows[0];

  const [draft,setDraft]=useState(()=>initial(kind,user));
  const riskDirectory=useLoadingList<DocumentDirectory>(kind==='risk'&&draft.projectId&&draft.fields.issued!=='true'?'/document-directory?riskProjectId='+encodeURIComponent(draft.projectId):undefined);
  const [documentId,setDocumentId]=useState<string>(id);
  const [version,setVersion]=useState(0);
  const {items:list,setItems:setList,loading:listLoading,error:listError,retry:retryList}=usePagedLoadingList<Saved<DocData>>(endpoint);
  const [history,setHistory]=useState(false);
  const [archiveQuery,setArchiveQuery]=useState('');
  const [publish,setPublish]=useState(false);
  const [remove,setRemove]=useState<Saved<DocData>|null>(null);
  const [removing,setRemoving]=useState(false);
  const [removeError,setRemoveError]=useState('');
  const [error,setError]=useState('');
  const [state,setState]=useState('');
  const [dirty,setDirty]=useState(false);
  const [logoPreviewOverride,setLogoPreviewOverride]=useState<boolean>();
  const [attendeeDraft,setAttendeeDraft]=useState(false);
  const [momInvalidDates,setMomInvalidDates]=useState<string[]>([]);
  const [photosLoading,setPhotosLoading]=useState(false);
  const [photoError,setPhotoError]=useState('');
  const [photoNames,setPhotoNames]=useState<Record<string,string>>({});
  const [photoPreview,setPhotoPreview]=useState<string>();
  const photoInput=useRef<HTMLInputElement>(null);
  const photoReplacement=useRef<number>();
  const photoRequest=useRef<{running:boolean;token:number}>({running:false,token:0});
  const [riskWorking,setRiskWorking]=useState<Risk[]|null>(null);
  const [riskConflict,setRiskConflict]=useState(false);
  const [invalidRiskDate,setInvalidRiskDate]=useState(false);
  const [removeRisk,setRemoveRisk]=useState<Risk|null>(null);
  const [riskFilter,setRiskFilter]=useState<{severity:string;probability:string}|null>(null);
  const [highlightedRisk,setHighlightedRisk]=useState('');
  const [riskJump,setRiskJump]=useState<{id:string}|null>(null);
  const [savedAt,setSavedAt]=useState('');
  const paper=useRef<HTMLElement>(null);
  const workspace=useRef<HTMLDivElement>(null);
  const active=useRef(false);
  const revision=useRef(0);
  const roleCanEdit=kind==='assignment'?['SUPER_ADMIN','ADMIN_PMO','MANAGER_PMO'].includes(user.role):kind==='risk'?['SUPER_ADMIN','ADMIN_PMO','MANAGER_PMO','PM'].includes(user.role):user.role!=='VIEWER';
  const permissions=kind==='mom'?user.momPermissions:kind==='risk'?user.riskPermissions:user.assignmentPermissions;
  const canCreate=permissions?.create??roleCanEdit;
  const canEdit=(version>0?(permissions?.update??roleCanEdit):canCreate)&&draft.fields.issued!=='true';
  const publishLabel=kind==='risk'?'Terbitkan daftar risiko':'Terbitkan Dokumen';
  const available=kind==='risk'&&user.role==='PM'?projects.filter(p=>p.detail.pm.trim().toLowerCase()===user.name.trim().toLowerCase()):projects;
  const f=draft.fields;
  const archiveRows=archiveQuery.trim()?list.filter(doc=>{
    const fields=doc.data.fields;
    const project=allProjects.find(item=>item.id===doc.data.projectId);
    return matchesSettingsSearch(archiveQuery,fields.projectName,fields.projectNo,project?.id,project?.code,project?.detail.name,
      fields.purpose,kind==='mom'?momNumber(fields):fields.number,fields.writer,fields.author,fields.manager,fields.pm,fields.signerName,
      fields.customer,fields.company,fields.date,fields.date&&dateLabel(fields.date),dateLabel(doc.updated,'short'),
      fields.issued==='true'?'Terbit':'Draf');
  }):list;
  const personOptions=(kind==='assignment'?directory?.pm:directory?.authors)??[];
  const pickerValue=kind==='assignment'?f.pmId||personOptions.find(p=>p.name===f.pm)?.id||'':f.authorId||personOptions.find(p=>p.name===f.author)?.id||'';

  const showDocumentLogo=logoPreviewOverride??draft.layout?.showLogo===true;
  const previewLogo=!showDocumentLogo?'':f.issued==='true'?(draft.logo||defaultDocumentLogo):sessionLogo;
  const selectedSigner=directory?.signers?.find(person=>person.id===f.signerId);
  const signerName=f.issued==='true'?f.signerName:selectedSigner?.name??f.signerName;
  const signerTitle=f.issued==='true'?f.signerTitle:selectedSigner?.title??f.signerTitle;
  const signerDepartment=f.issued==='true'?f.signerDepartment:selectedSigner?.department??f.signerDepartment;
  const required=kind==='assignment'?[['signerId','nama penandatangan'],['pm','PM'],['projectName','proyek'],['customer','pelanggan'],['classification','klasifikasi'],['date','tanggal surat']]:kind==='risk'?[['projectName','nama proyek'],['date','tanggal'],['author','penyusun']]:[['purpose','tujuan rapat'],['date','tanggal']];
  const missing=required.filter(([key])=>!f[key]?.trim()).map(([,label])=>label);
  const numberIssue=f.numberMode==='Manual'&&(!f.number?.trim()||f.number.trim().length>160)?'nomor dokumen manual (maksimal 160 karakter)':'';
  const publishMissing=numberIssue?[...missing,numberIssue]:missing;

  useEffect(()=>{
    if(kind!=='assignment'||!directory||!draft.projectId||version>0||f.pmId||f.issued==='true'||!f.pm)return;
    const person=directory.pm.find(row=>row.name.toLocaleLowerCase('id')===f.pm.toLocaleLowerCase('id'));
    if(person)change(current=>({fields:{...current.fields,...assignedManager(person)}}));
  },[kind,directory,draft.projectId,version,f.pmId,f.pm,f.issued]);

  const scopedRiskDirectory=riskDirectory.items[0]?.riskProjectId===draft.projectId?riskDirectory.items[0]:undefined;
  const projectRiskAuthor=scopedRiskDirectory?.riskProjectAuthor;
  useEffect(()=>{
    if(kind!=='risk'||!canEdit||f.authorMode!=='project-pm'||!scopedRiskDirectory)return;
    const person=projectRiskAuthor;
    const next={authorId:person?.id??'',author:person?.name??'',authorTitle:person?.title??'',authorDepartment:person?.department??''};
    if(Object.entries(next).every(([key,value])=>(f[key]??'')===value))return;
    change(current=>({fields:{...current.fields,...next},...(current.fields.authorId!==next.authorId?{signatures:{...current.signatures,author:''}}:{})}));
  },[kind,canEdit,scopedRiskDirectory,f.authorMode,f.authorId,f.author,f.authorTitle,f.authorDepartment]);

  const riskRowsInEditor=riskWorking??draft.risks;
  const rowDirty=Boolean(riskWorking&&riskRowsChanged(draft.risks,riskWorking));
  const riskBusy=kind==='risk'&&state==='Menyimpan…';
  const riskGuard=useProjectEditGuard(kind==='risk'&&(rowDirty||dirty||invalidRiskDate),()=>active.current,discardRiskRows);

  const assignmentGuard=useProjectEditGuard(kind==='assignment'&&canEdit&&dirty,()=>active.current,()=>setDirty(false));
  const momUnsaved=dirty||attendeeDraft||momInvalidDates.length>0||photosLoading;
  const momGuard=useProjectEditGuard(kind==='mom'&&canEdit&&momUnsaved,()=>active.current,resetMomTransient);

  function cancelPhotoUpload(){
    photoRequest.current.token++;
    photoRequest.current.running=false;
    setPhotosLoading(false);
    photoReplacement.current=undefined;
  }

  function resetMomTransient(){
    cancelPhotoUpload();
    setPhotoError('');setPhotoNames({});setPhotoPreview(undefined);
    setAttendeeDraft(false);
    setMomInvalidDates([]);
  }

  function markMomDate(key:string,invalid:boolean){
    setMomInvalidDates(previous=>invalid?previous.includes(key)?previous:[...previous,key]:previous.filter(value=>value!==key));
  }

  function focusMomEditor(){
    requestAnimationFrame(()=>workspace.current?.querySelector<HTMLElement>('#mom-editor-title')?.focus());
  }

  function stageRisks(update:(rows:Risk[])=>Risk[]){
    if(!canEdit||active.current)return;
    setRiskWorking(current=>{
      const next=update(current??draft.risks);
      return riskRowsChanged(draft.risks,next)?next:null;
    });
  }

  function discardRiskRows(){
    setRiskWorking(null);
    setRemoveRisk(null);
    if(state==='Gagal menyimpan'&&!riskConflict){
      setState(dirty?'Perubahan belum disimpan':savedAt?'Tersimpan':'');
      setError('');
    }
  }

  function change(data:Partial<DocData>|((current:DocData)=>Partial<DocData>)){
    revision.current++;
    setDraft(current=>({...current,...(typeof data==='function'?data(current):data)}));
    setDirty(true);
    if(kind!=='mom'||!active.current){setState('Perubahan belum disimpan');setError('')}
  }
  function fieldChange(key:string,value:string){
    change(current=>({fields:{...current.fields,[key]:value,...(key==='numberMode'&&value==='Otomatis'?{number:''}:{}),...(kind==='mom'&&key==='date'?{revisionDate:plusWorkingDays(value)}:{})}}));
  }
  function selectProject(key:string){
    const p=projects.find(p=>p.id===key);
    const preferred=p&&personOptions.find(person=>('master:'+person.id===p.references?.pmId||person.id===p.references?.pmId)||person.name.toLocaleLowerCase('id')===p.detail.pm.trim().toLocaleLowerCase('id'));
    const update=()=>change({projectId:key,fields:{...f,
      ...(p?{projectName:p.detail.name,projectNo:p.code||p.id,customer:p.detail.customer}:
        kind==='risk'?{projectName:''}:{}),
      ...(kind==='assignment'&&p?assignedManager(preferred,p.detail.pm):{}),
      ...(kind==='risk'&&key!==draft.projectId?{authorMode:'project-pm',authorId:'',author:'',authorTitle:'',authorDepartment:''}:{})
    },...(key!==draft.projectId?{signatures:{...draft.signatures,[kind==='assignment'?'signer':kind==='risk'?'author':'manager']:''}}:{})});

    if(kind==='risk'&&rowDirty&&key!==draft.projectId)riskGuard.exit(()=>{discardRiskRows();update()});
    else update();
  }
  async function persist(publish=false,stagedRisks?:Risk[]){
    if(!canEdit||active.current||publish&&kind==='assignment'&&user.approvalAccess===false||kind==='risk'&&(riskConflict||rowDirty&&!stagedRisks))return false;
    if(kind==='risk'&&publish&&!draft.risks.length){setError('Tambahkan sedikitnya satu risiko sebelum menerbitkan.');return false}
    if((publish||kind==='mom')&&workspace.current?.querySelector('.signature-field[aria-busy="true"]')){
      setError('Tunggu hingga tanda tangan selesai diproses.');return false;
    }
    if(kind==='mom'&&photoRequest.current.running)return false;
    if(kind==='mom'&&attendeeDraft){setError('Tambahkan nama peserta yang sedang diketik sebelum menyimpan dokumen.');return false}
    if(kind==='risk'&&!draft.projectId){
      setError('Pilih proyek sebelum menerapkan perubahan risiko.');
      return false;
    }
    if(kind==='mom'&&momInvalidDates.length>0||workspace.current&&[...workspace.current.querySelectorAll<HTMLInputElement>('[data-date-control]')].some(input=>input.validity.customError)){
      setError('Periksa tanggal yang belum valid sebelum menyimpan.');setState('Gagal menyimpan');return false;
    }
    if(!stagedRisks&&!dirty&&!publish&&version>0)return true;
    if(publish&&publishMissing.length){setError('Lengkapi '+publishMissing.join(', ')+'.');return false}
    active.current=true;setState('Menyimpan…');setError('');
    const at=revision.current;
    try{
      const data=kind==='risk'?{...draft,risks:(stagedRisks??draft.risks).map(item=>({...item,impacts:normalizeRiskImpacts(item.impacts)}))}:draft;
      const saved=await api<Saved<DocData>>(endpoint+'/'+documentId,'PUT',{version,data,publish});
      setVersion(saved.version);setSavedAt(saved.updated);setList(rows=>[saved,...rows.filter(row=>row.id!==saved.id)]);
      if(stagedRisks)setRiskWorking(null);
      if(at===revision.current||publish){setDraft(saved.data);setDirty(false);setState('Tersimpan')}
      else {
        if(stagedRisks||kind==='risk')setDraft(current=>({...current,
          ...(stagedRisks?{risks:saved.data.risks}:{}),
          ...(kind==='risk'&&saved.data.fields.number?{fields:{...current.fields,number:saved.data.fields.number}}:{}),
        }));
        setState('Perubahan belum disimpan');
      }
      if(publish)notify(kind==='risk'?'Daftar risiko diterbitkan.':kind==='mom'?'Notulen diterbitkan.':'Surat diterbitkan.');
      return at===revision.current||publish;
    }catch(e){
      if ((kind === 'risk') && (e instanceof ApiError) && (e.status === 409)) setRiskConflict(true);
      setError((e as Error).message);setState('Gagal menyimpan');return false;
    }finally{active.current=false}
  }
  function requestDocument(saved?:Saved<DocData>){
    if(saved?.id===documentId){setHistory(false);return}
    if(kind==='assignment'&&dirty){assignmentGuard.exit(()=>void load(saved));return;}
    if(kind==='risk'&&(rowDirty||dirty||riskConflict||invalidRiskDate)){
      riskGuard.exit(()=>void load(saved));return;
    }
    if(kind==='mom'&&momUnsaved){
      momGuard.exit(()=>void load(saved));
    }else void load(saved);
  }

  function installDraft(saved?:Saved<DocData>){
    if(kind==='mom')resetMomTransient();
    const defaults=initial(kind,user);
    const savedFields=saved?.data.fields;
    setDraft(saved?{...defaults,...saved.data,fields:(kind==='assignment'||kind==='risk')&&savedFields?.issued==='true'?
      saved.data.fields:{...defaults.fields,...savedFields,...(kind==='mom'?{momLayout:savedFields?.issued==='true'?(savedFields.momLayout||'legacy'):'modern-v2'}:{}),...(kind==='risk'&&!savedFields?.authorMode&&savedFields?.authorId?{authorMode:'manual'}:{})},photos:saved.data.photos??[],signatures:saved.data.signatures??{},risks:saved.data.risks??[],followups:saved.data.followups??[]}:defaults);setDocumentId(saved?.id??id());setVersion(saved?.version??0);setDirty(false);
    setSavedAt(saved?.updated??'');setState(saved?'Tersimpan':'');setRiskWorking(null);setRemoveRisk(null);
    setRiskConflict(false);setInvalidRiskDate(false);setRiskFilter(null);setHighlightedRisk('');setRiskJump(null);setError('');setHistory(false);
    setLogoPreviewOverride(undefined);
    if(kind==='mom')focusMomEditor();
    if(!saved&&kind==='assignment'){notify('Draf penunjukan baru siap diisi.');requestAnimationFrame(()=>document.getElementById('assignment-project')?.focus())}
  }

  async function load(saved?:Saved<DocData>){
    if(active.current)return;
    if(saved?.id===documentId){setHistory(false);return}
    if(!saved){installDraft();return}
    active.current=true;setState('Memuat…');setError('');
    try{installDraft(await api<Saved<DocData>>(endpoint+'/'+saved.id))}
    catch(error){setError((error as Error).message);setState('Gagal memuat')}
    finally{active.current=false}
  }

  async function reloadRisk(){
    if(active.current)return;
    active.current=true;
    setState('Menyimpan…');
    try{
      const saved=await api<Saved<DocData>>(endpoint+'/'+documentId);
      retryList();
      installDraft(saved);
      requestAnimationFrame(focusRiskTable);
    }catch(e){
      setError((e as Error).message);setState('Gagal menyimpan');
    }finally{active.current=false}
  }
  async function deleteDoc(doc:Saved<DocData>){
    if(active.current)return;
    active.current=true;
    setRemoving(true);
    setRemoveError('');
    try{
      await api(endpoint+'/'+doc.id,'DELETE',{version:doc.version});
      setList(rows=>rows.filter(row=>row.id!==doc.id));
      if(documentId===doc.id)installDraft();
      setRemove(null);
      notify('Dokumen dihapus.');
    }catch(e){
      setRemoveError((e as Error).message);
      if (e instanceof ApiError && [404, 409].includes(e.status)) retryList();
    } finally {
      active.current = false;
      setRemoving(false);
    }
  }
  useEffect(()=>()=>{photoRequest.current.token++},[]);

  async function photosChange(files:FileList,replacement?:number){
    if(!canEdit||!files.length||photoRequest.current.running)return;
    const selected=Array.from(files);
    if(replacement!==undefined&&selected.length!==1){setPhotoError('Pilih satu foto pengganti.');return}
    if(replacement===undefined&&selected.length+draft.photos.length>10){setPhotoError('Maksimal 10 foto per notulen.');return}
    const token=++photoRequest.current.token;
    photoRequest.current.running=true;
    setPhotosLoading(true);setPhotoError('');
    try{
      const photos=await Promise.all(selected.map(async file=>{
        try{return await documentImage(file)}
        catch(error){throw new Error(file.name+'. '+(error as Error).message)}
      }));
      if(token!==photoRequest.current.token)return;
      setPhotoNames(names=>({...names,...Object.fromEntries(photos.map((src,index)=>[src,selected[index].name]))}));
      change(current=>({photos:replacement===undefined?[...current.photos,...photos]:
        current.photos.map((src,index)=>index===replacement?photos[0]:src)}));
    }catch(e){if(token===photoRequest.current.token)setPhotoError((e as Error).message)}
    finally{if(token===photoRequest.current.token){photoRequest.current.running=false;setPhotosLoading(false)}}
  }
  function choosePhotos(replacement?:number){
    const control=photoInput.current;
    if(!canEdit||!control||photosLoading)return;
    photoReplacement.current=replacement;
    control.multiple=replacement===undefined;
    control.click();
  }

  function focusRiskTable(){
    workspace.current?.querySelector<HTMLElement>('#risk-register-title')?.focus({preventScroll:true});
  }

  const riskAuthor=f.authorMode==='project-pm'?projectRiskAuthor:directory?.authors.find(person=>person.id===f.authorId);
  const riskAuthorTitle=f.authorTitle??(f.issued==='true'?'':riskAuthor?.title??'');
  const riskAuthorDepartment=f.authorDepartment??(f.issued==='true'?'':riskAuthor?.department??'');
  const riskSigners=[['author','Penyusun',f.author]] as const;
  const riskRows=[['No','Identifikasi','Dampak','Keparahan','Probabilitas','Tindak lanjut'],...riskRowsInEditor.map((r,i)=>[String(i+1),r.description,normalizeRiskImpacts(r.impacts).join(', '),r.severity,r.probability,r.response])];
  const fileName=kind==='assignment'?'Penunjukan-PM-'+(f.projectNo||f.date||'Draf')
    :kind==='risk'?'Daftar-Risiko-'+(draft.projectId||f.date||'Draf'):'Notulen-'+(f.date||'Draf');
  const riskDownloadHintId=useId();
  const riskDownloadBlocked=kind==='risk'&&(rowDirty||riskBusy||riskConflict);
  const riskDownloadHint=riskConflict?'Muat ulang versi tersimpan untuk mengunduh.':
    riskBusy?'Tunggu hingga penyimpanan selesai untuk mengunduh.':'Terapkan perubahan untuk mengunduh.';
  const readinessIssues=[...publishMissing.map(label=>'Lengkapi '+label),...(kind==='assignment'?[
      ...(!draft.projectId?['Pilih proyek terkait']:[]),...(!f.pmId?['Pilih Project Manager dari direktori']:[]),
      ...(user.approvalAccess===false?['Penerbitan memerlukan hak persetujuan']:[])
    ]:kind==='risk'?[
      ...(!draft.projectId?['Pilih proyek terkait']:[]),...(!draft.risks.length?['Tambahkan minimal satu risiko']:[]),
      ...(rowDirty?['Terapkan perubahan risiko']:[]),...(riskConflict?['Muat ulang versi tersimpan']:[]),
      ...(invalidRiskDate?['Periksa tanggal']:[])
    ]: [...(photosLoading?['Tunggu pemrosesan foto']:[]),...(attendeeDraft?['Tambahkan peserta yang sedang diketik']:[]),...(momInvalidDates.length?['Periksa tanggal yang belum valid']:[])])];
  const readiness=<DocumentReadiness issues={readinessIssues}/>;
  const momProject=kind==='mom'?allProjects.find(project=>project.id===draft.projectId):undefined;
  const previewPane=<DocumentPreview key={documentId} paper={paper} showRefreshStatus={kind==='risk'} className={kind==='mom'?'mom-paper-stage':''}
    toolbar={<>{f.issued==='true'?<Pill tone="green">Terbit</Pill>:kind==='mom'?<Pill tone="gray">Draf</Pill>:null}
      <label className="check"><input data-slot="checkbox" type="checkbox" checked={showDocumentLogo}
        onChange={event=>canEdit?change(current=>({layout:{font:current.layout?.font??'Arial',size:current.layout?.size??11,margin:25.4,showLogo:event.target.checked}})):setLogoPreviewOverride(event.target.checked)}/> Tampilkan logo</label>
      {f.issued!=='true'&&<span className="muted" role="status">{readinessIssues.length?readinessIssues.length+' hal belum lengkap':'Isian siap'}</span>}
      {riskDownloadBlocked&&<span className="muted document-download-hint" id={riskDownloadHintId}>{riskDownloadHint}</span>}</>}
    actions={<><DocumentPrint paper={paper} name={fileName} onError={setError} disabled={riskDownloadBlocked}/>
      <DocumentExport paper={paper} name={fileName} formats={kind==='mom'?['Word','PDF']:undefined} onError={setError}
        disabled={riskDownloadBlocked} describedBy={riskDownloadBlocked?riskDownloadHintId:undefined}/></>}>
      <article ref={paper} className={'paper '+kind+'-paper'} {...paperLayout({...draft.layout,margin:25.4,font:draft.layout?.font??'Arial',size:draft.layout?.size??11,showLogo:showDocumentLogo})}>
        {kind==='mom'?<MomDocumentContents data={{...draft,logo:previewLogo}} project={momProject?{name:momProject.detail.name,code:momProject.code||momProject.id,customer:momProject.detail.customer}:undefined}/>:<header className="document-letterhead">
          {previewLogo&&<SafeDocumentLogo className="paper-logo" logo={previewLogo} alt="Logo dokumen"/>}
          {f.letterhead&&<p>{f.letterhead}</p>}
          <h2>{info.docTitle}</h2>
          {kind==='assignment'&&<p className="document-number">{f.number||(f.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')}</p>}
          {kind==='risk'&&<p className="document-number">{f.number||(f.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')}</p>}
        </header>}
        {kind==='assignment'&&<>

          <section className="paper-section">
            <h3>Penandatanganan</h3>
            <PaperFacts rows={[['Nama',signerName],['Jabatan',signerTitle],['Department',signerDepartment]]}/>
            <p>Menunjuk <strong>{f.pm||'—'}</strong> sebagai Project Manager untuk proyek berikut.</p>
            <h3>Informasi Proyek</h3>
            <PaperFacts rows={[['Proyek',f.projectName],['Nomor proyek',f.projectNo],['Pelanggan',f.customer],
              ['Klasifikasi',f.classification?<span className={'paper-classification paper-classification-'+(f.classification==='Small'?'green':f.classification==='Big'?'red':'amber')}>{f.classificationLabel||classificationLabel(f.classification)}</span>:'-'],
              ['Project Manager',f.pm],['Jabatan PM',f.pmTitle],['Department',f.pmUnit]]}/>
            <div className="assignment-signature"><p>{f.place||'—'}, {dateLabel(f.date)}</p>
              <div className="signature-space">
                <div className="paper-signature-space">{draft.signatures.signer&&<img className="signed-image" src={draft.signatures.signer} alt="Tanda tangan penandatangan"/>}</div>
                <p><strong>{signerName||'—'}</strong></p>
              </div>
              {signerTitle&&<p>{signerTitle}</p>}
            </div>
          </section>
        </>}
        {kind==='risk'&&<>
          <section className="paper-section"><h3>Informasi penilaian</h3>
            <PaperFacts rows={[['Proyek',f.projectName],['Penyusun',f.author],['Tempat',f.place],['Tanggal',dateLabel(f.date)],
              ['Jumlah risiko',String(riskRowsInEditor.length)]]}/>
          </section>
          <RiskMapDocument risks={riskRowsInEditor}/>
          <section className="paper-section"><h3>Daftar risiko</h3><PaperTable rows={riskRows} riskLevels/>
            {riskSigners.map(([key,label,name])=><div key={key} className="assignment-signature"><p>{f.place||'—'}, {dateLabel(f.date)}</p>
              <div className="signature-space">
              <div className="paper-signature-space">{draft.signatures[key]&&<img className="signed-image" src={draft.signatures[key]} alt={'Tanda tangan '+label}/>}</div>
              <p><strong>{name||'—'}</strong></p></div>{riskAuthorTitle&&<p>{riskAuthorTitle}</p>}{riskAuthorDepartment&&<p>{riskAuthorDepartment}</p>}
            </div>)}
          </section>
        </>}
      </article>
  </DocumentPreview>;
  function renderFields(fields:Input[], fullWidth=false){
    return fields.filter(([key])=>(key!=='number'||f.numberMode==='Manual')&&!(kind==='mom'&&['attendees','previous','result'].includes(key))).map(([key,label,type])=>{
      const mandatory=key==='number'&&f.numberMode==='Manual'||required.some(([requiredKey])=>requiredKey===key);
      const placeholder=kind==='assignment'&&type!=='date'
        ?(type?.startsWith('select:')?'Pilih ':'Isi ')+label[0].toLocaleLowerCase('id-ID')+label.slice(1)
        :kind==='mom'&&key==='number'?'NTLN/241126/PMO/2026':documentExamples[key];
      const autoField=kind==='assignment'&&(['pmTitle','pmUnit','signerTitle','signerDepartment'].includes(key)||Boolean(draft.projectId)&&['projectName','projectNo','customer'].includes(key))||
        kind==='risk'&&key==='projectName';
      if((kind==='assignment'&&key==='pm')||(kind==='risk'&&key==='author')){
        const controlId=kind==='assignment'?'assignment-manager':'risk-author';
        const currentName=f[key];
        const options=personOptions.map(person=>({id:person.id,label:person.name,keywords:person.unit}));
        const hasOption=options.some(option=>option.id===pickerValue);
        const displayValue=hasOption?pickerValue:currentName?'__saved__':'';
        if(currentName&&!hasOption)options.push({id:'__saved__',label:currentName,keywords:undefined});
        return <div className="field span-full" key={key}>
          <label htmlFor={controlId}>{kind==='risk'?<FieldLabel label={label} required={mandatory}/>:label}</label>
          <SearchableSelect id={controlId} label={label} value={displayValue} options={options}
            emptyLabel={directoryLoading?'Memuat daftar…':'Pilih '+label.toLocaleLowerCase('id')}
            disabled={!canEdit||directoryLoading||!personOptions.length} required={mandatory}
            onChange={next=>{
              const person=personOptions.find(row=>row.id===next);
              if(next==='__saved__')return;
              change(current=>({fields:{...current.fields,...(kind==='assignment'?assignedManager(person):{author:person?.name??'',authorId:person?.id??'',authorTitle:person?.title??'',authorDepartment:person?.department??''})},
                ...(kind==='risk'&&next!==current.fields.authorId?{signatures:{...current.signatures,author:''}}:{})}));
            }}/>
          {directoryError&&<button type="button" className="table-link" onClick={retryDirectory}>Gagal memuat daftar. Coba lagi.</button>}
        </div>;
      }
      return <FormField label={label} required={mandatory} className={fullWidth||type==='textarea'||key==='projectName'||(kind==='assignment'||kind==='risk'||kind==='mom')&&(key==='date'||key==='classification'||key==='place'&&f.numberMode==='Manual')||kind==='mom'&&key==='columns'?'span-full':''} key={key}>
        {type==='textarea'?<Textarea grow="note" placeholder={placeholder} aria-required={mandatory||undefined} value={f[key]||''} onChange={e=>fieldChange(key,e.target.value)}/>
          :type?.startsWith('select:')?<Select searchable searchLabel={label} className={key==='classification'?'document-classification document-classification-'+(f.classification||'none'):undefined} disabled={key==='numberMode'&&kind==='risk'&&version>0&&Boolean(f.number)&&f.numberMode!=='Manual'} aria-required={mandatory||undefined} placeholder={placeholder}
            clearLabel={mandatory||['approval','numberMode','columns','revisionMode'].includes(key)?undefined:'Hapus nilai '+label}
            aria-describedby={key==='columns'?'mom-photo-layout-help':undefined} value={key==='numberMode'?(f[key]||'Otomatis'):f[key]||''} onChange={e=>fieldChange(key,e.target.value)}>
            {type.slice(7).split(',').map(value=><option key={value} value={value}>{key==='classification'?classificationLabel(value):value}</option>)}
          </Select>:type==='date'?<DateInput label={label} placeholder={placeholder} aria-required={mandatory||undefined} value={f[key]||''} key={kind==='risk'?documentId:undefined} onInvalidDraft={kind==='risk'?setInvalidRiskDate:kind==='mom'?invalid=>markMomDate(key,invalid):undefined} onValue={value=>fieldChange(key,value)}/>
          :type==='time'?<span className="input-example" data-example={!f[key]?placeholder:undefined}>
            <TextInput aria-required={mandatory||undefined} type="time" value={f[key]||''} onChange={e=>fieldChange(key,e.target.value)}/>
          </span>:<TextInput aria-required={mandatory||undefined} maxLength={key==='number'?160:undefined} type={type||'text'} value={(key==='signerTitle'?signerTitle:key==='signerDepartment'?signerDepartment:f[key])||''}
            disabled={autoField} placeholder={key==='pmUnit'?'Dari master PM':placeholder} onChange={e=>fieldChange(key,e.target.value)}/>}
      </FormField>;
    });
  }
  const logoField=<UiCard layout="existing" className="panel padded document-field-card document-logo-card"><UiCardHeader as="h3" layout="existing">Logo Dokumen</UiCardHeader>
    <UiCardContent layout="existing"><label className="check"><input data-slot="checkbox" type="checkbox" checked={showDocumentLogo}
      onChange={event=>canEdit?change(current=>({layout:{font:current.layout?.font??'Arial',size:current.layout?.size??11,margin:25.4,showLogo:event.target.checked}})):setLogoPreviewOverride(event.target.checked)}/> Tampilkan Logo</label>
    {canEdit&&<SessionDocumentLogo scope={kind} disabled={riskBusy}/>}</UiCardContent>
  </UiCard>;
  function momFields(step:number){
    return <fieldset disabled={!canEdit} className={"field-grid clean-fieldset"+(step===0?" assignment-fields":"")}>
      {step===6&&<p className="mom-section-help span-full">Atur batas waktu untuk mengajukan koreksi atas notulen serta instruksi tambahan, bila diperlukan.</p>}{step===9&&<p className="mom-section-help span-full">Akhiri isi notulen dengan kalimat penutup singkat sebelum penandatanganan.</p>}{step!==7&&renderFields(step===8?steps[step].fields.slice(0,1):step===0?steps[step].fields.filter(([key])=>key!=='purpose'):steps[step].fields,step===8)}
      {step===2&&<AttendeeFields key={documentId} fields={f} onDraftChange={setAttendeeDraft}
        change={values=>change(current=>({fields:{...current.fields,...values}}))}/>}
      {step===4&&steps[4].fields.map(([key,label])=><OutcomeField key={key} label={label} readOnly={!canEdit} value={f[key]||''} plain={f[key+'Format']==='plain'} change={value=>change(current=>({fields:{...current.fields,[key]:value,[key+'Format']:'plain'}}))}/>)}
      {step===3&&<div className="span-full fields">
        <p className="muted" id="mom-photo-layout-help">Jumlah foto dalam satu baris pada pratinjau dokumen.</p>
        <div className="photo-drop" tabIndex={canEdit?0:undefined} onDragOver={event=>{if(canEdit)event.preventDefault()}}
          onDrop={event=>{if(canEdit){event.preventDefault();void photosChange(event.dataTransfer.files)}}}
          onPaste={event=>{if(canEdit&&event.clipboardData.files.length){event.preventDefault();void photosChange(event.clipboardData.files)}}}>
          <Camera size={23} aria-hidden="true"/>
          <Button type="button" className="button" pending={photosLoading?'Menyiapkan foto…':undefined}
            disabled={!canEdit||draft.photos.length>=10} onClick={()=>choosePhotos()}>Tambah foto</Button>
          <small className="muted">PNG, JPEG, WebP · hingga 5 MB per foto · {draft.photos.length}/10</small>
          <input data-slot="file-input" hidden ref={photoInput} aria-label="Foto lampiran" type="file" accept="image/png,image/jpeg,image/webp"
            disabled={!canEdit||photosLoading} onChange={event=>{
              const replacement=photoReplacement.current;
              photoReplacement.current=undefined;
              if(event.currentTarget.files)void photosChange(event.currentTarget.files,replacement);
              event.currentTarget.value='';
            }}/>
        </div>
        {photoError&&<ErrorBox message={photoError}/>}
        <div className="mom-photo-gallery">{draft.photos.map((src,index)=>{
          const label='Foto '+(index+1);
          return <figure key={index}>
            <button type="button" className="photo-thumbnail" aria-label={'Lihat '+label} onClick={()=>setPhotoPreview(src)}><img src={src} alt={label}/></button>
            <figcaption title={photoNames[src]}>{photoNames[src]||label}</figcaption>
            {canEdit&&<div className="heading-actions">
              <Button className="button" type="button" disabled={photosLoading} onClick={()=>choosePhotos(index)} aria-label={'Ganti '+label}>Ganti</Button>
              <Button className="button danger-text" type="button" disabled={photosLoading} aria-label={'Hapus '+label}
                onClick={()=>change(current=>({photos:current.photos.filter((_,position)=>position!==index)}))}><NavIcon name="trash"/> Hapus</Button>
            </div>}
          </figure>;
        })}</div>
        {canEdit&&draft.photos.length>0&&<Button className="button danger-text" type="button" disabled={photosLoading} onClick={()=>{cancelPhotoUpload();change({photos:[]})}}><NavIcon name="trash"/> Hapus semua foto</Button>}
      </div>}
      {step===5&&<div className="span-full fields">{draft.followups.map(item=>{
          const update=(key:keyof Follow,value:string)=>change({followups:draft.followups.map(r=>r.id===item.id?{...r,[key]:value}:r)});
          return <div className="row-editor fields" key={item.id}><label>Pihak<Select searchable searchLabel="Pihak" value={item.side} onChange={e=>update('side',e.target.value)}><option>Internal</option><option>Pelanggan</option></Select></label><label>Uraian<Textarea placeholder="Kirim hasil pengujian ke pelanggan" value={item.note} onChange={e=>update('note',e.target.value)}/></label><label>PIC<TextInput placeholder="PM Dokumen Contoh 01" value={item.pic} onChange={e=>update('pic',e.target.value)}/></label><label>Tenggat<DateInput label="Tenggat" value={item.due} onInvalidDraft={invalid=>markMomDate(item.id,invalid)} onValue={value=>update('due',value)}/></label><button className="subtle-button danger-text" onClick={()=>{markMomDate(item.id,false);change({followups:draft.followups.filter(v=>v.id!==item.id)})}}><NavIcon name="trash"/> Hapus</button></div>
        })}<Button className="button" onClick={()=>change({followups:[...draft.followups,{id:id(),side:'Internal',note:'',pic:'',due:''}]})}><Plus size={15}/> Tambah tindak lanjut</Button></div>}
      {step===7&&<div className="span-full mom-signing-groups">
        <p className="mom-section-help">Isi identitas penandatangan internal. Gambar tanda tangan bersifat opsional.</p>
        {([['writer','Notulis'],['manager','Penyetuju internal']] as const).map(([key,label])=><section className="mom-signer-group" key={key}>
          <h4>{label}</h4>
          <div className="field-grid">{renderFields(steps[7].fields.filter(([field])=>field===key||field===key+'Title'))}</div>
          <Signature label={label} disabled={!canEdit} value={draft.signatures[key]||''} change={signature=>change(current=>({signatures:{...current.signatures,[key]:signature}}))}/>
        </section>)}
      </div>}
      {step===8&&f.approval==='Tampilkan'&&<div className="span-full mom-signing-groups"><p className="mom-section-help">Tambahkan kelompok penyetuju pelanggan sesuai kebutuhan. Gambar tanda tangan bersifat opsional.</p>
        {momCustomerApprovals(draft).map((entry,index)=>{
          const patch=(key:'label'|'approver1'|'approver2',value:string)=>change(current=>({customerApprovals:momCustomerApprovals(current).map(item=>item.id===entry.id?{...item,[key]:value}:item)}));
          return <section key={entry.id} className="row-editor fields mom-approval-group">
            <div className="split">
              <h4>Persetujuan Pelanggan {index+1}</h4>
              {canEdit&&<UiButton type="button" className="icon-button danger-text" title={'Hapus persetujuan pelanggan '+(index+1)} aria-label={'Hapus persetujuan pelanggan '+(index+1)}
                onClick={()=>change(current=>{
                  const signatures={...current.signatures};
                  delete signatures[momApprovalSignatureKey(entry.id,1)];
                  delete signatures[momApprovalSignatureKey(entry.id,2)];
                  return {customerApprovals:momCustomerApprovals(current).filter(item=>item.id!==entry.id),signatures};
                })}><NavIcon name="trash"/></UiButton>}
            </div>
            <FormField label="Label persetujuan"><TextInput placeholder="Persetujuan pelanggan" maxLength={250} value={entry.label} onChange={e=>patch('label',e.target.value)}/></FormField>
            <div className="signature-grid">
              {([1,2] as const).map(slot=>{
                const key=slot===1?'approver1':'approver2';
                const signatureKey=momApprovalSignatureKey(entry.id,slot);
                const label='Penyetuju pelanggan '+slot;
                return <div key={slot} className="fields">
                  <FormField label={label}><TextInput placeholder="Nama penyetuju pelanggan" maxLength={250} value={entry[key]} onChange={e=>patch(key,e.target.value)}/></FormField>
                  <Signature label={label} disabled={!canEdit} value={draft.signatures[signatureKey]||''} change={signature=>change(current=>({signatures:{...current.signatures,[signatureKey]:signature}}))}/>
                </div>;
              })}
            </div>
          </section>;
        })}
        {canEdit&&<Button type="button" className="button" disabled={momCustomerApprovals(draft).length>=30}
          onClick={()=>change(current=>({customerApprovals:[...momCustomerApprovals(current),{id:id(),label:'Persetujuan pelanggan',approver1:'',approver2:''}]}))}><Plus size={15}/> Tambah Persetujuan Pelanggan</Button>}
      </div>}    </fieldset>;
  }
  const documentActions=canEdit&&<DocumentEditorFooter status={<><span role="status">{kind==='assignment'&&missing.length?'Lengkapi '+missing.join(', '):(state||'Draf belum disimpan')}</span>
    {kind==='assignment'&&user.approvalAccess===false&&<p id="assignment-approval-permission" className="space-small">Penerbitan surat memerlukan hak persetujuan.</p>}</>}>
    <Button className="button"
      disabled={state==='Menyimpan…'||kind==='mom'&&photosLoading||kind==='risk'&&(rowDirty||riskConflict||!draft.projectId||Boolean(missing.length))||(!dirty&&version>0&&!(kind==='mom'&&momInvalidDates.length))}
      onClick={()=>persist()}><Save size={16}/>
      {kind==='mom'?(state==='Menyimpan…'?state:'Simpan Draf'):kind!=='assignment'&&state==='Gagal menyimpan'?'Coba simpan lagi':version?'Simpan perubahan':'Simpan draf'}
    </Button>
    <Button className="button primary" disabled={state==='Menyimpan…'||Boolean(publishMissing.length)||
      (kind==='mom'?photosLoading:kind==='risk'?rowDirty||riskConflict||invalidRiskDate||!draft.projectId||!draft.risks.length:
        !draft.projectId||!f.pmId||user.approvalAccess===false)}
      aria-describedby={kind==='assignment'&&user.approvalAccess===false?'assignment-approval-permission':undefined}
      onClick={()=>setPublish(true)}>{publishLabel}</Button>
  </DocumentEditorFooter>;
  const projectLabel=kind==='assignment'?'Proyek':'Proyek terkait';
  const savedLinkedMom=kind==='mom'&&Boolean(list.find(row=>row.id===documentId)?.data.projectId);
  const projectPicker=<div className="span-full field"><label htmlFor={kind==='assignment'?'assignment-project':'document-project'}><FieldLabel label={projectLabel} required={kind!=='mom'}/></label>
    <SearchableSelect id={kind==='assignment'?'assignment-project':'document-project'} label={projectLabel} value={draft.projectId}
      required={kind!=='mom'} disabled={!canEdit||savedLinkedMom||state==='Menyimpan…'}
      emptyLabel={kind==='mom'?'Rapat Umum / Tidak terkait proyek':kind==='risk'?'Pilih proyek':'Pilih proyek atau isi manual'}
      legacyLabel={[draft.projectId,f.projectName||allProjects.find(project=>project.id===draft.projectId)?.detail.name].filter(Boolean).join(' · ')}
      options={[...(kind==='mom'?[{id:'',label:'Rapat Umum / Tidak terkait proyek'}]:[]),...available.map(p=>({id:p.id,label:(p.code||p.id)+' · '+p.detail.name}))]} onChange={key=>{
        if(kind!=='mom'){selectProject(key);return}
        const related=available.find(project=>project.id===key);
        change(current=>({projectId:key,fields:{...current.fields,
          projectName:related?.detail.name??'',projectNo:related?(related.code||related.id):'',projectCustomer:related?.detail.customer??''}}));
      }}/>{savedLinkedMom&&<small className="muted">Proyek dokumen yang tersimpan tidak dapat diganti.</small>}</div>;
  const editorPane=kind==='risk'?<div className="document-editor-cards no-print">
    <UiCard layout="existing" className="panel padded document-field-card risk-identity"><UiCardHeader as="h3" layout="existing">Informasi Dokumen</UiCardHeader>
      <UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset risk-identity-fields">{renderFields(riskHeaderFields)}</fieldset></UiCardContent>
    </UiCard>
    <UiCard layout="existing" className="panel padded document-field-card risk-identity"><UiCardHeader as="h3" layout="existing">Informasi Proyek</UiCardHeader>
      <UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset risk-identity-fields">{projectPicker}</fieldset></UiCardContent>
    </UiCard>
  </div>:<div className="document-editor no-print document-editor-cards">

    {kind==='mom'?<div className="document-editor-cards mom-sections">
      {[0,1,2,3,4,5,6,9,7,8].map(index=>{const section=steps[index];return <Fragment key={section.title}><UiCard layout="existing" className={"panel padded mom-editor-section document-field-card"+(index===6?" mom-revision-card":index===9?" mom-closing-card":index===7||index===8?" mom-signing-card":"")}
        aria-labelledby={index===0?'mom-editor-title':'mom-section-'+index}>
        <UiCardHeader as="h3" layout="existing" id={index===0?'mom-editor-title':'mom-section-'+index} tabIndex={index===0?-1:undefined}>{index===0?'Informasi Dokumen':index===7?'Penandatanganan':section.title}</UiCardHeader>
        <UiCardContent layout="existing">{momFields(index)}</UiCardContent>
      </UiCard>{index===0&&<UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Informasi Proyek</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit} className="field-grid clean-fieldset">{projectPicker}</fieldset></UiCardContent></UiCard>}{index===0&&<UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Tujuan Rapat</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit} className="field-grid clean-fieldset">{renderFields(steps[0].fields.filter(([key])=>key==='purpose'))}</fieldset></UiCardContent></UiCard>}</Fragment>})}
    </div>:<>
      <UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Informasi Dokumen</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset assignment-fields">{renderFields(assignmentFields.slice(9))}</fieldset></UiCardContent></UiCard>
      <UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Informasi Proyek</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset assignment-fields">
        {projectPicker}{renderFields(assignmentFields.filter(([key])=>key==='classification'))}
      </fieldset></UiCardContent></UiCard>
      <UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Project Manager</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset assignment-fields">{renderFields(assignmentFields.filter(([key])=>key==='pm'))}</fieldset></UiCardContent></UiCard>
      <UiCard layout="existing" className="panel padded document-field-card"><UiCardHeader as="h3" layout="existing">Penandatanganan</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset assignment-fields">
        <FormField label="Nama" required className="span-full">
          <SearchableSelect label="Nama" value={f.signerId||(f.issued==='true'&&signerName?'__archive__':'')} required emptyLabel="Pilih nama"
            legacyLabel={signerName} options={(directory?.signers??[]).map(({id,name})=>({id,label:name}))}
            disabled={!canEdit||directoryLoading||state==='Menyimpan…'} onChange={id=>{
              const person=directory?.signers?.find(row=>row.id===id);
              if(person)change(current=>({fields:{...current.fields,signerId:person.id,signerName:person.name,
                signerTitle:person.title??'',signerDepartment:person.department},
                ...(current.fields.signerId!==person.id?{signatures:{...current.signatures,signer:''}}:{})}));
            }}/>
        </FormField>
        <p className="span-full muted">Gambar tanda tangan opsional.</p><div className="span-full"><Signature key={documentId+f.signerId+draft.projectId} label="Penandatangan"
          value={draft.signatures.signer||''} disabled={!canEdit||state==='Menyimpan…'||!f.signerId}
          change={signature=>change(current=>({signatures:{...current.signatures,signer:signature}}))}/></div>
      </fieldset></UiCardContent></UiCard>



    </>}

    {logoField}
    {canEdit&&readiness}
  </div>;
  const riskAuthorOptions=[...(projectRiskAuthor?[{id:'__project_pm__',label:projectRiskAuthor.name+' (PM proyek)'}]:[]),
    ...(directory?.authors??[]).filter(person=>person.id!==projectRiskAuthor?.id).map(person=>({id:person.id,label:person.name}))];
  const riskAuthorPicker=<div className="span-full field"><label htmlFor="risk-author"><FieldLabel label="Nama" required/></label>
    <SearchableSelect id="risk-author" label="Nama" required value={f.authorMode==='project-pm'?(projectRiskAuthor?'__project_pm__':f.issued==='true'?f.authorId||'__saved__':''):f.authorId||''}
      legacyLabel={f.author} options={riskAuthorOptions} emptyLabel="Pilih penandatangan"
      disabled={!canEdit||riskBusy||directoryLoading} onChange={next=>{
        const person=next==='__project_pm__'?projectRiskAuthor:directory?.authors.find(candidate=>candidate.id===next);
        if(!person)return;
        change(current=>({fields:{...current.fields,authorMode:next==='__project_pm__'?'project-pm':'manual',authorId:person.id,author:person.name,authorTitle:person.title??'',authorDepartment:person.department??''},
          ...(current.fields.authorId!==person.id?{signatures:{...current.signatures,author:''}}:{})}));
      }}/>
    {f.authorMode==='project-pm'&&draft.projectId&&!projectRiskAuthor&&<small className="muted" role="status">{riskDirectory.error?'PM proyek tidak dapat dimuat. Pilih penandatangan yang diizinkan atau coba lagi.':scopedRiskDirectory?'PM proyek belum terhubung ke akun aktif. Pilih penandatangan yang diizinkan.':'Memuat PM proyek…'}</small>}
    {riskDirectory.error&&<Button type="button" className="table-link" onClick={riskDirectory.retry}>Coba lagi</Button>}
  </div>;
  const riskPane=<RiskRegister key={documentId} risks={riskRowsInEditor} saved={draft.risks}
    map={<RiskMap embedded risks={riskRowsInEditor} filter={riskFilter} changeFilter={setRiskFilter} highlight={setHighlightedRisk} openRisk={risk=>{
      if(!isRiskVisible(risk,draft.risks.find(row=>row.id===risk.id),riskFilter,rowDirty))setRiskFilter(null);
      setRiskJump({id:risk.id});
    }}/>} canEdit={canEdit}
    filter={riskFilter} changeFilter={setRiskFilter} update={stageRisks} remove={setRemoveRisk}
    highlighted={highlightedRisk} jump={riskJump}
    dirty={rowDirty} busy={riskBusy} conflict={riskConflict} footer={documentActions} saveState={state}
    afterRows={<><UiCard layout="existing" className="panel padded no-print document-field-card"><UiCardHeader as="h3" layout="existing">Penandatanganan</UiCardHeader><UiCardContent layout="existing"><fieldset disabled={!canEdit||riskBusy} className="field-grid clean-fieldset">{riskAuthorPicker}</fieldset><p className="muted risk-signature-help">Gambar tanda tangan opsional.</p><div className="signature-grid">
        {riskSigners.map(([key,label,name])=><Signature key={documentId+key+name} label="Tanda tangan"
          disabled={!canEdit||riskBusy||!name} value={draft.signatures[key]||''}
          change={signature=>change(current=>({signatures:{...current.signatures,[key]:signature}}))}/>)}
      </div></UiCardContent></UiCard>{logoField}{canEdit&&readiness}</>}
    apply={()=>void persist(false,riskRowsInEditor)} cancel={()=>riskGuard.exit(()=>{
      discardRiskRows();requestAnimationFrame(focusRiskTable);
    })}/>;
  return <div ref={workspace} className="print-scope"><div className="no-print"><Heading title={info.title} description={info.description} actions={<><Button className="button" onClick={()=>setHistory(true)}><FolderOpen size={16}/> Arsip dokumen{!listLoading&&!listError&&' ('+list.length+')'}</Button>{canCreate&&<Button className="button primary" onClick={()=>requestDocument()}><FilePlus2 size={16}/> {info.add}</Button>}</>}/></div>
  {error&&<ErrorBox message={error}/>}
  {riskConflict&&<Button type="button" className="button" disabled={riskBusy}
    onClick={()=>riskGuard.exit(()=>void reloadRisk())}>Muat ulang versi tersimpan</Button>}
  {state&&<div className="document-top no-print"><small className="muted" role="status">{state}{state==='Tersimpan'&&savedAt&&' · '+new Date(savedAt).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB'}</small></div>}
  {!canEdit&&!version&&<p className="source-note">Buka dokumen yang tersimpan untuk meninjaunya.</p>}
  <DocumentWorkspace userId={user.id} preview={previewPane} key={kind==='mom'?documentId:kind}>
    {kind==='risk'?<div className="risk-document-editor">{editorPane}
      {riskPane}
    </div>:editorPane}
    {kind!=='risk'&&documentActions}
  </DocumentWorkspace>
  {photoPreview&&<Dialog title="Pratinjau foto" restoreFocus close={()=>setPhotoPreview(undefined)}><UiDialogContent className=""><img className="mom-photo-large" src={photoPreview} alt="Foto lampiran notulen"/></UiDialogContent></Dialog>}
  {assignmentGuard.confirming&&<ConfirmDialog title="Buang perubahan" object={f.projectName||'Penunjukan PM'} consequence="Isian penunjukan yang belum disimpan akan dibuang." cancelLabel="Lanjutkan edit" confirmLabel="Buang perubahan" danger onCancel={assignmentGuard.continueEditing} onConfirm={assignmentGuard.discardChanges}/>}
  {momGuard.confirming&&<ConfirmDialog title="Buang perubahan" object={f.purpose?.trim()||'Notulen'}
    consequence="Isian notulen yang belum disimpan akan dibuang." cancelLabel="Lanjutkan edit" confirmLabel="Buang perubahan" danger
    onCancel={momGuard.continueEditing} onConfirm={momGuard.discardChanges}/>}
  {riskGuard.confirming&&<ConfirmDialog title="Buang perubahan" object={f.projectName||'Daftar risiko'}
    consequence="Perubahan yang belum disimpan akan dibuang." cancelLabel="Lanjutkan edit" confirmLabel="Buang perubahan" danger
    onCancel={riskGuard.continueEditing} onConfirm={riskGuard.discardChanges}/>}
  {removeRisk&&<ConfirmDialog title="Hapus risiko" object={removeRisk.description} consequence="Risiko akan dihapus dari tabel kerja. Penghapusan disimpan setelah perubahan diterapkan." confirmLabel="Hapus risiko" deleteAction onCancel={()=>setRemoveRisk(null)} onConfirm={()=>{
    if(canEdit){
      stageRisks(rows=>rows.filter(item=>item.id!==removeRisk.id));
      requestAnimationFrame(focusRiskTable);
    }
    setRemoveRisk(null);
  }}/>}
  {history&&<Dialog title="Arsip dokumen" restoreFocus close={()=>setHistory(false)}><UiDialogContent className="fields">
    {!listLoading&&!listError&&<SettingsSearch
      label={kind==='risk'?'Cari arsip daftar risiko':kind==='assignment'?'Cari surat penunjukan PM':'Cari notulen'}
      placeholder={kind==='risk'?'Cari proyek, nomor, penyusun, atau tanggal':kind==='assignment'?
        'Cari proyek, nomor surat, PM, penandatangan, atau tanggal':'Cari proyek, tujuan, nomor, penyusun, atau tanggal'}
      value={archiveQuery} change={setArchiveQuery} count={archiveRows.length} total={list.length}/>}
    {listLoading||listError?<LoadingArea message="Memuat arsip dokumen…" error={listError} retry={retryList}/>:
      !list.length?<Empty>Belum ada dokumen tersimpan.</Empty>:!archiveRows.length?<Empty>{kind==='risk'?'Daftar risiko tidak ditemukan.':
        kind==='assignment'?'Surat penunjukan PM tidak ditemukan.':'Notulen tidak ditemukan.'}</Empty>:
      archiveRows.map(doc=>{
        const fields=doc.data.fields;
        const issued=fields.issued==='true';
        const number=kind==='mom'?momNumber(fields):fields.number;
        const canDelete=permissions?.delete??(roleCanEdit&&(kind==='mom'||user.role!=='PM'));
        return <div className="history-row" key={doc.id}>
          <button className="table-link" onClick={()=>requestDocument(doc)}><FileText size={16}/> {fields.projectName||fields.purpose||info.docTitle}
            <small className="block muted">{issued?['Terbit',number].filter(Boolean).join(' · '):'Draf'} · {dateLabel(doc.updated,'short')}</small>
          </button>
          {canDelete&&<UiButton className="icon-button danger-text" type="button" disabled={riskBusy||removing}
            onClick={()=>{setRemoveError('');setRemove(doc)}} aria-label="Hapus dokumen"><NavIcon name="trash"/></UiButton>}
        </div>;
      })}
  </UiDialogContent></Dialog>}
  {publish&&<ConfirmDialog title={kind==='assignment'?'Terbitkan surat penunjukan':publishLabel} object={f.purpose||f.projectName||info.docTitle}
    consequence="Dokumen terbit akan disimpan dalam arsip dan dikunci dari perubahan."
    confirmLabel={publishLabel} pending={state==='Menyimpan…'?'Menerbitkan dokumen…':undefined}
    error={error} onConfirm={async()=>{
      if(await persist(true))setPublish(false);
    }} onCancel={()=>setPublish(false)}/>}
  {remove&&<ConfirmDialog title="Hapus dokumen" object={remove.data.fields.projectName||remove.data.fields.purpose||info.docTitle}
    consequence="Dokumen ini akan dihapus dari arsip." confirmLabel="Hapus dokumen" deleteAction pending={removing?'Menghapus dokumen…':undefined}
    error={removeError} onConfirm={()=>deleteDoc(remove)} onCancel={()=>setRemove(null)}/>}
  </div>;
}

function PaperTable({rows,riskLevels=false}: {rows:string[][];riskLevels?:boolean}) {
  return <table className={riskLevels?'space-top risk-register-paper-table':'space-top'}>
    {riskLevels&&<colgroup>{[5,22,14,16,19,24].map((width,index)=><col key={index} style={{width:width+'%'}}/>)}</colgroup>}
    <thead><tr>{rows[0].map((x,i)=><th scope="col" key={i}>{x}</th>)}</tr></thead><tbody>{rows.slice(1).map((row,i)=><tr key={i}>{row.map((x,j)=><td key={j}>{riskLevels&&(j===3||j===4)?<Pill tone={riskTone(x)}>{x}</Pill>:x}</td>)}</tr>)}</tbody>
  </table>;
}
const operationTabs=[{id:'detail',label:'Detail'},{id:'main',label:'WBS'},
  {id:'scheduling',label:'Linimasa'},{id:'report',label:'Laporan Mingguan'}];

function templateFor(project?:ProjectRow){
  return resolvePillar(project?.pillar??'')?.operationsTemplate??'application';
}
// Match WBS.weeksFor and nowIndex in operations.js without mounting the editor on Detail.
function logbookTimeline(data:Record<string,unknown>|undefined){
  const plan=data?.version===2&&Array.isArray(data.phases)
    ?data.project as {start?:string;end?:string;status?:string}|undefined:undefined;
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const localToday=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
  const step=7*86400000;
  let start=Date.parse(plan?.start??''),end=Date.parse(plan?.end??'');
  if(!(end>start)){
    start=localToday;
    end=start+13*step;
  }
  const currentWeek=Math.max(0,Math.min(Math.ceil((end-start)/step),Math.floor((localToday-start)/step)));
  const currentDate=new Date(Math.max(start,Math.min(end,localToday))).toISOString().slice(0,10);
  const dates:string[]=[];
  // The logbook API accepts W0 through W600. Include the actual end date for a partial week.
  for(let i=0;i<=600;i++){
    const date=Math.min(start+i*step,end);
    dates.push(new Date(date).toISOString().slice(0,10));
    if(date===end)break;
  }
  return {dates,currentWeek:localToday>=end?dates.length-1:Math.min(currentWeek,dates.length-1),currentDate};
}

export function Operations({projects,allProjects=projects,user,notify,reportProjectId,initialTab='report',openProject,canEditProject}: {projects:ProjectRow[];allProjects?:ProjectRow[];user:User;notify:(message:string)=>void;reportProjectId?:string;initialTab?:'detail'|'report';openProject:(project:ProjectRow)=>void;canEditProject:boolean}) {
  const legacyWritable=['SUPER_ADMIN','ADMIN_PMO','MANAGER_PMO','PM'].includes(user.role);
  const own=(pid:string)=>projects.some(p=>pid===p.id);
  const [project,setProject]=useState(reportProjectId??'');
  const selected=allProjects.find(p=>p.id===project);
  const activeIds=new Set(projects.map(project=>project.id));
  const [archiveOpen,setArchiveOpen]=useState(false);
  const [requestedWeek,setRequestedWeek]=useState<number>();
  const [reportWeekSettled,setReportWeekSettled]=useState(false);
  const [reportLayout,setReportLayout]=useState<DocumentLayout>({...defaultLayout,showLogo:false});
  const [tab,setTab]=useState(()=>{if(reportProjectId)return initialTab;const saved=sessionStorage.getItem('ops-tab');return operationTabs.some(({id})=>id===saved)?saved!:'detail'});
  const readScopedNotes=Boolean(tab==='report'&&selected&&own(project)&&user.assignedWorkbookAccess&&!user.financeAccess&&!user.workspaceAdmin&&canEditProject);
  const scopedReportDetail=useScopedOperationsDetail(selected,readScopedNotes);
  const reportProjectNotes=scopedReportDetail?.detail?.weeklyNotes??selected?.weeklyNotes;
  const reportNotesLoading=readScopedNotes&&!scopedReportDetail;
  const [height,setHeight]=useState(780);
  const {items:records,setItems:setRecords,loading:recordsLoading,error:recordsError,retry:retryRecords}
    =useLoadingList<Saved<Record<string,unknown>>>('/documents/operations');
  const plan=records.find(record=>record.id===project);
  const planVersion=plan?.version??0;
  const writable=user.operationsPermissions?.[planVersion?'update':'create']??legacyWritable;
  const [frameAttempt,setFrameAttempt]=useState(0);
  const [readyFrame,setReadyFrame]=useState('');
  const [failedFrame,setFailedFrame]=useState('');
  const frameKey=project+'/'+tab+'/'+frameAttempt;
  const editorReady=readyFrame===frameKey;
  const editorFailed=failedFrame===frameKey;
  const [pending,setPending]=useState<null|{project:string; data:Record<string,unknown>}>(null);
  const pendingRef=useRef<typeof pending>(null);
  const [metrics,setMetrics]=useState<Metrics|null>(null);
  const [weightStatus,setWeightStatus]=useState<{frame:string;total:number;balanced:boolean}>();
  const canEditPlan=writable&&own(project);
  const invalidDraft=Boolean(pending?.project===project&&!operationWeights(pending.data).balanced);
  const weightLocked=canEditPlan&&(invalidDraft||weightStatus?.frame===frameKey&&!weightStatus.balanced);
  const storedProject=plan?.data?.project as {start?:string;end?:string}|undefined;
  const validPlan=Boolean(plan?.data?.version===2&&operationWeights(plan.data).balanced&&Date.parse(storedProject?.end??'')>Date.parse(storedProject?.start??''));
  const reportWithoutPlan=Boolean(tab==='report'&&selected&&!recordsLoading&&!recordsError&&(!validPlan||invalidDraft));
  const reportReason=invalidDraft?'Bobot WBS belum mencapai tepat 100%. Simpan WBS yang valid agar perhitungan laporan tersedia.':'WBS atau linimasa yang valid belum tersedia. Kurva S, Gantt, dan progres berbobot akan ditampilkan setelah rencana dilengkapi.';
  const editorAvailable=Boolean(tab!=='detail'&&selected&&!recordsLoading&&!recordsError&&!reportWithoutPlan);

  const [template,setTemplate]=useState<string>(()=>templateFor(allProjects.find(p=>p.id===project)));
  const [reportPreview,setReportPreview]=useState(false);
  const [confirmTemplate,setConfirmTemplate]=useState<'apply'|'reset'>();
  const [confirmImport,setConfirmImport]=useState(false);
  const [frameConfirm,setFrameConfirm]=useState<{id:string;title:string;object:string;consequence:string;label:string}>();
  const [error,setError]=useState('');
  const [state,setState]=useState('');
  const frame=useRef<HTMLIFrameElement>(null);
  const saving=useRef(false);
  const guard=useProjectEditGuard(Boolean(pending),()=>saving.current,()=>{
    pendingRef.current=null;
    setPending(null);
  });
  const timeline=selected&&!recordsLoading&&!recordsError?logbookTimeline(plan?.data):undefined;
  const baseLogbookWeek=tab==='detail'?timeline?.currentWeek:tab==='report'?requestedWeek??(reportWeekSettled?metrics?.week:timeline?.currentWeek)??timeline?.currentWeek:undefined;
  const logbook=useWeeklyLogbook(project,baseLogbookWeek,{latest:false,maxWeek:timeline?timeline.dates.length-1:undefined,statusWeek:timeline?.currentWeek});
  const logbookWeek=logbook.week;
  const logbookEditable=(user.operationsPermissions?.[logbook.record?.version?'update':'create']??legacyWritable)&&own(project);
  const reportMetrics:Metrics|null=reportWithoutPlan&&timeline&&logbookWeek!==undefined
    ?{dates:timeline.dates.map((date,week)=>validPlan||week===timeline.currentWeek?date:''),week:logbookWeek,plan:[],actual:[],unavailableReason:reportReason}:metrics;
  const reportName='Laporan-Mingguan-'+(selected?.code||project)+'-W'+(reportMetrics?.week??0);
  const reportReady=Boolean(tab==='report'&&!reportNotesLoading&&(reportWithoutPlan||reportWeekSettled)&&reportMetrics&&logbook.record&&!logbook.historyLoading&&!logbook.historyError&&logbookWeek===reportMetrics.week);
  const entries=reportMetrics?logbook.mergedReportEntries(plan?.data):[];
  useEffect(()=>{
    if(tab!=='report'||reportWeekSettled||!editorReady||!metrics||logbook.historyLoading||logbook.historyError||logbookWeek===undefined)return;
    setReportWeekSettled(true);
    if(logbookWeek!==metrics.week&&logbookWeek<metrics.dates.length)setRequestedWeek(logbookWeek);
  },[tab,reportWeekSettled,editorReady,metrics,logbook.historyLoading,logbook.historyError,logbookWeek]);
  const selectedTemplate=confirmTemplate==='reset'?templateFor(selected):template;
  const templateLabel=pillarOptions.find(option=>option.operationsTemplate===selectedTemplate)?.label;
  useEffect(()=>{
    if(!editorReady||tab!=='report'||!metrics||requestedWeek===undefined)return;
    if(metrics.week===requestedWeek)setRequestedWeek(undefined);
    else if(requestedWeek<metrics.dates.length)
      frame.current?.contentWindow?.postMessage({type:'shockwave-operations-week',week:requestedWeek},location.origin);
  },[editorReady,tab,metrics,requestedWeek]);
  useEffect(()=>{
    if(editorReady)frame.current?.contentWindow?.postMessage({type:'shockwave-operations-access',readonly:!canEditPlan},location.origin);
  },[editorReady,canEditPlan]);
  useEffect(()=>{
    if(!editorAvailable||editorReady||editorFailed)return;
    const timer=setTimeout(()=>setFailedFrame(frameKey),12000);
    return ()=>clearTimeout(timer);
  },[editorAvailable,editorReady,editorFailed,frameKey]);
  useEffect(()=>{
    function event(e:MessageEvent){
      if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
      const msg=e.data;
      if(!msg||typeof msg!=='object')return;
      if(!msg)return;
      if(msg.type==='shockwave-operations-workbook'&&msg.project===project){
        if ((msg.blob instanceof Blob) && (msg.blob.size > 0) && (msg.blob.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          &&typeof msg.name==='string'&&/^[\w-]+\.xlsx$/.test(msg.name)){
          downloadFile(msg.blob,msg.name);
        }else setError('File Excel Operasional tidak valid.');
        return;
      }
      if(msg?.type==='shockwave-operations-ready'&&msg.project===project){
        setReadyFrame(frameKey);
        return;
      }
      if(msg?.type==='shockwave-operations-load-error'&&msg.project===project){
        setFailedFrame(frameKey);
        return;
      }
      if(msg?.type==='shockwave-operations-height')setHeight(Math.max(340,Math.min(15000,Number(msg.height)||0)));
      if(msg.type==='shockwave-operations-weights'&&msg.project===project&&typeof msg.balanced==='boolean'&&Number.isFinite(msg.total)){
        setWeightStatus({frame:frameKey,total:msg.total,balanced:msg.balanced});
        if(!msg.balanced&&writable&&own(project)&&tab==='scheduling'){
          setTab('main');sessionStorage.setItem('ops-tab','main');setMetrics(null);setReportPreview(false);
        }
      }
      if(msg.type==='shockwave-operations-change'&&writable&&own(project)&&msg.project===project){
        const next={project,data:msg.data};
        pendingRef.current=next;
        setPending(next);
        if(!saving.current)setState('Perubahan belum disimpan');
      }
      if(msg.type==='shockwave-operations-confirm'&&msg.project===project&&writable&&own(project)
        &&[msg.id,msg.title,msg.object,msg.consequence,msg.label].every(value=>typeof value==='string')){
        setFrameConfirm({id:msg.id,title:msg.title,object:msg.object,consequence:msg.consequence,label:msg.label});
      }
      if(msg.type==='shockwave-operations-metrics'&&msg.project===project)setMetrics(msg.metrics);
    }
    addEventListener('message',event);return()=>removeEventListener('message',event);
  },[project,writable,frameKey,tab,allProjects,requestedWeek]);
  function sendOperation(action:string){
    if(!editorReady)return;
    frame.current?.contentWindow?.postMessage({type:'shockwave-operations-action',action},location.origin);
  }
  function respondToFrame(accepted:boolean){
    if(!frameConfirm)return;
    frame.current?.contentWindow?.postMessage({type:'shockwave-operations-confirm-result',id:frameConfirm.id,accepted},location.origin);
    setFrameConfirm(undefined);
  }
  function initialize(target:HTMLIFrameElement){
    if(target!==frame.current)return;
    const record=records.find(row=>row.id===project);
    const data=tab==='main'&&pendingRef.current?.project===project?pendingRef.current.data:record?.data;
    target.contentWindow?.postMessage({type:'shockwave-operations-load',data, name:selected?.detail.name,template:templateFor(selected),readonly:!writable||!own(project)},location.origin);
  }
  async function save(){
    const request=pendingRef.current;
    if(!request||!canEditPlan||saving.current||weightLocked||!operationWeights(request.data).balanced)return false;
    saving.current=true;setState('Menyimpan…');setError('');
    try {
      const version=records?.find(row=>row.id===request.project)?.version??0;
      const result=await api<Saved<Record<string,unknown>>>('/documents/operations/'+request.project,'PUT',{version,data:request.data});
      setRecords(rows=>[result,...rows.filter(row=>row.id!==result.id)]);
      const current=pendingRef.current===request;
      if(current){pendingRef.current=null;setPending(null)}
      setState(current?'Tersimpan':'Perubahan belum disimpan');
      return current;
    }catch(e){setError((e as Error).message);setState('Gagal menyimpan');return false}finally{saving.current=false}
  }
  useEffect(()=>{
    if(!pending||guard.confirming||weightLocked||!operationWeights(pending.data).balanced||state==='Gagal menyimpan'||state==='Menyimpan…')return;
    const timer=setTimeout(()=>void save(),1500);return()=>clearTimeout(timer);
  },[pending,state,guard.confirming,weightLocked]);
  async function switchTo(next:string, nextTab:string){
    if(next===project&&nextTab===tab)return true;
    const keepDraft=Boolean(pendingRef.current?.project===next&&next===project&&invalidDraft&&['detail','report','main'].includes(nextTab));
    if(weightLocked&&next===project&&nextTab==='scheduling')return false;
    if(next&&!allProjects.some(project=>project.id===next))return false;
    if(saving.current||pendingRef.current&&!keepDraft&&!await save())return false;
    if(next!==project)setTemplate(templateFor(allProjects.find(p=>p.id===next)));
    setFrameAttempt(value=>value+1);setProject(next);setTab(nextTab);sessionStorage.setItem('ops-tab',nextTab);
    setReportWeekSettled(false);
    setMetrics(null);setRequestedWeek(undefined);setReportPreview(false);setState(keepDraft?'Perubahan belum disimpan':'');setError('');
    return true;
  }
  async function openArchiveItem(item:OperationsArchiveLocation){
    if(!await switchTo(item.projectId,item.week===undefined?'main':'report')){
      setArchiveOpen(false);
      setError('Selesaikan penyimpanan rencana sebelum membuka arsip.');
      return;
    }
    setReportWeekSettled(item.week!==undefined);setRequestedWeek(item.week);setReportPreview(false);setArchiveOpen(false);
  }
  const selectReportWeek=(week:number)=>{
    if(!editorReady||tab!=='report'||!metrics||!Number.isInteger(week)||week<0||week>=metrics.dates.length)return;
    setReportWeekSettled(true);setRequestedWeek(week);
  };
  const activeReportWeek=requestedWeek!==undefined&&metrics&&requestedWeek<metrics.dates.length?requestedWeek:metrics?.week;
  const planMenu=writable&&own(project)&&<Button className="button" disabled={!editorReady} onClick={()=>setConfirmImport(true)}><FileUp size={16}/> Impor Data</Button>;
  const saveAction=canEditPlan&&<Button className="button"
    disabled={!pending||weightLocked||!operationWeights(pending.data).balanced||state==='Menyimpan…'}
    onClick={async()=>{if(await save())notify('Rencana operasional disimpan.')}}><Save size={16}/> {state==='Gagal menyimpan'?'Coba simpan lagi':'Simpan'}</Button>;
  return <><Heading title="Operasional" description="Pilih proyek untuk mengelola rencana kerja, linimasa, dan laporan mingguan." actions={<Button className="button" onClick={()=>setArchiveOpen(true)}>
      <FolderOpen size={16}/> Arsip operasional</Button>}/>
    <p className="muted ops-save-status" role="status">{state}</p>
    {weightLocked&&<ErrorBox message={'Total bobot WBS saat ini '+new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format(invalidDraft&&pending?operationWeights(pending.data).total:weightStatus?.total??0)+'%. Sesuaikan bobot ke tepat 100% untuk menyimpan WBS dan membuka Linimasa. Laporan Mingguan tetap dapat dibuka.'}/>}
    <div className="ops-project-picker">
      <SearchableSelect id="ops-project" label="Pilih proyek" value={project} emptyLabel="Pilih proyek" required disabled={!projects.length||state==='Menyimpan…'||weightLocked&&Boolean(pending)}
        legacyLabel={selected?.detail.name} options={projects.map(p=>({id:p.id,label:p.detail.name,group:p.code,keywords:p.code||p.id}))}
        onChange={next=>void switchTo(next,next===project?tab:'detail')}/>
      {!projects.length&&<p className="muted">Belum ada proyek dalam daftar aktif.</p>}
      {selected&&!activeIds.has(selected.id)&&<p className="muted" role="status">Proyek ini berada di luar daftar aktif. Rencana yang dibuka tetap tersedia.</p>}
    </div>
    {error&&<ErrorBox message={error}/>}
    {selected?<TabWorkspace label="Area Operasional" tabs={operationTabs.map(item=>({...item,
      disabled:item.id==='scheduling'&&weightLocked}))} value={tab} onChange={next=>void switchTo(project,next)}>
    {tab==='detail'&&<OperationsProjectDetail key={'detail/'+selected.id} project={selected} openProject={openProject}
      canEdit={canEditProject} assignedWorkbookAccess={user.assignedWorkbookAccess} financeAccess={Boolean(user.financeAccess||user.workspaceAdmin)}/>}
    {(tab==='main'||tab==='scheduling')&&<div className="heading-actions ops-tools wbs-toolbar">
      {tab==='main'&&writable&&own(project)&&<>
        <div className="field wbs-template-picker">
          <label htmlFor="ops-template-pillar">Pilar templat</label>
          <SearchableSelect id="ops-template-pillar" label="Pilar templat" emptyLabel="Pilih pilar" value={template}
            options={pillarOptions.map(option=>({id:option.operationsTemplate,label:option.label}))}
            onChange={setTemplate} disabled={!editorReady} required searchable={false}/>
        </div>
        <Button className="button" disabled={!editorReady} onClick={()=>setConfirmTemplate('apply')}>
          {template==='application'?<><NavIcon name="sample"/> Muat contoh</>:'Terapkan templat'}
        </Button>
      </>}
      {saveAction}
      {planMenu}
      {tab==='main'&&writable&&own(project)&&templateFor(selected)!=='application'&&<Button className="button" disabled={!editorReady} onClick={()=>setConfirmTemplate('reset')}><RotateCcw size={16}/> Kembali ke templat proyek</Button>}
      <Button className="button" disabled={!editorReady||weightLocked} onClick={()=>sendOperation('export')}><FormatIcon format="Excel"/> Ekspor rencana Excel</Button>
    </div>}
    {tab==='report'&&reportWithoutPlan&&<UiCard layout="existing" className="panel padded operations-week-picker" aria-label="Minggu laporan"><UiCardContent layout="existing"><div className="operations-week-copy"><h3>Minggu Laporan</h3><p>{selected.detail.name} · {timeline?.currentDate}</p><p className="muted" role="status">{reportReason}</p><p className="muted">Catatan Log Book diambil otomatis dari tab Detail.</p></div></UiCardContent><UiCardFooter as="div" layout="existing" className="heading-actions"><Button className="button" disabled={!reportReady} onClick={()=>setReportPreview(true)}><FileText size={15}/> Pratinjau laporan</Button><Button className="button" onClick={()=>void switchTo(project,'main')}>Buka WBS</Button></UiCardFooter></UiCard>}
    {tab==='report'&&!reportWithoutPlan&&<><UiCard layout="existing" className="panel padded operations-week-picker" aria-label="Minggu laporan">
      <UiCardContent layout="existing"><div className="operations-week-copy"><h3>Minggu Laporan</h3><p className="muted">{selected.code||selected.id} · Pilih periode laporan untuk menyesuaikan Kurva S, Gantt, dan isi laporan.</p></div>
      <div className="operations-week-controls">
        <Button className="button" disabled={!editorReady||activeReportWeek===undefined||activeReportWeek<=0} onClick={()=>selectReportWeek((activeReportWeek??0)-1)} aria-label="Minggu sebelumnya"><ChevronLeft size={18}/> Sebelumnya</Button>
        <div className="operations-week-select"><label htmlFor="operations-report-week">Minggu laporan</label><Select id="operations-report-week" disabled={!editorReady||!metrics?.dates.length} value={activeReportWeek??''} onChange={e=>selectReportWeek(Number(e.target.value))}>
          {!metrics?.dates.length&&<option value="">Memuat minggu...</option>}{metrics?.dates.map((date,week)=><option key={week} value={week}>Minggu {week} · {date}</option>)}
        </Select></div>
        <Button className="button" disabled={!editorReady||activeReportWeek===undefined||!metrics||activeReportWeek>=metrics.dates.length-1} onClick={()=>selectReportWeek((activeReportWeek??0)+1)} aria-label="Minggu berikutnya">Berikutnya <ChevronRight size={18}/></Button>
      </div></UiCardContent>
    </UiCard><div className="weekly-report-toolbar">
      <div className="muted">{selected.code||selected.id} {activeReportWeek!==undefined&&<>· Minggu {activeReportWeek}</>}</div>
      <div className="heading-actions">
      <Button className="button" disabled={!reportReady} onClick={()=>setReportPreview(true)}><FileText size={15}/> Pratinjau laporan</Button>
      {saveAction}
      {planMenu}</div>
    </div></>}
    {tab==='report'&&<UiCard layout="existing" className="panel padded operations-project-notes" aria-label="Keterangan Detail Proyek">
      <UiCardHeader as="h3" layout="existing">Keterangan Detail Proyek</UiCardHeader><UiCardContent layout="existing"><p className="muted">Informasi terkini dari Detail Proyek, tidak mengubah riwayat laporan.</p>
      {reportNotesLoading?<p className="muted" role="status">Memuat keterangan proyek...</p>:reportProjectNotes?<dl className="detail-grid ops-identity-fields"><div><dt>Keterangan Minggu Lalu</dt><dd className="preserve-lines">{reportProjectNotes.lastWeek||'-'}</dd></div><div><dt>Keterangan Minggu Ini</dt><dd className="preserve-lines">{reportProjectNotes.currentWeek||'-'}</dd></div></dl>:<p className="muted">Keterangan Detail Proyek belum tersedia.</p>}</UiCardContent>
    </UiCard>}
    {reportPreview&&reportMetrics&&reportReady&&<WeeklyReportPreview layout={reportLayout} changeLayout={setReportLayout}
      project={selected.detail.name} metrics={reportMetrics} name={reportName} entries={entries} projectNotes={reportProjectNotes} close={()=>setReportPreview(false)}/>}
    {tab==='report'&&(logbook.error||logbook.historyError)&&<UiCard as="div" layout="existing" className="panel padded"><UiCardContent layout="existing"><ErrorBox message={logbook.error||logbook.historyError||''}/><Button className="button" onClick={logbook.reload}>Muat ulang Log Book</Button></UiCardContent></UiCard>}
    {tab==='report'&&!reportWithoutPlan&&metrics&&<>
      {requestedWeek!==undefined&&requestedWeek>=metrics.dates.length&&<p className="source-note">
        Minggu {requestedWeek} berada di luar linimasa sekarang. Catatan tersimpan untuk minggu tersebut tersedia di Log Book pada tab Detail.
      </p>}
      <Curve metrics={metrics} select={selectReportWeek}/>
      <WeeklyGantt key={project} metrics={metrics}/>
    </>}
    {(recordsLoading||recordsError)&&<LoadingArea message="Memuat data Operasional…" error={recordsError} retry={retryRecords}/>}
    {tab!=='detail'&&<>
      {editorAvailable&&!editorReady&&<LoadingArea message={'Memuat rencana kerja'+(selected?' · '+selected.id+' ' +selected.detail.name:'')+'…'}
        error={editorFailed?'Editor Operasional belum dapat dibuka.':undefined}
        retry={()=>{setFrameAttempt(attempt=>attempt+1);setMetrics(null)}}/>}
      {editorAvailable&&!editorFailed&&<iframe title="Editor operasional" key={frameKey} className="ops-frame" ref={frame}
        src={'/fase-1/operations.html?project='+encodeURIComponent(project)+'&tab='+tab+'&v=wbs-inline'}
        style={{height:editorReady?height:0,visibility:editorReady?'visible':'hidden'}}
        tabIndex={editorReady?undefined:-1} aria-hidden={!editorReady} onLoad={event=>initialize(event.currentTarget)}/>}
    </>}
    {tab==='detail'&&timeline&&logbookWeek!==undefined&&<WeeklyLogbook key={project+'/'+logbookWeek} week={logbookWeek}
      title="Log Book" projectStart={timeline.dates[0]} projectEnd={timeline.dates[timeline.dates.length-1]} maxWeek={timeline.dates.length-1}
      weekDate={timeline.currentDate} editable={logbookEditable} canCreate={(user.operationsPermissions?.create??legacyWritable)&&own(project)}
      historyEditable={(user.operationsPermissions?.update??legacyWritable)&&own(project)} deleteEditable={(user.operationsPermissions?.delete??legacyWritable)&&own(project)}
      logbook={logbook} userId={user.id} isAdmin={Boolean(user.workspaceAdmin||user.role==='SUPER_ADMIN')} operations={plan?.data} notify={notify} onWeekAdvanced={()=>setRequestedWeek(undefined)}/>}
    {tab==='report'&&<UiCard layout="existing" className="panel padded document-field-card document-logo-card"><UiCardHeader as="h3" layout="existing">Logo Dokumen</UiCardHeader>
      <UiCardContent layout="existing"><label className="check"><input data-slot="checkbox" type="checkbox" checked={reportLayout.showLogo} onChange={e=>setReportLayout(previous=>({...previous,showLogo:e.target.checked}))}/> Tampilkan Logo</label>
      {(user.operationsPermissions?.update??legacyWritable)&&<SessionDocumentLogo scope="operations"/>}</UiCardContent>
    </UiCard>}
    </TabWorkspace>:<Empty>Pilih proyek untuk membuka rencana.</Empty>}
    {archiveOpen&&<OperationsArchive plans={records} projects={allProjects}
      close={()=>setArchiveOpen(false)} open={item=>void openArchiveItem(item)}/>}
    {guard.confirming&&<ConfirmDialog title="Buang perubahan" object={selected?.detail.name||'Rencana kerja'}
      consequence="Perubahan yang belum tersimpan akan dibuang." cancelLabel="Lanjutkan edit" confirmLabel="Buang perubahan"
      danger onCancel={guard.continueEditing} onConfirm={guard.discardChanges}/>}
    {frameConfirm&&<ConfirmDialog title={frameConfirm.title} object={frameConfirm.object} consequence={frameConfirm.consequence}
      confirmLabel={frameConfirm.label} danger deleteAction={frameConfirm.label.startsWith('Hapus')} onCancel={()=>respondToFrame(false)} onConfirm={()=>respondToFrame(true)}/>}
    {confirmImport&&<Dialog title="Impor Data" close={()=>setConfirmImport(false)} restoreFocus>
      <UiDialogContent className=""><p><strong>{selected?.detail.name||project}</strong></p><p>Unduh template Excel, isi data rencana, lalu unggah file .xlsx. Data WBS, linimasa, aktual, atau kendala dalam Excel dapat mengganti data proyek saat ini.</p>
        <Button className="button" disabled={!editorReady} onClick={()=>sendOperation('template')}><FormatIcon format="Excel"/> Unduh Template Excel</Button>
      </UiDialogContent>
      <UiDialogFooter className=""><Button className="button" onClick={()=>setConfirmImport(false)}>Batal</Button><Button className="button primary" disabled={!editorReady} onClick={()=>{setConfirmImport(false);sendOperation('import')}}><FileUp size={16}/> Pilih File Excel</Button></UiDialogFooter>
    </Dialog>}
    {confirmTemplate&&<ConfirmDialog
      title="Ganti rencana proyek" object={selected?.detail.name||project}
      consequence={'WBS, linimasa, progres aktual, catatan, dan kendala saat ini akan diganti dengan '+
        (selectedTemplate==='application'?'data contoh Software Development. Aktual dikosongkan sampai progres dilaporkan.':'templat '+templateLabel+'.')}
      confirmLabel="Ganti rencana"
      onCancel={()=>setConfirmTemplate(undefined)} onConfirm={()=>{
        setConfirmTemplate(undefined);
        if(!editorReady||!writable||!own(project))return;
        setTemplate(selectedTemplate);
        frame.current?.contentWindow?.postMessage({type:'shockwave-operations-template',template:selectedTemplate},location.origin);
      }}/>}

  </>;
}

function Curve({metrics,select}:{metrics:Metrics;select:(week:number)=>void}){
  const [visible,setVisible]=useState({plan:true,actual:true,spi:true});
  const chart=useRef<HTMLDivElement>(null);
  const [availableWidth,setAvailableWidth]=useState(0);
  const {dates,plan,actual,week}=metrics;
  const padding=44;
  const intervals=Math.max(1,dates.length-1);
  const width=Math.max(availableWidth,2*padding+intervals*48);
  const height=Math.max(228,Math.min(320,Math.round(availableWidth*.28)));
  const top=32,bottom=height-32;
  const x=(i:number)=>padding+(width-2*padding)*i/intervals;
  const y=(value:number)=>bottom-Math.min(125,value)*(bottom-top)/125;
  const selectedX=x(week);
  useLayoutEffect(()=>{
    const panel=chart.current;
    if(!panel)return;
    const measure=()=>setAvailableWidth(panel.clientWidth);
    const observer=new ResizeObserver(measure);
    measure();
    observer.observe(panel);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const panel=chart.current;
    if(!panel||!availableWidth)return;
    if(selectedX-padding<panel.scrollLeft||selectedX+padding>panel.scrollLeft+availableWidth){
      panel.scrollLeft=selectedX-availableWidth/2;
    }
  },[selectedX,availableWidth,padding]);
  const series=[
    {key:'plan',name:'Rencana',values:plan,color:'var(--curve-plan)',offset:-9},
    {key:'actual',name:'Aktual',values:actual,color:'var(--curve-actual)',offset:15},
    {key:'spi',name:'Schedule Index',values:actual.map((value,i)=>plan[i]?value/plan[i]*100:0),color:'var(--curve-spi)',offset:-23},
  ] as const;
  const spi=plan[week]?actual[week]/plan[week]:0;
  const status=!plan[week]?'Rencana belum diatur':spi<.9?'Terlambat':spi>1.05?'Lebih cepat':'Sesuai jadwal';
  return <UiCard layout="existing" className="panel padded curve">
    <UiCardHeader as="div" layout="existing" className="split curve-header"><h2>Kurva S</h2><SearchableSelect label="Minggu Kurva S" value={String(week)} emptyLabel="Pilih minggu" required searchable={false}
      options={dates.map((date,i)=>({id:String(i),label:'W'+i+' · '+date}))} onChange={value=>select(Number(value))}/></UiCardHeader>
    <UiCardContent layout="existing"><div className="heading-actions curve-legend space-top">
      {series.map(({key,name,color})=><button key={key} aria-pressed={visible[key]} onClick={()=>setVisible({...visible,[key]:!visible[key]})} className={'chip '+(visible[key]?'filter-selected':'')} style={{borderColor:visible[key]?color:undefined}}>{name}</button>)}
    </div>
    <div className="curve-grid">
      <div ref={chart} className="curve-scroll" role="region" aria-label="Grafik Kurva S" tabIndex={0}>
        <svg width={width} height={height} role="group" aria-label={'Kurva S, minggu '+week}>
          {[0,25,50,75,100,125].map(value=><g key={value}><line x1={padding} y1={y(value)} x2={width-padding} y2={y(value)} stroke="var(--line)"/><text x="4" y={y(value)+4}>{value}%</text></g>)}
          <line x1={selectedX} y1={top-5} x2={selectedX} y2={bottom} stroke="var(--accent)" opacity=".6"/>
          {series.filter(item=>visible[item.key]).map(({key,name,values,color})=><g key={key}>
            <polyline className="curve-series-line" fill="none" stroke={color} points={values.map((value,i)=>x(i)+','+y(value)).join(' ')}/>
            {values.map((value,i)=><circle key={i} className="chart-point" cx={x(i)} cy={y(value)} r={i===week?4.5:3.2} fill={color} stroke="var(--panel)" strokeWidth="1" tabIndex={0} role="button" aria-label={'Minggu '+i+' '+name+' '+value+' persen'} onClick={()=>select(i)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(i)}}}><title>{name+' W'+i+' · '+value.toFixed(1)+'%'}</title></circle>)}
          </g>)}
          {series.filter(item=>visible[item.key]).map(({key,values,color,offset})=><g key={key} aria-hidden="true">
            {values.map((value,i)=><text key={i} className="chart-point-value" x={x(i)} y={y(value)+offset} textAnchor="middle" style={{fill:color,fontWeight:i===week?850:650}}>{Number(value.toFixed(1))}%</text>)}
          </g>)}
          {dates.map((_,i)=><text className="chart-week" onClick={()=>select(i)} key={i} x={x(i)} y={height-8} textAnchor="middle">W{i}</text>)}
        </svg>
      </div>
      <div className="curve-kpis"><Pill tone={!plan[week]?'amber':spi<.9?'red':'green'}>{status}</Pill><dl className="detail-grid"><div><dt>Rencana</dt><dd>{plan[week]}%</dd></div><div><dt>Aktual</dt><dd>{actual[week]}%</dd></div><div><dt>SPI</dt><dd>{plan[week]?spi.toFixed(3):'—'}</dd></div><div><dt>Kenaikan</dt><dd>{((actual[week]||0)-(actual[week-1]||0)).toFixed(2)} poin</dd></div></dl></div>
    </div></UiCardContent>
  </UiCard>;
}

