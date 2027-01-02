import React from 'react';
import {createRoot} from 'react-dom/client';
import {Documents} from '../../apps/web/src/modules';
import '../../apps/web/src/styles.css';

const params=new URLSearchParams(location.search);
const kind=params.get('kind')==='assignment'?'assignment':'risk';
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
const user={id:'fixture',name:'QA logged-in user',email:'qa@example.test',nik:'QA',role:'SUPER_ADMIN',locked:false,disabled:false,demo:false} as const;
const project={id:'qa-project',code:'QA',detail:{name:'QA Project',pm:'QA PM',customer:'QA Customer'}} as any;
const fields={projectName:'QA Project',projectNo:'QA',customer:'QA Customer',date:'2027-01-14',place:'QA Place',number:'QA-ISSUED',numberMode:'Manual',issued:'true',
  signerId:'qa-signer',signerName:'QA Historical Signer',signerTitle:'QA Historical Role',signerDepartment:'QA Historical Department',
  authorId:'qa-signer',author:'QA Historical Signer',authorMode:'project-pm',authorTitle:'QA Historical Role',authorDepartment:'QA Historical Department',
  pmId:'qa-pm',pm:'QA PM',pmTitle:'Project Manager',pmUnit:'QA Department',classification:'Small'};
const record={id:'qa-record',updated:'2027-01-14T00:00:00Z',version:1,data:{projectId:project.id,fields,logo:'',photos:[],signatures:params.get('image')==='yes'?{[kind==='risk'?'author':'signer']:pixel}:{},risks:[{id:'qa-risk',description:'QA risk',impacts:['Jadwal'],severity:'Sedang',probability:'Rendah',response:'QA response'}],followups:[],layout:{font:'Arial',size:11,margin:25.4,showLogo:false}}};
const realFetch=window.fetch.bind(window);
window.fetch=async (input,init)=>{
  const url=String(input);
  if(!url.includes('/api/'))return realFetch(input,init);
  if(init?.method&&init.method!=='GET')throw Error('Synthetic fixture refuses writes.');
  if(url.includes('/document-directory'))return Response.json([{pm:[],authors:[],signers:[]}]);
  if(url.endsWith('/documents/'+kind+'/qa-record'))return Response.json(record);
  if(new URL(url,location.origin).pathname.endsWith('/documents/'+kind))return Response.json([record]);
  return Response.json([]);
};
createRoot(document.getElementById('root')!).render(<Documents kind={kind} projects={[project]} user={user as any} notify={()=>{}}/>);
