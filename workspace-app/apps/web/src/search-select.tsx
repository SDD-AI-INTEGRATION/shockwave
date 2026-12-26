import { SelectClear, TextInput } from './form-controls';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { FloatingPopover } from './floating-popover';
import { normalizedProjectName } from '../../../packages/shared/workspace-admin';

export type SearchOption = {id:string;label:string;group?:string;keywords?:string};

export function SearchableSelect({id,name,label,options,value,emptyLabel,example,legacyLabel,invalid,describedBy,onChange,disabled=false,required=false,searchable=true}:{
  id?:string;name?:string;label:string;options:SearchOption[];value:string;emptyLabel:string;
  example?:string;legacyLabel?:string;invalid?:boolean;describedBy?:string;disabled?:boolean;required?:boolean;searchable?:boolean;onChange:(value:string)=>void;
}){
  const listId=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(-1);
  const search=normalizedProjectName(query);
  const visible=search?options.filter(option=>normalizedProjectName([option.label,option.group,option.keywords].filter(Boolean).join(' ')).includes(search)):options;
  const current=options.find(option=>option.id===value);
  const display=current?.label||(value?legacyLabel||'Nilai lama':example||emptyLabel);

  function close(){
    setOpen(false);
    setQuery('');
    setActive(-1);
  }

  function choose(id:string){
    onChange(id);
    close();
    trigger.current?.focus();
  }

  function show(){
    setActive(options.findIndex(option=>option.id===value));
    setOpen(true);
  }
  const activeId=visible[active]?listId+'-'+active:undefined;
  function navigate(event:KeyboardEvent<HTMLElement>){
    if(event.key==='Enter'||!searchable&&event.key===' '){
      event.preventDefault();
      const option=visible[active]??(search?visible[0]:undefined);
      if(option)choose(option.id);
      return;
    }
    const steps:Record<string,number>={ArrowDown:active+1,ArrowUp:active-1};
    if(!searchable){steps.Home=0;steps.End=visible.length-1}
    const next=steps[event.key];
    if(next===undefined)return;
    event.preventDefault();
    if(!visible.length)return;
    const index=Math.min(Math.max(next,0),visible.length-1);
    setActive(index);
    document.getElementById(listId+'-'+index)?.scrollIntoView({block:'nearest'});
  }

  return <div className="search-select">
    {name&&<input type="hidden" name={name} value={value} disabled={disabled}/>}
    <button type="button" ref={trigger} id={id} disabled={disabled} className="search-select-trigger"
      aria-label={label+': '+display+(required?' (wajib)':'')}
      aria-invalid={invalid} aria-describedby={describedBy} aria-expanded={open}
      aria-haspopup="listbox" aria-controls={open?listId:undefined} onClick={()=>open?close():show()}
      onKeyDown={event=>{if(!open&&event.key==='ArrowDown'){event.preventDefault();show()}}}>
      <span className={!value?'field-example':undefined}>{display}{current?.group&&<small className="search-option-group">{current.group}</small>}</span><ChevronDown aria-hidden="true" size={16}/>
    </button>
    {value&&!required&&!disabled&&<SelectClear label={'Hapus nilai '+label} onClear={()=>choose('')}/>}
    {open&&!disabled&&<FloatingPopover anchor={trigger} onDismiss={close} className="search-select-menu">
      {searchable&&<div className="search-box"><Search size={15} aria-hidden="true"/>
        <TextInput type="search" data-popover-focus=""
          role="combobox" aria-label={'Cari '+label.toLowerCase()} aria-expanded="true" aria-controls={listId}
          aria-autocomplete="list" aria-activedescendant={activeId}
          placeholder={example||'Cari '+label.toLowerCase()} value={query} onChange={event=>{setQuery(event.target.value);setActive(-1)}}
          onKeyDown={navigate}/>
      </div>}
      <ul id={listId} role="listbox" aria-label={label}
        {...(!searchable&&{className:'select-option-list',tabIndex:0,'data-popover-focus':'','aria-activedescendant':activeId,onKeyDown:navigate})}>
        {visible.map((option,index)=><li key={option.id} id={listId+'-'+index} role="option"
          aria-selected={option.id===value} className={index===active?'highlighted':undefined}
          onPointerDown={event=>event.preventDefault()} onClick={()=>choose(option.id)}>{option.label}{option.group&&<small className="search-option-group">{option.group}</small>}</li>)}
      </ul>
      {!visible.length&&<p className="muted" role="status">Tidak ada hasil.</p>}
    </FloatingPopover>}
  </div>;
}

// Table filters reuse the accessible search/listbox without introducing a new data selection model.
export function SearchableFilter({label,options,value,onChange,emptyLabel='Semua'}:{label:string;options:SearchOption[];value:string;onChange:(value:string)=>void;emptyLabel?:string}){
  return <SearchableSelect label={label} options={[{id:'',label:emptyLabel},...options.filter(option=>option.id!=='')]} value={value} emptyLabel={emptyLabel} onChange={onChange}/>;
}

// C370: Sites v133 checkbox picker presentation with the existing combobox keyboard contract.
export function SearchableMultiSelect({label,options,value,onChange}:{label:string;options:SearchOption[];value:string[];onChange:(values:string[])=>void}){
  const listId=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(0);
  const search=normalizedProjectName(query);
  const visible=options.filter(option=>!search||normalizedProjectName([option.id,option.label,option.group,option.keywords].filter(Boolean).join(' ')).includes(search));
  const selected=new Set(value);
  const count=visible.filter(option=>selected.has(option.id)).length;
  const all=visible.length>0&&count===visible.length;
  const display=value.length===1?(options.find(option=>option.id===value[0])?.label??value[0]):value.length>1?value.length+' dipilih':'Semua';
  function close(){setOpen(false);setQuery('');setActive(0)}
  function toggle(id:string){onChange(selected.has(id)?value.filter(item=>item!==id):[...value,id])}
  function bulk(checked:boolean){
    const next=new Set(value);
    for(const option of visible){if(checked)next.add(option.id);else next.delete(option.id)}
    onChange([...next]);
  }
  function navigate(event:KeyboardEvent<HTMLElement>){
    if(event.key==='Enter'){
      event.preventDefault();
      if(visible[active])toggle(visible[active].id);
      return;
    }
    if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
    event.preventDefault();
    if(!visible.length)return;
    const index=Math.min(Math.max(active+(event.key==='ArrowDown'?1:-1),0),visible.length-1);
    setActive(index);
    document.getElementById(listId+'-'+index)?.scrollIntoView({block:'nearest'});
  }
  return <div className="portfolio-multi-filter">
    <button type="button" ref={trigger} className={'button portfolio-multi-trigger'+(value.length?' is-active':'')} aria-label={label} aria-expanded={open}
      aria-haspopup="listbox" aria-controls={open?listId:undefined} onClick={()=>open?close():setOpen(true)}
      onKeyDown={event=>{if(!open&&event.key==='ArrowDown'){event.preventDefault();setOpen(true)}}}>
      <span>{display}</span><ChevronDown aria-hidden="true" size={15}/>
    </button>
    {open&&<FloatingPopover anchor={trigger} onDismiss={close} className="portfolio-multi-options portfolio-filter-options" minimumWidth={230} label={label}>
      <TextInput type="search" data-popover-focus="" role="combobox" aria-label={'Cari '+label.toLowerCase()} aria-expanded="true"
        aria-controls={listId} aria-autocomplete="list" aria-activedescendant={visible[active]?listId+'-'+active:undefined}
        placeholder={'Cari '+label.toLowerCase()+'…'} value={query} onChange={event=>{setQuery(event.target.value);setActive(0)}} onKeyDown={navigate}/>
      {visible.length>0&&<label className="design-checkbox portfolio-select-all">
        <input type="checkbox" checked={all} ref={node=>{if(node)node.indeterminate=count>0&&!all}} onChange={event=>bulk(event.target.checked)}/>
        <span>{search?'Pilih semua hasil':'Pilih semua'}</span>
      </label>}
      <ul id={listId} role="listbox" aria-label={label} aria-multiselectable="true">
        {visible.map((option,index)=><li key={option.id} id={listId+'-'+index} role="option" aria-label={option.label} aria-description={option.keywords||undefined} aria-selected={selected.has(option.id)}
          className={index===active?'highlighted':undefined} onPointerDown={event=>event.preventDefault()} onClick={()=>toggle(option.id)}>
          <span className="portfolio-option-check" aria-hidden="true">{selected.has(option.id)?'✓':''}</span><span>{option.label}{option.keywords&&<small>{option.keywords}</small>}</span>
        </li>)}
      </ul>
      {!visible.length&&<p className="muted" role="status">Tidak ada hasil.</p>}
      {value.length>0&&<button type="button" className="button compact" onClick={()=>onChange([])}>Hapus semua pilihan</button>}
    </FloatingPopover>}
  </div>;
}
