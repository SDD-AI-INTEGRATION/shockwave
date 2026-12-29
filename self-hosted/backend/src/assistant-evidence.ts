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
