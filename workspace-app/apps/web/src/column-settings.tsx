import {useId,useRef,useState} from 'react';
import {FloatingPopover} from './floating-popover';
import {Button,type Column} from './ui';

// C361: presentation only. Keep identity and action columns reachable.
export function useColumnSettings<T>(columns:Column<T>[],required:string[]){
  const [hidden,setHidden]=useState<string[]>([]);
  const optional=columns.filter(column=>!required.includes(column.id));
  const visible=columns.filter(column=>required.includes(column.id)||!hidden.includes(column.id));
  return {visible,control:<ColumnSettings options={optional.map(({id,label})=>({id,label}))} hidden={hidden}
    toggle={id=>setHidden(previous=>previous.includes(id)?previous.filter(item=>item!==id):[...previous,id])}
    reset={()=>setHidden([])}/>};
}
function ColumnSettings({options,hidden,toggle,reset}:{options:{id:string;label:string}[];hidden:string[];toggle:(id:string)=>void;reset:()=>void}){
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  return <div className="search-select">
    <Button type="button" className="button" ref={trigger} aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(value=>!value)}>Pengaturan kolom</Button>
    {open&&<FloatingPopover anchor={trigger} onDismiss={()=>setOpen(false)} id={id} label="Pengaturan kolom" className="padded">
      <fieldset><legend>Kolom ditampilkan</legend>
        {options.map(option=><div key={option.id}><label><input type="checkbox" checked={!hidden.includes(option.id)} onChange={()=>toggle(option.id)}/> {option.label}</label></div>)}
      </fieldset>
      <Button type="button" className="button" onClick={reset}>Reset kolom</Button>
    </FloatingPopover>}
  </div>;
}
