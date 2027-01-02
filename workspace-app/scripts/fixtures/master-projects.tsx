import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WorkspaceAccessSettings} from '../../apps/web/src/workspace-settings';
import {Projects,initialProjectListState} from '../../apps/web/src/projects';
import {projectMetrics,type Project,type ProjectRow} from '../../packages/shared/domain';
import '../../apps/web/src/styles.css';

const base:Project={id:'synthetic-a',code:'QA-01',number:1,latestText:'',priorText:'',verification:false,detail:{name:'Synthetic A',customer:'Contoh A',pm:'PM Contoh',sales:'Sales Contoh',period:'',value:1000,billing:'Bulanan',notes:'Catatan uji',resourceCount:2},contractDates:['2026-01-01','2026-12-01'],manualStatus:'Aktif',weeklyNotes:{lastWeek:'Kemarin',currentWeek:'Hari ini'}};
const projects:ProjectRow[]=[base,{...base,id:'synthetic-b',code:'QA-02',number:2,detail:{...base.detail,name:'Synthetic B'}}].map(project=>({...project,...projectMetrics(project)}));
function App(){
  const [list,updateList]=useState(initialProjectListState);
  const scroll=useRef(0);
  const financeAccess=new URLSearchParams(location.search).get('finance')==='1';
  const dashboard=new URLSearchParams(location.search).get('dashboard')==='1';
  if(new URLSearchParams(location.search).get('settings')==='1')return <WorkspaceAccessSettings currentUserId="fixture-admin" notify={()=>{}} masterChanged={()=>{}}/>;
  return <Projects dashboard={dashboard} workspaceAdmin={dashboard&&financeAccess} userId={financeAccess?'fixture-admin':'fixture-user'} projects={projects} workflowProjects={projects} catalogError="" catalog={{customerId:[{id:'customer-a',label:'Customer A'}],pmId:[{id:'pm-pmo',label:'PM PMO',departmentId:'unit-pmo'},{id:'pm-ops',label:'PM Operations',departmentId:'unit-ops'}],salesId:[{id:'sales-a',label:'Sales A'}],departments:[{id:'unit-pmo',name:'Project Management Office',code:'PMO'},{id:'unit-ops',name:'Operations',code:'OPS'}]}} canImport={financeAccess&&!dashboard} canManage={financeAccess&&!dashboard} financeAccess={financeAccess} weeklyReports={dashboard&&new URLSearchParams(location.search).get('operations')!=='0'} reload={async()=>{}} notify={()=>{}} openProject={project=>{document.body.dataset.drawerOpened=project.id}} renderDrawer={()=>null} list={list} updateList={updateList} scroll={scroll}/>;
}
createRoot(document.getElementById('root')!).render(<App/>);
