import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Select } from './form-controls';
import { api, Button, DataTable, ErrorBox, PendingButton, Pill } from './ui';
import { downloadFile } from './download';
import { FormatIcon } from './download-menu';
import { spreadsheetType } from './workspace-workbooks';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { SearchableFilter } from './search-select';

type SnapshotMetadata = {
  id:string; year:number; month:number; revision:number; created_at:string;
  uploaded_by:string|null; project_count:number; latest_for_period:boolean; is_active:boolean;
  file_name:string|null; size_bytes:number|null; scan_state:'clean'|'disabled'|null;
};
const date=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});

export function MasterProjectSettings(){
  const [history,setHistory]=useState<SnapshotMetadata[]>();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [downloading,setDownloading]=useState('');
  const pending=useRef(false);
  async function download(entry:SnapshotMetadata){
    if(!entry.file_name||pending.current)return;
    pending.current=true;setDownloading(entry.id);setError('');
    try{
      const response=await fetch('/api/v1/projects/master-project-history/'+encodeURIComponent(entry.id)+'/file',{cache:'no-store'});
      if(!response.ok||response.headers.get('Content-Type')!==spreadsheetType)throw Error('File Excel asli tidak dapat diunduh.');
      downloadFile(await response.blob(),entry.file_name);
    }catch(e){setError((e as Error).message)}finally{pending.current=false;setDownloading('')}
  }
  useEffect(()=>{
    let active=true;
    setHistory(undefined);setError('');
    void api<{entries:SnapshotMetadata[]}>('/projects/master-project-history').then(result=>{
      if(active)setHistory(result.entries);
    }).catch((e:Error)=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[attempt]);
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  const rows=history?.filter(entry=>(!status||(status==='active'?entry.is_active:!entry.is_active))&&matchesSettingsSearch(query,entry.file_name,entry.uploaded_by,date.format(new Date(entry.created_at))))??[];
  const active=history?.find(entry=>entry.is_active);
  return <div className="settings-sections">
    <UiCard layout="existing" className="panel padded" aria-label="Riwayat impor proyek">
      <UiCardHeader as="h2" layout="existing">Riwayat impor proyek</UiCardHeader>
      <UiCardContent layout="existing"><p className="muted">Terbitkan versi baru melalui Impor Excel di Pengaturan → Master → Proyek. Riwayat dan file asli tersimpan di server.</p>
      {error&&<ErrorBox message={error}/>}
      {!history&&(error?<Button className="button" onClick={()=>setAttempt(n=>n+1)}>Coba lagi</Button>:<p role="status">Memuat riwayat unggahan…</p>)}
      {history&&<section aria-label="File aktif">
        <h3>File aktif</h3>
        {active?<><p><strong>{active.file_name??'File asli tidak tersedia'}</strong> · {active.project_count} proyek</p>
          <p className="muted">{active.uploaded_by??'—'} · {date.format(new Date(active.created_at))} WIB</p>
          {active.file_name&&<PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==active.id}
            pending={downloading===active.id?'Mengunduh…':undefined} onClick={()=>void download(active)}><FormatIcon format="Excel"/> Unduh Excel asli</PendingButton>}</>
          :<p className="muted">Belum ada file aktif yang tercatat. File asli dicatat saat unggahan berikutnya diterbitkan.</p>}
      </section>}</UiCardContent>
    </UiCard>
    {history&&<UiCard layout="existing" className="panel workspace-master" aria-label="Riwayat unggahan">
      <UiCardHeader as="div" layout="existing" className="table-heading spaced"><h2>Riwayat unggahan</h2></UiCardHeader>
      <UiCardContent layout="existing"><div className="standard-table-toolbar"><SettingsSearch label="Cari riwayat impor" placeholder="Cari nama file, pengunggah, atau tanggal…" value={query} change={setQuery} count={rows.length} total={history.length}/><div className="standard-table-filters"><SearchableFilter label="Filter status unggahan" value={status} onChange={setStatus} emptyLabel="Semua status" options={[{id:'active',label:'Aktif'},{id:'old',label:'Terdahulu'}]}/></div></div>
      <DataTable rows={rows} searchKey={JSON.stringify([query,status])} rowKey={entry=>entry.id} empty={query.trim()||status?'Tidak ada unggahan yang cocok.':'Belum ada riwayat unggahan.'} columns={[
        {id:'file',label:'File',sort:entry=>entry.file_name??'',render:entry=><strong>{entry.file_name??'File asli tidak tersedia'}</strong>},
        {id:'user',label:'Pengunggah',sort:entry=>entry.uploaded_by??'',render:entry=>entry.uploaded_by??'—'},
        {id:'time',label:'Diunggah',sort:entry=>new Date(entry.created_at).getTime(),render:entry=>date.format(new Date(entry.created_at))+' WIB'},
        {id:'count',label:'Jumlah proyek',sort:entry=>Number(entry.project_count),render:entry=>entry.project_count},
        {id:'status',label:'Status',sort:entry=>entry.is_active?'Aktif':'Terdahulu',render:entry=><Pill tone={entry.is_active?'green':'neutral'}>
          {entry.is_active?'Aktif':'Terdahulu'}</Pill>},
        {id:'download',label:'Tindakan',className:'col-table-actions',render:entry=>entry.file_name?<PendingButton className="icon-button" aria-label="Unduh Excel asli" title="Unduh Excel asli" disabled={Boolean(downloading)&&downloading!==entry.id}
          pending={downloading===entry.id?'Mengunduh…':undefined} onClick={()=>void download(entry)}><Download size={16} aria-hidden="true"/></PendingButton>:'—'},
      ]}/></UiCardContent>
    </UiCard>}
  </div>;
}
