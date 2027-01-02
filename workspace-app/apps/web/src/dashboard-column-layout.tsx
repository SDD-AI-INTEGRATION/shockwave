import {Children,cloneElement,isValidElement,useState,type ReactNode} from 'react';
const widths:Record<string,number>={number:48,code:116,name:200,customer:126,division:116,pillar:116,subpillar:108,start:94,end:94,contract:140,actual:140,docs:76,status:96,billing:92,conclusion:76,'project-risk':112,pm:128,sales:128,owner:88,'owner-department':88,'contract-note':280,'last-week':280,'current-week':280,note:280,detail:64,open:64,archive:64,revenue:140};
// Compact defaults for the Dashboard reference view only; Master Proyek keeps its sizing.
const compactWidths:Record<string,number>={number:40,code:100,name:164,customer:100,division:76,pillar:118,subpillar:118,start:72,end:72,contract:96,actual:96,docs:56,status:80,'operational-status':70,billing:80,conclusion:70,'project-risk':84,pm:100,sales:100,owner:72,'owner-department':72,'contract-note':200,'last-week':200,'current-week':200,note:200,detail:54,open:54,archive:54,revenue:96};
const right=new Set(['contract','actual','revenue','plan','progress','percentage']);
const middle=new Set(['number','code','customer','division','pillar','subpillar','start','end','docs','status','billing','conclusion','project-risk','owner','owner-department','detail','open','archive']);
const notes=new Set(['contract-note','last-week','current-week','note']);
const text=new Set(['name','customer','division','pillar','subpillar','pm','sales','owner','owner-department']);
const labels:Record<string,string>={number:'No',customer:'Cust',division:'Div',docs:'Dok',billing:'Stat PNGH',pm:'PM',conclusion:'Usia'};
const defaultWidth=(id:string)=>widths[id]??(id.startsWith('invoice-')?122:120);
const minWidth=(id:string)=>id==='number'?44:['detail','open','archive'].includes(id)?54:notes.has(id)?140:64;
const maxWidth=900;
const clamp=(id:string,width:number)=>Math.max(minWidth(id),Math.min(maxWidth,Math.round(width)));
// Formatting only: preserve the original data and all existing manual line breaks.
export function wrapDashboardWords(value:string,limit:number){return value.split(/\r?\n/).map(line=>{const words=line.trim().split(/\s+/).filter(Boolean);const groups:string[]=[];for(let i=0;i<words.length;i+=limit)groups.push(words.slice(i,i+limit).join(' '));return groups.join('\n')}).join('\n');}
function wrapNode(node:ReactNode,limit:number):ReactNode{return Children.map(node,child=>typeof child==='string'?wrapDashboardWords(child,limit):isValidElement<{children?:ReactNode}>(child)&&child.props.children!==undefined?cloneElement(child,undefined,wrapNode(child.props.children,limit)):child);}
function readWidths(key:string,clampWidth:typeof clamp=clamp):Record<string,number>{try{const saved:unknown=JSON.parse(localStorage.getItem(key)??'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))return Object.fromEntries(Object.entries(saved).filter(([,v])=>typeof v==='number'&&Number.isFinite(v)).map(([id,v])=>[id,clampWidth(id,v as number)]));}catch{}return {};}
const referenceLabels:Record<string,string>={number:'No.',code:'No Proy',name:'Desc',customer:'Cust',division:'Div',subpillar:'Sub',start:'Awal',end:'Akhir',docs:'Dok',status:'Stat Proy',billing:'Stat Tagih',conclusion:'Usia',pm:'PM','last-week':'Ket Lalu',note:'Ket Kini'};
const referenceCenter=new Set(['start','end','docs','status','operational-status','billing','conclusion','project-risk','owner','detail']);
export function useDashboardColumnLayout(userId:string,referenceYear?:number){
  const compact=referenceYear!==undefined;
  const key='shockwave:dashboard-column-widths:'+(compact?'compact-v1:':'')+userId;
  const minimum=(id:string)=>compact?(id==='pillar'||id==='subpillar'?118:id==='number'?36:['detail','open','archive'].includes(id)?54:notes.has(id)?120:48):minWidth(id);
  const clampWidth=(id:string,width:number)=>Math.max(minimum(id),Math.min(maxWidth,Math.round(width)));
  const [pref,setPref]=useState(()=>({key,widths:readWidths(key,clampWidth)}));
  const current=pref.key===key?pref.widths:readWidths(key,clampWidth);
  function apply(next:Record<string,number>){setPref({key,widths:next});try{localStorage.setItem(key,JSON.stringify(next))}catch{}}
  return {
    width:(id:string)=>current[id]??(compact?(compactWidths[id]??(id.startsWith('invoice-')?88:96)):defaultWidth(id)),minWidth:minimum,maxWidth,
    align:(id:string)=>right.has(id)||id.startsWith('invoice-')||referenceYear!==undefined&&id==='number'?'end':(referenceYear!==undefined?referenceCenter:middle).has(id)?'center':'start',
    label:(id:string,label:string)=>referenceYear!==undefined?(id==='contract'?"Kont '"+String(referenceYear).slice(-2):id==='actual'?"Real '"+String(referenceYear).slice(-2):referenceLabels[id]??label):labels[id]??label,
    wrap:(id:string,node:ReactNode)=>notes.has(id)?wrapNode(node,12):text.has(id)?wrapNode(node,3):node,
    resize:(id:string,width:number)=>apply({...current,[id]:clampWidth(id,width)}),
    resetColumn:(id:string)=>{const next={...current};delete next[id];apply(next)},reset:()=>apply({}),customized:Object.keys(current).length>0,
  };
}
export type DashboardColumnLayout=ReturnType<typeof useDashboardColumnLayout>;
