import { useEffect, useRef, useState } from 'react';
import { api, Button, DataTable, ErrorBox, PendingButton, Pill } from './ui';
import { downloadFile } from './download';
import { FormatIcon } from './download-menu';
import { spreadsheetType } from './workspace-workbooks';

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
  const active=history?.find(entry=>entry.is_active);
  return <>
    <section className="panel padded" aria-label="Master Project">
      <h2>Master Project</h2>
      <p className="muted">Terbitkan versi baru melalui Impor Excel di modul Proyek. Riwayat dan file asli tersimpan di server.</p>
      {error&&<ErrorBox message={error}/>}
      {!history&&(error?<Button className="button" onClick={()=>setAttempt(n=>n+1)}>Coba lagi</Button>:<p role="status">Memuat riwayat unggahan…</p>)}
      {history&&<section aria-label="File aktif">
        <h3>File aktif</h3>
        {active?<><p><strong>{active.file_name??'File asli tidak tersedia'}</strong> · {active.project_count} proyek</p>
          <p className="muted">{active.uploaded_by??'—'} · {date.format(new Date(active.created_at))} WIB</p>
          {active.file_name&&<PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==active.id}
            pending={downloading===active.id?'Mengunduh…':undefined} onClick={()=>void download(active)}><FormatIcon format="Excel"/> Unduh Excel asli</PendingButton>}</>
          :<p className="muted">Belum ada file aktif yang tercatat. File asli dicatat saat unggahan berikutnya diterbitkan.</p>}
      </section>}
    </section>
    {history&&<section className="panel workspace-master" aria-label="Riwayat unggahan">
      <div className="table-heading spaced"><h2>Riwayat unggahan</h2></div>
      <DataTable rows={history} rowKey={entry=>entry.id} empty="Belum ada riwayat unggahan." columns={[
        {id:'file',label:'File',render:entry=><strong>{entry.file_name??'File asli tidak tersedia'}</strong>},
        {id:'user',label:'Pengunggah',render:entry=>entry.uploaded_by??'—'},
        {id:'time',label:'Diunggah',render:entry=>date.format(new Date(entry.created_at))+' WIB'},
        {id:'count',label:'Jumlah proyek',render:entry=>entry.project_count},
        {id:'status',label:'Status',render:entry=><Pill tone={entry.is_active?'green':'neutral'}>
          {entry.is_active?'Aktif':'Terdahulu'}</Pill>},
        {id:'download',label:'Excel asli',render:entry=>entry.file_name?<PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==entry.id}
          pending={downloading===entry.id?'Mengunduh…':undefined} onClick={()=>void download(entry)}><FormatIcon format="Excel"/> Unduh</PendingButton>:'—'},
      ]}/>
    </section>}
  </>;
}
