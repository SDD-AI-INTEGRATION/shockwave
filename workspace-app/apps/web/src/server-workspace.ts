import { formatContractDates, projectMetrics, resolvePillar, type Project, type Review } from '../../../packages/shared/domain';
import { projectCatalog } from '../../../packages/shared/project-entry';

type Row = {
  id:string;code:string;name:string;customer:string;manager_name:string;manager_id:string;
  status:string;pillar?:string;sub_pillar?:string;start_date?:string;end_date?:string;
  revenue_forecast?:number|string;revenue_actual?:number|string;resource_count?:number;
  sales_contact?:string;contract_value?:number|string;billing_terms?:string;contract_notes?:string;
};
function projectRow(row:Row,index:number) {
  const start=row.start_date?.slice(0,10),end=row.end_date?.slice(0,10);
  const pillar=resolvePillar(row.pillar??'');
  const project:Project={
    id:row.id,number:index+1,verification:false,latestText:'',priorText:'',
    contractDates:start&&end?[start,end]:undefined,manualStatus:row.status==='completed'?'Selesai':'Aktif',
    detail:{name:row.name,customer:row.customer??'',pm:row.manager_name??'',sales:row.sales_contact??'',
      period:start&&end?formatContractDates(start,end):'',value:row.contract_value??'',
      billing:row.billing_terms??'',notes:row.contract_notes??'',resourceCount:row.resource_count??''},
    references:pillar?{pillar:pillar.label,pillarId:pillar.id,pmId:row.manager_id,customerId:encodeURIComponent(row.customer||''),salesId:encodeURIComponent(row.sales_contact||'')}:undefined,
    importedRevenue:{plan:row.revenue_forecast==null?undefined:Number(row.revenue_forecast),actual:row.revenue_actual==null?undefined:Number(row.revenue_actual)},
  };
  const metrics=projectMetrics(project);
  const plan=project.importedRevenue?.plan??0,actual=project.importedRevenue?.actual??0;
  return {...project,...metrics,plan,actual,percent:plan?Math.round(actual*100/plan):0,simulated:false,sub:row.sub_pillar??''};
}
const health={unrated:'Belum dinilai',on_track:'On Track',attention:'Needs Attention',critical:'Critical'} as const;
const category={progress:'Progres & Target',resource:'Sumber Daya',revenue:'Pendapatan',issue:'Kendala / Risiko'} as const;
const progress={not_started:'Belum dimulai',in_progress:'Sedang berjalan',pending:'Tertunda',done:'Selesai'} as const;
type MeetingProject={
  project_id:string;snapshot:Row;previous_notes:string;
  review:{review:string;health:keyof typeof health;summary:string;items:{type:keyof typeof category;text:string}[];
    actions:{text:string;pic:string;due:string;status:keyof typeof progress}[]};
};
function meetingProject(p:MeetingProject,index:number) {
  const {number,detail}=projectRow(p.snapshot,index);
  const review:Review={
    status:p.review.review==='unchanged'?'none':p.review.review==='updated'?'updated':'pending',
    health:health[p.review.health],summary:p.review.summary,
    items:p.review.items.map(i=>({category:category[i.type],text:i.text})),
    actions:p.review.actions.map(a=>({...a,status:progress[a.status]})),
  };
  return {id:p.project_id,number,detail,verification:false,previousText:p.previous_notes,review};
}
export async function serverWorkspace(path:string,method:string,body:unknown) {
  if(path==='/me/preferences'){
    return fetch('/api/auth/workspace-preferences',{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  }
  if(path==='/projects'||path==='/projects/catalog'){
    const response=await fetch('/api/projects');
    if(!response.ok)return response;
    const rows=(await response.json()).projects.map(projectRow);
    return Response.json(path==='/projects'?rows:projectCatalog(rows));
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
    result.push({...value,date:value.date.slice(0,10),previousId:value.previous_id,
      previousDate:meetings.find((m:{id:string})=>m.id===value.previous_id)?.date?.slice(0,10)??null,
      projects:value.projects.map(meetingProject)});
  }
  return Response.json(result);
}
