import {useState} from 'react';
import {SearchableChecks} from './searchable-checks';
import type {Column} from './ui';

// C361 v133: preferences are presentation-only, isolated by user and table.
export function readHiddenColumns(key:string):string[]{
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(key)??'[]');
    return Array.isArray(saved)?saved.filter((value):value is string=>typeof value==='string'):[];
  }catch{return []}
}
export function useColumnSettings<T>(columns:Column<T>[],required:string[],userId:string,table:'projects'|'snapshot'){
  const key=(table==='projects'?'shockwave:project-columns:':'shockwave:snapshot-columns:')+userId;
  const [preference,setPreference]=useState(()=>({key,hidden:readHiddenColumns(key)}));
  const hidden=preference.key===key?preference.hidden:readHiddenColumns(key);
  const optional=columns.filter(column=>!required.includes(column.id));
  const options=optional.map(({id,label})=>({value:id,label,detail:id.startsWith('invoice-')?'Invoice bulanan':undefined}));
  const selected=options.filter(option=>!hidden.includes(option.value)).map(option=>option.value);
  const visible=columns.filter(column=>required.includes(column.id)||!hidden.includes(column.id));
  function change(values:string[]){
    const picked=new Set(values);
    const next=options.filter(option=>!picked.has(option.value)).map(option=>option.value);
    setPreference({key,hidden:next});
    try{localStorage.setItem(key,JSON.stringify(next))}catch{}
  }
  return {visible,control:<SearchableChecks key={key} label="Atur kolom" options={options} selected={selected}
    change={change} showLabel={false} reset={()=>change(options.map(option=>option.value))}/>};
}
