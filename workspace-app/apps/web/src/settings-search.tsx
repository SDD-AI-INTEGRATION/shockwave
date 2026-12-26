import { Search, X } from 'lucide-react';
import { useRef, type RefObject } from 'react';
import { TextInput } from './form-controls';
import { normalizedProjectName } from '../../../packages/shared/workspace-admin';

export function matchesSettingsSearch(query:string,...values:unknown[]){
  const text=normalizedProjectName(values.join(' '));
  return normalizedProjectName(query).split(' ').every(term=>text.includes(term));
}

export function SettingsSearch({label,placeholder,value,change,count,total,inputRef}:{label:string;placeholder:string;value:string;change:(value:string)=>void;count:number;total:number;inputRef?:RefObject<HTMLInputElement>}){
  const localInput=useRef<HTMLInputElement>(null);
  const input=inputRef??localInput;
  return <div className="settings-search">
    <div className="search-box"><Search size={16} aria-hidden="true"/>
      <TextInput ref={input} type="search" aria-label={label} placeholder={placeholder} value={value}
        onChange={event=>change(event.target.value)} onKeyDown={event=>{if(event.key==='Escape')change('')}}/>
      {value&&<button type="button" className="icon-button" aria-label={'Hapus pencarian '+label.toLowerCase()} onClick={()=>{change('');input.current?.focus()}}><X size={15}/></button>}
    </div>
    <small role="status" className="muted">{count} dari {total} hasil</small>
  </div>;
}
