import {Children,cloneElement,isValidElement,useState,type ReactNode} from 'react';
const widths:Record<string,number>={number:48,code:116,name:200,customer:126,division:116,pillar:116,subpillar:108,start:94,end:94,contract:140,actual:140,docs:76,status:96,billing:92,conclusion:76,'project-risk':112,pm:128,sales:128,owner:88,'owner-department':88,'contract-note':280,'last-week':280,'current-week':280,note:280,detail:64,open:64,archive:64,revenue:140};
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
function readWidths(key:string):Record<string,number>{try{const saved:unknown=JSON.parse(localStorage.getItem(key)??'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))return Object.fromEntries(Object.entries(saved).filter(([,v])=>typeof v==='number'&&Number.isFinite(v)).map(([id,v])=>[id,clamp(id,v as number)]));}catch{}return {};}
export function useDashboardColumnLayout(userId:string){
  const key='shockwave:dashboard-column-widths:'+userId;
  const [pref,setPref]=useState(()=>({key,widths:readWidths(key)}));
  const current=pref.key===key?pref.widths:readWidths(key);
  function apply(next:Record<string,number>){setPref({key,widths:next});try{localStorage.setItem(key,JSON.stringify(next))}catch{}}
  return {
    width:(id:string)=>current[id]??defaultWidth(id),minWidth,maxWidth,
    align:(id:string)=>right.has(id)||id.startsWith('invoice-')?'end':middle.has(id)?'center':'start',
    label:(id:string,label:string)=>labels[id]??label,
    wrap:(id:string,node:ReactNode)=>notes.has(id)?wrapNode(node,12):text.has(id)?wrapNode(node,3):node,
    resize:(id:string,width:number)=>apply({...current,[id]:clamp(id,width)}),
    resetColumn:(id:string)=>{const next={...current};delete next[id];apply(next)},reset:()=>apply({}),customized:Object.keys(current).length>0,
  };
}
export type DashboardColumnLayout=ReturnType<typeof useDashboardColumnLayout>;
