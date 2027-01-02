import {DialogContent as UiDialogContent} from './restyle-components';
import {useEffect,useState} from 'react';
import {api,Button,Dialog,ErrorBox} from './ui';
type Revision={version:number;recorded_at:string;event:string;content_hash:string;content:unknown};
const labels:Record<string,string>={baseline:'Baseline migrasi',saved:'Disimpan',published:'Diterbitkan',finalized:'Difinalisasi',deleted:'Dihapus'};
export function DocumentRevisions({path,version}:{path:string;version:number}){
  const [open,setOpen]=useState(false);
  const [rows,setRows]=useState<Revision[]>();
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!open)return;
    let live=true;setRows(undefined);setError('');
    api<Revision[]>(path+'/revisions').then(r=>{if(live)setRows(r)}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[open,path,version,retry]);
  if(import.meta.env.MODE!=='self-hosted'||!version)return null;
  return <><Button type="button" className="button" onClick={()=>setOpen(true)}>Riwayat versi</Button>
    {open&&<Dialog title="Riwayat versi" restoreFocus close={()=>setOpen(false)}><UiDialogContent className="fields">
      <p>Menampilkan hingga 100 revisi. Isi teks maksimal 20 revisi terakhir; lampiran, foto dan tanda tangan tidak disalin. Baseline lama hanya memiliki metadata.</p>
      {error?<><ErrorBox message={error}/><Button onClick={()=>setRetry(v=>v+1)}>Coba lagi</Button></>:!rows?<p role="status">Memuat riwayat…</p>:!rows.length?<p>Belum ada riwayat.</p>:rows.map(r=><details key={r.version}><summary>Versi {r.version} · {labels[r.event]??r.event} · {new Date(r.recorded_at).toLocaleString('id-ID')}</summary>
        <p className="muted" style={{overflowWrap:'anywhere'}}>SHA-256: {r.content_hash}</p>
        {r.content===null?<p>Metadata saja.</p>:<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(r.content,null,2)}</pre>}
      </details>)}
    </UiDialogContent></Dialog>}</>;
}
