import { ChevronDown } from 'lucide-react';
import { useId, useRef, useState, type RefObject } from 'react';
import { FloatingPopover } from './floating-popover';
import { Checkbox, TextInput } from './form-controls';

export type CheckOption={value:string;label:string;detail?:string};

type Picks={options:CheckOption[];selected:string[];change:(value:string[])=>void};

export function CheckOptions({options,selected,change,narrowed=false}:{narrowed?:boolean}&Picks){
  const picked=new Set(selected);
  const count=options.filter(option=>picked.has(option.value)).length;
  const all=options.length>0&&count===options.length;
  if(!options.length)return <p className="muted" role="status">Tidak ada opsi yang cocok.</p>;
  return <>
    <label className="design-checkbox portfolio-select-all">
      <input type="checkbox" checked={all} ref={node=>{if(node)node.indeterminate=count>0&&!all}}
        onChange={event=>{
          const next=new Set(selected);
          for(const {value} of options){
            if(event.target.checked)next.add(value);
            else next.delete(value);
          }
          change([...next]);
        }}/>
      <span>{narrowed?'Pilih semua hasil':'Pilih semua'}</span>
    </label>
    {options.map(({value,label,detail})=><Checkbox key={value} checked={picked.has(value)}
      onChange={event=>change(event.target.checked?[...selected,value]:selected.filter(item=>item!==value))}>
      <span>{label}</span>{detail&&<small>{detail}</small>}
    </Checkbox>)}
  </>;
}

export function matchingChecks(options:CheckOption[],query:string){
  const key=query.trim().toLocaleLowerCase('id');
  return options.filter(item=>(item.label+' '+(item.detail??'')).toLocaleLowerCase('id').includes(key));
}

export function SearchableChecks({label,options,selected,change,showLabel=true,reset}:{
  label:string;showLabel?:boolean;reset?:()=>void;
}&Picks){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const summary=selected.length===1?options.find(o=>o.value===selected[0])?.label??selected[0]:
    selected.length>1?selected.length+' dipilih':'Semua';
  const active=showLabel?selected.length>0:selected.length!==options.length;
  return <div className="portfolio-multi-filter">
    <span id={id+'-label'} className={showLabel?undefined:'visually-hidden'}>{label}</span>
    <button type="button" ref={trigger} className={'button portfolio-multi-trigger'+(active?' is-active':'')}
      aria-labelledby={showLabel?id+'-label '+id+'-value':id+'-label'} aria-controls={open?id:undefined} aria-expanded={open}
      onClick={()=>{if(!open)setQuery('');setOpen(!open)}}>
      <span id={id+'-value'}>{showLabel?summary:label}</span><ChevronDown size={15} aria-hidden="true"/>
    </button>
    {open&&<CheckPopover id={id} anchor={trigger} label={label} query={query} setQuery={setQuery} close={()=>setOpen(false)}
      options={options} selected={selected} change={change} reset={reset}/>}
  </div>;
}

function CheckPopover({id,anchor,label,query,setQuery,close,options,selected,change,reset}:Picks&{
  id:string;anchor:RefObject<HTMLElement>;label:string;query:string;setQuery:(value:string)=>void;close:()=>void;reset?:()=>void;
}){
  return <FloatingPopover id={id} anchor={anchor} onDismiss={close} className="portfolio-multi-options" label={label} minimumWidth={230}>
    <TextInput data-popover-focus type="search" aria-label={'Cari '+label} placeholder={'Cari '+label+'…'} value={query} onChange={event=>setQuery(event.target.value)}/>
    <CheckOptions options={matchingChecks(options,query)} selected={selected} change={change} narrowed={Boolean(query.trim())}/>
    {reset&&<button type="button" className="button compact" onClick={reset}>Kembalikan kolom default</button>}
  </FloatingPopover>;
}
