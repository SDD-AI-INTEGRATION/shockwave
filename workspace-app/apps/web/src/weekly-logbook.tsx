import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import {Button as UiButton} from './ui';
import { ActionMenu } from './action-menu';
import { NavIcon } from './nav-icon';
import { FormatIcon } from './download-menu';
import { TextInput, Textarea } from './form-controls';
import { SearchableSelect } from './search-select';
import { DateInput } from './date-input';
import { FileUp, Paperclip, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { logbookEntrySchema, logbookId, logbookLimit, logbookWbsOptions, mergeLegacyProjections, logbookWeekForDate, type LogbookProjectRecord, type LogbookEntry, type LogbookDisplayEntry, type SavedLogbook } from '../../../packages/shared/logbook';
import { downloadLogFile, exportLogbook, importLogbook, readLogFiles } from './logbook-workbook';
import { Button, api, FieldLabel, ConfirmDialog, Dialog, DataTable, dateLabel, ErrorBox, type Column } from './ui';

export function useWeeklyLogbook(projectId:string,baseWeek:number|undefined,{latest=false,maxWeek=600,statusWeek=baseWeek}:{latest?:boolean;maxWeek?:number;statusWeek?:number}={}){
  const [attempt,setAttempt]=useState(0);
  const enabled=Boolean(projectId&&baseWeek!==undefined);
  const [index,setIndex]=useState<{projectId:string;rows:LogbookProjectRecord[];error?:string;attempt:number}>();
  const projectIndex=index?.projectId===projectId?index.rows:[];
  const latestWeek=Math.max(statusWeek??0,...projectIndex.filter(row=>row.version>0&&row.week<=maxWeek).map(row=>row.week));
  const week=baseWeek===undefined?undefined:latest?latestWeek:baseWeek;
  const id=projectId&&week!==undefined?logbookId(projectId,week):'';
  const previousId=projectId&&week!==undefined&&week>0?logbookId(projectId,week-1):'';
  const [state,setState]=useState<{id:string;record?:SavedLogbook;previous?:SavedLogbook;error?:string}>();
  useEffect(()=>{
    if(!enabled)return;
    let canceled=false;
    api<LogbookProjectRecord[]>('/documents/logbook/project-index/'+projectId).then(rows=>{
      if(!canceled)setIndex({projectId,rows,attempt});
    }).catch(error=>{if(!canceled)setIndex({projectId,rows:[],error:error.message,attempt})});
    return ()=>{canceled=true};
  },[projectId,enabled,attempt]);
  useEffect(()=>{
    if(!id)return;
    let canceled=false;
    setState({id});
    Promise.all([api<SavedLogbook>('/documents/logbook/'+id),previousId?api<SavedLogbook>('/documents/logbook/'+previousId):Promise.resolve(undefined)]).then(([record,previous])=>{
      if(!canceled)setState({id,record,previous});
    }).catch(error=>{if(!canceled)setState({id,error:error.message})});
    return ()=>{canceled=true};
  },[id,previousId,attempt]);
  const record=state?.id===id?state.record:undefined,previous=state?.id===id?state.previous:undefined;
  const error=state?.id===id?state.error:undefined;
  const historyLoading=!!id&&(index?.projectId!==projectId||index.attempt!==attempt);
  const historyError=index?.projectId===projectId?index.error:undefined;
  const records=[...projectIndex.filter(row=>row.week!==record?.data.week&&row.week!==previous?.data.week),
    ...[record,previous].flatMap(row=>row?[{week:row.data.week,version:row.version,ownerId:row.ownerId,entries:row.data.entries,legacyDeleted:row.data.legacyDeleted}]:[])];
  const trackedIssues=records.flatMap(row=>row.entries.filter(entry=>entry.type==='Issue').map(entry=>({...entry,originWeek:row.week})));
  const reportEntries:LogbookDisplayEntry[]=[...(record?.data.entries??[]).map(entry=>({...entry,originWeek:week})),
    ...trackedIssues.filter(entry=>(entry.originWeek??0)<(week??0)&&entry.status!=='Done')];
  function mergedReportEntries(operations:Record<string,unknown>|undefined){
    const own=records.flatMap(row=>row.entries.map(entry=>({...entry,originWeek:row.week})));
    return [...own,...mergeLegacyProjections(operations,records)].sort((a,b)=>b.date.localeCompare(a.date));
  }
  function reload(){setState(undefined);setAttempt(value=>value+1)}
  async function loadOrigin(originWeek:number){return api<SavedLogbook>('/documents/logbook/'+logbookId(projectId,originWeek))}
  async function saveOrigin(origin:SavedLogbook,entries:LogbookEntry[],legacyDeleted=origin.data.legacyDeleted){
    await api<SavedLogbook>('/documents/logbook/'+origin.id,'PUT',{version:origin.version,data:{...origin.data,entries,legacyDeleted}});
    setAttempt(value=>value+1);
  }
  async function save(entries:LogbookEntry[]){if(!record)throw new Error('Muat ulang Log Book sebelum menyimpan.');await saveOrigin(record,entries)}
  return {week,latestWeek,record,previous,error,reload,save,projectIndex,records,trackedIssues,reportEntries,mergedReportEntries,historyLoading,historyError,loadOrigin,saveOrigin};
}
export function WeeklyLogbook({week,weekDate,projectStart,maxWeek=600,editable,canCreate=editable,historyEditable=editable,deleteEditable=editable,userId,isAdmin=true,title="Log Book",operations,logbook,notify,onSaved,onWeekAdvanced,projectEnd}:{
  week:number;weekDate?:string;projectStart?:string;maxWeek?:number;canCreate?:boolean;editable:boolean;historyEditable?:boolean;deleteEditable?:boolean;userId?:string;isAdmin?:boolean;title?:string;operations?:Record<string,unknown>;logbook:ReturnType<typeof useWeeklyLogbook>;notify:(message:string)=>void;onSaved?:()=>void;onWeekAdvanced?:(week:number)=>void;projectEnd?:string;
}){
  const headingId=useId();
  const importInput=useRef<HTMLInputElement>(null);
  const [source,setSource]=useState<SavedLogbook|null>(null);
  const [form,setForm]=useState<LogbookEntry|null>(null);
  const [remove,setRemove]=useState<LogbookDisplayEntry|null>(null);
  const [pendingAdd,setPendingAdd]=useState<{entry:LogbookEntry;week:number}|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [fileBusy,setFileBusy]=useState(false);
  const wbs=logbookWbsOptions(operations);
  const legacy=mergeLegacyProjections(operations,logbook.records);
  const sorted:LogbookDisplayEntry[]=[...logbook.records.flatMap(record=>record.entries.map(entry=>({...entry,originWeek:record.week}))),...legacy].sort((a,b)=>b.date.localeCompare(a.date)||(b.originWeek??0)-(a.originWeek??0));
  const fileNames=(row:LogbookDisplayEntry)=>row.files??row.fileRefs??[];
  async function openAttachment(row:LogbookDisplayEntry,fileId:string){
    setError('');
    try{
      const file=row.files?.find(item=>item.id===fileId)??(await logbook.loadOrigin(row.originWeek??week)).data.entries.find(item=>item.id===row.id)?.files?.find(item=>item.id===fileId);
      if(!file)throw new Error('Lampiran tidak lagi tersedia.');
      downloadLogFile(file);
    }catch(error){setError((error as Error).message);}
  }
  function allowed(row:LogbookDisplayEntry,action:'update'|'delete'='update'){
    if(row.legacy&&!row.legacyKey)return false;
    const version=logbook.records.find(record=>record.week===row.originWeek)?.version??0;
    return action==='delete'?deleteEditable&&(version>0||canCreate)&&(isAdmin||!row.legacy&&(row.createdBy??row.authorId)===userId):version?historyEditable:canCreate&&historyEditable;
  }
  async function edit(row:LogbookDisplayEntry){
    if(!allowed(row)||busy||form||logbook.historyLoading||logbook.historyError)return;
    setError('');setBusy(true);
    try{
      const origin=await logbook.loadOrigin(row.originWeek??week);
      const entry=row.legacy?{...row,id:crypto.randomUUID(),date:row.date||weekDate||'',targetDate:/^\d{4}-\d{2}-\d{2}$/.test(row.targetDate??'')?row.targetDate:'',legacy:undefined,originWeek:undefined}:origin.data.entries.find(item=>item.id===row.id);
      if(!entry)throw new Error('Catatan tidak lagi tersedia.');
      setSource(origin);setForm(entry);
    }catch(error){setError((error as Error).message)}finally{setBusy(false)}
  }  const table:Column<LogbookDisplayEntry>[]=[
    {id:'date',label:'Tanggal',sort:row=>row.date,className:'logbook-date',render:row=>row.date?dateLabel(row.date):'-'},
    {id:'activity',label:'Aktivitas',sort:row=>row.activity,render:row=><><strong>{row.activity}</strong><small className="muted block">{row.originWeek===week?"Minggu Ini":row.originWeek===week-1?"Minggu Sebelumnya":"Minggu "+row.originWeek}</small></>},
    {id:'wbs',label:'WBS Terkait',sort:row=>row.wbsCode??'',render:row=>[row.wbsCode,row.wbsName].filter(Boolean).join(' ')||row.wbsUid||'-'},
    {id:'result',label:'Catatan',sort:row=>[row.result,''].filter(Boolean).join(' '),render:row=><span className="pre-wrap">{[row.result,''].filter(Boolean).join('\n')||'—'}</span>},
    {id:'files',label:'Lampiran File',sort:row=>fileNames(row).map(file=>file.name).join(' '),render:row=>fileNames(row).length?<div className="logbook-files">{fileNames(row).map(file=><button type="button" className="table-link" key={file.id} onClick={()=>void openAttachment(row,file.id)}><Paperclip size={13}/> {file.name}</button>)}</div>:'—'},
  ];
  if(canCreate||historyEditable||deleteEditable)table.push({id:'actions',label:'Aksi',className:'logbook-actions',render:row=>
    !allowed(row)&&!allowed(row,'delete')?<span className="muted">Baca saja</span>:<div className="heading-actions logbook-row-actions">
      {allowed(row)&&<UiButton type="button" className="icon-button" disabled={busy||!!form||logbook.historyLoading||!!logbook.historyError} aria-label={'Ubah '+row.activity} title="Ubah" onClick={()=>void edit(row)}><NavIcon name="edit"/></UiButton>}
      {allowed(row,'delete')&&<UiButton type="button" className="icon-button danger-text" disabled={busy||!!form||logbook.historyLoading||!!logbook.historyError} aria-label={'Hapus '+row.activity} title="Hapus" onClick={()=>{setError('');setRemove(row)}}><NavIcon name="trash"/></UiButton>}
    </div>});
  function add(){
    setError('');
    setSource(null);setForm({id:crypto.randomUUID(),date:weekDate??'',activity:'',owner:'',result:'',type:'Aktivitas'});
  }
  async function saveChange(origin:SavedLogbook,entries:LogbookEntry[],message:string,legacyDeleted=origin.data.legacyDeleted,advanced?:number){
    setBusy(true);setError('');
    try{
      await logbook.saveOrigin(origin,entries,legacyDeleted);
      setForm(null);setSource(null);setPendingAdd(null);setRemove(null);notify(message);onSaved?.();if(advanced!==undefined)onWeekAdvanced?.(advanced);
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!form||busy||fileBusy)return;
    const result=logbookEntrySchema.safeParse(form);
    if(!result.success){setError('Isi tanggal dan aktivitas yang valid.');return}
    if(source){
      const originalDate=source.data.entries.find(row=>row.id===form.id)?.date??legacy.find(row=>row.legacyKey===form.legacyKey)?.date??form.date;
      if(projectStart&&form.date!==originalDate){
        const target=projectEnd&&form.date===projectEnd?maxWeek:logbookWeekForDate(form.date,projectStart);
        if(target!==source.data.week||projectEnd&&form.date>projectEnd){setError('Tanggal perubahan harus berada pada minggu asal catatan.');return}
      }
      const entries=source.data.entries.some(row=>row.id===form.id)?source.data.entries.map(row=>row.id===form.id?result.data:row):[result.data,...source.data.entries];
      void saveChange(source,entries,'Catatan Log Book disimpan.');return;
    }
    const target=projectEnd&&form.date===projectEnd?maxWeek:projectStart?logbookWeekForDate(form.date,projectStart):week;
    if(target===undefined||target>maxWeek||(projectEnd&&form.date>projectEnd)){setError('Tanggal berada di luar periode proyek. Pilih tanggal yang sesuai dengan linimasa.');return}
    setPendingAdd({entry:result.data,week:target});
  }
  async function confirmAdd(){
    if(!pendingAdd||busy)return;
    setBusy(true);setError('');
    try{
      const origin=await logbook.loadOrigin(pendingAdd.week);
      if(origin.version?!historyEditable:!canCreate)throw new Error('Tidak memiliki izin menyimpan pada minggu ini.');
      if(origin.data.entries.length>=logbookLimit)throw new Error('Batas catatan minggu ini tercapai.');
      await saveChange(origin,[pendingAdd.entry,...origin.data.entries],'Catatan Log Book disimpan.',origin.data.legacyDeleted,pendingAdd.week>logbook.latestWeek?pendingAdd.week:undefined);
    }catch(error){setError((error as Error).message);setBusy(false)}
  }
  async function deleteRow(){
    if(!remove||busy||!deleteEditable||!allowed(remove,'delete')||logbook.historyLoading||logbook.historyError)return;
    setBusy(true);setError('');
    try{
      const origin=await logbook.loadOrigin(remove.originWeek??week);
      const deleted=remove.legacyKey?[...new Set([...(origin.data.legacyDeleted??[]),remove.legacyKey])]:origin.data.legacyDeleted;
      await saveChange(origin,origin.data.entries.filter(row=>row.id!==remove.id),'Catatan Log Book dihapus.',deleted);
    }catch(error){setError((error as Error).message);setBusy(false)}
  }  async function processWorkbook(file?:File){
    if(!logbook.record||busy)return;
    setBusy(true);setError('');
    try{
      if(file){
        const result=await importLogbook(file,logbook.record.data);
        await logbook.save(result.entries);
        notify(result.count+' catatan Log Book diimpor.');onSaved?.();
      }else await exportLogbook(logbook.record.data,sorted);
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  async function attach(files:File[]){
    if(!form||!files.length||fileBusy)return;
    setFileBusy(true);setError('');
    try{
      const result=await readLogFiles(files,form.files??[]);
      setForm(current=>current?.id===form.id?{...current,files:result}:current);
    }catch(e){setError((e as Error).message)}
    finally{setFileBusy(false)}
  }
  const formTitle=form&&source?'Ubah Log':'Tambah Log';
  return <UiCard layout="existing" className="panel weekly-logbook" aria-labelledby={headingId}>
    <UiCardHeader as="div" layout="existing" className="table-heading spaced"><div><h2 id={headingId}>{title}</h2></div>
      {logbook.record&&<div className="heading-actions">
        <ActionMenu label="Excel" icon={<FormatIcon format="Excel"/>} disabled={busy||!!form} items={[
          {id:'export',label:'Ekspor Excel',icon:<FormatIcon format="Excel"/>,run:()=>void processWorkbook()},
          ...(editable?[{id:'import',label:'Impor Excel',icon:<FileUp size={15}/>,run:()=>importInput.current?.click()}]:[]),
        ]}/>
        {canCreate||editable?<><input data-slot="file-input" ref={importInput} hidden type="file" accept=".xlsx" disabled={busy||!!form} aria-label="Impor Log Book Excel" onChange={event=>{
          const file=event.target.files?.[0];event.target.value='';if(file)void processWorkbook(file);
        }}/>
        <Button className="button primary" disabled={busy||!!form} onClick={add}><Plus size={16}/> Tambah Log</Button></>:null}
      </div>}
    </UiCardHeader>
    <UiCardContent layout="existing">{form&&<form className="padded logbook-edit" onSubmit={submit}>
      <h3>{formTitle}{source?' (Minggu asal '+source.data.week+')':''}</h3>
      <div className="field-grid space-top">
        <label><FieldLabel label="Tanggal" required/><DateInput label="Tanggal" required value={form.date} onValue={date=>setForm({...form,date})}/></label>
        <label className="span-full"><FieldLabel label="Aktivitas" required/><TextInput required autoFocus placeholder="Uji integrasi portal" value={form.activity} maxLength={2000} onChange={e=>setForm({...form,activity:e.target.value})}/></label>
        <label className="span-full">WBS Terkait<SearchableSelect label="WBS Terkait" value={form.wbsUid??''} emptyLabel="Tidak terkait WBS" legacyLabel={[form.wbsCode,form.wbsName,form.wbsUid].filter(Boolean).join(' ')} options={[{id:'',label:'Tidak terkait WBS'},...wbs.map(item=>({id:item.uid,label:item.code+' '+item.name}))]} onChange={uid=>{const option=wbs.find(item=>item.uid===uid);setForm({...form,wbsUid:option?.uid,wbsCode:option?.code,wbsName:option?.name})}}/></label>
        <label className="span-full">Catatan<Textarea rows={3} placeholder="12 skenario lulus, satu temuan ditindaklanjuti." value={form.result} maxLength={2000} onChange={e=>setForm({...form,result:e.target.value})}/></label>
        <div className="span-full">
          <label className="logbook-upload-zone" onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();if(!busy&&!fileBusy&&(form.files?.length??0)<3)void attach(Array.from(event.dataTransfer.files));}}>
            <FileUp size={23} aria-hidden="true"/><strong>Lampiran File</strong><span>Seret file ke sini atau klik untuk memilih</span><input data-slot="file-input" type="file" aria-label="Lampiran File" multiple disabled={fileBusy||busy||(form.files?.length??0)>=3} onChange={event=>{
            void attach(Array.from(event.target.files??[]));event.target.value='';
          }}/></label>
          <small className="muted">Maksimal 3 file per catatan, 2 MB per file.</small>
          <div className="logbook-files">{form.files?.map(file=><div className="split" key={file.id}>
            <button type="button" className="table-link" onClick={()=>downloadLogFile(file)}>{file.name}</button>
            <UiButton type="button" className="icon-button" disabled={fileBusy||busy} aria-label={'Lepas '+file.name} onClick={()=>setForm({...form,files:form.files?.filter(item=>item.id!==file.id)})}><X size={14}/></UiButton>
          </div>)}</div>
        </div>
        {error&&<div className="span-full"><ErrorBox message={error}/></div>}
      </div>
      <div className="heading-actions space-top"><Button className="button" type="button" disabled={busy||fileBusy} onClick={()=>{setForm(null);setSource(null);setError('')}}>Batal</Button><Button className="button primary" disabled={busy||fileBusy}>{busy?'Menyimpan…':'Simpan catatan'}</Button></div>
    </form>}
    {logbook.error?<div className="padded"><ErrorBox message={logbook.error}/><Button className="button" onClick={logbook.reload}>Muat ulang Log Book</Button></div>
    :logbook.record?<> {logbook.historyLoading&&<p className="padded muted" role="status">Memuat riwayat issue...</p>}{logbook.historyError&&<ErrorBox message={'Riwayat issue belum dimuat: '+logbook.historyError}/>}<DataTable hideSearchScope rows={sorted} columns={table} rowKey={row=>(row.originWeek??week)+':'+row.id} empty="Belum ada aktivitas yang sesuai."/> </> :<p className="padded muted" role="status">Memuat Log Book…</p>}
    {error&&!form&&<div className="padded"><ErrorBox message={error}/><Button className="button" onClick={()=>{setError('');logbook.reload()}}>Muat ulang Log Book</Button></div>}
    {pendingAdd&&<Dialog title="Konfirmasi catatan baru" close={()=>{if(!busy)setPendingAdd(null)}}><div className="fields">
      <p>Minggu tujuan: <strong>{pendingAdd.week}</strong></p>
      {pendingAdd.week>logbook.latestWeek?<div className="fields"><p>W{pendingAdd.week}: Catatan Minggu Ini</p><p>W{pendingAdd.week-1}: Catatan Minggu Sebelumnya</p><p>W{logbook.latestWeek}: {pendingAdd.week===logbook.latestWeek+1?'menjadi minggu sebelumnya':'tetap tersedia dalam riwayat lebih lama'}. Tidak ada data yang dipindah atau dihapus.</p></div>:<p>Tidak ada pergantian minggu terbaru. Catatan tersimpan pada minggu tujuan.</p>}
      <dl><dt>Tanggal</dt><dd>{dateLabel(pendingAdd.entry.date)}</dd><dt>Aktivitas</dt><dd>{pendingAdd.entry.activity}</dd><dt>WBS Terkait</dt><dd>{pendingAdd.entry.wbsName||'-'}</dd><dt>Catatan</dt><dd>{pendingAdd.entry.result||'-'}</dd><dt>Lampiran File</dt><dd>{pendingAdd.entry.files?.map(file=>file.name).join(', ')||'-'}</dd></dl>
      {error&&<ErrorBox message={error}/>}<div className="heading-actions"><Button disabled={busy} onClick={()=>setPendingAdd(null)}>Batal</Button><Button className="button primary" disabled={busy} onClick={()=>void confirmAdd()}>Simpan catatan</Button></div>
    </div></Dialog>}
    {remove&&<ConfirmDialog title="Hapus catatan" object={remove.activity} consequence={'Catatan akan dihapus dari Log Book minggu '+(remove.originWeek??week)+'.'} confirmLabel="Hapus catatan" deleteAction pending={busy} error={error} onConfirm={()=>void deleteRow()} onCancel={()=>{if(!busy)setRemove(null)}}/>}</UiCardContent>
  </UiCard>;
}
