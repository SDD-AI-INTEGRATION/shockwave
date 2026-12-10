import { MasterProjectSettings } from './master-project-settings';
import { CorporateTargetSettings } from './corporate-target-settings';
import { Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { masterKinds, masterNames, type MasterDirectory, type MasterEntry, type MasterKind } from '../../../packages/shared/master-data';
import { normalizedProjectName } from '../../../packages/shared/workspace-admin';
import { TabWorkspace } from './choice-bar';
import { NavIcon } from './nav-icon';
import { FormField, Select, TextInput } from './form-controls';
import { api, Button, ConfirmDialog, DataTable, Dialog, ErrorBox, PendingButton, Pill } from './ui';

const filters=[{id:'all',label:'Semua'},{id:'active',label:'Aktif'},{id:'inactive',label:'Nonaktif'}] as const;
type Status=(typeof filters)[number]['id'];
type MasterTab=MasterKind|'corporate-target'|'project';
const masterTabs:Array<{id:MasterTab;label:string}>=[...masterKinds.map(id=>({id,label:masterNames[id]})),{id:'project',label:'Master Project'},{id:'corporate-target',label:'Target korporat'}];

export function MasterUnitSelect({entries,current='',disabled}: {entries:MasterEntry[];current?:string;disabled?:boolean}){
  return <Select name="unitId" defaultValue={current} disabled={disabled}>
    <option value="">Belum ada unit</option>
    {entries.filter(row=>row.kind==='unit'&&(row.active||row.id===current)).map(row=>
      <option key={row.id} value={row.id}>{row.name}{row.active?'':' (Nonaktif)'}</option>)}
  </Select>;
}

type MasterSettingsProps={notify:(message:string)=>void;changed:()=>void};

export function MasterSettings({notify,changed}:MasterSettingsProps){
  const [directory,setDirectory]=useState<MasterDirectory>();
  const [kind,setKind]=useState<MasterTab>('pm');
  const [error,setError]=useState('');
  function load(){
    setError('');
    return api<MasterDirectory>('/workspace/master').then(setDirectory).catch(e=>setError(e.message));
  }
  useEffect(()=>{void load()},[]);
  return <TabWorkspace label="Jenis data master" tabs={masterTabs} value={kind} onChange={setKind} secondary>
    {kind==='project'?<MasterProjectSettings/>:kind==='corporate-target'?<CorporateTargetSettings notify={notify} canEdit={true}/>:!directory?<section className="panel padded">
      {error?<><ErrorBox message={error}/><Button type="button" className="button" onClick={()=>void load()}>Coba lagi</Button></>
        :<p className="muted" role="status">Memuat data master…</p>}
    </section>:<>
      {masterKinds.map(item=><div key={item} hidden={item!==kind}>
        <MasterList kind={item} directory={directory} onUpdate={setDirectory} notify={notify} changed={changed}/>
      </div>)}
      {kind==='unit'&&<UserUnitSettings directory={directory} reload={load} notify={notify}/>}
    </>}
  </TabWorkspace>;
}

function MasterList({kind,directory,onUpdate,notify,changed}:MasterSettingsProps&{
  kind:MasterKind;directory:MasterDirectory;onUpdate:(directory:MasterDirectory)=>void;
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
  const search=normalizedProjectName(query);
  const rows=directory.entries.filter(row=>row.kind===kind&&
    (filter==='all'||row.active===(filter==='active'))&&
    normalizedProjectName([row.name,row.code,row.shortName,unitName(row.unitId),
      directory.people.find(person=>person.id===row.userId)?.email].join(' ')).includes(search));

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
    <section className="panel workspace-master" aria-label={label}>
      <div className="table-heading spaced split">
        <h2>{label}</h2>
        <Button type="button" className="button primary" disabled={busy} onClick={()=>edit(null)}><Plus size={16}/> Tambah {label}</Button>
      </div>
      <div className="table-toolbar">
        <div className="search-box"><Search size={16} aria-hidden="true"/>
          <TextInput type="search" aria-label={'Cari '+label} placeholder={'Cari '+label} value={query} onChange={event=>setQuery(event.target.value)}/>
        </div>
        <Select aria-label="Filter status master" value={filter} onChange={event=>setFilter(event.target.value as Status)}>
          {filters.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </Select>
      </div>
      {error&&editing===undefined&&!confirmation&&<div className="padded"><ErrorBox message={error}/></div>}
      <DataTable rows={rows} rowKey={row=>row.id} searchKey={query+' '+filter} paginate={false}
        empty={search||filter!=='all'?'Tidak ada data yang cocok.':'Belum ada data '+label+'.'} columns={[
          {id:'name',label:'Nama',sort:row=>row.name,render:row=><><strong>{row.name}</strong>
            {row.userId&&<small className="block muted">{directory.people.find(person=>person.id===row.userId)?.email}</small>}</>},
          ...(isPerson?[{id:'unit',label:'Unit',render:(row:MasterEntry)=>unitName(directory.people.find(person=>person.id===row.userId)?.unitId??row.unitId)||'—'}]:
            [{id:'code',label:'Kode',render:(row:MasterEntry)=>row.code||'—'}]),
          ...(kind==='customer'?[{id:'shortName',label:'Nama singkat',render:(row:MasterEntry)=>row.shortName||'—'}]:[]),
          {id:'status',label:'Status',render:row=><Pill tone={row.active?'green':'neutral'}>{row.active?'Aktif':'Nonaktif'}</Pill>},
          {id:'action',label:'Tindakan',render:row=><div className="row-actions">
            <Button type="button" className="icon-button" aria-label={'Edit '+row.name} title="Edit" onClick={()=>edit(row)}><Pencil size={16}/></Button>
            <Button type="button" className="button compact" onClick={()=>{setError('');setConfirmation({row,remove:false})}}>{row.active?'Nonaktifkan':'Aktifkan'}</Button>
            <Button type="button" className="icon-button danger" disabled={busy} aria-label={'Hapus '+row.name} title={'Hapus '+label}
              onClick={()=>{setError('');setConfirmation({row,remove:true})}}><NavIcon name="trash"/></Button>
          </div>},
        ]}/>
    </section>
    {editing!==undefined&&<Dialog title={(editing?'Edit ':'Tambah ')+label} restoreFocus close={()=>{if(!busy)setEditing(undefined)}}>
      <form onSubmit={save}>
        <div className="dialog-content fields">
          {isPerson&&<FormField label="Akun pengguna"><Select value={userId} onChange={event=>setUserId(event.target.value)}>
            <option value="">Tanpa akun pengguna</option>
            {directory.people.map(row=><option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
          </Select></FormField>}
          <FormField label="Nama" required>
            {person?<TextInput value={person.name} readOnly/>:<TextInput name="name" defaultValue={editing?.name} maxLength={500} required/>}
          </FormField>
          {isPerson?<FormField label="Unit">{person?<TextInput value={unitName(person.unitId)||'Belum ada unit'} readOnly/>:
            <MasterUnitSelect entries={directory.entries} current={editing?.unitId}/>}</FormField>:
            <FormField label="Kode" required={!editing||Boolean(editing.code)}>
              <TextInput name="code" defaultValue={editing?.code} maxLength={40} required={!editing||Boolean(editing.code)}/>
            </FormField>}
          {kind==='customer'&&<FormField label="Nama singkat"><TextInput name="shortName" defaultValue={editing?.shortName} maxLength={100}/></FormField>}
          {error&&<ErrorBox message={error}/>}
        </div>
        <div className="dialog-actions"><PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan</PendingButton></div>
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

function UserUnitSettings({directory,reload,notify}:{directory:MasterDirectory;reload:()=>Promise<void>;notify:(message:string)=>void}){
  const [person,setPerson]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const selected=directory.people.find(row=>row.id===person);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!selected||busy)return;
    const unitId=String(new FormData(event.currentTarget).get('unitId')??'');
    setBusy(true);setError('');
    try{await api('/workspace/user-unit','PATCH',{userId:person,unitId});await reload();notify('Unit pengguna diperbarui.')}
    catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <section className="panel padded"><h2>Unit pengguna</h2><form onSubmit={save} className="fields">
    <FormField label="Pengguna"><Select value={person} onChange={e=>setPerson(e.target.value)} disabled={busy}><option value="">Pilih pengguna</option>{directory.people.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</Select></FormField>
    {selected&&<FormField label="Unit"><MasterUnitSelect key={selected.id+':'+selected.unitId} entries={directory.entries} current={selected.unitId} disabled={busy}/></FormField>}
    {error&&<ErrorBox message={error}/>}<PendingButton type="submit" className="button primary" disabled={!selected||busy} pending={busy?'Menyimpan…':undefined}>Simpan unit</PendingButton>
  </form></section>
}
