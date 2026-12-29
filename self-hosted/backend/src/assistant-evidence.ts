import {mergeLegacyProjections,type LogbookProjectRecord} from './sites-logbook.js';
import {planAt,type Operations} from './pmo-models.js';

type Item={name?:string;w?:number|string;s?:number;v?:number[];unset?:boolean;actual?:Record<string,unknown>};
type Workspace=Record<string,unknown>&{phases?:{items?:Item[]}[]};
export type Evidence={workspace?:Workspace;books?:LogbookProjectRecord[];ops?:Operations};
export const numberID=(n:number)=>n.toLocaleString('id-ID',{maximumFractionDigits:2});
export const percent=(n:number|null)=>n===null?'—':numberID(n)+'%';
export const dateID=(s:string)=>/^\d{4}-\d{2}-\d{2}/.test(s)?s.slice(0,10).split('-').reverse().join('/'):'—';
export const moneyID=(n:number)=>'Rp '+numberID(n/1e6)+' juta (Rp '+numberID(n)+')';
export function statusOf(value:string|undefined){
  const s=String(value??'').trim().toLowerCase();
  return ['open','aktif','active','ongoing','in progress'].includes(s)?'Aktif':
    ['close','closed','selesai','completed','complete','done'].includes(s)?'Selesai':'';
}
export function logsOf(e:Evidence){
  const books=e.books??[];
  const entries=books.flatMap(b=>b.entries.map(entry=>({...entry,week:b.week})));
  const legacy=mergeLegacyProjections(e.workspace,books).map(entry=>({...entry,week:entry.originWeek}));
  return [...entries,...legacy,...(e.ops?.logbook??[]).map(l=>({...l,status:'—'}))]
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
function recorded(v:unknown):number|null{
  if(typeof v!=='number'&&typeof v!=='string'||String(v).trim()==='')return null;
  const n=Number(String(v).replace(',','.'));
  return Number.isFinite(n)&&n>=0&&n<=100?n:null;
}
export function wbsOf(e:Evidence,week:number){
  const phases=e.workspace?.phases;
  const items=Array.isArray(phases)?phases.flatMap(p=>Array.isArray(p?.items)?p.items:[]):[];
  const site=items.map(it=>({name:String(it?.name??'—'),weight:recorded(it?.w),actual:it?.actual??{},
    plan:(k:number)=>{
      const start=Number(it.s);
      if(it.unset||!Array.isArray(it.v)||!Number.isFinite(start))return null;
      return k<start?0:k>=start+it.v.length?100:recorded(it.v[k-start]);
    }}));
  const tasks=site.length?site:(e.ops?.phases??[]).flatMap(p=>p.tasks.map(t=>({
    name:t.name,weight:t.weight,actual:t.actual,plan:(k:number)=>planAt(t,k)
  })));
  const entries=tasks.map(t=>({...t,points:Object.entries(t.actual).flatMap(([key,value])=>{
    const k=Number(key),n=recorded(value);
    return Number.isInteger(k)&&k>=0&&k<=week&&n!==null?[{k,n}]:[];
  }).sort((a,b)=>a.k-b.k)}));
  const weight=tasks.reduce((sum,t)=>sum+(t.weight??0),0);
  function total(k:number,exact=false){
    if(k<0||Math.abs(weight-100)>0.01||!entries.some(t=>t.points.some(v=>exact?v.k===k:v.k<=k)))return null;
    let sum=0;
    for(const task of entries){
      const point=task.points.filter(v=>v.k<=k).at(-1);
      if(task.weight===null||(!point&&task.weight>0&&task.plan(k)!==0))return null;
      sum+=(point?.n??0)*task.weight/100;
    }
    return Math.round(sum*100)/100;
  }
  return {entries,total,source:site.length?'WBS workspace':'WBS operasional'};
}

// Render legacy rich text only as escaped plain text. Never evaluate markup or fetch URLs.
export function plain(value:unknown){
  const entities:Record<string,string>={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
  const input=String(value??'').replace(/&(#x[\da-f]{1,6}|#\d{1,7}|nbsp|amp|lt|gt|quot|apos);/gi,(_,key:string)=>{
    const k=key.toLowerCase();
    if(k[0]!=='#')return entities[k];
    const n=k[1]==='x'?Number.parseInt(k.slice(2),16):Number(k.slice(1));
    return n>=32&&n<=0x10ffff?String.fromCodePoint(n):' ';
  });
  const parts:string[]=[];
  let hidden='';
  for(let i=0;i<input.length;){
    if(input[i]==='<'&&/[a-z/!?]/i.test(input[i+1]??'')){
      const end=input.indexOf('>',i+1);
      if(end<0)break;
      const tag=input.slice(i+1,end).toLowerCase().split(/[\s>]/)[0];
      if(hidden){if(tag==='/'+hidden)hidden=''}
      else if(['script','style','iframe','template'].includes(tag))hidden=tag;
      if(!hidden)parts.push(' ');
      i=end+1;
    }else{if(!hidden)parts.push(input[i]);i++}
  }
  return parts.join('').replace(/\s+/g,' ').trim();
}
export function isoDay(v:unknown){
  const raw=String(v??'').trim();
  if(/^\d{5}$/.test(raw))return new Date((Number(raw)-25569)*86400000).toISOString().slice(0,10);
  const local=/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
  const day=local?local[3]+'-'+local[2].padStart(2,'0')+'-'+local[1].padStart(2,'0'):raw.slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day)))return '';
  return new Date(day).toISOString().slice(0,10)===day?day:'';
}
export function templateEvidence(e:Evidence){
  const phases=e.workspace?.phases;
  const items=Array.isArray(phases)?phases.flatMap(p=>Array.isArray(p?.items)?p.items:[]):[];
  const names=new Set(items.map(it=>it?.name));
  const matched=['Kick-off meeting and team mobilization','Project charter and work plan','Business requirements analysis (BRD)','Documentation and handover (BAST)'].filter(n=>names.has(n)).length;
  const project=e.workspace?.project as {name?:string}|undefined;
  const seeded=matched>=3&&items.filter(t=>Number(t?.actual?.[13])===100&&t?.actual?.[0]!=null).length>=3;
  return {layout:matched>=3,seeded:seeded||project?.name==='Sample Application (Dummy)'};
}
export function sampleEntry(text:string){
  return /all activities reached 100% in the final week|handover document \(BAST\) is waiting for the customer signature|follow up with the customer sponsor to sign the BAST/i.test(text);
}
