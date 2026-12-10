import './src/csp-runtime';
import { riskRegisterSchema } from '../../packages/shared/risk-register';
import { projectWorkbookMaxBytes, projectWorkbookMime, type ProjectImportHistory } from '../../packages/shared/project-import-history';
import { corporateTargetSchema, initialCorporateTarget, initialWorkbookPeriod, portfolioPeriodSchema, type CorporateTarget, type PortfolioPeriod } from '../../packages/shared/corporate-target';
import { contractNotesColumn, projectDataHeaders, projectWeeklyNotes } from '../../packages/shared/workbook-migration';
import { createPrototypeMemo, type ExecutiveMemo } from '../../packages/shared/executive-memo';
import { lessonWriteSchema, publicLesson, writeLesson, type LessonIndex } from '../../packages/shared/lesson-learned';
import { defaultDocumentLogo } from '../../packages/shared/document-branding';
import { defaultDocumentBranding, effectiveDocumentLogo, isDocumentLogoMenu, isSessionLogo, maxDocumentLogoLength, type DocumentBranding } from '../../packages/shared/document-branding';
import { activateSuperAdminSchema, administratorGroup, superAdminGroup, superAdminId, previewSuperAdmin, assignGroupSchema, groupSchema, newPersonSchema, normalizedProjectName, type MeetingModerator, type WorkspaceGroup, type WorkspaceMenu, type WorkspacePerson } from '../../packages/shared/workspace-admin';
import { parseContractDates, type Project, type ProjectRow } from '../../packages/shared/domain';
import ExcelJS from 'exceljs';
import { blankReview, meetingChecks, meetingReadiness, meetingCreateSchema, meetingUpdateSchema, newMeeting, projectMetrics, reviewSchema, unchangedReview, validateMeetingDate, type Meeting } from '../../packages/shared/domain';
import {
  passkeyAuthenticationOptions, passkeyRegistrationOptions, validatePasskeyAuthentication, validatePasskeyRegistration, type StoredPasskey,
} from '../../packages/shared/passkeys';
import { assignedManager, operationWeights, riskDocumentNumber, type DocumentDirectory } from '../../packages/shared/document-workflow';
import { prepareAssignment } from '../../packages/shared/assignment';
import { logbookSchema, logbookScope } from '../../packages/shared/logbook';
import { assistantQuestionSchema, referenceAnswer } from '../../packages/shared/assistant-knowledge';
import { sampleMomReply } from '../../packages/shared/mom-sample';
import { assistantReportReply } from '../../packages/shared/assistant-reports';
import { duplicateProjectName, projectCatalog, projectDraft, projectImportRows, validateProjectDraft } from '../../packages/shared/project-entry';
import { entriesFromProjects, masterIdentitySchema, masterStatusSchema, masterWriteSchema, projectMasterKinds, unitIdSchema,
  type MasterDirectory, type MasterEntry } from '../../packages/shared/master-data';
import { collectionConclusion, previewFinance } from '../../packages/shared/project-portfolio-finance';
import { projectCustomer } from '../../packages/shared/project-list';
import { projectCode, projectDataColumns, projectDataMoneyUnit, projectDataSheet, protectedProject, sourceText } from '../../packages/shared/workbook-migration';
import { selectProjectRows } from '../../packages/shared/project-list';
import demo from '../../packages/shared/review.json';
import previewMaster from '../../packages/shared/preview-master.json';

const lessonStore='lesson-learned';

type Doc = {id:string;updated:string;version:number;data:Record<string,unknown>};
type State = {
  loggedIn:boolean; failures:number; blockedUntil:number; expires:number; password:string;
  preferences:{theme:string;accent:string;collapsed:boolean};
  sessionUser?:string; groups?:WorkspaceGroup[]; people?:Array<WorkspacePerson&{digest:string;preferences?:State['preferences']}>;
  importedProjects?:Project[];
  activeWorkbookProjectIds?:string[];
  activeWorkbookFileId?:string;
  projectImportHistory?:ProjectImportHistory[];
  activePortfolioPeriod?:PortfolioPeriod;
  corporateTargets?:CorporateTarget[];
  hiddenProjects?:string[];
  masterEntries?:MasterEntry[];
  previewMasterInitialized?:boolean;
  removedProjectMasterKeys?:string[];
  previewSuperAdminRemoved?:boolean;
  userUnits?:Record<string,string>;
  meetings:Meeting[]; documents:Record<string,Doc[]>;
  inactiveMeetingProjects?:Record<string,Meeting['projects']>;
  executiveMemos?:Record<string,ExecutiveMemo>;
  verifiedProjects?:string[];
  passkeys?:StoredPasskey[];
  assignmentCounters?:Record<string,number>;
  riskNumbers?:string[];
  documentBranding?:DocumentBranding;
  passkeyLogin?:{challenge:string;expires:number};
  passkeyRegistration?:{challenge:string;expires:number;session:number};
};
const identity={id:'reviewer',name:'Reviewer Demo',email:'reviewer@shockwave.test',nik:'REVIEW01',role:'SUPER_ADMIN',demo:false};
const base:State={loggedIn:false,failures:0,blockedUntil:0,expires:0,password:demo.passwordDigest,
  preferences:{theme:'light',accent:'shockwave',collapsed:false},meetings:demo.meetings as Meeting[],documents:{}};
const database=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('shockwave-review',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('review');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});
async function read(){
  const db=await database;
  return new Promise<State>((resolve,reject)=>{
    const request=db.transaction('review').objectStore('review').get('state');
    request.onsuccess=()=>{
      const state=initializePreviewMaster(request.result??structuredClone(base));
      if(workbookProjectIds(state))syncDraftMeetingProjects(state);
      resolve(state);
    };
    request.onerror=()=>reject(request.error);
  });
}
async function persist(state:State,workbook?:{id:string;bytes:ArrayBuffer}){
  const db=await database;
  return new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction('review','readwrite');
    const store=transaction.objectStore('review');
    if(workbook)store.put(workbook.bytes,'project-workbook:'+workbook.id);
    store.put(state,'state');
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error);
  });
}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(message:string,status:number)=>json({message},status);
const active=(state:State)=>state.loggedIn&&state.expires>Date.now();
const hash=async(password:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('shockwave-review:v1:'+password))),b=>b.toString(16).padStart(2,'0')).join('');
const shockwaveProject:Project={
  id:'P009',number:9,verification:true,latestText:'',priorText:'',
  detail:{name:'Shockwave PMO',customer:'Internal SDD',pm:'',sales:'',period:'',value:'',billing:'',resourceCount:'',notes:'Pengembangan aplikasi Shockwave PMO.'},
};
function workspaceGroups(state:State){
  return [superAdminGroup,administratorGroup,...(state.groups??[])];
}
function pendingSuperAdmin(state:State){
  return state.previewSuperAdminRemoved||(state.people??[]).some(person=>person.id===previewSuperAdmin.id||person.email===previewSuperAdmin.email)?null:previewSuperAdmin;
}
function meetingModerators(state:State):MeetingModerator[]{
  const groups=new Map(workspaceGroups(state).map(group=>[group.id,group.name]));
  return [
    {id:identity.id,label:identity.name,group:superAdminGroup.name},
    ...(state.people??[]).map(person=>({id:person.id,label:person.name,group:groups.get(person.groupId)??'Tanpa grup'})),
  ];
}
function publicUser(state:State){
  if(!active(state))return null;
  if(!state.sessionUser||state.sessionUser===identity.id)return {...identity,menus:superAdminGroup.menus,workspaceAdmin:true};
  const person=state.people?.find(row=>row.id===state.sessionUser);
  const group=person&&workspaceGroups(state).find(group=>group.id===person.groupId);
  const workspaceAdmin=group?.id===superAdminId;
  return person&&group?{id:person.id,name:person.name,email:person.email,nik:'',
    role:workspaceAdmin?'SUPER_ADMIN':group.edit?'MANAGER_PMO':'VIEWER',demo:false,menus:group.menus,workspaceAdmin}:null;
}
function routeMenu(path:string):WorkspaceMenu|undefined {
  if(path==='projects/export.xlsx'||path==='projects/import'||path.startsWith('projects/'))return 'projects';
  if(/^meetings(?:\/|$)/.test(path))return 'meetings';
  if(/^assistant(?:\/|$)/.test(path))return 'assistant';
  const doc=/^documents\/(operations|logbook|assignment|risk|mom|lesson-learned)(?:\/|$)/.exec(path)?.[1];
  return doc==='logbook'?'operations':doc as WorkspaceMenu|undefined;
}
function allProjects(state:State){
  const all=new Map<string,Project>(demo.projects.map(project=>[project.id,project]));
  if(!demo.projects.some(project=>normalizedProjectName(project.detail.name)===normalizedProjectName(shockwaveProject.detail.name)))all.set(shockwaveProject.id,shockwaveProject);
  for(const project of state.importedProjects??[])all.set(project.id,project);
  return [...all.values()];
}
function currentProjects(state:State){
  const hidden=new Set(state.hiddenProjects??[]);
  return allProjects(state).filter(p=>protectedProject(p)||!hidden.has(p.id));
}
function workbookProjectIds(state:State){
  if(state.activeWorkbookProjectIds)return state.activeWorkbookProjectIds;
  const projects=(state.importedProjects??[]).filter(project=>project.migrationSource?.values.length===projectDataColumns.length);
  if(!projects.length)return undefined;
  // v112 imports share one creation timestamp per workbook.
  const lastImport=projects.reduce((latest,project)=>project.createdAt&&project.createdAt>latest?project.createdAt:latest,'');
  return projects.filter(project=>!lastImport||project.createdAt===lastImport).map(project=>project.id);
}
function portfolioProjects(state:State){
  const ids=workbookProjectIds(state);
  const projects=currentProjects(state);
  if(!ids)return projects;
  const selected=new Set(ids);
  return projects.filter(project=>selected.has(project.id));
}
function meetingProjectSource(state:State){
  return portfolioProjects(state).map(project=>state.verifiedProjects?.includes(project.id)?{...project,verification:false}:project);
}
function syncDraftMeetingProjects(state:State){
  const active=meetingProjectSource(state);
  const activeIds=new Set(active.map(project=>project.id));
  for(const meeting of state.meetings){
    if(meeting.status!=='draft')continue;
    const removed=state.inactiveMeetingProjects?.[meeting.id]??[];
    const existing=new Map([...removed,...meeting.projects].map(project=>[project.id,project]));
    const missing=active.filter(project=>!existing.has(project.id));
    const previous=state.meetings.find(row=>row.id===meeting.previousId);
    const newcomers=new Map(newMeeting(missing,meeting,previous).projects.map(project=>[project.id,project]));
    const queue=active.map(project=>{
      const entry=existing.get(project.id);
      if(!entry)return newcomers.get(project.id)!;
      if(entry.number===project.number&&entry.verification===project.verification&&
        JSON.stringify(entry.detail)===JSON.stringify(project.detail))return entry;
      return {...entry,number:project.number,detail:project.detail,verification:project.verification};
    });
    if(queue.length===meeting.projects.length&&queue.every((entry,index)=>entry===meeting.projects[index]))continue;
    const inactive=[...existing.values()].filter(project=>!activeIds.has(project.id));
    if(inactive.length)(state.inactiveMeetingProjects??={})[meeting.id]=inactive;
    else if(state.inactiveMeetingProjects)delete state.inactiveMeetingProjects[meeting.id];
    meeting.projects=queue;
    meeting.version++;
  }
}
function updateDraftProjects(state:State,projects:Project[]){
  if(workbookProjectIds(state)){syncDraftMeetingProjects(state);return;}
  for(const meeting of state.meetings){
    if(meeting.status!=='draft')continue;
    for(const project of projects){
      const existing=meeting.projects.find(row=>row.id===project.id);
      if(existing){existing.detail=project.detail;existing.verification=project.verification}
      else meeting.projects.push({id:project.id,number:project.number,detail:project.detail,verification:project.verification,review:structuredClone(blankReview),previousText:''});
    }
    meeting.version++;
  }
}
function projectSource(state:State) {
  return currentProjects(state).map(p=>state.verifiedProjects?.includes(p.id)?{...p,verification:false}:p);
}
const masterKey=({kind,id}:Pick<MasterEntry,'kind'|'id'>)=>kind+':'+id;
const customerNames=new Set(previewMaster.customer.map(normalizedProjectName));
const dummyCustomers=new Set(demo.projects.map(project=>normalizedProjectName(project.detail.customer))
  .filter(name=>!customerNames.has(name)));
const visibleMaster=(entry:MasterEntry)=>entry.kind!=='customer'||!dummyCustomers.has(normalizedProjectName(entry.name));
function projectMasterEntries(state:State){
  return entriesFromProjects(projectCatalog(allProjects(state).filter(p=>!p.migrationSource))).filter(visibleMaster);
}
function initializePreviewMaster(state:State):State {
  if(state.previewMasterInitialized)return state;
  const entries=new Map((state.masterEntries??[]).map(entry=>[masterKey(entry),entry]));
  const inherited=projectMasterEntries(state);
  const removed=new Set(state.removedProjectMasterKeys);
  function addMaster(kind:MasterEntry['kind'],name:string,code='',unitId=''){
    const existing=[...entries.values()].filter(entry=>entry.kind===kind);
    const sameName=(entry:MasterEntry)=>normalizedProjectName(entry.name)===normalizedProjectName(name);
    const sameCode=(entry:MasterEntry)=>normalizedProjectName(entry.code)===normalizedProjectName(code);
    const local=(kind==='unit'&&existing.find(sameCode))||existing.find(sameName);
    if(local)return local.id;
    const prior=inherited.find(entry=>entry.kind===kind&&sameName(entry));
    const id=prior?.id??'preview-master:'+kind+':'+normalizedProjectName(name);
    const key=masterKey({kind,id});
    if(removed.has(key))return '';
    let availableCode=code;
    for(let suffix=2;availableCode&&existing.some(entry=>normalizedProjectName(entry.code)===normalizedProjectName(availableCode));suffix++){
      availableCode=code+'-'+suffix;
    }
    entries.set(key,{kind,id,name:prior?.name??name,code:availableCode,unitId,shortName:'',userId:'',active:true});
    return id;
  }
  const pmo=addMaster('unit','Project Management Officer','PMO');
  const salesGroup=addMaster('unit','Sales Group','SLG');
  for(const name of previewMaster.pm)addMaster('pm',name,'',pmo);
  for(const name of previewMaster.sales)addMaster('sales',name,'',salesGroup);
  previewMaster.customer.forEach((name,index)=>addMaster('customer',name,'CUST-'+String(index+1).padStart(3,'0')));
  return {...state,masterEntries:[...entries.values()],previewMasterInitialized:true};
}
function masterDirectory(state:State):MasterDirectory {
  const people=[identity,...(state.people??[])].map(({id,name,email})=>({id,name,email,unitId:state.userUnits?.[id]??''}));
  const entries=new Map<string,MasterEntry>();
  const removed=new Set(state.removedProjectMasterKeys);
  for(const entry of [...projectMasterEntries(state).filter(row=>!removed.has(masterKey(row))),...(state.masterEntries??[])]){
    if(!visibleMaster(entry)&&entry.id===encodeURIComponent(normalizedProjectName(entry.name)))continue;
    const person=people.find(person=>person.id===entry.userId);
    entries.set(masterKey(entry),person?{...entry,name:person.name,unitId:person.unitId}:entry);
  }
  return {entries:[...entries.values()].sort((a,b)=>a.name.localeCompare(b.name,'id')),people};
}
function documentDirectory(state:State):DocumentDirectory {
  const {entries,people}=masterDirectory(state);
  const unitName=(id:string)=>entries.find(row=>row.kind==='unit'&&row.id===id)?.name??'';
  return {
    pm:entries.filter(row=>row.kind==='pm'&&row.active).map(row=>({id:row.id,name:row.name,unit:unitName(row.unitId),title:'Project Manager'})),
    authors:people.map(({id,name})=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'id')),
  };
}
function catalogFor(state:State){
  const {entries}=masterDirectory(state);
  const options=(kind:MasterEntry['kind'])=>entries.filter(entry=>entry.kind===kind&&entry.active)
    .map(({id,name})=>({id,label:name}));
  return {pmId:options(projectMasterKinds.pmId),salesId:options(projectMasterKinds.salesId),customerId:options(projectMasterKinds.customerId)};
}
function projectManagerUnits(state:State){
  const {entries}=masterDirectory(state);
  const units=new Map(entries.filter(entry=>entry.kind==='unit').map(({id,name,code})=>[id,{name,code}]));
  const byId=new Map(entries.filter(entry=>entry.kind==='pm').map(entry=>[entry.id,entry]));
  return (project:Project)=>{
    const id=project.references?.pmId;
    if(id&&byId.has(id))return units.get(byId.get(id)!.unitId);
    const name=normalizedProjectName(project.detail.pm);
    const matches=name?[...byId.values()].filter(entry=>[entry.name,entry.shortName].some(label=>normalizedProjectName(label)===name)):[];
    return matches.length===1?units.get(matches[0].unitId):undefined;
  };
}
function projectRow(project:Project):ProjectRow {
  return {...project,entrySource:project.entrySource??(project.importedRevenue?'excel':undefined),...projectMetrics(project)};
}
function rows(state:State,query:URLSearchParams,defaultSort=false){
  return selectProjectRows(portfolioProjects(state).map(project=>projectRow(
    state.verifiedProjects?.includes(project.id)?{...project,verification:false}:project)),query,defaultSort);
}

async function readBrandingBody(request:Request) {
  const reader=request.body?.getReader();
  if(!reader)return null;
  const decoder=new TextDecoder();
  let size=0;
  let text='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)return JSON.parse(text+decoder.decode());
      size+=value.byteLength;
      if(size>maxDocumentLogoLength+256){
        await reader.cancel();
        return null;
      }
      text+=decoder.decode(value,{stream:true});
    }
  }catch{return null}
  finally{reader.releaseLock()}
}

async function handle(request:Request,url:URL){
  const path=url.pathname.slice('/api/v1/'.length),method=request.method;
  const state=await read();
  if(path==='auth/me') return json({user:publicUser(state),demoEnabled:false,resetAvailable:false,googleAvailable:false,passkeyAvailable:!state.sessionUser||state.sessionUser===identity.id});
  if(method!=='GET'&&request.headers.get('X-Shockwave-Request')!=='1')return fail('Permintaan ditolak.',403);
  const brandingUpdate=path==='me/document-branding'&&method==='PATCH';
  const body=method==='GET'||brandingUpdate?null:await request.json().catch(()=>null) as any;
  if(path==='auth/login'&&method==='POST'){
    if(state.blockedUntil>Date.now())return fail('Terlalu banyak percobaan. Coba kembali dalam 15 menit.',429);
    const email=String(body?.id).trim().toLowerCase();
    const owner=email===identity.email;
    const candidate=state.people?.find(row=>row.email===email);
    const digest=candidate?await hash(candidate.id+':'+String(body?.password)):await hash(String(body?.password));
    if(!(owner&&digest===state.password||candidate&&!candidate.pendingActivation&&digest===candidate.digest&&workspaceGroups(state).some(group=>group.id===candidate.groupId))){
      if(++state.failures>=5){state.failures=0;state.blockedUntil=Date.now()+15*60_000}
      await persist(state);return fail('Email atau kata sandi tidak cocok.',401);
    }
    state.loggedIn=true;state.sessionUser=owner?identity.id:candidate!.id;
    state.failures=0;state.blockedUntil=0;state.expires=Date.now()+8*3600_000;
    delete state.passkeyLogin;delete state.passkeyRegistration;delete state.documentBranding;
    await persist(state);return json({user:publicUser(state),passkeyAvailable:owner});
  }
  if(path==='auth/logout'&&method==='POST'){state.loggedIn=false;delete state.sessionUser;state.expires=0;delete state.passkeyRegistration;delete state.passkeyLogin;delete state.documentBranding;await persist(state);return json({ok:true})}
  if(path==='auth/passkeys/login/options'&&method==='POST'){
    if(state.blockedUntil>Date.now())return fail('Terlalu banyak percobaan. Coba kembali dalam 15 menit.',429);
    if(!state.passkeys?.length)return fail('Daftarkan passkey dari Pengaturan setelah masuk dengan email dan kata sandi.',400);
    const options=await passkeyAuthenticationOptions(url.origin);
    state.passkeyLogin={challenge:options.challenge,expires:Date.now()+120_000};
    await persist(state);
    return json(options);
  }
  if(path==='auth/passkeys/login/verify'&&method==='POST'){
    if(state.blockedUntil>Date.now())return fail('Terlalu banyak percobaan. Coba kembali dalam 15 menit.',429);
    const flow=state.passkeyLogin;
    delete state.passkeyLogin;
    await persist(state);
    if(!flow||flow.expires<=Date.now())return fail('Sesi passkey kedaluwarsa. Silakan coba lagi.',400);
    const credential=state.passkeys?.find(key=>key.id===body?.id);
    if(!credential)return fail('Passkey tidak ditemukan di preview pada browser ini.',400);
    try{credential.counter=await validatePasskeyAuthentication(url.origin,flow.challenge,body,credential,identity.id)}
    catch{return fail('Passkey gagal diverifikasi. Silakan coba lagi.',400)}
    state.loggedIn=true;state.sessionUser=identity.id;state.failures=0;state.blockedUntil=0;state.expires=Date.now()+8*3600_000;
    delete state.passkeyRegistration;delete state.documentBranding;
    await persist(state);
    return json({user:publicUser(state)});
  }
  const user=publicUser(state);
  if(!user)return fail('Sesi berakhir. Silakan masuk kembali.',401);
  const person=state.people?.find(row=>row.id===user.id);
  const menu=routeMenu(path);
  if(menu&&!user.menus.includes(menu)){
    if(path==='meetings'&&method==='GET')return json([]);
    return fail('Grup Anda tidak memiliki akses ke menu ini.',403);
  }
  if(menu&&method!=='GET'&&menu!=='assistant'&&user.role==='VIEWER')return fail('Grup Anda hanya memiliki akses lihat.',403);
  if(path==='document-directory'&&method==='GET'){
    const directory=documentDirectory(state);
    return json([{pm:user.menus.includes('assignment')?directory.pm:[],authors:user.menus.includes('risk')?directory.authors:[]}]);
  }
  const lessonRoute=/^documents\/lesson-learned(?:\/([a-f0-9-]{36}))?$/.exec(path);
  if(lessonRoute){
    const id=lessonRoute[1];
    const entries=state.documents[lessonStore]??[];
    const current=entries.find(entry=>entry.id===id);
    const record=current?.data as unknown as Parameters<typeof publicLesson>[0]|undefined;
    const projects=user.menus.includes('projects')
      ?currentProjects(state).map(project=>({id:project.id,name:project.detail.name,pm:project.detail.pm}))
      :[];
    if(method==='GET'){
      if(id)return record?json(publicLesson(record)):fail('Dokumen tidak ditemukan.',404);
      return json({
        projects,records:entries.map(entry=>{
          const {id,status,data:{projectId,projectName,preparedByName,documentDate},updatedAt,finalizedAt}=publicLesson(entry.data as unknown as Parameters<typeof publicLesson>[0]);
          return {id,status,projectId,projectName,preparedByName,documentDate,updatedAt,finalizedAt};
        }),
      } satisfies LessonIndex);
    }
    if(method!=='PUT'||!id)return fail('Tindakan dokumen tidak didukung.',405);
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))return fail('Identitas dokumen tidak valid.',400);
    const parsed=lessonWriteSchema.safeParse(body);
    if(!parsed.success)return fail(parsed.error.issues[0]?.message??'Isian dokumen tidak valid.',422);
    if(!projects.some(project=>project.id===parsed.data.data.projectId))return fail('Anda tidak memiliki akses ke proyek yang dipilih.',403);
    const result=writeLesson(record,id,parsed.data,user.id,new Date().toISOString(),defaultDocumentLogo);
    if('error' in result)return fail(result.error,result.status);
    if(result.changed){
      state.documents[lessonStore]=[{
        id,updated:result.record.updatedAt,version:result.record.version,data:{...result.record},
      },...entries.filter(entry=>entry.id!==id)];
      await persist(state);
    }
    return json(publicLesson(result.record),current?200:201);
  }
  if(path.startsWith('auth/passkeys')&&user.id!==identity.id)return fail('Passkey pada preview tersedia untuk akun reviewer.',403);
  if(brandingUpdate){
    const input=await readBrandingBody(request);
    const scope:unknown=input?.scope, logo:unknown=input?.logo;
    if(scope==='meetings'||(scope!=='global'&&!isDocumentLogoMenu(scope))||!isSessionLogo(logo))return fail('Logo dokumen tidak valid.',400);
    if(scope==='global'?!user.workspaceAdmin:user.role==='VIEWER'||!user.menus.includes(scope))return fail('Anda tidak memiliki izin untuk mengubah logo ini.',403);
    const current=state.documentBranding??defaultDocumentBranding;
    if(scope==='global'){
      state.documentBranding={global:logo,menus:{}};
    }else{
      const menus={...current.menus};
      if(logo)menus[scope]=logo;else delete menus[scope];
      state.documentBranding={global:current.global,menus};
    }
    await persist(state);
    return json(state.documentBranding);
  }
  if(path==='workspace/corporate-targets'){
    if(!user.workspaceAdmin)return fail('Target korporat hanya dapat dikelola administrator workspace.',403);
    const targets=state.corporateTargets??[initialCorporateTarget];
    if(method==='GET')return json(targets);
    if(method==='PUT'){
      const input=corporateTargetSchema.safeParse(body?.target);
      if(!input.success)return fail('Periksa tahun, nominal, dan pembagian target. Total bobot harus 100%.',400);
      const entry=targets.find(target=>target.year===input.data.year);
      if(Boolean(entry)!==Boolean(body?.editing))return fail('Tahun sudah terdaftar. Buka target tahun tersebut untuk mengubahnya.',409);
      state.corporateTargets=[...targets.filter(target=>target.year!==input.data.year),input.data].sort((a,b)=>b.year-a.year);
      await persist(state);
      return json(state.corporateTargets);
    }
  }
  if(path==='projects/portfolio-target'&&method==='GET'){
    const period=state.activePortfolioPeriod??initialWorkbookPeriod;
    const target=(state.corporateTargets??[initialCorporateTarget]).find(entry=>entry.year===period.year)??null;
    return json({period,target});
  }
  if(path==='workspace/master'){
    if(!user.workspaceAdmin)return fail('Master hanya dapat dikelola oleh administrator workspace.',403);
    const directory=masterDirectory(state);
    if(method==='GET')return json(directory);
    if(method==='DELETE'){
      const input=masterIdentitySchema.safeParse(body);
      if(!input.success)return fail('Data master tidak valid.',400);
      const key=masterKey(input.data);
      const current=directory.entries.find(row=>masterKey(row)===key);
      if(!current)return fail('Data master tidak ditemukan.',404);
      if(current.kind==='unit'){
        if(directory.people.some(person=>person.unitId===current.id)||directory.entries.some(row=>row.unitId===current.id))
          return fail('Unit masih digunakan. Ganti atau kosongkan unit pada pengguna, PM, atau Sales yang terkait sebelum menghapusnya.',409);
      }else{
        const field=current.kind==='pm'?'pmId':current.kind==='sales'?'salesId':'customerId';
        if(currentProjects(state).some(project=>projectDraft(project)[field]===current.id))
          return fail('Data master masih digunakan di Proyek. Ubah pilihan pada proyek terkait atau gunakan Nonaktifkan.',409);
      }
      state.masterEntries=(state.masterEntries??[]).filter(row=>masterKey(row)!==key);
      if(projectMasterEntries(state).some(row=>masterKey(row)===key)){
        state.removedProjectMasterKeys=[...(state.removedProjectMasterKeys??[]),key];
      }
      await persist(state);
      return json(masterDirectory(state));
    }
    if(method!=='POST'&&method!=='PUT'&&method!=='PATCH')return fail('Tindakan tidak tersedia.',405);
    let entry:MasterEntry;
    if(method==='PATCH'){
      const input=masterStatusSchema.safeParse(body);
      if(!input.success)return fail('Status master tidak valid.',400);
      const current=directory.entries.find(row=>row.kind===input.data.kind&&row.id===input.data.id);
      if(!current)return fail('Data master tidak ditemukan.',404);
      entry={...current,active:input.data.active};
    }else{
      const input=masterWriteSchema.safeParse(body);
      if(!input.success)return fail('Periksa format isian master.',400);
      const {kind,id,name,code,shortName,userId,unitId}=input.data;
      const current=directory.entries.find(row=>row.kind===kind&&row.id===id);
      if(method==='PUT'&&!current)return fail('Data master tidak ditemukan.',404);
      const coded=kind==='customer'||kind==='unit';
      const account=!coded&&directory.people.find(person=>person.id===userId);
      if(!coded&&userId&&!account)return fail('Pilih akun yang tersedia.',400);
      if(!coded&&!account&&unitId&&unitId!==current?.unitId&&!directory.entries.some(row=>row.kind==='unit'&&row.id===unitId&&row.active))
        return fail('Pilih Unit yang aktif.',400);
      const label=account?account.name:name;
      if(!label||(coded&&!code&&!current))return fail(coded?'Isi kode dan nama.':'Isi nama atau pilih akun pengguna.',400);
      const existing=directory.entries.filter(row=>row.kind===kind&&row.id!==current?.id);
      if(existing.some(row=>code&&normalizedProjectName(row.code)===normalizedProjectName(code)))
        return fail('Kode sudah digunakan.',409);
      const duplicate=existing.some(row=>(account&&row.userId===account.id)||
        ((!account||!row.userId)&&normalizedProjectName(row.name)===normalizedProjectName(label)));
      if(duplicate)return fail('Data ini sudah terdaftar. Perbarui baris yang ada.',409);
      entry={id:current?.id??crypto.randomUUID(),kind,name:label,active:current?.active??true,
        code:coded?code:'',shortName:kind==='customer'?shortName:'',userId:account?account.id:'',unitId:coded||account?'':unitId};
    }
    state.masterEntries=[...(state.masterEntries??[]).filter(row=>row.kind!==entry.kind||row.id!==entry.id),entry];
    await persist(state);
    return json(masterDirectory(state),method==='POST'?201:200);
  }
  if(path==='workspace/user-unit'&&method==='PATCH'){
    if(!user.workspaceAdmin)return fail('Unit pengguna hanya dapat diubah oleh administrator workspace.',403);
    const directory=masterDirectory(state);
    const candidate=directory.people.find(person=>person.id===body?.userId);
    if(!candidate)return fail('Pengguna tidak ditemukan.',404);
    const unit=unitIdSchema.safeParse(body?.unitId);
    if(!unit.success||unit.data&&unit.data!==candidate.unitId&&!directory.entries.some(row=>row.kind==='unit'&&row.id===unit.data&&row.active))
      return fail('Pilih Unit yang aktif.',400);
    state.userUnits={...state.userUnits,[candidate.id]:unit.data};
    await persist(state);
    return json({ok:true});
  }
  if(path==='workspace'&&method==='GET'){
    if(!user.workspaceAdmin)return fail('Pengaturan ruang kerja hanya untuk administrator.',403);
    return json({
      units:masterDirectory(state).entries.filter(row=>row.kind==='unit'),
      groups:workspaceGroups(state),
      people:[{id:identity.id,name:identity.name,email:identity.email,groupId:superAdminId,builtin:true,unitId:state.userUnits?.[identity.id]},
        ...(state.people??[]).map(({id,name,email,groupId,pendingActivation})=>({id,name,email,groupId,pendingActivation,unitId:state.userUnits?.[id]})),
        ...(pendingSuperAdmin(state)?[previewSuperAdmin]:[])],

    });
  }
  const groupRoute=/^workspace\/groups\/([\w-]+)$/.exec(path);
  if(groupRoute&&method==='DELETE'){
    if(!user.workspaceAdmin)return fail('Pengaturan grup hanya untuk administrator.',403);
    const id=groupRoute[1];
    if(id===superAdminId||id===administratorGroup.id)return fail('Grup bawaan tidak dapat dihapus.',403);
    const groups=state.groups??[];
    if(!groups.some(group=>group.id===id))return fail('Grup tidak ditemukan.',404);
    if(state.people?.some(person=>person.groupId===id))return fail('Pindahkan seluruh anggota ke grup lain sebelum menghapus grup ini.',409);
    state.groups=groups.filter(group=>group.id!==id);
    await persist(state);return json({ok:true});
  }
  if(path==='workspace/groups'&&method==='POST'||groupRoute&&method==='PUT'){
    if(!user.workspaceAdmin)return fail('Pengaturan grup hanya untuk administrator.',403);
    const input=groupSchema.safeParse(body);
    if(!input.success)return fail('Isi nama dan pilih minimal satu menu.',400);
    const groups=state.groups??[];
    const id=method==='POST'?crypto.randomUUID():groupRoute![1];
    if(method==='PUT'&&!groups.some(group=>group.id===id))return fail('Grup tidak ditemukan.',404);
    if(workspaceGroups(state).some(group=>group.id!==id&&normalizedProjectName(group.name)===normalizedProjectName(input.data.name)))return fail('Nama grup sudah digunakan.',409);
    const group={id,...input.data};
    state.groups=method==='POST'?[...groups,group]:groups.map(old=>old.id===id?group:old);
    await persist(state);return json(group,method==='POST'?201:200);
  }
  if(path==='workspace/users'&&method==='POST'){
    if(!user.workspaceAdmin)return fail('Pengaturan pengguna hanya untuk administrator.',403);
    const input=newPersonSchema.safeParse(body);
    if(!input.success)return fail('Isi nama, email, grup, dan kata sandi minimal 12 karakter.',400);
    const {name,email,password,groupId}=input.data;
    const unit=unitIdSchema.safeParse(body?.unitId??'');
    if(!unit.success||unit.data&&!masterDirectory(state).entries.some(row=>row.kind==='unit'&&row.id===unit.data&&row.active))return fail('Pilih Unit yang aktif.',400);
    if(!workspaceGroups(state).some(group=>group.id===groupId))return fail('Pilih grup yang tersedia.',400);
    if(email===identity.email||email===previewSuperAdmin.email||state.people?.some(row=>row.email===email))return fail('Email sudah digunakan.',409);
    const id=crypto.randomUUID();
    state.people=[...(state.people??[]),{id,name,email,groupId,preferences:{...base.preferences},digest:await hash(id+':'+password)}];
    if(unit.data)state.userUnits={...state.userUnits,[id]:unit.data};
    await persist(state);return json({id,name,email,groupId},201);
  }
  if(path==='workspace/users/'+previewSuperAdmin.id+'/activate'&&method==='POST'){
    if(!user.workspaceAdmin)return fail('Hanya Super Admin yang dapat mengaktifkan akun ini.',403);
    if(!pendingSuperAdmin(state))return fail('Akun sudah aktif atau alamat email sudah digunakan.',409);
    const parsed=activateSuperAdminSchema.safeParse(body);
    if(!parsed.success)return fail('Gunakan kata sandi 12 sampai 128 karakter.',400);
    const {id,name,email,groupId}=previewSuperAdmin;
    state.people=[...(state.people??[]),{id,name,email,groupId,preferences:{...base.preferences},digest:await hash(id+':'+parsed.data.password)}];
    await persist(state);
    return json({id,name,email,groupId},201);
  }
  const activationRoute=/^workspace\/users\/([\w-]+)\/activate$/.exec(path);
  if(activationRoute&&method==='POST'){
    if(!user.workspaceAdmin)return fail('Hanya Super Admin dapat mengaktifkan akun.',403);
    const account=state.people?.find(item=>item.id===activationRoute[1]&&item.pendingActivation);
    if(!account)return fail('Tidak ada akun yang menunggu aktivasi.',404);
    const parsed=activateSuperAdminSchema.safeParse(body);
    if(!parsed.success)return fail('Gunakan kata sandi unik 12 sampai 128 karakter.',400);
    account.digest=await hash(account.id+':'+parsed.data.password);
    delete account.pendingActivation;
    await persist(state);
    return json({ok:true});
  }
  const userRoute=/^workspace\/users\/([\w-]+)$/.exec(path);
  if(userRoute&&method==='DELETE'){
    if(!user.workspaceAdmin)return fail('Pengaturan pengguna hanya untuk administrator.',403);
    const id=userRoute[1];
    if(id===identity.id||id===user.id)return fail('Akun bawaan atau akun yang sedang digunakan tidak dapat dihapus.',403);
    if(!state.people?.some(person=>person.id===id))return fail('Pengguna tidak ditemukan.',404);
    const linked=masterDirectory(state).entries.filter(row=>row.userId===id);
    if(linked.length){
      state.masterEntries=[...(state.masterEntries??[]).filter(row=>row.userId!==id),
        ...linked.map(row=>({...row,userId:''}))];
    }
    state.people=state.people.filter(person=>person.id!==id);
    if(id===previewSuperAdmin.id)state.previewSuperAdminRemoved=true;
    if(state.userUnits)delete state.userUnits[id];
    await persist(state);return json({ok:true});
  }
  if(userRoute&&method==='PATCH'){
    if(!user.workspaceAdmin)return fail('Pengaturan pengguna hanya untuk administrator.',403);
    const candidate=state.people?.find(row=>row.id===userRoute[1]);
    if(!candidate)return fail('Pengguna tidak ditemukan.',404);
    if(candidate.id===user.id)return fail('Grup akun yang sedang digunakan tidak dapat diubah.',403);
    const input=assignGroupSchema.safeParse(body);
    if(!input.success||!workspaceGroups(state).some(group=>group.id===input.data.groupId))return fail('Pilih grup yang tersedia.',400);
    candidate.groupId=input.data.groupId;
    await persist(state);return json({ok:true});
  }
  if(path==='projects/weekly-notes/rollover'&&(method==='GET'||method==='POST')){
    if(user.role==='VIEWER')return fail('Grup Anda tidak dapat mengubah proyek.',403);
    const candidates=portfolioProjects(state)
      .map(project=>({project,notes:projectWeeklyNotes(project)}))
      .filter(({notes})=>notes.currentWeek.trim())
      .sort((a,b)=>a.project.id.localeCompare(b.project.id));
    const count=candidates.length;
    const replaced=candidates.filter(({notes})=>notes.lastWeek.trim()).length;
    const token=await hash(JSON.stringify(candidates.map(({project,notes})=>[project.id,notes.lastWeek,notes.currentWeek])));
    if(method==='GET')return json({count,replaced,token});
    if(body?.token!==token)return fail('Keterangan proyek berubah. Tutup konfirmasi dan periksa ulang sebelum memindahkan.',409);
    if(!count)return json({count:0});
    const now=new Date().toISOString();
    const stored=new Map((state.importedProjects??[]).map(project=>[project.id,project]));
    for(const {project,notes} of candidates){
      stored.set(project.id,{...project,updatedAt:now,weeklyNotes:{lastWeek:notes.currentWeek,currentWeek:''}});
    }
    state.importedProjects=[...stored.values()];
    await persist(state);
    return json({count});
  }
  if(path==='projects/catalog'&&method==='GET')return json(catalogFor(state));
  if(path==='projects/archive'&&method==='GET'){
    if(!user.workspaceAdmin||!user.menus.includes('projects'))return fail('Arsip hanya untuk Super Admin.',403);
    const hidden=new Set(state.hiddenProjects??[]);
    return json(allProjects(state).filter(p=>hidden.has(p.id)&&!protectedProject(p)).map(p=>({id:p.id,name:p.detail.name,code:sourceText(p.migrationSource?.values[1])})));
  }
  const workbookDownload=/^projects\/import-history\/([\w-]+)$/.exec(path);
  if(method==='GET'&&(path==='projects/import-history'||workbookDownload)){
    if(!user.workspaceAdmin)return fail('Riwayat impor hanya untuk administrator.',403);
    const entries=state.projectImportHistory??[];
    if(!workbookDownload)return json({activeId:state.activeWorkbookFileId??null,entries});
    const entry=entries.find(file=>file.id===workbookDownload[1]);
    if(!entry)return fail('File Excel tidak ditemukan.',404);
    const db=await database;
    const bytes=await new Promise<ArrayBuffer|undefined>((resolve,reject)=>{
      const request=db.transaction('review').objectStore('review').get('project-workbook:'+entry.id);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    if(!bytes)return fail('File Excel tidak ditemukan.',404);
    return new Response(bytes,{headers:{'Content-Type':projectWorkbookMime,'Cache-Control':'no-store'}});
  }
  if(path==='projects/import'&&method==='POST'){
    if(!user.workspaceAdmin)return fail('Impor proyek hanya untuk administrator.',403);
    const input=projectImportRows.safeParse(body?.projects);
    if(!input.success)return fail('Data proyek tidak sesuai templat Excel.',400);
    let original:{name:string;bytes:ArrayBuffer}|undefined;
    if(body?.workbook!==undefined){
      const {name,data}=body.workbook??{};
      if(typeof name!=='string'||name.length>255||!/^[^/\\]+\.xlsx$/i.test(name)||typeof data!=='string'||data.length>4*Math.ceil(projectWorkbookMaxBytes/3))
        return fail('File Excel tidak valid atau melebihi 5 MB.',400);
      let contents:string;
      try{contents=atob(data)}catch{return fail('File Excel tidak valid.',400)}
      if(contents.length>projectWorkbookMaxBytes||!contents.startsWith('PK\x03\x04'))return fail('File Excel tidak valid atau melebihi 5 MB.',400);
      original={name,bytes:Uint8Array.from(contents,character=>character.charCodeAt(0)).buffer};
    }
    const existing=portfolioProjects(state);
    const activeIds=workbookProjectIds(state);
    const replace=input.data.every(row=>Boolean(row.source));
    if(!replace&&input.data.some(row=>row.source))return fail('Gunakan satu format workbook per impor.',400);
    const period=portfolioPeriodSchema.safeParse(body?.period??state.activePortfolioPeriod??initialWorkbookPeriod);
    if(replace&&!period.success)return fail('Tahun dan bulan cut-off tidak valid.',400);
    const catalog=catalogFor(state);
    const now=new Date().toISOString();
    let last=Math.max(...allProjects(state).map(row=>row.number),0);
    const added:Project[]=[];
    const byCode=new Map(allProjects(state).filter(project=>project.migrationSource?.values.length===projectDataColumns.length)
      .map(project=>[projectCode(project.migrationSource?.values[1]),project]));
    const codes=new Set<string>();
    for(const {row,draft,plan,actual,source,contractNotes} of input.data){
      const result=validateProjectDraft(draft,catalog);
      if(!result.fields)return fail('Baris '+row+': '+Object.values(result.errors).join(' '),400);
      const code=projectCode(source?.[1]);
      if(source&&codes.has(code))
        return fail('Baris '+row+': nomor proyek berulang di workbook. Perubahan dibatalkan.',409);
      if(!source&&(duplicateProjectName(result.fields.detail.name,existing)||duplicateProjectName(result.fields.detail.name,added)))
        return fail('Baris '+row+': kemungkinan duplikat '+result.fields.detail.name+'. Tidak ada proyek yang ditambahkan.',409);
      if(source){
        codes.add(code);
        for(const [id,field,index] of [['customerId','customer',4],['salesId','sales',27],['pmId','pm',28]] as const){
          const label=sourceText(source[index]);
          const matching=catalog[id].filter(option=>projectCode(option.label)===projectCode(label));
          if(matching.length===1&&result.fields.references)result.fields.references[id]=matching[0].id;
          result.fields.detail[field]=matching.length===1?matching[0].label:label;
        }
      }
      const previous=byCode.get(code);
      if(source)result.fields.detail.notes=contractNotes??previous?.detail.notes??'';
      const number=previous?.number??++last;
      added.push({...result.fields,id:'P'+String(number).padStart(3,'0'),number,latestText:previous?.latestText??'',priorText:previous?.priorText??'',
        ...(previous?.weeklyNotes&&{weeklyNotes:previous.weeklyNotes}),
        entrySource:'excel',createdAt:previous?.createdAt??now,updatedAt:now,importedRevenue:{plan,actual},
        ...(source?{migrationSource:{row,year:period.success?period.data.year:initialWorkbookPeriod.year,values:source,issues:[]}}:{})});
    }
    const addedIds=new Set(added.map(project=>project.id));
    state.importedProjects=[...(state.importedProjects??[]).filter(project=>!addedIds.has(project.id)),...added];
    if(replace&&period.success){
      state.activePortfolioPeriod=period.data;
      state.activeWorkbookProjectIds=[...addedIds];
      state.hiddenProjects=state.hiddenProjects?.filter(id=>!addedIds.has(id));
    }else if(activeIds)state.activeWorkbookProjectIds=[...activeIds,...addedIds];
    updateDraftProjects(state,added);
    const upload=original?{id:crypto.randomUUID(),bytes:original.bytes}:undefined;
    if(upload&&original){
      const entry:ProjectImportHistory={id:upload.id,name:original.name,uploadedBy:user.name,uploadedAt:now,count:added.length,
        kind:replace?'replacement':'append'};
      state.projectImportHistory=[entry,...state.projectImportHistory??[]];
    }
    if(replace)state.activeWorkbookFileId=upload?.id;
    await persist(state,upload);
    return json({count:added.length},201);
  }
  if(path==='auth/passkeys'&&method==='GET'){
    return json((state.passkeys??[]).map(({id,label,createdAt})=>({id,label,createdAt})));
  }
  if(path==='auth/passkeys/register/options'&&method==='POST'){
    if(await hash(String(body?.password))!==state.password)return fail('Kata sandi saat ini tidak cocok.',400);
    if((state.passkeys?.length??0)>=10)return fail('Maksimal 10 passkey per akun.',400);
    const options=await passkeyRegistrationOptions(url.origin,identity,state.passkeys??[]);
    state.passkeyRegistration={challenge:options.challenge,expires:Date.now()+120_000,session:state.expires};
    await persist(state);
    return json(options);
  }
  if(path==='auth/passkeys/register/verify'&&method==='POST'){
    const flow=state.passkeyRegistration;
    delete state.passkeyRegistration;
    await persist(state);
    if(!flow||flow.expires<=Date.now()||flow.session!==state.expires)return fail('Sesi pendaftaran kedaluwarsa. Silakan coba lagi.',400);
    const keys=state.passkeys??[];
    if(keys.length>=10)return fail('Maksimal 10 passkey per akun.',400);
    try{
      const credential=await validatePasskeyRegistration(url.origin,flow.challenge,body,keys.length);
      if(keys.some(key=>key.id===credential.id))return fail('Passkey ini sudah terdaftar.',400);
      state.passkeys=[...keys,credential];
      await persist(state);
      return json({ok:true});
    }catch{return fail('Passkey gagal diverifikasi. Coba daftarkan lagi.',400)}
  }
  if(path.startsWith('auth/passkeys/')&&method==='DELETE'){
    if(await hash(String(body?.password))!==state.password)return fail('Kata sandi saat ini tidak cocok.',400);
    const id=path.slice('auth/passkeys/'.length);
    const keys=state.passkeys??[];
    if(!keys.some(key=>key.id===id))return fail('Passkey tidak ditemukan.',404);
    state.passkeys=keys.filter(key=>key.id!==id);
    await persist(state);
    return json({ok:true});
  }
  if(path==='auth/security')return json({mfa:false,sessions:[{id:'current',current:true,created:state.expires-8*3600_000,seen:Date.now()}]});
  if(path==='auth/password'&&method==='PATCH'){
    if(await hash((person?person.id+':':'')+String(body?.old))!==(person?.digest??state.password))return fail('Kata sandi saat ini tidak cocok.',400);
    if(typeof body?.password!=='string'||body.password.length<12)return fail('Gunakan minimal 12 karakter.',400);
    if(person)person.digest=await hash(person.id+':'+body.password);else state.password=await hash(body.password);await persist(state);return json({ok:true});
  }
  if(path==='auth/mfa/setup')return fail('Pengaturan MFA tersedia pada aplikasi server.',403);
  if(path==='me/preferences'){
    const current=person?person.preferences??base.preferences:state.preferences;
    if(method==='GET')return json({...current,documentBranding:state.documentBranding??defaultDocumentBranding});
    if(method!=='PUT'&&method!=='PATCH')return fail('Tindakan tidak tersedia.',405);
    if(!body||typeof body!=='object')return fail('Preferensi tidak valid.',400);
    const preferences={...current};
    if(body.theme!==undefined){
      if(!['system','light','dark'].includes(body.theme))return fail('Tema tidak tersedia.',400);
      preferences.theme=body.theme;
    }
    if(body.accent!==undefined){
      if(!['shockwave','violet','teal','green','orange','red','graphite'].includes(body.accent))return fail('Warna aksen tidak tersedia.',400);
      preferences.accent=body.accent;
    }
    if(body.collapsed!==undefined)preferences.collapsed=Boolean(body.collapsed);
    if(person)person.preferences=preferences;else state.preferences=preferences;
    await persist(state);
    return json(preferences);
  }
  if(path==='projects'&&method==='GET'){
    const projects=rows(state,url.searchParams);
    if(user.menus.includes('projects')){
      const pmUnit=projectManagerUnits(state);
      return json(projects.map(project=>({...project,pmUnit:pmUnit(project)})));
    }
    if(!user.menus.some(menu=>['meetings','operations','risk','assignment','bast'].includes(menu)))return json([]);
    return json(projects.map(({id,number,pillar,detail})=>({
      id,number,pillar,detail:{name:detail.name,customer:detail.customer,pm:detail.pm},
    })));
  }
  const projectRoute=/^projects\/(P\d+)$/.exec(path);
  if(projectRoute&&method==='DELETE'||/^projects\/P\d+\/restore$/.test(path)&&method==='POST'){
    if(!user.workspaceAdmin||!user.menus.includes('projects'))return fail('Tindakan ini hanya untuk Super Admin.',403);
    const id=path.split('/')[1];
    const target=allProjects(state).find(p=>p.id===id);
    if(!target)return fail('Proyek tidak ditemukan.',404);
    if(protectedProject(target))return fail('Proyek Shockwave PMO dilindungi.',403);
    const hidden=new Set(state.hiddenProjects??[]);
    if(method==='DELETE')hidden.add(id);else hidden.delete(id);
    state.hiddenProjects=[...hidden];
    if(workbookProjectIds(state))syncDraftMeetingProjects(state);
    await persist(state);
    return json({ok:true});
  }
  if(path==='projects'&&method==='POST'||projectRoute&&method==='PATCH'){
    if(!user.menus.includes('projects')||user.role==='VIEWER')return fail('Grup Anda tidak dapat mengubah proyek.',403);
    const existing=portfolioProjects(state);
    const activeIds=workbookProjectIds(state);
    const id=projectRoute?.[1];
    const previous=id?existing.find(row=>row.id===id):undefined;
    if(id&&!previous)return fail('Proyek tidak ditemukan.',404);
    const draft={...body};
    if(previous&&body?.weeklyBaseline){
      const current=projectWeeklyNotes(previous);
      for(const field of ['lastWeek','currentWeek'] as const){
        const baseline=body.weeklyBaseline[field];
        if(typeof baseline!=='string')return fail('Versi keterangan mingguan tidak valid.',400);
        if(draft[field]===baseline)delete draft[field];
        else if(current[field]!==baseline)return fail('Keterangan mingguan sudah berubah. Muat ulang proyek sebelum menyimpan.',409);
      }
    }
    if(previous?.migrationSource){
      const weeklyNotes=projectWeeklyNotes(previous);
      for(const field of ['lastWeek','currentWeek'] as const){
        const value=draft[field];
        if(value===undefined)continue;
        if(typeof value!=='string'||value.length>16000)return fail('Keterangan mingguan tidak valid.',400);
        weeklyNotes[field]=value.trim();
      }
      const updated={...previous,weeklyNotes,updatedAt:new Date().toISOString()};
      state.importedProjects=[...(state.importedProjects??[]).filter(row=>row.id!==updated.id),updated];
      await persist(state);
      return json({...projectRow(updated),pmUnit:projectManagerUnits(state)(updated)});
    }
    const input=validateProjectDraft(draft,catalogFor(state),previous);
    if(!input.fields)return fail(Object.values(input.errors).join(' '),400);
    if(duplicateProjectName(input.fields.detail.name,existing,id))return fail('Nama proyek sudah digunakan.',409);
    const number=previous?.number??(Math.max(...allProjects(state).map(row=>row.number),0)+1);
    const now=new Date().toISOString();
    const project:Project={id:id??'P'+String(number).padStart(3,'0'),number,latestText:'',priorText:'',
      ...previous,...input.fields,entrySource:previous?previous.entrySource:'manual',createdAt:previous?previous.createdAt:now,updatedAt:now};
    state.importedProjects=[...(state.importedProjects??[]).filter(row=>row.id!==project.id),project];
    if(activeIds&&!previous)state.activeWorkbookProjectIds=[...activeIds,project.id];
    updateDraftProjects(state,[state.verifiedProjects?.includes(project.id)?{...project,verification:false}:project]);
    await persist(state);return json({...projectRow(projectSource(state).find(row=>row.id===project.id)!),pmUnit:projectManagerUnits(state)(project)},previous?200:201);
  }
  if(path==='projects/export.xlsx'){
    const workbook=new ExcelJS.Workbook();
    const sheet=workbook.addWorksheet(projectDataSheet,{views:[{state:'frozen',ySplit:1}]});
    const headers=[...projectDataHeaders((state.activePortfolioPeriod??initialWorkbookPeriod).year,true),contractNotesColumn];
    sheet.columns=headers.map((_,index)=>({width:index===0?8:index===2?50:index>=31?34:22}));
    sheet.addRow(headers).font={bold:true};
    sheet.getColumn(2).numFmt='@';
    for(const column of [9,10])sheet.getColumn(column).numFmt='yyyy-mm-dd';
    for(let column=11;column<=24;column++)sheet.getColumn(column).numFmt='#,##0.00';
    for(const [index,p] of rows(state,url.searchParams,true).entries()){
      const dates=p.contractDates??parseContractDates(p.detail.period);
      const source=p.migrationSource?.values;
      const finance=previewFinance(p);
      const inMillions=(value:number|undefined)=>value===undefined?null:value/projectDataMoneyUnit;
      const date=(value:string|undefined)=>value?new Date(value+'T00:00:00Z'):null;
      const notes=projectWeeklyNotes(p);
      sheet.addRow([index+1,sourceText(source?.[1])||p.id,p.detail.name,source?.[3]??null,projectCustomer(p),source?.[5]??finance?.division,
        p.pillar,p.sub,date(dates?.[0]),date(dates?.[1]),source?.[10]??inMillions(finance?.contract),
        source?.[11]??inMillions(finance?.actual??(p.actualAvailable?p.actual:undefined)),
        ...Array.from({length:12},(_,i)=>source?.[12+i]??inMillions(finance?.months[i])),
        p.status==='Aktif'?'Open':'Close',source?.[25]??(p.detail.billing||finance?.billing),source?.[26]??finance?.docs,
        p.detail.sales,p.detail.pm,source?.[29]??finance?.owner,collectionConclusion(p),notes.lastWeek||null,notes.currentWeek||null,p.detail.notes||null]);
    }
    return new Response(await workbook.xlsx.writeBuffer(),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="Proyek-Shockwave.xlsx"'}});
  }
  if(path==='meetings/moderators'&&method==='GET'){
    if(user.role==='VIEWER')return fail('Grup Anda hanya memiliki akses lihat.',403);
    return json(meetingModerators(state));
  }
  if(path==='meetings'){
    if(method==='GET')return json([...state.meetings].sort((a,b)=>b.date.localeCompare(a.date)));
    if(method==='POST'){
      const result=meetingCreateSchema.safeParse(body);
      if(!result.success)return fail('Lengkapi tanggal, judul, dan moderator rapat.',400);
      const input=result.data;
      const moderator=meetingModerators(state).find(person=>person.id===input.moderatorId);
      if(!moderator)return fail('Pilih moderator dari master pengguna.',400);
      if(state.meetings.some(row=>row.date===input.date))return fail('Sudah ada rapat pada tanggal ini.',409);
      const previous=state.meetings.filter(row=>row.date<input.date).sort((a,b)=>b.date.localeCompare(a.date))[0];
      const meeting=newMeeting(meetingProjectSource(state),{...input,moderator:moderator.label,id:'M-'+crypto.randomUUID()},previous);
      state.meetings.push(meeting);
      await persist(state);
      return json(meeting,201);
    }
  }
  let route=/^meetings\/([^/]+)(?:\/(validate|finalize|executive-memo|projects\/([^/]+)))?$/.exec(path);
  if(route){
    const [,meetingId,action,projectId]=route;
    const meeting=state.meetings.find(row=>row.id===meetingId);
    if(!meeting)return fail('Rapat tidak ditemukan.',404);
    if(action==='validate'&&method==='GET')return json({...meetingReadiness(meeting),problems:meetingChecks(meeting)});
    if(action==='executive-memo'){
      if(meeting.status!=='final')return fail('Memo tersedia setelah rapat difinalkan.',409);
      const saved=state.executiveMemos?.[meeting.id];
      const memo=saved?.sourceVersion===meeting.version?saved:null;
      if(method==='GET')return json({memo});
      if(method!=='POST')return fail('Tindakan tidak tersedia.',405);
      if(meeting.version!==body?.version)return fail('Versi arsip berubah. Muat ulang rapat.',409);
      if(memo)return json({memo});
      const generated=createPrototypeMemo(meeting,new Date().toISOString());
      state.executiveMemos={...state.executiveMemos,[meeting.id]:generated};
      await persist(state);
      return json({memo:generated},201);
    }
    if(meeting.status==='final')return fail('Rapat sudah final dan terkunci.',409);
    if(meeting.version!==body?.version)return fail('Rapat telah diubah pengguna lain.',409);
    if(!action&&method==='DELETE'){
      if(state.meetings.length<=1||state.meetings.some(row=>row.previousId===meeting.id))return fail('Rapat masih dibutuhkan sebagai referensi.',409);
      state.meetings=state.meetings.filter(row=>row.id!==meeting.id);
      if(state.inactiveMeetingProjects)delete state.inactiveMeetingProjects[meeting.id];
      await persist(state);
      return json({ok:true});
    }
    if(!action&&method==='PATCH'){
      const result=meetingUpdateSchema.safeParse(body);
      if(!result.success)return fail('Lengkapi informasi rapat.',400);
      const moderator=meetingModerators(state).find(person=>person.id===result.data.moderatorId);
      if(!moderator)return fail('Pilih moderator dari master pengguna.',400);
      try{validateMeetingDate(state.meetings,meeting,result.data.date)}catch(error){return fail((error as Error).message,409)}
      Object.assign(meeting,{...result.data,date:result.data.date??meeting.date,moderator:moderator.label});
    }else if(projectId&&method==='PATCH'){
      const project=meeting.projects.find(row=>row.id===projectId);
      if(!project)return fail('Proyek tidak ditemukan dalam rapat.',404);
      const result=reviewSchema.safeParse(body.review);
      if(!result.success||!['updated','none'].includes(result.data.status))return fail('Isian tinjauan tidak valid.',400);
      project.review=result.data.status==='none'?unchangedReview(project,project.review):{...result.data,sourceText:undefined};
    }else if(action==='finalize'&&method==='POST'){
      if(!meetingModerators(state).some(person=>person.id===meeting.moderatorId))return fail('Pilih moderator dari master pengguna sebelum finalisasi.',409);
      if(meetingChecks(meeting).length)return fail('Lengkapi tinjauan sebelum finalisasi.',409);
      meeting.documentLogo=defaultDocumentLogo;
      meeting.status='final';
      meeting.finalizedWithoutSourceVerification=true;
    }else return fail('Tindakan tidak tersedia.',405);
    meeting.version++;
    await persist(state);
    return json(meeting);
  }
  const logbookRoute=/^documents\/logbook\/([\w-]+)$/.exec(path);
  if(logbookRoute){
    const id=logbookRoute[1];
    const scope=logbookScope(id);
    if(!scope||!currentProjects(state).some(project=>project.id===scope.projectId))return fail('Proyek atau minggu tidak ditemukan.',404);
    const books=state.documents.logbook??[];
    const old=books.find(doc=>doc.id===id);
    if(method==='GET')return json(old??{id,version:0,updated:'',data:{...scope,entries:[]}});
    if(method!=='PUT')return fail('Tindakan tidak tersedia.',405);
    if((old?.version??0)!==body?.version)return fail('Dokumen telah diubah. Muat ulang versi terbaru.',409);
    const data=logbookSchema.safeParse(body?.data);
    if(!data.success||data.data.projectId!==scope.projectId||data.data.week!==scope.week)return fail('Periksa isian Log Book. Total lampiran maksimal 16 MB per minggu.',400);
    const doc={id,data:data.data,version:body.version+1,updated:new Date().toISOString()};
    state.documents.logbook=[doc,...books.filter(book=>book.id!==id)];
    await persist(state);
    return json(doc);
  }
  route=/^documents\/(operations|assignment|risk|mom)(?:\/([\w-]+))?$/.exec(path);
  if(route){
    const [,kind,id]=route;
    const entries=state.documents[kind]||[];
    if(method==='GET'){
      if(kind==='operations'&&id){
        if(!currentProjects(state).some(project=>project.id===id))return fail('Proyek tidak ditemukan.',404);
        return json(entries.find(doc=>doc.id===id)??null);
      }
      return json(entries);
    }
    if(!id)return fail('Dokumen tidak ditemukan.',404);
    const old=entries.find(doc=>doc.id===id);
    if(method==='DELETE'){
      if(!old)return fail('Dokumen tidak ditemukan.',404);
      if(kind==='assignment'&&(old.data.fields as Record<string,string>)?.issued==='true')return fail('Surat yang telah diterbitkan disimpan sebagai arsip.',409);
      state.documents[kind]=entries.filter(doc=>doc.id!==id);await persist(state);return json({ok:true});
    }
    if(method==='PUT'){
      if((old?.version??0)!==body?.version)return fail('Dokumen telah diubah. Muat ulang versi terbaru.',409);
      if(kind==='risk'&&body?.data?.projectId&&!currentProjects(state).some(p=>p.id===body.data.projectId))return fail('Pilih proyek untuk menyimpan risiko.',400);
      if(!body?.data||typeof body.data!=='object'||Array.isArray(body.data))return fail('Dokumen tidak valid.',400);
      if(kind==='risk'&&!riskRegisterSchema.safeParse(body.data).success)return fail('Isian daftar risiko tidak valid.',400);
      if(kind==='operations'&&!operationWeights(body.data).balanced)return fail('Total bobot WBS harus tepat 100%.',400);
      if(kind==='assignment'||kind==='risk'){
        const fields=body.data.fields;
        if(!fields||typeof fields!=='object'||Array.isArray(fields)||Object.values(fields).some(value=>typeof value!=='string'))return fail('Isian dokumen tidak valid.',400);
        const linked=currentProjects(state).find(p=>p.id===body.data.projectId);
        if(linked){
          fields.projectName=linked.detail.name;
          if(kind==='assignment'){fields.projectNo=linked.id;fields.customer=linked.detail.customer}
        }
        if(kind==='assignment'&&fields.pmId){
          const selected=documentDirectory(state).pm.find(p=>p.id===fields.pmId);
          if(!selected&&fields.pmId!==(old?.data.fields as Record<string,string>|undefined)?.pmId)return fail('Pilih PM aktif dari daftar.',400);
          if(selected)Object.assign(fields,assignedManager(selected));
        }
        if(kind==='risk'){
          if(!linked)return fail('Pilih proyek untuk menyimpan risiko.',400);
          const selected=documentDirectory(state).authors.find(p=>p.id===fields.authorId);
          if(selected)fields.author=selected.name;
          const previous=(old?.data.fields as Record<string,string>|undefined)?.number;
          state.riskNumbers??=[];
          fields.number=previous||riskDocumentNumber(fields.date??'',[
            ...state.riskNumbers,...entries.map(entry=>(entry.data.fields as Record<string,string>|undefined)?.number),
          ]);
          if(!fields.number)return fail('Isi tanggal penilaian risiko yang valid.',400);
          if(!previous)state.riskNumbers.push(fields.number);
        }
      }
      if(kind==='assignment'){
        if(!body.data.fields||typeof body.data.fields!=='object'||Object.values(body.data.fields).some(value=>typeof value!=='string'))return fail('Isian surat tidak valid.',400);
        try{
          prepareAssignment(body.data.fields,body.publish===true,old?.data.fields as Record<string,string>|undefined,year=>{
            const counters=state.assignmentCounters??{};
            const count=(counters[year]??0)+1;state.assignmentCounters={...counters,[year]:count};return count;
          });
        }catch(error){return fail((error as Error).message,400)}
        if(body.publish===true)body.data.logo=effectiveDocumentLogo(state.documentBranding??defaultDocumentBranding,'assignment');
      }
      const doc={id,data:body.data,version:body.version+1,updated:new Date().toISOString()};
      state.documents[kind]=[doc,...entries.filter(x=>x.id!==id)];await persist(state);return json(doc);
    }
  }
  if(path==='assistant/status')return json({gateway:false,proposalPrompts:[]});
  if(path==='assistant/chat'&&method==='POST'){
    const result=assistantQuestionSchema.safeParse(body);
    if(!result.success)return fail('Pertanyaan atau lampiran tidak valid.',400);
    const {message,attachments}=result.data;
    const projectAccess=user.menus.includes('projects');
    const meetingAccess=user.menus.includes('meetings');
    const operationAccess=user.menus.includes('operations');
    if(attachments.length)return json(referenceAnswer(message,attachments,[],[])??{text:'Tanyakan isi lampiran atau ketik “ringkas lampiran”.'});
    const mom=sampleMomReply(message);
    if(mom)return user.menus.includes('mom')?json(mom):fail('Grup Anda tidak memiliki akses ke Notulen.',403);
    const query=/^cari proyek:\s*(.+)/i.exec(message);
    if(query){if(!projectAccess)return fail('Grup Anda tidak memiliki akses ke Proyek.',403);const found=rows(state,new URLSearchParams({q:query[1]}));return json({text:found.length?'Hasil pencarian proyek.':'Tidak ada proyek yang cocok.',projects:found.map(p=>p.id)})}
    if(/^ekspor proyek$/i.test(message))return projectAccess?json({text:'Unduh daftar proyek dalam format Excel.',export:true}):fail('Grup Anda tidak memiliki akses ke Proyek.',403);
    const report=assistantReportReply(message,rows(state,new URLSearchParams()));
    if(report){
      if(report.revenueExport&&!projectAccess|| (report.weeklyExport||report.reportChoices)&&!operationAccess)return fail('Grup Anda tidak memiliki akses ke sumber laporan ini.',403);
      return json(report);
    }
    return json(referenceAnswer(message,[],projectAccess?projectSource(state):[],meetingAccess?state.meetings:[])??{text:'Buka Contoh prompt untuk melihat tindakan yang tersedia di preview ini.'});
  }
  return fail('Aksi ini tersedia pada aplikasi server atau memerlukan peran pengelola.',403);
}
const scope=self as any;
scope.addEventListener('install', (event:any)=>event.waitUntil(scope.skipWaiting()));
scope.addEventListener('activate',(event:any)=>event.waitUntil(scope.clients.claim()));
let queue:Promise<unknown>=Promise.resolve();
scope.addEventListener('fetch',(event:any)=>{
  const request=event.request as Request;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith('/api/v1/'))return;
  const response=queue.then(()=>handle(request,url)).catch(()=>fail('Preview gagal memproses permintaan. Muat ulang halaman.',500));
  queue=response.then(()=>undefined);
  event.respondWith(response);
});
