import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { SearchableFilter } from './search-select';
import { api, Button, ConfirmDialog, DataTable, dateLabel, ErrorBox, PendingStatus, TableAction } from './ui';

const labels={project:'Proyek',document:'Dokumen',lesson:'Lesson Learned'};
type Recycled={kind:keyof typeof labels;id:string;name:string;deleted_at:string};

export function RecycleBin({notify,changed}:{notify:(message:string)=>void;changed:()=>void|Promise<void>}) {
  const [rows,setRows]=useState<Recycled[]|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [confirmation,setConfirmation]=useState<Recycled|null>(null);
  const [query,setQuery]=useState('');
  const [kind,setKind]=useState('');
  const filtered=(rows??[]).filter(row=>(!kind||row.kind===kind)&&matchesSettingsSearch(query,row.name,labels[row.kind],dateLabel(row.deleted_at,'short')));

  const refresh = useCallback(async () => {
    try { setRows(await api<Recycled[]>('/recycle-bin'));setError(''); }
    catch (error) { setError((error as Error).message); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function restore(row:Recycled) {
    setBusy(true);
    setError('');
    try {
      await api('/recycle-bin/'+row.kind+'/'+encodeURIComponent(row.id)+'/restore','POST',{});
      setRows(current=>current?.filter(item=>item.kind!==row.kind||item.id!==row.id)??null);
      try { await changed();notify('Data berhasil dipulihkan.'); }
      catch { notify('Data dipulihkan, tetapi daftar workspace gagal diperbarui. Muat ulang aplikasi.'); }
      setConfirmation(null);
      await refresh();
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <UiCard layout="existing" className="panel workspace-master" aria-label="Recycle Bin">
    <UiCardHeader as="div" layout="existing" className="table-heading spaced split">
      <div><h2>Recycle Bin</h2><p className="muted">Data yang dihapus dapat dipulihkan dari sini.</p></div>
      <Button className="button compact" disabled={busy} onClick={()=>void refresh()}>Muat ulang</Button>
    </UiCardHeader>
    <UiCardContent layout="existing">{error&&!confirmation&&<div className="padded"><ErrorBox message={error}/></div>}
    {rows&&<><div className="standard-table-toolbar"><SettingsSearch label="Cari Recycle Bin" placeholder="Cari data, jenis, atau tanggal" value={query} change={setQuery} count={filtered.length} total={rows.length}/><div className="standard-table-filters"><SearchableFilter label="Filter jenis Recycle Bin" value={kind} onChange={setKind} emptyLabel="Semua jenis" options={Object.entries(labels).map(([id,label])=>({id,label}))}/></div></div><DataTable rows={filtered} searchKey={JSON.stringify([query,kind])} empty={rows.length?'Tidak ada data yang cocok.':'Recycle Bin kosong.'} rowKey={row=>row.kind+'-'+row.id} columns={[
      {id:'kind',label:'Jenis',sort:row=>labels[row.kind],render:row=>labels[row.kind]},
      {id:'name',label:'Data',sort:row=>row.name,render:row=>row.name},
      {id:'time',label:'Dihapus',sort:row=>row.deleted_at,render:row=>dateLabel(row.deleted_at,'short')},
      {id:'action',label:'Tindakan',render:row=><TableAction label={'Pulihkan '+row.name} tooltip="Pulihkan" disabled={busy} onClick={()=>{setError('');setConfirmation(row)}}><RotateCcw size={17} aria-hidden="true"/></TableAction>},
    ]}/></>}{!rows&&!error&&<div className="padded"><PendingStatus message="Memuat Recycle Bin…"/></div>}
    {confirmation&&<ConfirmDialog title="Pulihkan data" object={confirmation.name} consequence="Apakah Anda yakin ingin memulihkan data ini? Data akan dikembalikan ke daftar aktif." confirmLabel="Iya" cancelLabel="Tidak" pending={busy?'Memulihkan data.':undefined} error={error} onCancel={()=>{if(!busy){setConfirmation(null);setError('')}}} onConfirm={()=>{if(!busy)void restore(confirmation)}}/>}</UiCardContent>
  </UiCard>;
}
