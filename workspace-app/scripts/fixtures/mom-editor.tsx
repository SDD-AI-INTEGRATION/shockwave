import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Documents} from '../../apps/web/src/modules';
import {ProjectExitGuard,type ProjectExitRequestHandler} from '../../apps/web/src/project-edit-guard';
import {projectMetrics,type Project,type ProjectRow} from '../../packages/shared/domain';
import type {User} from '../../apps/web/src/ui';
import '../../apps/web/src/styles.css';
const base:Project={id:'00000000-0000-4000-8000-000000000001',code:'QA-01',number:1,latestText:'',priorText:'',verification:false,detail:{name:'Synthetic authorized',customer:'Synthetic project customer',pm:'PM Example',sales:'Sales Example',period:'',value:1000,billing:'Bulanan',notes:'QA',resourceCount:1},contractDates:['2026-01-01','2026-12-01'],manualStatus:'Aktif',weeklyNotes:{lastWeek:'Yesterday',currentWeek:'Today'}};
const historical={...base,id:'00000000-0000-4000-8000-000000000002',code:'QA-02',detail:{...base.detail,name:'Historical outside active scope'}};
const allProjects:ProjectRow[]=[base,historical].map(project=>({...project,...projectMetrics(project)}));
const user:User={id:'synthetic-mom',name:'QA Writer',email:'qa@example.test',nik:'QA',role:'SUPER_ADMIN',locked:false,disabled:false,demo:false};
function Fixture(){
  const guard=useRef<ProjectExitRequestHandler|null>(null),[left,setLeft]=useState(false);
  const leave=()=>{const proceed=()=>setLeft(true);if(!guard.current?.({proceed}))proceed()};
  return <ProjectExitGuard.Provider value={guard}>
    <button type="button" onClick={leave}>Synthetic navigation</button>
    {left?<p>Left editor</p>:<Documents kind={new URLSearchParams(location.search).get("kind")==="assignment"?"assignment":"mom"} projects={[allProjects[0]]} allProjects={allProjects} user={user} notify={()=>{}}/>}
  </ProjectExitGuard.Provider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);