import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { SearchableFilter } from './search-select';
import { MasterList } from './master-settings';
import { MasterUnitSelect } from './master-settings';
import type { MasterEntry } from '../../../packages/shared/master-data';
export { DocumentSettings } from './document-identity-settings';
import { NavIcon } from './nav-icon';
import { UserSelect } from './user-select';
import { SettingsSectionHeading } from './settings-section';
import { Checkbox, FormField, PasswordField, TextInput, Select } from './form-controls';
import { Building2, KeyRound, Pencil, Plus, UserPlus, UserCheck } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { administratorId, superAdminId, groupPermissions, workspaceGroupWritePayload, hostedWorkspaceGroupWritePayload, workspaceMenus, workspaceMenuActions, type WorkspaceAction, type WorkspaceDataScope, type WorkspacePmoAuthority, type WorkspacePermissions, type WorkspaceGroup, type WorkspacePerson } from '../../../packages/shared/workspace-admin';
import { api, Button, ConfirmDialog, DataTable, FieldLabel, Dialog, Empty, ErrorBox, Pill, TableAction } from './ui';

type DirectoryGroup=WorkspaceGroup&{approve?:boolean;dataScope?:WorkspaceDataScope;pmoAuthority?:WorkspacePmoAuthority};
type Directory={groups:DirectoryGroup[];people:WorkspacePerson[];units:MasterEntry[]};
const blankGroup={name:'',unitId:'',permissions:{} as WorkspacePermissions,approve:false,dataScope:'pm_sales' as WorkspaceDataScope,pmoAuthority:'none' as WorkspacePmoAuthority};
const selfHosted=import.meta.env.MODE==='self-hosted';
const editValues=(person:WorkspacePerson)=>({
  id:person.id,name:person.name,email:person.email,groupId:person.groupId,unitId:person.unitId??'',
});
const rolesForUnit=(groups:WorkspaceGroup[],unitId:string)=>groups.filter(group=>group.id===superAdminId||group.unitId===unitId);

export function WorkspaceAccessSettings({notify,currentUserId,masterChanged}:{masterChanged:()=>void;currentUserId:string;notify:(message:string)=>void}){
  const [directory,setDirectory]=useState<Directory>();
  const [openUser,setOpenUser]=useState(false);
  const [selectedUnitId,setSelectedUnitId]=useState('');
  const [newUserUnit,setNewUserUnit]=useState('');
  const [unitOwner,setUnitOwner]=useState<WorkspacePerson>();
  const [activation,setActivation]=useState<WorkspacePerson>();
  const [editGroup,setEditGroup]=useState<DirectoryGroup|null>();
  const [group,setGroup]=useState(blankGroup);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const working=useRef(false);
  const [resetUser,setResetUser]=useState<WorkspacePerson>();
  const [assignment,setAssignment]=useState<ReturnType<typeof editValues>>();
  const [pending,setPending]=useState<{title:string;object:string;consequence:string;confirmLabel:string;deleteAction?:boolean;run:()=>Promise<void>}>();
  const userField=useId();
  const target=directory?.people.find(person=>person.id===assignment?.id);
  const name=assignment?.name.trim()??'';
  const email=assignment?.email.trim().toLowerCase()??'';
  const nameChanged=selfHosted&&target&&name!==target.name;
  const emailChanged=selfHosted&&target&&email!==target.email.toLowerCase();
  const accessChanged=target&&assignment&&(target.groupId!==assignment.groupId||(selfHosted&&(target.unitId??'')!==assignment.unitId));
  const canSave=!!target&&(!selfHosted||(!!name&&!!email))&&(nameChanged||emailChanged||accessChanged);
  const groups=directory?.groups??[];
  const selectedUnit=directory?.units.find(unit=>unit.id===selectedUnitId);

  async function refresh(){const result=await api<Directory>('/workspace');setDirectory({...result,units:result.units??[]})}
  useEffect(()=>{refresh().catch(e=>setError(e.message))},[]);
  async function run(action:()=>Promise<void>){
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    try{await action()}
    catch(e){setError((e as Error).message)}
    finally{working.current=false;setBusy(false)}
  }
  function startGroup(value:DirectoryGroup|null){
    setError('');
    setEditGroup(value);
    setGroup(value?{
      name:value.name,unitId:value.unitId??'',permissions:groupPermissions(value),
      approve:value.approve??false,dataScope:value.dataScope??'assigned',pmoAuthority:value.pmoAuthority??'none',
    }:{...blankGroup,unitId:selfHosted?selectedUnitId:''});
  }
  function saveGroup(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setError('');
    let payload:ReturnType<typeof workspaceGroupWritePayload>;
    try{payload=workspaceGroupWritePayload(group)}
    catch(e){setError((e as Error).message);return}
    // New groups can only be created in an active Department. For existing
    // groups, keep the original mapping even if the unit was later disabled.
    if(!directory?.units.some(unit=>unit.id===payload.unitId&&(editGroup||unit.active))){
      setError('Department grup tidak tersedia. Periksa pemetaan Department.');return;
    }
    setPending({
      title:editGroup?'Ubah hak akses grup':'Buat grup',
      object:group.name.trim(),confirmLabel:editGroup?'Simpan hak akses':'Buat grup',
      consequence:editGroup?'Hak akses baru akan berlaku untuk seluruh anggota grup ini.':'Grup baru akan tersedia saat mengatur akses pengguna.',
      run:async()=>{
        const savedBody=selfHosted?hostedWorkspaceGroupWritePayload(payload,editGroup,{
          approve:group.approve,dataScope:group.dataScope,pmoAuthority:group.pmoAuthority,
        }):payload;
        await api('/workspace/groups'+(editGroup?'/'+editGroup.id:''),editGroup?'PUT':'POST',savedBody);
        setPending(undefined);setEditGroup(undefined);notify('Hak akses grup disimpan.');await refresh();
      },
    });
  }
  function addUser(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    const joined=groups.find(item=>item.id===fields.groupId);
    if(!joined||selfHosted&&(!fields.unitId||!rolesForUnit(groups,String(fields.unitId)).includes(joined))){
      setError(selfHosted?'Pilih Department dan role yang sesuai.':'Pilih grup yang tersedia.');return;
    }
    setError('');
    setPending({
      title:'Buat akun pengguna',object:String(fields.name).trim(),confirmLabel:'Buat akun',
      consequence:joined.id===superAdminId?'Akun akan mendapat akses penuh, termasuk administrasi dan finalisasi dokumen.':'Pengguna dapat masuk dengan hak akses grup '+joined.name+'.',
      run:async()=>{await api('/workspace/users','POST',fields);setPending(undefined);setOpenUser(false);notify('Pengguna ditambahkan.');await refresh()},
    });
  }
  function resetPassword(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!resetUser||busy)return;
    const fields=new FormData(event.currentTarget);
    const password=fields.get('password');
    if(password!==fields.get('confirm')){setError('Kedua kata sandi harus sama.');return}
    void run(async()=>{
      await api('/admin/users/'+encodeURIComponent(resetUser.id)+'/password','POST',{password});
      setResetUser(undefined);
      notify('Kata sandi sementara disimpan. Pengguna wajib menggantinya saat masuk.');
    });
  }
  function changeGroup(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=Object.fromEntries(new FormData(event.currentTarget));
    const person=directory?.people.find(item=>item.id===data.userId&&item.id===assignment?.id);
    if(!canSave||!person||person.pendingActivation||person.id===currentUserId||!assignment)return;
    const group=groups.find(item=>item.id===assignment.groupId);
    const {unitId,groupId}=assignment;
    if(accessChanged&&(!group||(selfHosted&&(!unitId||!rolesForUnit(groups,unitId).includes(group)))))return;
    const payload={
      ...(nameChanged?{name}:{}),...(emailChanged?{email}:{}),
      ...(accessChanged?selfHosted?{groupId,unitId}:{groupId}:{}),
    };
    const changes=[];
    if(nameChanged)changes.push('Nama akan diubah menjadi '+name+'.');
    if(emailChanged)changes.push('Email login akan diubah menjadi '+email+'. Sesi aktif dan tautan akun Google akan dihapus.');
    if(accessChanged&&group)changes.push(group.id===superAdminId?'Akun akan mendapat akses penuh, termasuk administrasi dan finalisasi dokumen.':'Hak akses pengguna akan mengikuti grup '+group.name+'.');
    setError('');
    setPending({
      title:selfHosted?'Ubah data pengguna':'Ubah grup pengguna',object:person.name,confirmLabel:selfHosted?'Simpan perubahan':'Pindahkan pengguna',
      consequence:changes.join(' '),
      run:async()=>{
        await api('/workspace/users/'+encodeURIComponent(person.id),'PATCH',payload);
        if(selfHosted)masterChanged();
        setPending(undefined);setAssignment(undefined);notify(selfHosted?'Data pengguna diperbarui.':'Grup pengguna diperbarui.');await refresh();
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
  const [statusFilter,setStatusFilter]=useState('');
  const [groupFilter,setGroupFilter]=useState('');
  const [departmentFilter,setDepartmentFilter]=useState('');
  const personGroup=(person:WorkspacePerson)=>groups.find(group=>group.id===person.groupId)?.name??'Tidak diketahui';
  const personDepartment=(person:WorkspacePerson)=>directory?.units.find(unit=>unit.id===person.unitId)?.name??'-';
  const personStatus=(person:WorkspacePerson)=>person.pendingActivation?'Belum aktif':'Aktif';
  const people=(directory?.people??[]).filter(person=>
    (!statusFilter||personStatus(person)===statusFilter)&&(!groupFilter||person.groupId===groupFilter)&&(!departmentFilter||person.unitId===departmentFilter)&&
    matchesSettingsSearch(userQuery,person.name,person.email,personGroup(person),personDepartment(person),personStatus(person)));
  const displayedGroups=selfHosted?groups.filter(group=>group.unitId===selectedUnitId):groups;
  const matchedGroups=displayedGroups.filter(group=>matchesSettingsSearch(groupQuery,group.name,...workspaceMenus
    .filter(([id])=>group.menus.includes(id)).map(([,label])=>label)));
  const permissionColumns=[['read','Lihat'],['create','Tambah'],['update','Ubah'],['delete','Hapus']] as const;
  const eligibleMenus=(permissions:WorkspacePermissions,action:WorkspaceAction)=>workspaceMenus.map(([id])=>id).filter(id=>workspaceMenuActions(id).some(([supported])=>supported===action)&&(action==='read'||permissions[id]?.includes('read')));
  function setPermissionColumn(action:WorkspaceAction,checked:boolean){
    setGroup(current=>{
      const permissions={...current.permissions};
      for(const id of eligibleMenus(current.permissions,action)){
        const actions=permissions[id]??[];
        permissions[id]=checked?[...new Set([...actions,action])]:action==='read'?[]:actions.filter(value=>value!==action);
      }
      return {...current,permissions};
    });
  }
  const groupAccessLabel=(item:DirectoryGroup)=>item.id===superAdminId?'Akses penuh • Administrasi dan finalisasi':item.menus.length?'Izin diatur per menu':'Tanpa akses menu';
  const groupMenuLabel=(item:DirectoryGroup)=>item.menus.map(id=>workspaceMenus.find(([key])=>key===id)?.[1]).join(' • ');
  const groupActions=(item:DirectoryGroup)=><div className="row-actions">
    {(!item.builtin||(selfHosted&&item.id===administratorId))&&<TableAction label={'Ubah role akses '+item.name} tooltip={'Ubah role akses '+item.name} disabled={busy} onClick={()=>startGroup(item)}><Pencil size={16} aria-hidden="true"/></TableAction>}
    {!item.builtin&&<TableAction label={'Hapus role akses '+item.name} tooltip={'Hapus role akses '+item.name} danger disabled={busy} onClick={()=>confirmDelete('groups',item)}><NavIcon name="trash"/></TableAction>}
  </div>;
  const groupList=<div className="workspace-groups">
    <SettingsSearch label={selfHosted?'Cari role akses':'Cari grup'} placeholder={selfHosted?'Cari role atau menu.':'Cari nama grup atau menu.'} value={groupQuery} change={setGroupQuery} count={matchedGroups.length} total={displayedGroups.length}/>
    <DataTable rows={matchedGroups} rowKey={item=>item.id} searchKey={groupQuery+'|'+selectedUnitId} tableClassName="workspace-role-table"
      empty={selfHosted?'Tidak ada role yang cocok.':'Tidak ada grup yang cocok.'} columns={[
        {id:'name',label:selfHosted?'Role akses':'Grup',sort:item=>item.name,render:item=><strong>{item.name}</strong>},
        {id:'access',label:'Hak akses',sort:groupAccessLabel,render:groupAccessLabel},
        {id:'menus',label:'Menu',sort:groupMenuLabel,render:item=><small className="muted">{groupMenuLabel(item)||'–'}</small>},
        {id:'action',label:'Tindakan',render:groupActions},
      ]}/>
  </div>;
  const unitDetails=selectedUnit&&<div className="department-role-details" aria-label={'Role akses Department '+selectedUnit.name}>
    <div className="split settings-admin-heading">
      <div><h3>Role akses {selectedUnit.name}</h3><p className="muted">{displayedGroups.length} role akses</p></div>
      <Button className="button primary" disabled={busy||!selectedUnit.active} onClick={()=>startGroup(null)}><Plus size={15}/> Tambah Role Akses</Button>
    </div>
    {groupList}
  </div>;
  return <div className="settings-sections settings-admin">
    {error&&!resetUser&&!openUser&&!activation&&!unitOwner&&!assignment&&editGroup===undefined&&<ErrorBox message={error}/>}
    {directory&&<MasterList kind="unit" directory={{entries:directory.units,people:directory.people.map(person=>({...person,unitId:person.unitId??''}))}}
      onUpdate={master=>setDirectory(current=>current&&{...current,units:master.entries.filter(entry=>entry.kind==='unit')})}
      onOpenUnit={selfHosted?unit=>{setSelectedUnitId(current=>current===unit.id?'':unit.id);setGroupQuery('');setError('')}:undefined}
      selectedUnitId={selectedUnitId} unitDetails={unitDetails} notify={notify} changed={masterChanged}/>}
    {!selfHosted&&<UiCard layout="existing" className="panel padded">
      <UiCardHeader as="div" layout="existing" className="split settings-admin-heading"><SettingsSectionHeading topic="groups" description="Kelola akses menu dan izin setiap grup."/><Button className="button primary" disabled={busy||!directory} onClick={()=>startGroup(null)}><Plus size={15}/> Tambah Grup</Button></UiCardHeader>
      <UiCardContent layout="existing">{directory?groupList:<Empty>{error?'Grup gagal dimuat.':'Memuat grup…'}</Empty>}</UiCardContent>
    </UiCard>}
    <UiCard layout="existing" className="panel padded">
      <UiCardHeader as="div" layout="existing" className="split settings-admin-heading"><SettingsSectionHeading topic="users" description="Lihat akun dan grup pengguna di workspace."/><Button type="button" className="button primary" disabled={busy||!directory} onClick={()=>{
        setError('');setNewUserUnit('');setOpenUser(true);
      }}><UserPlus size={15}/> Tambah Pengguna</Button></UiCardHeader>
      <UiCardContent layout="existing">{!directory&&!error&&<p className="muted" role="status">Memuat daftar pengguna dan grup…</p>}
      {!directory&&error&&<Button type="button" className="button" onClick={()=>{setError('');refresh().catch(error=>setError(error.message))}}>Coba lagi</Button>}
      {directory&&<>
        <div className="standard-table-toolbar workspace-user-filters">
          <SettingsSearch label="Cari pengguna" placeholder="Cari nama, email, grup, atau Department." value={userQuery} change={setUserQuery} count={people.length} total={directory.people.length}/>
          <div className="standard-table-filters"><SearchableFilter label="Filter status pengguna" value={statusFilter} onChange={setStatusFilter} emptyLabel="Semua status" options={['Aktif','Belum aktif'].map(label=>({id:label,label}))}/>
          <SearchableFilter label="Filter grup pengguna" value={groupFilter} onChange={setGroupFilter} emptyLabel="Semua grup" options={groups.map(group=>({id:group.id,label:group.name}))}/>
          <SearchableFilter label="Filter Department pengguna" value={departmentFilter} onChange={setDepartmentFilter} emptyLabel="Semua Department" options={directory.units.map(unit=>({id:unit.id,label:unit.name,keywords:unit.code}))}/></div>
        </div>
        <DataTable rows={people} rowKey={person=>person.id} searchKey={JSON.stringify([userQuery,statusFilter,groupFilter,departmentFilter])}
          tableClassName="workspace-user-table" empty="Tidak ada pengguna yang cocok." columns={[
            {id:'name',label:'Nama',sort:person=>person.name,render:person=><strong>{person.name}</strong>},
            {id:'email',label:'Email',sort:person=>person.email,render:person=>person.email},
            {id:'group',label:'Grup',sort:personGroup,render:person=><Pill>{personGroup(person)}</Pill>},
            {id:'department',label:'Department',sort:personDepartment,render:person=>personDepartment(person)},
            {id:'status',label:'Status',sort:personStatus,render:person=><Pill tone={person.pendingActivation?'amber':'green'}>{personStatus(person)}</Pill>},
            {id:'action',label:'Tindakan',render:person=><div className="row-actions">
            {person.pendingActivation&&<TableAction label="Aktifkan akun" tooltip={'Aktifkan akun '+person.name} disabled={busy}
              onClick={()=>{setError('');setActivation(person)}}><UserCheck size={17} aria-hidden="true"/></TableAction>}
            {!person.builtin&&!person.pendingActivation&&person.id!==currentUserId&&groups.length>0&&<Button type="button" className="icon-button"
              disabled={busy} aria-label={(selfHosted?'Ubah data ':'Ubah grup ')+person.name} title={selfHosted?'Ubah data':'Ubah grup'} onClick={()=>{setError('');setAssignment(editValues(person))}}>
              <Pencil size={16}/>
            </Button>}
            {selfHosted&&!person.builtin&&!person.pendingActivation&&person.id!==currentUserId&&<Button type="button" className="icon-button" disabled={busy}
              aria-label={'Reset kata sandi '+person.name} title="Reset kata sandi" onClick={()=>{setError('');setResetUser(person)}}>
              <KeyRound size={16}/>
            </Button>}
            {(!selfHosted||person.id===currentUserId)&&!person.pendingActivation&&<Button type="button" className="icon-button" disabled={busy}
              aria-label={'Ubah Department '+person.name} title="Ubah Department" onClick={()=>{setError('');setUnitOwner(person)}}><Building2 size={16}/></Button>}
            {!person.builtin&&!person.pendingActivation&&person.id!==currentUserId&&<Button type="button" className="icon-button danger"
              disabled={busy} aria-label={'Hapus pengguna '+person.name} title="Hapus pengguna" onClick={()=>confirmDelete('users',person)}><NavIcon name="trash"/></Button>}
          </div>}
          ]}/>
      </>}</UiCardContent>
    </UiCard>
    {resetUser&&<Dialog title="Reset kata sandi" restoreFocus close={()=>{if(!busy){setResetUser(undefined);setError('')}}}>
      <form onSubmit={resetPassword}>
        <UiDialogContent className="fields">
          <p><strong>{resetUser.name}</strong><br/>{resetUser.email}</p>
          <p>Verifikasi identitas pengguna terlebih dahulu. Semua sesi aktif akan berakhir. Sampaikan kata sandi sementara secara pribadi kepada pengguna.</p>
          <PasswordField label="Kata sandi sementara" name="password" autoComplete="new-password" required minLength={12} maxLength={128} hint="Minimal 12 karakter."/>
          <PasswordField label="Konfirmasi kata sandi sementara" name="confirm" autoComplete="new-password" required minLength={12} maxLength={128}/>
          {error&&<ErrorBox message={error}/>}
        </UiDialogContent>
        <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy}>Simpan kata sandi sementara</Button></UiDialogFooter>
      </form>
    </Dialog>}
    {assignment&&directory&&<Dialog title={selfHosted?'Ubah data pengguna':'Ubah grup pengguna'} restoreFocus close={()=>{if(!busy)setAssignment(undefined)}}>
      <form onSubmit={changeGroup}>
        <UiDialogContent className="fields">
          <div className="field"><label htmlFor={userField}><FieldLabel label="Pengguna" required/></label>
            <UserSelect id={userField} name="userId" label="Pengguna" people={directory.people.filter(person=>!person.builtin&&!person.pendingActivation&&person.id!==currentUserId)}
              groups={directory.groups} value={assignment.id} required disabled={busy}
              onValue={id=>{const person=directory.people.find(item=>item.id===id);if(person)setAssignment(editValues(person))}}/>
          </div>
          {selfHosted&&<>
            <FormField label="Nama" required><TextInput name="name" required maxLength={100} value={assignment.name}
              onChange={event=>setAssignment({...assignment,name:event.target.value})}/></FormField>
            <FormField label="Email" required><TextInput name="email" type="email" required maxLength={254} value={assignment.email}
              onChange={event=>setAssignment({...assignment,email:event.target.value})}/></FormField>
          </>}
          {selfHosted&&<FormField label="Department" required><Select searchable searchLabel="Department" name="unitId" required={!!accessChanged} value={assignment.unitId}
            onChange={event=>setAssignment({...assignment,unitId:event.target.value,groupId:''})}>
            <option value="" disabled>Pilih Department</option>
            {directory.units.filter(unit=>unit.active).map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </Select></FormField>}
          <FormField label={selfHosted?'Role akses':'Grup'} required><Select searchable searchLabel={selfHosted?'Role akses':'Grup'} name="groupId" required={!!accessChanged} value={assignment.groupId}
            onChange={event=>setAssignment({...assignment,groupId:event.target.value})}>
            {selfHosted&&<option value="" disabled>Pilih role akses</option>}
            {!groups.some(item=>item.id===assignment.groupId)&&<option disabled value={assignment.groupId}>{directory.groups.find(item=>item.id===assignment.groupId)?.name??'Grup saat ini'}</option>}
            {(selfHosted?rolesForUnit(groups,assignment.unitId):groups).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></FormField>
          {error&&!pending&&<ErrorBox message={error}/>}
        </UiDialogContent>
        <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy||!canSave}>{selfHosted?'Simpan perubahan':'Simpan grup'}</Button></UiDialogFooter>
      </form>
    </Dialog>}
    {unitOwner&&directory&&<Dialog title="Ubah Department pengguna" restoreFocus close={()=>{if(!busy)setUnitOwner(undefined)}}>
      <form onSubmit={saveUnit}>
        <UiDialogContent className="fields">
          <p><strong>{unitOwner.name}</strong></p>
          <FormField label="Department"><MasterUnitSelect entries={directory.units} current={unitOwner.unitId}/></FormField>
          {error&&<ErrorBox message={error}/>}
        </UiDialogContent>
        <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy}>Simpan Department</Button></UiDialogFooter>
      </form>
    </Dialog>}
    {activation&&<Dialog title="Aktifkan akun" restoreFocus close={()=>{if(!busy)setActivation(undefined)}}><form onSubmit={activate}>
      <UiDialogContent className="fields">
        <p><strong>{activation.name}</strong><br/>{activation.email}</p>
        <p className="muted">Akun Preview tersedia di profil browser ini.</p>
        <PasswordField label="Kata sandi awal" required minLength={12} maxLength={128} name="password" autoComplete="new-password"/>
        {error&&!pending&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy}>Lanjutkan</Button></UiDialogFooter>
    </form></Dialog>}
    {openUser&&<Dialog title="Tambah Pengguna" restoreFocus close={()=>{if(!busy)setOpenUser(false)}}><form onSubmit={addUser}>
      <UiDialogContent className="fields"><label><FieldLabel label="Nama" required/><TextInput required name="name" placeholder="Rani Pratama" maxLength={100}/></label><label><FieldLabel label="Email" required/><TextInput required name="email" type="email" placeholder="rani@example.com"/></label>
        {selfHosted?<>
          <FormField label="Department" required><Select searchable searchLabel="Department" name="unitId" required value={newUserUnit} onChange={event=>setNewUserUnit(event.target.value)}>
            <option value="" disabled>Pilih Department</option>
            {directory?.units.filter(unit=>unit.active).map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </Select></FormField>
          <FormField label="Role akses" required><Select searchable searchLabel="Role akses" key={newUserUnit} name="groupId" required disabled={!newUserUnit} placeholder="Pilih role">
            {rolesForUnit(groups,newUserUnit).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></FormField>
        </>:<>
          <label><FieldLabel label="Grup" required/><Select searchable searchLabel="Grup" name="groupId" required placeholder="Pilih grup">{groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
          <FormField label="Department"><MasterUnitSelect entries={directory?.units??[]}/></FormField>
        </>}
        <PasswordField label="Kata sandi awal" required minLength={12} maxLength={128} name="password" placeholder="Minimal 12 karakter" autoComplete="new-password"/>
        {error&&<ErrorBox message={error}/>}</UiDialogContent>
      <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy}>Simpan pengguna</Button></UiDialogFooter>
    </form></Dialog>}
    {editGroup!==undefined&&<Dialog title={editGroup?'Atur hak akses grup':selfHosted?'Tambah Role Akses':'Tambah Grup'} className="workspace-group-dialog" restoreFocus close={()=>{if(!busy)setEditGroup(undefined)}}><form onSubmit={saveGroup}>
      <UiDialogContent className="fields">
        {selfHosted&&<FormField label="Department"><TextInput value={directory?.units.find(unit=>unit.id===group.unitId)?.name??''} readOnly/></FormField>}
        <label><FieldLabel label={selfHosted?'Nama role':'Nama grup'} required/><TextInput required maxLength={80} placeholder={selfHosted?'Manager PMO':'Tim Infrastruktur'} value={group.name} onChange={e=>setGroup({...group,name:e.target.value})}/></label>
        {!selfHosted&&<FormField label="Department" required>{editGroup
          ?<p className="muted">{directory?.units.find(unit=>unit.id===group.unitId)?.name??"Department tidak ditemukan"} · Tidak dapat diubah pada pengaturan hak akses.</p>
          :<Select searchable searchLabel="Department" name="unitId" required value={group.unitId} onChange={event=>setGroup({...group,unitId:event.target.value})}>
            <option value="">Pilih Department</option>
            {directory?.units.filter(unit=>unit.kind==="unit"&&unit.active).map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </Select>}</FormField>}
        {selfHosted&&directory?.units.find(unit=>unit.id===group.unitId)?.code?.trim().toLowerCase()==='pmo'&&
          <FormField label="Kewenangan PMO"><Select searchable searchLabel="Kewenangan PMO" value={group.pmoAuthority} onChange={event=>setGroup({...group,pmoAuthority:event.target.value as WorkspacePmoAuthority})}>
            <option value="none">Tanpa kewenangan khusus</option><option value="staff">Staff PMO</option><option value="manager">Manager PMO</option>
          </Select></FormField>}
        <fieldset><legend>Izin per menu</legend>
          <p className="muted">Persetujuan dan tindakan khusus administrator tetap mengikuti aturan modul.</p>
          {selfHosted&&<>
            <FormField label="Cakupan data proyek"><Select searchable searchLabel="Cakupan data proyek" value={group.dataScope} onChange={event=>setGroup({...group,dataScope:event.target.value as WorkspaceDataScope})}>
              {group.dataScope==='assigned'&&<option value="assigned">Penugasan (aturan lama)</option>}
              {group.dataScope==='department'&&<option value="department">Department (aturan lama)</option>}
              {group.dataScope==='assigned_pm_sales'&&<option value="assigned_pm_sales">Penugasan atau proyek sebagai PM atau Sales</option>}
              <option value="pm_sales">Hanya proyek dengan PM atau Sales pengguna ini</option><option value="all">Semua data proyek</option>
            </Select></FormField>
            <Checkbox checked={group.approve} onChange={event=>setGroup({...group,approve:event.target.checked})}>Izin persetujuan dan finalisasi sesuai menu</Checkbox>
          </>}
          <p className="muted">Centang header kolom untuk memilih semua menu yang mendukung izin tersebut. Tambah, Ubah, dan Hapus hanya berlaku pada menu yang sudah dicentang Lihat.</p>
          <p className="muted">Izin Hapus pada Operasional hanya berlaku untuk Log Book milik sendiri, bukan WBS atau Linimasa.</p>
          <div className="table-scroll"><table className="data-table workspace-permission-matrix">
            <colgroup><col style={{width:'36%'}}/>{permissionColumns.map(([action])=><col key={action} style={{width:'16%'}}/>)}</colgroup>
            <thead><tr><th scope="col">Menu</th>{permissionColumns.map(([action,label])=>{
              const eligible=eligibleMenus(group.permissions,action);
              const count=eligible.filter(id=>group.permissions[id]?.includes(action)).length;
              return <th scope="col" key={action}><label className="design-checkbox permission-column-toggle" title={'Centang semua '+label}>
                <span>{label}</span><input data-slot="checkbox" type="checkbox" aria-label={'Centang semua '+label} checked={eligible.length>0&&count===eligible.length}
                  ref={node=>{if(node)node.indeterminate=count>0&&count<eligible.length;}}
                  disabled={!eligible.length} onChange={event=>setPermissionColumn(action,event.target.checked)}/>
              </label></th>;
            })}</tr></thead>
            <tbody>{workspaceMenus.map(([id,label])=>{
              const actions=group.permissions[id]??[];
              const supported=workspaceMenuActions(id).map(([action])=>action);
              return <tr key={id}><th scope="row">{label}</th>{permissionColumns.map(([action])=><td key={action}>
                {supported.includes(action)?<Checkbox checked={actions.includes(action)} disabled={action!=='read'&&!actions.includes('read')} onChange={event=>{
                  const next=event.target.checked?[...actions,action]:action==='read'?[]:actions.filter(key=>key!==action);
                  setGroup({...group,permissions:{...group.permissions,[id]:next}});
                }}><span className="visually-hidden">{label} · {action}</span></Checkbox>:'—'}
              </td>)}</tr>;
            })}</tbody>
          </table></div>
        </fieldset>
        {error&&<ErrorBox message={error}/>}</UiDialogContent>
      <UiDialogFooter className=""><Button type="submit" className="button primary" disabled={busy}>Simpan grup</Button></UiDialogFooter>
    </form></Dialog>}
    {pending&&<ConfirmDialog title={pending.title} object={pending.object} consequence={pending.consequence}
      confirmLabel={pending.confirmLabel} deleteAction={pending.deleteAction} pending={busy?(pending.deleteAction?'Menghapus…':'Menyimpan…'):undefined} error={error}
      onCancel={()=>{if(!busy){setPending(undefined);setError('')}}} onConfirm={()=>void run(pending.run)}/>}
  </div>;
}
