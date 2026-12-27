import { formatContractDates, projectMetrics, resolvePillar, type Department, type Project, type Review, type PmUnit, type WeeklyNotes } from '../../../packages/shared/domain';
import { validateProjectDraft,projectCatalog,type ProjectDraft,type ProjectImportRow,type ProjectCatalog } from '../../../packages/shared/project-entry';

export type ProjectWorkflowScope={constrained:boolean;projectIds:string[];version:number};

type Row = {
  id:string;code:string;name:string;customer:string;manager_name:string;manager_id:string;
  pm_unit?:PmUnit|null;
  owner_department?:Department|null;
  weekly_notes?:WeeklyNotes;
  master_pm_id?:string|null;master_customer_id?:string|null;master_sales_id?:string|null;master_pm_name?:string;
  status:string;pillar?:string;sub_pillar?:string;start_date?:string;end_date?:string;
  conclusion?:string|null;
  revenue_forecast?:number|string;revenue_actual?:number|string;resource_count?:number;
  pm_unassigned?:boolean;contract_dates_unset?:boolean;sales_contact?:string;contract_value?:number|string;billing_terms?:string;contract_notes?:string;
};
function projectRow(row:Row,index:number) {
  const start=row.contract_dates_unset?undefined:row.start_date?.slice(0,10),end=row.contract_dates_unset?undefined:row.end_date?.slice(0,10);
  const pillar=resolvePillar(row.pillar??'');
  const project:Project={
    id:row.id,code:row.code,number:index+1,verification:false,latestText:'',priorText:'',
    weeklyNotes:row.weekly_notes,
    ownerDepartment:row.owner_department,
    contractDates:start&&end?[start,end]:undefined,manualStatus:row.status==='completed'?'Selesai':'Aktif',
    detail:{name:row.name,customer:row.customer??'',pm:row.master_pm_id?row.master_pm_name??'':row.pm_unassigned?'':row.manager_name??'',sales:row.sales_contact??'',
      period:start&&end?formatContractDates(start,end):'',value:row.contract_value??'',
      billing:row.billing_terms??'',notes:row.contract_notes??'',resourceCount:row.resource_count??''},
    references:pillar?{pillar:pillar.label,pillarId:pillar.id,pmId:row.master_pm_id?'master:'+row.master_pm_id:row.pm_unassigned?'':row.manager_id,customerId:row.master_customer_id?'master:'+row.master_customer_id:encodeURIComponent(row.customer||''),salesId:row.master_sales_id?'master:'+row.master_sales_id:encodeURIComponent(row.sales_contact||'')}:undefined,
    importedRevenue:{plan:row.revenue_forecast==null?undefined:Number(row.revenue_forecast),actual:row.revenue_actual==null?undefined:Number(row.revenue_actual)},
  };
  const metrics=projectMetrics(project);
  const plan=project.importedRevenue?.plan??0,actual=project.importedRevenue?.actual??0;
  return {...project,managerId:row.manager_id,pmUnit:row.pm_unit??undefined,...metrics,plan,actual,percent:plan?Math.round(actual*100/plan):0,simulated:false,sub:row.sub_pillar??'',
    ...(row.conclusion!=null?{conclusion:row.conclusion.trim()}:{})};
}
const health={unrated:'Belum dinilai',on_track:'On Track',attention:'Needs Attention',critical:'Critical'} as const;
const category={progress:'Progres & Target',resource:'Sumber Daya',revenue:'Pendapatan',issue:'Kendala / Risiko'} as const;
const progress={not_started:'Belum dimulai',in_progress:'Sedang berjalan',pending:'Tertunda',done:'Selesai'} as const;
type MeetingProject={
  project_id:string;snapshot:Row & {previous_review_health?:keyof typeof health};previous_notes:string;
  review:{review:string;health:keyof typeof health;summary:string;items:{type:keyof typeof category;category?:Review['items'][number]['category'];text:string}[];
    actions:{id:string;side?:'internal'|'external';carried?:boolean;text:string;pic:string;due:string;status:keyof typeof progress}[]};
};
function meetingProject(p:MeetingProject,index:number) {
  const {number,detail,code}=projectRow(p.snapshot,index);
  const review:Review={
    status:p.review.review==='unchanged'?'none':p.review.review==='updated'?'updated':'pending',
    health:health[p.review.health],summary:p.review.summary,
    items:p.review.items.map(i=>({category:i.category??category[i.type],text:i.text})),
    actions:p.review.actions.map(a=>({...a,status:progress[a.status]})),
  };
  return {id:p.project_id,number,code,detail,verification:false,previousText:p.previous_notes,
    previousHealth:p.snapshot.previous_review_health?health[p.snapshot.previous_review_health]:undefined,review};
}
export async function serverWorkspace(path:string,method:string,body:unknown) {
  if(path==='/me/preferences'){
    return fetch('/api/auth/workspace-preferences',{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  }
  if((path==='/projects/portfolio-target'||path.startsWith('/projects/portfolio-target?'))&&method==='GET')return fetch('/api/v1'+path);
  if(path==='/projects/master-project-history'&&method==='GET')return fetch('/api/v1'+path,{headers:{'X-Shockwave-Request':'1'}});
  if(path==='/projects/portfolio-publication-preview'&&method==='POST')return fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},body:JSON.stringify(body)});
  if(path==='/projects/portfolio-periods'||path==='/projects/portfolio-snapshot'||path.startsWith('/projects/portfolio-snapshot?'))return fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});
  if(/^\/projects\/[^/]+\/(portfolio-detail|operations-edit-detail)$/.test(path)&&method==='GET')return fetch('/api/v1'+path,{cache:'no-store'});
  if(/^\/projects\/[^/]+\/weekly-notes$/.test(path)&&method==='PATCH')return fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},body:JSON.stringify(body)});
  if(path==='/projects/weekly-notes/rollover'&&(method==='GET'||method==='POST'))return fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},cache:'no-store',body:body===undefined?undefined:JSON.stringify(body)});
  if(path==='/projects/workflow-scope'&&method==='GET')return fetch('/api/project-workflow-scope',{cache:'no-store'});
  // Reuse the existing administrative endpoints; their authorization and origin checks remain authoritative.
  if(path==='/projects/archive'&&method==='GET')return fetch('/api/admin/archives');
  const restore=/^\/projects\/([^/]+)\/restore$/.exec(path);
  if(restore&&method==='POST')return fetch('/api/admin/archives/'+restore[1]+'/restore',{method,headers:{'X-Shockwave-Request':'1'}});
  if(/^\/projects\/[^/]+$/.test(path)&&method==='DELETE')return fetch('/api'+path,{method,headers:{'X-Shockwave-Request':'1'}});
  if(/^\/projects\/[^/]+\/(members(?:\/[^/]+)?|member-options)$/.test(path))return fetch('/api'+path,{method,cache:'no-store',headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});
  if(path.startsWith('/projects')){
    const response=await fetch('/api/projects');
    if(!response.ok)return response;
    const rows:ReturnType<typeof projectRow>[]=(await response.json()).projects.map(projectRow);
    const catalog=projectCatalog(rows);
    // The server stores assigned managers as account IDs, even on legacy rows without a pillar.
    for(const row of rows)if(row.detail.pm&&!row.references){
      const item=catalog.pmId.find(option=>option.label===row.detail.pm);
      if(item)item.id=row.managerId;
    }
    if(method==='GET'&&path==='/projects')return Response.json(rows);
    if(path==='/projects/catalog'||method!=='GET'){
      const masterResponse=await fetch('/api/v1/projects/catalog');
      if(!masterResponse.ok)return masterResponse;
      const masters:ProjectCatalog=await masterResponse.json();
      catalog.departments=masters.departments??[];
      for(const field of ['pmId','customerId','salesId'] as const){
        // Keep legacy options for old projects. Master options come only from the active server directory.
        const labels=new Set(masters[field].map(o=>o.label.trim().normalize('NFKC').toLocaleLowerCase('id')));
        catalog[field]=[...masters[field],...catalog[field].filter(o=>!o.id.startsWith('master:')&&!labels.has(o.label.trim().normalize('NFKC').toLocaleLowerCase('id')))];
      }
    }
    if(method==='GET')return Response.json(catalog);
    const id=path.split('/')[2];
    const previous=rows.find(p=>p.id===id);
    const importing=path==='/projects/import';
    const records=importing?(body as {projects:ProjectImportRow[]}).projects:[{draft:body as ProjectDraft}];
    const payload=[];
    const changes=method==='PATCH'?body as {projectCode?:string;subpillar?:string;portfolio?:unknown}:undefined;
    for(const record of records){
      const result=validateProjectDraft(record.draft,catalog,previous);
      if(!result.fields)return Response.json({message:Object.values(result.errors).join(' ')},{status:400});
      const {detail:d,references:r,manualStatus:status,contractDates:dates}=result.fields;
      const masterId=(value:string|undefined)=>value?.startsWith('master:')?value.slice(7):null;
      const userId=(value:string|undefined)=>value?.startsWith('user:')?value.slice(5):undefined;
      const {lastWeek='',currentWeek=''}=record.draft;
      const weeklyBaseline=(body as {weeklyBaseline?:WeeklyNotes})?.weeklyBaseline??{lastWeek:'',currentWeek:''};
      const weekly=!importing&&(lastWeek!==weeklyBaseline.lastWeek||currentWeek!==weeklyBaseline.currentWeek)
        ?{weeklyNotes:{lastWeek,currentWeek,weeklyBaseline}}:{};
      payload.push({...weekly,name:d.name,customer:d.customer,pm:masterId(r?.pmId)||userId(r?.pmId)?null:r?.pmId||null,sales:d.sales,pillar:r?.pillar,status,
        pmUserId:!previous||r?.pmId!==previous.references?.pmId?userId(r?.pmId):undefined,salesUserId:!previous||r?.salesId!==previous.references?.salesId?userId(r?.salesId):undefined,
        masterPmId:previous&&r?.pmId===previous.references?.pmId?undefined:masterId(r?.pmId),masterCustomerId:masterId(r?.customerId),masterSalesId:previous&&r?.salesId===previous.references?.salesId?undefined:masterId(r?.salesId),
        start:dates?.[0]??null,end:dates?.[1]??null,value:d.value===''?null:Number(d.value),resource:d.resourceCount===''?null:Number(d.resourceCount),
        billing:d.billing,notes:d.notes,plan:record.plan,actual:record.actual,
        departmentId:record.draft.departmentId===undefined?undefined:record.draft.departmentId||null,
        projectCode:changes?.projectCode,subpillar:changes?.subpillar,portfolio:changes?.portfolio});
    }
    const saved=await fetch('/api/v1'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(importing?payload:payload[0])});
    if(!saved.ok||importing)return saved;
    const result=await saved.json();
    const fresh=await fetch('/api/projects');
    if(!fresh.ok)return fresh;
    return Response.json((await fresh.json()).projects.map(projectRow).find((p:Project)=>p.id===result.id));
  }
  if(path==='/meetings/moderators')return fetch('/api/meetings/moderators');
  if(path==='/meetings/project-options'){
    const options=await fetch('/api/meetings/project-options',{cache:'no-store'});
    if(!options.ok)return options;
    return Response.json((await options.json()).map(projectRow));
  }
  const response=await fetch('/api/meetings');
  if(response.status===403) {
    // Sites also loads this badge for users without the meetings menu.
    const session=await fetch('/api/auth/me');
    if(session.ok){
      const {user}=await session.json();
      if(user.access_group&&!user.access_group.menus.includes('meetings'))return Response.json([]);
    }
  }
  if(!response.ok)return response;
  const {meetings}=await response.json();
  const result=[];
  for(const item of meetings){
    const detail=await fetch('/api/meetings/'+encodeURIComponent(item.id));
    if(!detail.ok)return detail;
    const value=await detail.json();
    result.push({...value,moderatorId:value.moderator_id,date:value.date.slice(0,10),previousId:value.previous_id,
      previousDate:meetings.find((m:{id:string})=>m.id===value.previous_id)?.date?.slice(0,10)??null,
      finalizedWithoutSourceVerification:value.status==='final'&&value.projects.every((p:MeetingProject)=>p.review.review!=='pending'),
      projects:value.projects.map(meetingProject)});
  }
  if(method==='GET')return Response.json(result);
  const input=body as {version:number;review?:Review;moderatorId?:string;title:string;notes:string;date?:string;reviewProjectIds?:string[]};
  const [, ,id,action,pid]=path.split('/');
  const prior=result.find(m=>m.id===id);
  let url='/api'+path;
  let payload:unknown=input;
  if(action==='projects'&&input.review){
    const r=input.review;
    const inverse=(map:Record<string,string>,value:string,fallback:string)=>Object.keys(map).find(k=>map[k]===value)??fallback;
    payload={version:input.version,review:{review:r.status==='none'?'unchanged':r.status,health:inverse(health,r.health,'unrated'),summary:r.summary,
      items:r.items.map(i=>({type:inverse(category,i.category,'progress'),category:i.category,text:i.text})),
      actions:r.actions.map(a=>({...a,id:a.id||crypto.randomUUID(),status:inverse(progress,a.status,'not_started')}))}};
    url='/api/meetings/'+id+'/reviews/'+pid;method='PUT';
  }else if(!action&&method!=='DELETE'){
    const {reviewProjectIds,...fields}=input;
    const info={...fields,date:input.date??prior?.date};
    if(method==='POST'){
      let projectIds=reviewProjectIds;
      if(!projectIds){
        const response=await fetch('/api/project-workflow-scope',{cache:'no-store'});if(!response.ok)return response;
        projectIds=((await response.json()) as ProjectWorkflowScope).projectIds;
      }
      payload={...info,project_ids:projectIds,explicit_scope:reviewProjectIds!==undefined,
        previous_id:result.find(m=>m.status==='final'&&m.date<info.date)?.id??null};
    }else payload={version:input.version,info,...(reviewProjectIds?{project_ids:reviewProjectIds}:{})};
  }
  const saved=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!saved.ok||method==='DELETE')return saved;
  const savedId=id??(await saved.json()).id;
  const refreshed=await serverWorkspace('/meetings','GET',undefined);
  if(!refreshed.ok)return refreshed;
  return Response.json((await refreshed.json()).find((m:{id:string})=>m.id===savedId));
}

