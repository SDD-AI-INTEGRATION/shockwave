import { useEffect, useState } from 'react';
import { api, Button, DataTable, ErrorBox, Pill } from './ui';

type SnapshotMetadata = {
  id:string; year:number; month:number; revision:number; created_at:string;
  uploaded_by:string|null; project_count:number; latest_for_period:boolean;
};
const date=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const cutoff=new Intl.DateTimeFormat('id-ID',{timeZone:'UTC',month:'long',year:'numeric'});

export function MasterProjectSettings(){
  const [history,setHistory]=useState<SnapshotMetadata[]>();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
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
      <p className="muted">Riwayat revisi snapshot workbook tersimpan di server. Revisi terkini berlaku per periode cutoff, bukan file aktif global. File Excel asli belum disimpan.</p>
      {error?<><ErrorBox message={error}/><Button className="button" onClick={()=>setAttempt(n=>n+1)}>Coba lagi</Button></>
        :!history?<p role="status" className="muted">Memuat riwayat unggahan…</p>:null}
    </div>
    {history&&<DataTable rows={history} rowKey={entry=>entry.id} empty="Belum ada riwayat snapshot workbook." columns={[
      {id:'period',label:'Periode cutoff',render:entry=>cutoff.format(new Date(Date.UTC(entry.year,entry.month-1,1)))},
      {id:'revision',label:'Revisi',render:entry=>entry.revision},
      {id:'user',label:'Pengunggah',render:entry=>entry.uploaded_by??'—'},
      {id:'time',label:'Diunggah',render:entry=>date.format(new Date(entry.created_at))+' WIB'},
      {id:'count',label:'Jumlah proyek',render:entry=>entry.project_count},
      {id:'status',label:'Status',render:entry=><Pill tone={entry.latest_for_period?'green':'neutral'}>{entry.latest_for_period?'Terkini per periode':'Terdahulu'}</Pill>},
    ]}/>}
  </section>;
}
