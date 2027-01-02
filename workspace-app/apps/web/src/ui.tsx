import {rowActivation} from './table-row-activation';
import {useReactTable,getCoreRowModel,getPaginationRowModel,getSortedRowModel} from '@tanstack/react-table';
import {buttonVariants,badgeStyles,cn,DialogHeader,DialogContent,DialogFooter} from './restyle-components';
import { NavIcon } from './nav-icon';
import { Select } from './form-controls';
import { SettingsSearch } from './settings-search';
import { SearchableFilter } from './search-select';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Check, GripVertical, X } from 'lucide-react';
import { Fragment, forwardRef, useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode, type RefObject, type CSSProperties } from 'react';
import type {DashboardColumnLayout} from './dashboard-column-layout';

import type { WorkspaceMenu } from '../../../packages/shared/workspace-admin';

type DocumentPermissions={create:boolean;update:boolean;delete:boolean};
export type User = {id:string; name:string; email:string; nik:string; departmentName?:string; role:import('../../../packages/shared/domain').Role; locked:boolean; mustChangePassword?:boolean; disabled:boolean; demo:boolean;accessGroupName?:string;menus?:WorkspaceMenu[];workspaceAdmin?:boolean;pmoAdmin?:boolean;financeAccess?:boolean;globalTargetAccess?:boolean;dashboardFinanceAccess?:boolean;dashboardTargetAccess?:boolean;approvalAccess?:boolean;staffPmo?:boolean;assignedWorkbookAccess?:boolean;lessonPermissions?:DocumentPermissions;bastPermissions?:DocumentPermissions;momPermissions?:DocumentPermissions;riskPermissions?:DocumentPermissions;assignmentPermissions?:DocumentPermissions;operationsPermissions?:DocumentPermissions;projectPermissions?:DocumentPermissions;meetingPermissions?:DocumentPermissions};
export type Appearance = {theme:'system'|'light'|'dark'; accent:string};
export const defaultAppearance: Appearance = {theme:'light', accent:'shockwave'};

export class ApiError extends Error {
  constructor(message:string,readonly status:number){super(message)}
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const serverAssistant = import.meta.env.MODE === 'self-hosted' &&
    (path === '/assistant/status' || path === '/assistant/chat');
  let url = '/api/v1' + path;
  if(import.meta.env.MODE==='self-hosted'&&/^\/admin\/users\/[\da-f-]+\/password$/i.test(path))url='/api'+path;
  if(import.meta.env.MODE==='self-hosted'&&path.startsWith('/documents/lesson-learned')) url=path.replace('/documents/lesson-learned','/api/lessons');
  if(import.meta.env.MODE==='self-hosted'&&path==='/me/document-branding')url='/api/auth/sites-branding';
  if (serverAssistant) {
    url = path === '/assistant/status' ? '/api/assistant/status' : '/api/assistant/ask';
    if (path === '/assistant/chat') {
      const {message, ...options} = body as {message:string};
      body = {question:message, ...options};
    }
  }
  const response = import.meta.env.MODE === 'self-hosted' && path.startsWith('/auth/')
    ? await (await import('./server-auth')).serverAuth(path,method,body)
    : import.meta.env.MODE === 'self-hosted' && (path === '/me/preferences' ||
      (path.startsWith('/projects') || path.startsWith('/meetings')))
    ? await (await import('./server-workspace')).serverWorkspace(path,method,body)
    : await fetch(url, {
    method,
    headers: {'X-Shockwave-Request':'1', ...(body === undefined ? {} : {'Content-Type':'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    if(response.status===401&&!path.startsWith('/auth/login')&&path!=='/auth/mfa') window.dispatchEvent(new Event('shockwave-session-expired'));
    const error = await response.json().catch(() => null);
    throw new ApiError(error?.message || (response.status===429?'Batas permintaan tercapai. Coba lagi sebentar.':'Layanan tidak dapat dihubungi. Coba lagi.'),response.status);
  }
  const content = await response.text();
  const data = content ? JSON.parse(content) : null;
  if (serverAssistant && path === '/assistant/status')
    return {...data, gateway:data.mode === 'ai', proposalPrompts:[]};
  if (serverAssistant && path === '/assistant/chat')
    return {text:data.answer, noExport:['insufficient','guardrail'].includes(data.mode), references:data.sources, model:data.mode === 'ai' ? data.model : undefined} as T;
  return data;
}

export const dateLabel = (date: string | null, mode: 'full' | 'short' | 'month' = 'full') => {
  if (!date) return '—';
  const value = new Date(date.length === 10 ? date + 'T12:00:00' : date);
  return new Intl.DateTimeFormat('id-ID', {
    day: mode === 'month' ? undefined : 'numeric', month: mode === 'full' ? 'long' : 'short', year:'numeric',
  }).format(value);
};
export { formatRupiah as rupiah } from '../../../packages/shared/money';

export function Heading({title, description, actions, eyebrow}: {title:string;description?:ReactNode;actions?:ReactNode;eyebrow?:ReactNode}) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

export function Pill({children,tone='neutral',dot=false}: {children:ReactNode;tone?:string;dot?:boolean}) {
  return <span data-ui="badge" data-slot="badge" className={cn('pill pill-'+tone,badgeStyles)}>{dot && <i aria-hidden="true" />}{children}</span>;
}

export function Meter({value, color}: {value:number; color?:string}) {
  return <span className="meter" role="meter" aria-label="Persentase" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0,Math.min(value,100))}><i style={{width: Math.max(0,Math.min(value,100))+'%',background:color}} /></span>;
}

export function Dialog({title, children, close, headingDetails, className='', restoreFocus=false, initialFocus}: {title:string;children:ReactNode;close:()=>void;headingDetails?:ReactNode;className?:string;restoreFocus?:boolean;initialFocus?:RefObject<HTMLElement>}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const trigger = restoreFocus ? document.activeElement : null;
    dialog?.showModal();
    initialFocus?.current?.focus({preventScroll:true});
    return () => {
      dialog?.close();
      if(trigger instanceof HTMLElement)queueMicrotask(()=>{
        if(trigger.isConnected&&(!document.querySelector('dialog[open]')||trigger.closest('dialog[open]')))trigger.focus({preventScroll:true});
      });
    };
  }, [restoreFocus,initialFocus]);
  return <dialog data-ui="dialog" data-slot="dialog" ref={ref} className={'dialog '+className} aria-label={title} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}} onClick={e=>{if(e.target===ref.current && e.clientX >= 0) {
    const bounds = ref.current.getBoundingClientRect();
    if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) close();
  }}}><DialogHeader>{headingDetails?<div><h2>{title}</h2>{headingDetails}</div>:<h2>{title}</h2>}<Button type="button" className="icon-button" onClick={close} aria-label="Tutup" title="Tutup"><X size={18}/></Button></DialogHeader>{children}</dialog>;
}

export function ConfirmDialog({title,object,consequence,confirmLabel,cancelLabel,onConfirm,onCancel,danger=false,deleteAction=false,pending,error}:{
  title:string;object:string;consequence:string;confirmLabel:string;cancelLabel?:string;onConfirm:()=>void;onCancel:()=>void;
  danger?:boolean;deleteAction?:boolean;pending?:string;error?:string;
}){
  const cancelButton=useRef<HTMLButtonElement>(null);
  return <Confirmation title={title} onCancel={onCancel} pending={pending} initialFocus={cancelLabel?cancelButton:undefined}>
    <DialogContent className="fields">
      <p className="confirm-object">{object}</p><p>{consequence}</p>
      <PendingStatus message={pending} hidden/>
      {error&&<ErrorBox message={error}/>}
    </DialogContent>
    <DialogFooter>
      <Button type="button" ref={cancelButton} autoFocus={!cancelLabel} className="button" disabled={Boolean(pending)} onClick={onCancel}>{cancelLabel??'Batal'}</Button>
      <Button type="button" className={'button '+(danger||deleteAction?'destructive':'primary')} pending={pending} onClick={onConfirm}>{deleteAction&&!pending&&<NavIcon name="trash"/>}{confirmLabel}</Button>
    </DialogFooter>
  </Confirmation>;
}
function Confirmation({title,onCancel,pending,children,initialFocus}:{title:string;onCancel:()=>void;pending?:string;children:ReactNode;initialFocus?:RefObject<HTMLElement>}){
  return <Dialog restoreFocus initialFocus={initialFocus} className="dialog-small" title={title} close={()=>{if(!pending)onCancel()}}>{children}</Dialog>;
}

export function PendingStatus({message,hidden=false}:{message?:string;hidden?:boolean}){
  return <span data-slot="pending-status" className={hidden?'visually-hidden':'pending-status'} role="status">
    {message&&!hidden&&<i className="pending-spinner" aria-hidden="true"/>}{message}
  </span>;
}

export const Button=forwardRef<HTMLButtonElement,ComponentPropsWithoutRef<'button'>&{pending?:string}>(
  function Button({pending,children,onClick,className,...props},ref){
    const kind=className?.split(/\s+/)??[];
    const variant=kind.includes('destructive')?'destructive':kind.includes('primary')?'default':kind.includes('icon-button')?'ghost':'outline';
    const size=kind.includes('icon-button')?'icon':kind.includes('compact')?'sm':'default';
    const standard=kind.includes('button')||kind.includes('icon-button');
    return <button {...props} data-ui="button" data-slot="button" className={standard?cn(buttonVariants({variant,size}),className):className} ref={ref} aria-disabled={pending?true:props['aria-disabled']} aria-busy={pending?true:props['aria-busy']}
      onClick={event=>{if(pending){event.preventDefault();return}onClick?.(event)}}>
      {pending?<><i className="pending-spinner" aria-hidden="true"/>{pending}</>:children}
    </button>;
  },
);
export const PendingButton=Button;
export function TableAction({label,tooltip=label,danger=false,children,...props}:Omit<ComponentPropsWithoutRef<'button'>,'aria-label'|'title'|'className'|'children'>&{label:string;tooltip?:string;danger?:boolean;children:ReactNode}){
  return <Button {...props} type="button" className={'icon-button table-action'+(danger?' danger':'')} aria-label={label} title={tooltip}>{children}</Button>;
}

export function Toast({message,onClose}:{message:string;onClose:()=>void}){
  return <div data-slot="toast" className="toast"><span aria-hidden="true"><Check size={15}/></span><div role="status">{message}</div>
    <Button type="button" className="icon-button" onClick={onClose} aria-label="Tutup notifikasi"><X size={16}/></Button>
  </div>;
}

export function Empty({children}: {children:ReactNode}) { return <div data-slot="empty" className="empty">{children}</div>; }
export function ErrorBox({message}: {message:string}) { return <p data-slot="alert" className="error-box" role="alert">{message}</p>; }

export type Column<T> = {id:string; label:string; className?:string; sort?:(row:T)=>string|number; sortable?:boolean; render:(row:T,index:number)=>ReactNode};
export type TableState = {page:number;size:number;sort:{id:string;direction:number}};
export const initialTableState:TableState = {page:1,size:10,sort:{id:'',direction:1}};
export const dashboardTableState:TableState={...initialTableState};

function TablePageNumber({page,pages,change}:{page:number;pages:number;change:(page:number)=>void}){
  const [value,setValue]=useState(String(page));
  function commit(){
    const number=Number(value);
    const next=value.trim()&&Number.isFinite(number)?Math.max(1,Math.min(pages,Math.trunc(number))):page;
    setValue(String(next));
    if(next!==page)change(next);
  }
  return <label className="data-table-page-number"><input type="number" min={1} max={pages} value={value} aria-label="Nomor halaman" onChange={e=>setValue(e.target.value)}
    onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}/> <span>/ {pages}</span></label>;
}

export function DataTable<T>({rows, columns:providedColumns, rowKey, onRow, onRowClick, rowClass, empty, searchKey, renderAfter, renderExpandedRow, state, onStateChange,stickyHeader=false,paginate=true,dashboardControls=false,moveColumn,tableClassName='',hideSearchScope=false,columnLayout}: {
  rows:T[]; columns:Column<T>[]; rowKey:(row:T)=>string; onRow?:(row:T)=>void; onRowClick?:(row:T)=>void; rowClass?:(row:T)=>string; empty?:ReactNode; searchKey?:string; renderAfter?:(ordered:T[])=>ReactNode; renderExpandedRow?:(row:T)=>ReactNode; state?:TableState; stickyHeader?:boolean; onStateChange?:(state:TableState)=>void; paginate?:boolean;
  dashboardControls?:boolean;moveColumn?:(source:string,target:string,after:boolean)=>void;tableClassName?:string;hideSearchScope?:boolean;columnLayout?:DashboardColumnLayout;
}) {
  const [local,setLocal] = useState(initialTableState);
  const [query,setQuery]=useState('');
  const [filterField,setFilterField]=useState('');
  const columns:Column<T>[]=providedColumns.some(column=>column.id==='number')?providedColumns:[{id:'number',label:'No.',className:'col-number',render:(_,index)=><span className="muted row-number">{index+1}</span>},...providedColumns];
  const internalSearch=searchKey===undefined&&!state;
  const searchable=providedColumns.filter(column=>column.sort);
  const searchColumns=searchable.filter(column=>hideSearchScope||!filterField||column.id===filterField);
  const terms=query.trim().toLocaleLowerCase('id-ID').split(/\s+/).filter(Boolean);
  const filteredRows=internalSearch&&terms.length?rows.filter(row=>{const text=searchColumns.map(column=>String(column.sort!(row))).join(' ').toLocaleLowerCase('id-ID');return terms.every(term=>text.includes(term))}):rows;
  const viewport=useRef<HTMLDivElement>(null);
  const dragged=useRef<string|null>(null);
  const resizing=useRef<{id:string;x:number;width:number}|null>(null);
  const [dropColumn,setDropColumn]=useState<{id:string;after:boolean}>();
  const {size,page,sort} = state??local;
  const update = onStateChange??setLocal;
  useEffect(()=>{
    if(!state)setLocal(previous=>previous.page===1?previous:{...previous,page:1});
  },[searchKey,query,filterField,state]);
  function setSort(next:TableState['sort']){update({size,page:1,sort:next})}
  function setSize(next:number){update({size:next,page:1,sort})}
  function setPage(next:number){update({size,page:next,sort})}
  const column = columns.find(column=>column.id === sort.id);
  const clientSort=Boolean(column?.sort);
  const pages = Math.max(1,Math.ceil(filteredRows.length / size));
  const activePage = Math.min(page,pages);
  useEffect(()=>{if(!state&&page>pages)setLocal(previous=>({...previous,page:pages}))},[page,pages,state]);
  useEffect(()=>{
    if(dashboardControls&&viewport.current)viewport.current.scrollTop=0;
  },[dashboardControls,activePage,size,sort.id,sort.direction,searchKey]);
  const from = paginate?(activePage-1)*size:0;
  // TanStack owns rows, cells, visible column order, sizing, pagination and generic sorting.
  // Snapshot-specific sorting/filtering stays in the domain layer for exact Rupiah/date/export parity.
  const tableModel=useReactTable<T>({data:filteredRows,columns:columns.map(c=>({id:c.id,header:c.label,size:columnLayout?.width(c.id)??150,accessorFn:c.sort,enableSorting:Boolean(c.sort||c.sortable),sortingFn:(a,b,id)=>{const x=a.getValue<string|number>(id),y=b.getValue<string|number>(id);return typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'id',{numeric:true})}})),getRowId:rowKey,
    getCoreRowModel:getCoreRowModel(),getPaginationRowModel:getPaginationRowModel(),getSortedRowModel:getSortedRowModel(),manualPagination:!paginate,manualSorting:!clientSort,
    autoResetPageIndex:false,state:{pagination:{pageIndex:paginate?activePage-1:0,pageSize:paginate?size:Math.max(1,filteredRows.length)},sorting:clientSort?[{id:sort.id,desc:sort.direction<0}]:[],columnOrder:columns.map(c=>c.id),
      columnSizing:columnLayout?Object.fromEntries(columns.map(c=>[c.id,columnLayout.width(c.id)])):{}},
    defaultColumn:{minSize:0,maxSize:900}});
  const visibleRows=tableModel.getRowModel().rows;
  const columnById=new Map(columns.map(c=>[c.id,c]));
  const visibleColumns=tableModel.getVisibleLeafColumns().map(c=>columnById.get(c.id)!);
  const sorted=tableModel.getPrePaginationRowModel().rows.map(row=>row.original);
  const totalWidth=columnLayout?tableModel.getTotalSize():0;
  const displayLabel=(column:Column<T>)=>columnLayout?.label(column.id,column.label)??column.label;
  const columnClass=(column:Column<T>)=>[column.className,['action','actions','detail','open','archive','download','project-action','weekly-action'].includes(column.id)?'table-action-column':''].filter(Boolean).join(' ');
  return <>
    {internalSearch&&searchable.length>0&&<div className="standard-table-toolbar"><SettingsSearch label="Cari data tabel" placeholder="Cari data tabel" value={query} change={value=>{setQuery(value);setPage(1)}} count={filteredRows.length} total={rows.length}/>{!hideSearchScope&&<div className="standard-table-filters"><SearchableFilter label="Filter kolom tabel" value={filterField} onChange={value=>{setFilterField(value);setPage(1)}} emptyLabel="Semua kolom" options={searchable.map(column=>({id:column.id,label:column.label}))}/></div>}</div>}
    <div ref={viewport} className={'table-scroll'+(stickyHeader&&rows.length?' table-sticky':'')} tabIndex={stickyHeader&&rows.length?0:undefined} aria-label={stickyHeader?'Tabel yang dapat digulir':undefined}><table data-ui="table" data-slot="table" data-table-engine="tanstack" className={'data-table '+tableClassName+(columnLayout?' dashboard-compact-table':'')} style={columnLayout?{width:totalWidth,minWidth:totalWidth,'--dashboard-number-width':columnLayout.width('number')+'px'} as CSSProperties:undefined}>{columnLayout&&<colgroup>{tableModel.getVisibleLeafColumns().map(column=><col key={column.id} style={{width:column.getSize()}}/>)}</colgroup>}<thead><tr>{visibleColumns.map(column=>{
      const movable=moveColumn&&!['number','detail','open'].includes(column.id);
      const drop=dropColumn?.id===column.id?dropColumn:undefined;
      const label=displayLabel(column);
      const title=(column.sort||column.sortable)?<button type="button" className="table-sort" aria-label={'Urutkan menurut '+label} onClick={()=>setSort({id:column.id,direction:sort.id===column.id?-sort.direction:1})}>{label}{sort.id===column.id?(sort.direction===1?<ArrowUp size={12}/>:<ArrowDown size={12}/>):<ArrowUpDown size={12}/>}</button>:label;
      return <th key={column.id} data-column-id={columnLayout?column.id:undefined} data-align={columnLayout?.align(column.id)} className={columnClass(column)} data-column-drop={drop?(drop.after?'after':'before'):undefined} aria-sort={sort.id===column.id?(sort.direction===1?'ascending':'descending'):undefined}
        onDragOver={movable?e=>{
          if(!dragged.current||dragged.current===column.id)return;
          e.preventDefault();e.dataTransfer.dropEffect='move';
          const rect=e.currentTarget.getBoundingClientRect();
          const after=e.clientX>rect.left+rect.width/2;
          if(drop?.after!==after)setDropColumn({id:column.id,after});
        }:undefined}
        onDragLeave={movable?e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDropColumn(undefined)}:undefined}
        onDrop={movable?e=>{
          if(!dragged.current)return;
          e.preventDefault();
          const rect=e.currentTarget.getBoundingClientRect();
          moveColumn(dragged.current,column.id,e.clientX>rect.left+rect.width/2);
          dragged.current=null;setDropColumn(undefined);
        }:undefined}>
        {movable?<div className="data-table-column-heading"><span className="data-table-column-grip" draggable aria-hidden="true" title={'Geser '+column.label}
          onDragStart={e=>{dragged.current=column.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',column.id)}}
          onDragEnd={()=>{dragged.current=null;setDropColumn(undefined)}}><GripVertical size={15}/></span>{title}</div>:title}
        {columnLayout&&<span className="dashboard-column-resize" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={'Atur lebar '+label} aria-valuemin={columnLayout.minWidth(column.id)} aria-valuemax={columnLayout.maxWidth} aria-valuenow={columnLayout.width(column.id)} title={'Tarik untuk mengatur lebar '+label+'; klik dua kali untuk reset'}
          onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();resizing.current={id:column.id,x:event.clientX,width:columnLayout.width(column.id)};event.currentTarget.setPointerCapture(event.pointerId)}}
          onPointerMove={event=>{const drag=resizing.current;if(drag?.id===column.id)columnLayout.resize(drag.id,drag.width+event.clientX-drag.x)}}
          onPointerUp={()=>{resizing.current=null}} onPointerCancel={()=>{resizing.current=null}} onLostPointerCapture={()=>{resizing.current=null}}
          onClick={event=>event.stopPropagation()} onDoubleClick={event=>{event.stopPropagation();columnLayout.resetColumn(column.id)}}
          onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopPropagation();columnLayout.resize(column.id,columnLayout.width(column.id)+(event.key==='ArrowLeft'?-16:16))}else if(event.key==='Home'){event.preventDefault();columnLayout.resetColumn(column.id)}}}/>}
      </th>;
    })}</tr></thead>
    <tbody>{visibleRows.map((rowModel,index)=>{
      const row=rowModel.original;
      const expanded=renderExpandedRow?.(row);
      return <Fragment key={rowModel.id}>
        <tr onClick={!onRowClick&&onRow?e=>{if(!(e.target as HTMLElement).closest('button,a,input,select')) onRow(row)}:undefined}
          {...rowActivation(onRowClick?()=>onRowClick(row):undefined)} className={(onRowClick||onRow?'clickable ':'') +((from+index)%2===1?'data-row-even ':'')+(rowClass?.(row)??'')}>
          {rowModel.getVisibleCells().map(modelCell=>{const column=columnById.get(modelCell.column.id)!;const cell=column.render(row,from+index);return <td key={modelCell.id} data-column-id={columnLayout?column.id:undefined} data-align={columnLayout?.align(column.id)} data-label={displayLabel(column)} className={columnClass(column)}>{columnLayout?columnLayout.wrap(column.id,cell):cell}</td>})}
        </tr>
        {expanded&&<tr className="table-expanded-row"><td colSpan={visibleColumns.length}>{expanded}</td></tr>}
      </Fragment>;
    })}</tbody></table></div>
    {filteredRows.length===0 ? <Empty>{query.trim()?'Tidak ada data yang cocok.':empty || 'Tidak ada data yang cocok.'}</Empty> : paginate&&<div className="pagination"><span role={dashboardControls?'status':undefined}>Menampilkan {from+1}–{Math.min(from+size,filteredRows.length)} dari {filteredRows.length}</span><div><label>{dashboardControls?'Baris per halaman':'Baris'} <Select value={size} onChange={e=>setSize(+e.target.value)} aria-label="Baris per halaman">{[10,25,50,100].map(value=><option key={value}>{value}</option>)}</Select></label>{<>
      <button type="button" className="icon-button" disabled={activePage===1} onClick={()=>setPage(1)} aria-label="Halaman pertama"><ChevronFirst size={17}/></button>
      <button type="button" className="icon-button" disabled={activePage===1} onClick={()=>setPage(activePage-1)} aria-label="Halaman sebelumnya" title="Halaman sebelumnya"><ChevronLeft size={17}/></button>
      <TablePageNumber key={activePage+':'+pages} page={activePage} pages={pages} change={setPage}/>
      <button type="button" className="icon-button" disabled={activePage===pages} onClick={()=>setPage(activePage+1)} aria-label="Halaman berikutnya" title="Halaman berikutnya"><ChevronRight size={17}/></button>
      <button type="button" className="icon-button" disabled={activePage===pages} onClick={()=>setPage(pages)} aria-label="Halaman terakhir"><ChevronLast size={17}/></button>
    </>}</div></div>}
    {renderAfter?.(sorted)}
  </>;
}

export { FieldLabel } from './form-controls';
