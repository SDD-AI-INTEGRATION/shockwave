import {Card as UiCard,CardContent as UiCardContent,CardHeader as UiCardHeader,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import { MasterProjectSettings } from './master-project-settings';
import { CorporateTargetSettings } from './corporate-target-settings';
import { Pencil, Plus, UserRoundCog, ToggleLeft, ToggleRight } from 'lucide-react';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { SearchableFilter } from './search-select';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { masterNames, type MasterDirectory, type MasterEntry, type MasterKind } from '../../../packages/shared/master-data';
import { TabWorkspace } from './choice-bar';
import { NavIcon } from './nav-icon';
import { FormField, Select, TextInput } from './form-controls';
import { api, Button, ConfirmDialog, DataTable, Dialog, ErrorBox, PendingButton, Pill, TableAction } from './ui';

const filters=[{id:'all',label:'Semua'},{id:'active',label:'Aktif'},{id:'inactive',label:'Nonaktif'}] as const;
type Status=(typeof filters)[number]['id'];
type MasterTab='customer'|'corporate-target'|'project'|'imports';

export function MasterUnitSelect({entries,current='',disabled}: {entries:MasterEntry[];current?:string;disabled?:boolean}){
  return <Select searchable searchLabel="Department" name="unitId" defaultValue={current} disabled={disabled}>
    <option value="">Belum ada Department</option>
    {entries.filter(row=>row.kind==='unit'&&(row.active||row.id===current)).map(row=>
      <option key={row.id} value={row.id}>{row.name}{row.active?'':' (Nonaktif)'}</option>)}
  </Select>;
}

type MasterSettingsProps={notify:(message:string)=>void;changed:()=>void};

export function MasterSettings({notify,changed,userId,canManageMaster,canManageSystemMaster,projectContent,showProjects,openProjects,closeProjects}:MasterSettingsProps&{
  userId:string;canManageMaster:boolean;canManageSystemMaster:boolean;projectContent?:ReactNode;showProjects:boolean;openProjects:()=>void;closeProjects:()=>void;
}){
  const tabs:Array<{id:MasterTab;label:string}>=[];
  if(canManageSystemMaster)tabs.push({id:'corporate-target',label:'Target Korporat'});
  if(canManageMaster)tabs.push({id:'customer',label:'Customer'});
  if(projectContent)tabs.push({id:'project',label:'Proyek'});
  if(canManageSystemMaster)tabs.push({id:'imports',label:'Riwayat Impor'});
  const [directory,setDirectory]=useState<MasterDirectory>();
  const [kind,setKind]=useState<MasterTab>('corporate-target');
  const [error,setError]=useState('');
  function load(){
    setError('');
    return api<MasterDirectory>('/workspace/master').then(setDirectory).catch(e=>setError(e.message));
  }
  useEffect(()=>{if(canManageMaster)void load()},[canManageMaster]);
  const current=showProjects||!canManageMaster?'project':tabs.some(tab=>tab.id===kind)?kind:'customer';
  return <TabWorkspace label="Jenis data master" tabs={tabs} value={current} onChange={next=>{
    if(next==='project')openProjects();else {setKind(next);if(showProjects)closeProjects()}
  }} secondary>
    {current==='project'?projectContent:current==='imports'?<MasterProjectSettings/>:current==='corporate-target'?<CorporateTargetSettings notify={notify} canEdit={true} userId={userId} onPublished={changed}/>:!directory?<UiCard layout="existing" className="panel padded">
      <UiCardContent layout="existing">{error?<><ErrorBox message={error}/><Button type="button" className="button" onClick={()=>void load()}>Coba lagi</Button></>
        :<p className="muted" role="status">Memuat data master…</p>}</UiCardContent>
    </UiCard>:<MasterList key={current} kind={current} directory={directory} onUpdate={setDirectory} notify={notify} changed={changed}/>}
  </TabWorkspace>;
}

export function MasterList({kind,directory,onUpdate,notify,changed,onOpenUnit,selectedUnitId,unitDetails}:MasterSettingsProps&{
  kind:MasterKind;directory:MasterDirectory;onUpdate:(directory:MasterDirectory)=>void;
  onOpenUnit?:(unit:MasterEntry)=>void;selectedUnitId?:string;unitDetails?:ReactNode;
}){
  const [filter,setFilter]=useState<Status>('all');
  const [query,setQuery]=useState('');
  const [editing,setEditing]=useState<MasterEntry|null>();
  const [userId,setUserId]=useState('');
  const [confirmation,setConfirmation]=useState<{row:MasterEntry;remove:boolean}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const working=useRef(false);

  const label=masterNames[kind];
  const isPerson=kind==='pm'||kind==='sales';
  const person=directory.people.find(row=>row.id===userId);
  const unitName=(id:string)=>directory.entries.find(row=>row.kind==='unit'&&row.id===id)?.name??'';
  const matchingStatus=directory.entries.filter(row=>row.kind===kind&&(filter==='all'||row.active===(filter==='active')));
  const rows=matchingStatus.filter(row=>matchesSettingsSearch(query,row.name,row.code,row.shortName,unitName(row.unitId),
    directory.people.find(person=>person.id===row.userId)?.email));

  function edit(row:MasterEntry|null){
    setError('');
    setUserId(row?.userId??'');
    setEditing(row);
  }
  async function update(method:'POST'|'PUT'|'PATCH'|'DELETE',body:unknown,message:string){
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    try{
      onUpdate(await api<MasterDirectory>('/workspace/master',method,body));
      setEditing(undefined);setConfirmation(undefined);changed();notify(message);
    }catch(e){setError((e as Error).message)}
    finally{working.current=false;setBusy(false)}
  }
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    void update(editing?'PUT':'POST',{
      kind,id:editing?.id,userId,name:String(fields.get('name')??''),code:String(fields.get('code')??''),
      shortName:String(fields.get('shortName')??''),unitId:String(fields.get('unitId')??''),
    },'Data '+label+' disimpan.');
  }

  return <>
    <UiCard layout="existing" className="panel workspace-master" aria-label={label}>
      <UiCardHeader as="div" layout="existing" className="table-heading spaced split">
        <h2>{label}</h2>
        <Button type="button" className="button primary" disabled={busy} onClick={()=>edit(null)}><Plus size={16}/> Tambah {label}</Button>
      </UiCardHeader>
      <UiCardContent layout="existing"><div className="standard-table-toolbar">
        <SettingsSearch label={'Cari '+label} placeholder={'Cari '+label} value={query} change={setQuery} count={rows.length} total={directory.entries.filter(row=>row.kind===kind).length}/>
        <div className="standard-table-filters"><SearchableFilter label="Filter status master" value={filter==='all'?'':filter} onChange={value=>setFilter((value||'all') as Status)} emptyLabel="Semua status" options={filters.filter(item=>item.id!=='all')}/></div>
      </div>
      {error&&editing===undefined&&!confirmation&&<div className="padded"><ErrorBox message={error}/></div>}
      <DataTable rows={rows} rowKey={row=>row.id} searchKey={query+' '+filter} tableClassName="master-data-table"
        onRowClick={onOpenUnit}
        rowClass={row=>row.id===selectedUnitId?'department-selected':''}
        renderExpandedRow={row=>row.id===selectedUnitId?unitDetails:null}
        empty={query.trim()||filter!=='all'?'Tidak ada data yang cocok.':'Belum ada data '+label+'.'} columns={[
          {id:'name',label:'Nama',sort:row=>row.name,render:row=><><strong>{row.name}</strong>
            {row.userId&&<small className="block muted">{directory.people.find(person=>person.id===row.userId)?.email}</small>}</>},
          ...(isPerson?[{id:'unit',label:'Unit',sort:(row:MasterEntry)=>unitName(directory.people.find(person=>person.id===row.userId)?.unitId??row.unitId),render:(row:MasterEntry)=>unitName(directory.people.find(person=>person.id===row.userId)?.unitId??row.unitId)||'—'}]:
            [{id:'code',label:'Kode',sort:(row:MasterEntry)=>row.code||'',render:(row:MasterEntry)=>row.code||'—'}]),
          ...(kind==='customer'?[{id:'shortName',label:'Nama singkat',sort:(row:MasterEntry)=>row.shortName||'',render:(row:MasterEntry)=>row.shortName||'—'}]:[]),
          {id:'status',label:'Status',className:'master-status-column',sort:row=>row.active?'Aktif':'Nonaktif',render:row=><Pill tone={row.active?'green':'neutral'}>{row.active?'Aktif':'Nonaktif'}</Pill>},
          {id:'action',label:'Tindakan',render:row=><div className="row-actions">
            {onOpenUnit&&<TableAction label="Role akses" tooltip={'Role akses '+row.name} aria-expanded={row.id===selectedUnitId} onClick={()=>onOpenUnit(row)}><UserRoundCog size={17} aria-hidden="true"/></TableAction>}
            <Button type="button" className="icon-button" aria-label={'Edit '+row.name} title="Edit" onClick={()=>edit(row)}><Pencil size={16}/></Button>
            <TableAction label={row.active?'Nonaktifkan':'Aktifkan'} tooltip={(row.active?'Nonaktifkan ':'Aktifkan ')+row.name} disabled={busy} onClick={()=>{setError('');setConfirmation({row,remove:false})}}>{row.active?<ToggleRight size={19} aria-hidden="true"/>:<ToggleLeft size={19} aria-hidden="true"/>}</TableAction>
            <Button type="button" className="icon-button danger" disabled={busy} aria-label={'Hapus '+row.name} title={'Hapus '+label}
              onClick={()=>{setError('');setConfirmation({row,remove:true})}}><NavIcon name="trash"/></Button>
          </div>},
        ]}/></UiCardContent>
    </UiCard>
    {editing!==undefined&&<Dialog title={(editing?'Edit ':'Tambah ')+label} restoreFocus close={()=>{if(!busy)setEditing(undefined)}}>
      <form onSubmit={save}>
        <UiDialogContent className="fields">
          {isPerson&&<FormField label="Akun pengguna"><Select searchable searchLabel="Akun pengguna" value={userId} onChange={event=>setUserId(event.target.value)}>
            <option value="">Tanpa akun pengguna</option>
            {directory.people.map(row=><option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
          </Select></FormField>}
          <FormField label="Nama" required>
            {person?<TextInput value={person.name} readOnly/>:<TextInput name="name" placeholder={kind==='unit'?'Contoh: Project Management Office':kind==='customer'?'Contoh: PT Contoh Teknologi':'Contoh: Nama lengkap'} defaultValue={editing?.name} maxLength={500} required/>}
          </FormField>
          {isPerson?<FormField label="Unit">{person?<TextInput value={unitName(person.unitId)||'Belum ada unit'} readOnly/>:
            <MasterUnitSelect entries={directory.entries} current={editing?.unitId}/>}</FormField>:
            <FormField label="Kode" required={!editing||Boolean(editing.code)}>
              <TextInput name="code" placeholder={kind==='unit'?'Contoh: PMO':kind==='customer'?'Contoh: CUST-001':'Contoh: KODE-001'} defaultValue={editing?.code} maxLength={40} required={!editing||Boolean(editing.code)}/>
            </FormField>}
          {kind==='customer'&&<FormField label="Nama singkat"><TextInput name="shortName" placeholder="Contoh: CT" defaultValue={editing?.shortName} maxLength={100}/></FormField>}
          {error&&<ErrorBox message={error}/>}
        </UiDialogContent>
        <UiDialogFooter className=""><PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan</PendingButton></UiDialogFooter>
      </form>
    </Dialog>}
    {confirmation&&<ConfirmDialog
      title={(confirmation.remove?'Hapus ':confirmation.row.active?'Nonaktifkan ':'Aktifkan ')+label} object={confirmation.row.name}
      consequence={confirmation.remove?'Data master akan dihapus permanen jika sudah tidak digunakan.':
        confirmation.row.active?'Data tetap tercatat pada pemakaian sebelumnya dan dikeluarkan dari pilihan baru.':'Data kembali tersedia untuk dipilih.'}
      confirmLabel={confirmation.remove?'Hapus '+label:confirmation.row.active?'Nonaktifkan':'Aktifkan'} deleteAction={confirmation.remove}
      error={error} pending={busy?(confirmation.remove?'Menghapus…':'Menyimpan…'):undefined}
      onCancel={()=>{if(!busy){setConfirmation(undefined);setError('')}}}
      onConfirm={()=>void update(confirmation.remove?'DELETE':'PATCH',
        {kind:confirmation.row.kind,id:confirmation.row.id,...(!confirmation.remove&&{active:!confirmation.row.active})},
        confirmation.remove?'Data '+label+' dihapus.':'Status '+label+' diperbarui.')}/>}
  </>;
}
