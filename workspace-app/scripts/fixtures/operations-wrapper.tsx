import React from 'react';
import {createRoot} from 'react-dom/client';
import {Operations} from '../../apps/web/src/modules';
import '../../apps/web/src/styles.css';
const make=(id:string,name:string)=>({id,code:'QA-'+id,number:1,detail:{name,customer:'Synthetic customer',pm:'QA PM',sales:'QA Sales',period:'1 Jan 2027 s/d 29 Jan 2027',value:12345678,billing:'Terms',notes:'QA note',resourceCount:2},verification:false,latestText:'Current update',priorText:'Prior update',weeklyNotes:{lastWeek:'QA master previous week',currentWeek:'QA master current week'},contractDates:['2027-01-01','2027-01-29'],manualStatus:'Aktif',pillar:'IT Infrastructure',ownerDepartment:{id:'qa-dept',name:'Synthetic department',code:'QA'},pmUnit:{name:'PM department',code:'PMO'}}) as any;
const writable=new URL(location.href).searchParams.has('writable');
const user={id:'qa-user',name:'QA PM',email:'qa@example.test',nik:'QA',role:'VIEWER',workspaceAdmin:false,financeAccess:false,assignedWorkbookAccess:false,operationsPermissions:{create:writable,update:writable,delete:false,read:true}} as any;
const projects=[make('P1','Synthetic project Alpha'),make('P2','Synthetic project Beta')];
createRoot(document.getElementById('root')!).render(<Operations projects={projects} allProjects={projects} user={user} notify={()=>{}} openProject={()=>{}} canEditProject={false} reportProjectId={new URL(location.href).searchParams.has('deepLink')?'P1':undefined} initialTab="detail"/>);
