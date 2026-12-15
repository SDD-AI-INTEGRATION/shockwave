import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { MasterList } from './master-settings';
import { MasterUnitSelect } from './master-settings';
import type { MasterEntry } from '../../../packages/shared/master-data';
import { SessionDocumentLogo } from './document-branding';
import { NavIcon } from './nav-icon';
import { UserSelect } from './user-select';
import { SettingsSectionHeading } from './settings-section';
import { Checkbox, FormField, PasswordField, TextInput, Select } from './form-controls';
import { Building2, Pencil, Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { superAdminId, groupPermissions, workspaceMenus, workspaceRbacMenus, workspaceMenuActions, type WorkspaceAction, type WorkspacePermissions, type WorkspaceGroup, type WorkspaceRbacMenu, type WorkspacePerson } from '../../../packages/shared/workspace-admin';
import { api, Button, ConfirmDialog, FieldLabel, Dialog, Empty, ErrorBox, Pill } from './ui';

type Directory={groups:WorkspaceGroup[];people:WorkspacePerson[];units:MasterEntry[]};
const selfHosted=import.meta.env.MODE==='self-hosted';
const rbacMenus=selfHosted?workspaceRbacMenus:workspaceMenus;
const blankGroup={name:'',menus:[] as WorkspaceRbacMenu[],edit:false,approve:false,dataScope:'assigned' as 'assigned'|'department'|'all',permissions:{} as WorkspacePermissions};

export function DocumentSettings(){
  return <section className="panel padded settings-document">
    <SettingsSectionHeading topic="identity" description="Perubahan berlaku di semua menu dokumen selama sesi ini. Saat masuk kembali, logo SDD digunakan."/>
    <SessionDocumentLogo scope="global"/>
  </section>;
}

export function WorkspaceAccessSettings({notify,currentUserId,masterChanged}:{masterChanged:()=>void;currentUserId:string;notify:(message:string)=>void}){
  const [directory,setDirectory]=useState<Directory>();
  const [openUser,setOpenUser]=useState(false);
  const [unitOwner,setUnitOwner]=useState<WorkspacePerson>();
  const [activation,setActivation]=useState<WorkspacePerson>();
  const [editGroup,setEditGroup]=useState<WorkspaceGroup|null>();
  const [group,setGroup]=useState(blankGroup);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const working=useRef(false);
  const [assignment,setAssignment]=useState<{id:string;groupId:string}>();
  const [pending,setPending]=useState<{title:string;object:string;consequence:string;confirmLabel:string;deleteAction?:boolean;run:()=>Promise<void>}>();
  const userField=useId();
  const target=directory?.people.find(person=>person.id===assignment?.id);
  const groups=directory?.groups??[];

  async function refresh(){const result=await api<Directory>('/workspace');setDirectory({...result,units:result.units??[]})}
  useEffect(()=>{refresh().catch(e=>setError(e.message))},[]);
  async function run(action:()=>Promise<void>){
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    try{await action()}
    catch(e){setError((e as Error).message)}
    finally{working.current=false;setBusy(false)}
  }
  function startGroup(value:WorkspaceGroup|null){
    setError('');setEditGroup(value);setGroup(value?{name:value.name,menus:value.menus,edit:value.edit,approve:value.approve??false,dataScope:value.dataScope??'assigned',permissions:groupPermissions(value)}:blankGroup);
  }
  function saveGroup(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setError('');
    const menus=rbacMenus.map(([id])=>id).filter(id=>group.permissions[id]?.includes('read'));
    const permissions=Object.fromEntries(menus.map(id=>[id,group.permissions[id]]));
    const edit=menus.some(id=>permissions[id]?.some(action=>action!=='read'));
    setPending({
      title:editGroup?'Ubah hak akses grup':'Buat grup',
      object:group.name.trim(),confirmLabel:editGroup?'Simpan hak akses':'Buat grup',
      consequence:editGroup?'Hak akses baru akan berlaku untuk seluruh anggota grup ini.':'Grup baru akan tersedia saat mengatur akses pengguna.',
      run:async()=>{
        await api('/workspace/groups'+(editGroup?'/'+editGroup.id:''),editGroup?'PUT':'POST',{name:group.name,menus,edit,permissions,...(selfHosted?{approve:edit&&group.approve,dataScope:group.dataScope}:{})});
        setPending(undefined);setEditGroup(undefined);notify('Hak akses grup disimpan.');await refresh();
      },
    });
  }
  function addUser(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    const joined=groups.find(item=>item.id===fields.groupId);
    if(!joined){setError('Pilih grup yang tersedia.');return}
    setError('');
    setPending({
      title:'Buat akun pengguna',object:String(fields.name).trim(),confirmLabel:'Buat akun',
      consequence:joined.id===superAdminId?'Akun akan mendapat akses penuh, termasuk administrasi dan finalisasi dokumen.':'Pengguna dapat masuk dengan hak akses grup '+joined.name+'.',
      run:async()=>{await api('/workspace/users','POST',fields);setPending(undefined);setOpenUser(false);notify('Pengguna ditambahkan.');await refresh()},
    });
  }
  function changeGroup(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=Object.fromEntries(new FormData(event.currentTarget));
    const person=directory?.people.find(item=>item.id===data.userId&&item.id===assignment?.id);
    const group=groups.find(item=>item.id===data.groupId);
    if(!person||person.pendingActivation||person.id===currentUserId||!group||person.groupId===group.id)return;
    setError('');
    setPending({
      title:'Ubah grup pengguna',object:person.name,confirmLabel:'Pindahkan pengguna',
      consequence:group.id===superAdminId?'Akun akan mendapat akses penuh, termasuk administrasi dan finalisasi dokumen.':'Hak akses pengguna akan mengikuti grup '+group.name+'.',
      run:async()=>{
        await api('/workspace/users/'+encodeURIComponent(person.id),'PATCH',{groupId:group.id});
        setPending(undefined);setAssignment(undefined);notify('Grup pengguna diperbarui.');await refresh();
      },
    });
  }
  function confirmDelete(kind:'groups'|'users',item:WorkspaceGroup|WorkspacePerson){
    const isGroup=kind==='groups';
    const label=isGroup?'grup':'pengguna';
    setError('');
    setPending({
      title:'Hapus '+label,object:item.name,confirmLabel:'Hapus '+label,deleteAction:true,
      consequence:isGroup?'Grup akan dihapus permanen. Pindahkan anggota ke grup lain terlebih dahulu.':
        'Akun akan dinonaktifkan dan sesi masuknya dicabut. Relasi proyek dan dokumen tetap tersimpan.',
      run:async()=>{
        await api('/workspace/'+kind+'/'+encodeURIComponent(item.id),'DELETE');
        setPending(undefined);
        notify(isGroup?'Grup dihapus.':'Pengguna dihapus.');
        await refresh();
      },
    });
  }
  function saveUnit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!unitOwner)return;
    const unitId=String(new FormData(event.currentTarget).get('unitId')??'');
    void run(async()=>{
      await api('/workspace/user-unit','PATCH',{userId:unitOwner.id,unitId});
      setUnitOwner(undefined);notify('Department pengguna diperbarui.');masterChanged();await refresh();
    });
  }
  function activate(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!activation)return;
    const password=String(new FormData(event.currentTarget).get('password')??'');
    const account=activation;
    setError('');
    setPending({
      title:'Aktifkan akun',object:account.email,confirmLabel:'Aktifkan akun',
      consequence:account.groupId===superAdminId?'Akun ini akan dapat masuk dengan akses Super Admin.':'Akun ini akan dapat masuk dengan izin dari grup yang tercantum.',
      run:async()=>{
        await api('/workspace/users/'+encodeURIComponent(account.id)+'/activate','POST',{password});
        setPending(undefined);setActivation(undefined);notify('Akun aktif.');await refresh();
      },
    });
  }
  const [userQuery,setUserQuery]=useState('');
  const [groupQuery,setGroupQuery]=useState('');
  const people=(directory?.people??[]).filter(person=>matchesSettingsSearch(userQuery,person.name,person.email,
    groups.find(group=>group.id===person.groupId)?.name,directory?.units.find(unit=>unit.id===person.unitId)?.name));
  const matchedGroups=groups.filter(group=>matchesSettingsSearch(groupQuery,group.name,...rbacMenus
    .filter(([id])=>group.menus.includes(id)).map(([,label])=>label)));
  const allMenus=rbacMenus.every(([id])=>group.permissions[id]?.includes('read'));
  return <div className="settings-sections settings-admin">
    {error&&!openUser&&!activation&&!unitOwner&&!assignment&&editGroup===undefined&&<ErrorBox message={error}/>}
    {directory&&<MasterList kind="unit" directory={{entries:directory.units,people:directory.people.map(person=>({...person,unitId:person.unitId??''}))}}
      onUpdate={master=>setDirectory(current=>current&&{...current,units:master.entries.filter(entry=>entry.kind==='unit')})}
      notify={notify} changed={masterChanged}/>}
    <section className="panel padded">
      <div className="split settings-admin-heading"><SettingsSectionHeading topic="groups" description="Kelola akses menu dan izin setiap grup."/><Button className="button primary" disabled={busy||!directory} onClick={()=>startGroup(null)}><Plus size={15}/> Tambah grup</Button></div>
      {!directory?<Empty>{error?'Grup gagal dimuat.':'Memuat grup…'}</Empty>:<div className="workspace-groups">
        <SettingsSearch label="Cari grup" placeholder="Cari nama grup atau menu…" value={groupQuery} change={setGroupQuery} count={matchedGroups.length} total={groups.length}/>
        {!matchedGroups.length&&<Empty>Tidak ada grup yang cocok.</Empty>}
        {matchedGroups.map(item=><div className="history-row" key={item.id}>
          <div className="workspace-group-info"><strong>{item.name}</strong>
            <span>{item.id===superAdminId?'Akses penuh · Administrasi dan finalisasi':item.menus.length?'Izin diatur per menu':'Tanpa akses menu'}</span>
            <small className="muted">{item.menus.map(id=>rbacMenus.find(([key])=>key===id)?.[1]).join(' · ')}</small>
          </div>
          {!item.builtin&&<div className="row-actions">
            <Button className="button compact" disabled={busy} onClick={()=>startGroup(item)}><ShieldCheck size={15}/> Atur hak akses</Button>
            <Button type="button" className="icon-button danger" disabled={busy} aria-label={'Hapus grup '+item.name}
              title="Hapus grup" onClick={()=>confirmDelete('groups',item)}><NavIcon name="trash"/></Button>
          </div>}
        </div>)}
      </div>}
    </section>
    <section className="panel padded">
      <div className="split settings-admin-heading"><SettingsSectionHeading topic="users" description="Lihat akun dan grup pengguna di workspace."/><Button type="button" className="button primary" disabled={busy||!directory} onClick={()=>{
        setError('');setOpenUser(true);
      }}><UserPlus size={15}/> Tambah pengguna</Button></div>
      {!directory&&!error&&<p className="muted" role="status">Memuat daftar pengguna dan grup…</p>}
      {!directory&&error&&<Button type="button" className="button" onClick={()=>{setError('');refresh().catch(error=>setError(error.message))}}>Coba lagi</Button>}
      {directory&&<SettingsSearch label="Cari pengguna" placeholder="Cari nama, email, grup, atau Department…" value={userQuery} change={setUserQuery} count={people.length} total={directory.people.length}/>}
      {directory&&!people.length&&<Empty>Tidak ada pengguna yang cocok.</Empty>}
      <div className="table-scroll"><table className="data-table workspace-users" role="table">
        <thead role="rowgroup"><tr role="row">
          {['Nama dan email','Grup','Department','Status','Tindakan'].map(label=><th key={label} role="columnheader" scope="col">{label}</th>)}
        </tr></thead>
        <tbody role="rowgroup">{people.map(person=><tr key={person.id} role="row">
          <td role="cell"><strong>{person.name}</strong><small className="block muted">{person.email}</small></td>
          <td role="cell"><span className="workspace-user-label" aria-hidden="true">Grup</span>
            <Pill>{directory?.groups.find(item=>item.id===person.groupId)?.name??'Tidak diketahui'}</Pill>
          </td>
          <td role="cell"><span className="workspace-user-label" aria-hidden="true">Unit</span>
            {directory?.units.find(unit=>unit.id===person.unitId)?.name??'—'}
          </td>
          <td role="cell"><span className="workspace-user-label" aria-hidden="true">Status</span>
            <Pill tone={person.pendingActivation?'amber':'green'}>{person.pendingActivation?'Belum aktif':'Aktif'}</Pill>
          </td>
          <td role="cell"><div className="row-actions">
            {person.pendingActivation&&<Button type="button" className="button compact" disabled={busy}
              onClick={()=>{setError('');setActivation(person)}}>Aktifkan akun</Button>}
            {!person.builtin&&!person.pendingActivation&&person.id!==currentUserId&&groups.length>0&&<Button type="button" className="icon-button"
              disabled={busy} aria-label={'Ubah grup '+person.name} title="Ubah grup" onClick={()=>{setError('');setAssignment({id:person.id,groupId:person.groupId})}}>
              <Pencil size={16}/>
            </Button>}
            {!person.pendingActivation&&<Button type="button" className="icon-button" disabled={busy}
              aria-label={'Ubah Department '+person.name} title="Ubah Department" onClick={()=>{setError('');setUnitOwner(person)}}><Building2 size={16}/></Button>}
            {!person.builtin&&!person.pendingActivation&&person.id!==currentUserId&&<Button type="button" className="icon-button danger"
              disabled={busy} aria-label={'Hapus pengguna '+person.name} title="Hapus pengguna" onClick={()=>confirmDelete('users',person)}><NavIcon name="trash"/></Button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>
    </section>
    {assignment&&directory&&<Dialog title="Ubah grup pengguna" restoreFocus close={()=>{if(!busy)setAssignment(undefined)}}>
      <form onSubmit={changeGroup}>
        <div className="dialog-content fields">
          <div className="field"><label htmlFor={userField}><FieldLabel label="Pengguna" required/></label>
            <UserSelect id={userField} name="userId" label="Pengguna" people={directory.people.filter(person=>!person.builtin&&!person.pendingActivation&&person.id!==currentUserId)}
              groups={directory.groups} value={assignment.id} required disabled={busy}
              onValue={id=>{const person=directory.people.find(item=>item.id===id);if(person)setAssignment({id,groupId:person.groupId})}}/>
          </div>
          <FormField label="Grup" required><Select name="groupId" required value={assignment.groupId}
            onChange={event=>setAssignment({...assignment,groupId:event.target.value})}>
            {!groups.some(item=>item.id===assignment.groupId)&&<option disabled value={assignment.groupId}>{directory.groups.find(item=>item.id===assignment.groupId)?.name??'Grup saat ini'}</option>}
            {groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></FormField>
          {error&&!pending&&<ErrorBox message={error}/>}
        </div>
        <div className="dialog-actions"><Button type="submit" className="button primary" disabled={!target||target.groupId===assignment.groupId||busy}>Simpan grup</Button></div>
      </form>
    </Dialog>}
    {unitOwner&&directory&&<Dialog title="Ubah Department pengguna" restoreFocus close={()=>{if(!busy)setUnitOwner(undefined)}}>
      <form onSubmit={saveUnit}>
        <div className="dialog-content fields">
          <p><strong>{unitOwner.name}</strong></p>
          <FormField label="Department"><MasterUnitSelect entries={directory.units} current={unitOwner.unitId}/></FormField>
          {error&&<ErrorBox message={error}/>}
        </div>
        <div className="dialog-actions"><Button type="submit" className="button primary" disabled={busy}>Simpan Department</Button></div>
      </form>
    </Dialog>}
    {activation&&<Dialog title="Aktifkan akun" restoreFocus close={()=>{if(!busy)setActivation(undefined)}}><form onSubmit={activate}>
      <div className="dialog-content fields">
        <p><strong>{activation.name}</strong><br/>{activation.email}</p>
        <p className="muted">Akun Preview tersedia di profil browser ini.</p>
        <PasswordField label="Kata sandi awal" required minLength={12} maxLength={128} name="password" autoComplete="new-password"/>
        {error&&!pending&&<ErrorBox message={error}/>}
      </div>
      <div className="dialog-actions"><Button type="submit" className="button primary" disabled={busy}>Lanjutkan</Button></div>
    </form></Dialog>}
    {openUser&&<Dialog title="Tambah pengguna" restoreFocus close={()=>{if(!busy)setOpenUser(false)}}><form onSubmit={addUser}>
      <div className="dialog-content fields"><label><FieldLabel label="Nama" required/><TextInput required name="name" placeholder="Rani Pratama" maxLength={100}/></label><label><FieldLabel label="Email" required/><TextInput required name="email" type="email" placeholder="rani@example.com"/></label>
        <label><FieldLabel label="Grup" required/><Select name="groupId" required placeholder="Pilih grup">{groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
        <FormField label="Department"><MasterUnitSelect entries={directory?.units??[]}/></FormField>
        <PasswordField label="Kata sandi awal" required minLength={12} maxLength={128} name="password" placeholder="Minimal 12 karakter" autoComplete="new-password"/>
        {error&&<ErrorBox message={error}/>}</div>
      <div className="dialog-actions"><Button type="submit" className="button primary" disabled={busy}>Simpan pengguna</Button></div>
    </form></Dialog>}
    {editGroup!==undefined&&<Dialog title={editGroup?'Atur hak akses grup':'Tambah grup'} className="workspace-group-dialog" restoreFocus close={()=>{if(!busy)setEditGroup(undefined)}}><form onSubmit={saveGroup}>
      <div className="dialog-content fields"><label><FieldLabel label="Nama grup" required/><TextInput required maxLength={80} placeholder="Tim Infrastruktur" value={group.name} onChange={e=>setGroup({...group,name:e.target.value})}/></label>
        <fieldset><legend>Izin per menu</legend>
          <p className="muted">Persetujuan dan tindakan khusus administrator tetap mengikuti aturan modul.</p>
          {selfHosted&&<><FormField label="Cakupan proyek"><Select disabled={editGroup?.pmoAuthority==='staff'} value={group.dataScope} onChange={e=>{const value=e.target.value;if(value==='assigned'||value==='department'||value==='all')setGroup(current=>({...current,dataScope:value}))}}><option value="assigned">Proyek yang ditugaskan</option><option value="department">Department sendiri</option><option value="all">Seluruh proyek</option></Select></FormField><Checkbox checked={group.approve} onChange={e=>setGroup(current=>({...current,approve:e.target.checked}))}>Izin persetujuan dan finalisasi sesuai menu</Checkbox></>}
          <Checkbox checked={allMenus} onChange={event=>setGroup(current=>({...current,permissions:event.target.checked
            ?Object.fromEntries(rbacMenus.map(([id])=>[id,[...new Set<WorkspaceAction>(['read',...(current.permissions[id]??[])])]]))
            :{}}))}>Pilih semua menu</Checkbox>
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th scope="col">Menu</th>{['Lihat','Tambah','Ubah','Hapus'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{rbacMenus.map(([id,label])=>{
              const actions=group.permissions[id]??[];
              const supported=workspaceMenuActions(id).map(([action])=>action);
              return <tr key={id}><th scope="row">{label}</th>{(['read','create','update','delete'] as WorkspaceAction[]).map(action=><td key={action}>
                {supported.includes(action)?<Checkbox checked={actions.includes(action)} disabled={action!=='read'&&!actions.includes('read')} onChange={event=>{
                  const next=event.target.checked?[...actions,action]:action==='read'?[]:actions.filter(key=>key!==action);
                  setGroup({...group,permissions:{...group.permissions,[id]:next}});
                }}><span className="visually-hidden">{label} · {action}</span></Checkbox>:'—'}
              </td>)}</tr>;
            })}</tbody>
          </table></div>
        </fieldset>
        {error&&<ErrorBox message={error}/>}</div>
      <div className="dialog-actions"><Button type="submit" className="button primary" disabled={busy}>Simpan grup</Button></div>
    </form></Dialog>}
    {pending&&<ConfirmDialog title={pending.title} object={pending.object} consequence={pending.consequence}
      confirmLabel={pending.confirmLabel} deleteAction={pending.deleteAction} pending={busy?(pending.deleteAction?'Menghapus…':'Menyimpan…'):undefined} error={error}
      onCancel={()=>{if(!busy){setPending(undefined);setError('')}}} onConfirm={()=>void run(pending.run)}/>}
  </div>;
}
