import {DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import {useRef,useState} from 'react';
import {ArrowDown,ArrowUp,GripVertical,Settings2} from 'lucide-react';
import {months} from '../../../packages/shared/corporate-target';
import {SearchableChecks} from './searchable-checks';
import {Select,TextInput} from './form-controls';
import {Button,Dialog,type Column,type TableState} from './ui';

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

function moveId(ids:string[],source:string,target:string,after:boolean){
  if(source===target||!ids.includes(source)||!ids.includes(target))return ids;
  const next=ids.filter(id=>id!==source);
  next.splice(next.indexOf(target)+(after?1:0),0,source);
  return next;
}

function readColumnOrder(key:string,legacyKey:string,defaults:string[],all:string[]){
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(key)??'null');
    if(Array.isArray(saved))return saved.filter((id):id is string=>typeof id==='string');
    if(localStorage.getItem(legacyKey)!==null){
      const hidden=readHiddenColumns(legacyKey);
      return [...new Set([...defaults,...all])].filter(id=>!hidden.includes(id));
    }
  }catch{}
  return defaults;
}

export function useOrderedColumnSettings<T>(columns:Column<T>[],required:string[],defaults:string[],userId:string,table:'projects'|'snapshot'|'master-projects'){
  const legacyKey=(table==='master-projects'?'shockwave:master-project-columns:':table==='projects'?'shockwave:project-columns:':'shockwave:snapshot-columns:')+userId;
  const key=(table==='master-projects'?'shockwave:master-layout:':'shockwave:dashboard-layout:')+table+(table==='snapshot'?':reference-v2:':':')+userId;
  // Apply approved Dashboard 3 defaults once; old preferences remain untouched.
  const fallbackKey=table==='snapshot'?key+':legacy-disabled':legacyKey;
  const all=columns.map(column=>column.id);
  const byId=new Map(columns.map(column=>[column.id,column]));
  const last=table==='snapshot'?'detail':'open';
  const [preference,setPreference]=useState(()=>({key,ids:readColumnOrder(key,fallbackKey,defaults,all),customized:false}));
  const [draft,setDraft]=useState<string[]|null>(null);
  const [query,setQuery]=useState('');
  const drag=useRef<string|null>(null);
  const saved=preference.key===key&&(table!=='master-projects'||preference.customized)?preference.ids:readColumnOrder(key,fallbackKey,defaults,all);
  function available(ids:string[]){
    const ordered=[...new Set(['number',...ids,...required])].filter(id=>id!==last&&byId.has(id));
    if(byId.has(last))ordered.push(last);
    return ordered;
  }
  const visible=available(saved).map(id=>byId.get(id)!);
  const selected=available(draft??[]);
  const movable=selected.filter(id=>id!=='number'&&id!==last);
  function apply(ids:string[]){
    const next=available(ids);
    setPreference({key,ids:next,customized:true});
    try{localStorage.setItem(key,JSON.stringify(next))}catch{}
  }
  function change(id:string,checked:boolean){
    setDraft(checked?[...selected,id]:selected.filter(value=>value!==id));
  }
  function move(source:string,target:string,after:boolean){
    if(source!=='number'&&source!==last&&target!=='number'&&target!==last)apply(moveId(visible.map(column=>column.id),source,target,after));
  }
  const search=query.trim().toLocaleLowerCase('id');
  const matching=columns.filter(({id,label})=>{
    const invoice=/^invoice-(\d|1[01])$/.exec(id);
    const text=invoice?label+' '+months[Number(invoice[1])]:label;
    return text.toLocaleLowerCase('id').includes(search);
  });
  return {visible,move,control:<>
    <Button type="button" className="button no-print" aria-haspopup="dialog" onClick={()=>{setQuery('');setDraft(visible.map(column=>column.id))}}>
      <Settings2 size={16} aria-hidden="true"/> Atur kolom <span className="muted">{visible.length}/{columns.length}</span>
    </Button>
    {draft&&<Dialog title="Atur kolom Data proyek" className="project-table-column-dialog" restoreFocus close={()=>setDraft(null)}>
      <UiDialogContent className="project-table-column-content">
        <label>Cari kolom <TextInput type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Kontrak, PM, Januari…"/></label>
        <div className="project-table-column-buttons">
          <Button type="button" className="button" onClick={()=>setDraft([...selected,...all])}>Pilih semua</Button>
          <Button type="button" className="button" onClick={()=>setDraft(defaults)}>Tampilan default</Button>
          <Button type="button" className="button" onClick={()=>setDraft(required)}>Kosongkan pilihan</Button>
        </div>
        <div className="project-table-column-grid">
          <section aria-label="Pilih kolom"><h3>Pilih kolom</h3><div className="project-table-column-list">
            {matching.map(({id,label})=><label key={id}><input data-slot="checkbox" type="checkbox" checked={selected.includes(id)} disabled={required.includes(id)} onChange={event=>change(id,event.target.checked)}/>{label}</label>)}
            {!matching.length&&<p className="muted">Tidak ada kolom yang cocok.</p>}
          </div></section>
          <section aria-label="Urutan kolom"><h3>Urutan kolom</h3><div className="project-table-column-list">
            {movable.map((id,index)=>{
              const label=byId.get(id)!.label;
              return <div key={id} className="project-table-column-order" onDragOver={event=>{if(drag.current&&drag.current!==id)event.preventDefault()}}
                onDrop={event=>{
                  if(!drag.current)return;
                  event.preventDefault();
                  const rect=event.currentTarget.getBoundingClientRect();
                  setDraft(moveId(selected,drag.current,id,event.clientY>rect.top+rect.height/2));
                  drag.current=null;
                }}>
                <span className="data-table-column-grip" draggable aria-hidden="true" title={'Geser '+label}
                  onDragStart={event=>{drag.current=id;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',id)}} onDragEnd={()=>{drag.current=null}}><GripVertical size={15}/></span>
                <span>{label}</span>
                <Button type="button" className="icon-button" disabled={index===0} aria-label={'Pindahkan '+label+' ke atas'} onClick={()=>setDraft(moveId(selected,id,movable[index-1],false))}><ArrowUp size={15}/></Button>
                <Button type="button" className="icon-button" disabled={index===movable.length-1} aria-label={'Pindahkan '+label+' ke bawah'} onClick={()=>setDraft(moveId(selected,id,movable[index+1],true))}><ArrowDown size={15}/></Button>
              </div>;
            })}
          </div></section>
        </div>
      </UiDialogContent>
      <UiDialogFooter className=""><span className="muted" role="status">{selected.length} kolom dipilih</span>
        <Button type="button" className="button" onClick={()=>setDraft(null)}>Batal</Button>
        <Button type="button" className="button primary" onClick={()=>{apply(selected);setDraft(null)}}>Terapkan</Button></UiDialogFooter>
    </Dialog>}
  </>};
}

export function ColumnSortControls<T>({columns,sort,change,defaultLabel='Urutan awal'}:{columns:Column<T>[];sort:TableState['sort'];change:(sort:TableState['sort'])=>void;defaultLabel?:string}){
  const sortable=columns.filter(column=>column.sort||column.sortable);
  const column=sortable.some(item=>item.id===sort.id)?sort.id:'';
  return <div className="project-table-sort no-print">
    <label>Urutkan <Select value={column} onChange={event=>change({id:event.target.value,direction:1})}>
      <option value="">{defaultLabel}</option>
      {sortable.map(({id,label})=><option value={id} key={id}>{label}</option>)}
    </Select></label>
    <Button type="button" className="button" disabled={!column} onClick={()=>change({id:column,direction:-sort.direction})}>
      {sort.direction===-1?<><ArrowDown size={15} aria-hidden="true"/> Menurun</>:<><ArrowUp size={15} aria-hidden="true"/> Menaik</>}
    </Button>
  </div>;
}
