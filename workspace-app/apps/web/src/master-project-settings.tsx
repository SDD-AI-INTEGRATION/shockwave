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
const cutoff=new Intl.DateTimeFormat('id-ID',{timeZone:'UTC',month:'long',year:'numeric'});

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
  return <section className="panel workspace-master" aria-label="Master Project">
    <div className="padded">
      <h2>Master Project</h2>
      <p className="muted">Riwayat revisi snapshot dan file Excel asli tersimpan di server. Versi aktif adalah publikasi workbook terakhir yang dikonfirmasi; revisi historis tetap tersedia per cutoff. Revisi lama dapat tidak memiliki file asli.</p>
      {error?<><ErrorBox message={error}/><Button className="button" onClick={()=>setAttempt(n=>n+1)}>Coba lagi</Button></>
        :!history?<p role="status" className="muted">Memuat riwayat unggahan…</p>:null}
    </div>
    {history&&<DataTable rows={history} rowKey={entry=>entry.id} empty="Belum ada riwayat snapshot workbook." columns={[
      {id:'file',label:'File',render:entry=>entry.file_name??'File asli tidak tersedia'},
      {id:'period',label:'Periode cutoff',render:entry=>cutoff.format(new Date(Date.UTC(entry.year,entry.month-1,1)))},
      {id:'revision',label:'Revisi',render:entry=>entry.revision},
      {id:'user',label:'Pengunggah',render:entry=>entry.uploaded_by??'—'},
      {id:'time',label:'Diunggah',render:entry=>date.format(new Date(entry.created_at))+' WIB'},
      {id:'count',label:'Jumlah proyek',render:entry=>entry.project_count},
      {id:'status',label:'Status',render:entry=><Pill tone={entry.is_active?'green':'neutral'}>{entry.is_active?'Versi aktif':entry.latest_for_period?'Terkini per periode · historis':'Terdahulu'}</Pill>},
      {id:'download',label:'Excel asli',render:entry=>entry.file_name?<PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==entry.id} pending={downloading===entry.id?'Mengunduh…':undefined} onClick={()=>void download(entry)}><FormatIcon format="Excel"/> Unduh Excel asli</PendingButton>:'—'},
    ]}/>}
  </section>;
}
