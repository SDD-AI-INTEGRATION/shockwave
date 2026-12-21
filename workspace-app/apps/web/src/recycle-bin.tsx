import { useCallback, useEffect, useState } from 'react';
import { api, Button, DataTable, dateLabel, Empty, ErrorBox, PendingStatus } from './ui';

const labels={project:'Proyek',document:'Dokumen',lesson:'Lesson Learned'};
type Recycled={kind:keyof typeof labels;id:string;name:string;deleted_at:string};

export function RecycleBin({notify,changed}:{notify:(message:string)=>void;changed:()=>void}) {
  const [rows,setRows]=useState<Recycled[]|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);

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
      changed();
      notify('Data berhasil dipulihkan.');
      await refresh();
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <section className="panel workspace-master" aria-label="Recycle Bin">
    <div className="table-heading spaced split">
      <div><h2>Recycle Bin</h2><p className="muted">Data yang dihapus dapat dipulihkan dari sini.</p></div>
      <Button className="button compact" disabled={busy} onClick={()=>void refresh()}>Muat ulang</Button>
    </div>
    {error&&<div className="padded"><ErrorBox message={error}/></div>}
    {rows?.length?<DataTable rows={rows} rowKey={row=>row.kind+'-'+row.id} columns={[
      {id:'kind',label:'Jenis',sort:row=>labels[row.kind],render:row=>labels[row.kind]},
      {id:'name',label:'Data',sort:row=>row.name,render:row=>row.name},
      {id:'time',label:'Dihapus',sort:row=>row.deleted_at,render:row=>dateLabel(row.deleted_at,'short')},
      {id:'action',label:'Tindakan',render:row=><Button className="button compact" disabled={busy} onClick={()=>void restore(row)}>Pulihkan</Button>},
    ]}/>:rows?<div className="padded"><Empty>Recycle Bin kosong.</Empty></div>:!error&&<div className="padded"><PendingStatus message="Memuat Recycle Bin…"/></div>}
  </section>;
}
