import {SafeDocumentLogo} from './safe-document-logo';
import { PaperFacts } from './paper-facts';
import { participantGroups, participantNames } from '../../../packages/shared/document-workflow';
import { useDocumentLogo } from './document-branding';
import { defaultDocumentLogo } from './document-logo';
import { DownloadMenu } from './download-menu';
import { FileText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { momCustomerApprovals, momApprovalSignatureKey, type MomData } from '../../../packages/shared/mom-sample';
import { downloadMomWord, momWordFileName } from './assistant-mom-word';
import { Outcome } from './mom-editors';
import { Button, dateLabel, ErrorBox } from './ui';

type Input=[key:string,label:string,type?:string];
type MomDocumentData=MomData & {projectId?:string;logo?:string;photos?:string[];signatures?:Record<string,string>};
type MomProjectFacts={name:string;code:string;customer:string};

export const momSteps: {title:string;fields:Input[]}[] = [
  {title:'Informasi Dokumen',fields:[['numberMode','Penomoran','select:Otomatis,Manual'],['number','Nomor notulen'],['place','Tempat'],['date','Tanggal rapat','date'],['purpose','Tujuan rapat','textarea']]},
  {title:'Waktu & media',fields:[['start','Waktu mulai','time'],['end','Waktu selesai','time'],['location','Lokasi luring'],['online','Tautan daring','url']]},
  {title:'Peserta',fields:[['internal','Pihak internal'],['customer','Pihak pelanggan'],['attendees','Peserta, satu nama per baris','textarea']]},
  {title:'Lampiran foto',fields:[['columns','Foto per baris','select:1,2,3']]},
  {title:'Hasil rapat',fields:[['previous','Hasil Rapat Sebelumnya','textarea'],['result','Hasil Rapat Saat Ini','textarea']]},
  {title:'Tindak lanjut',fields:[]},
  {title:'Catatan revisi',fields:[['revisionDate','Batas pengajuan','date'],['revisionMode','Teks standar','select:Tampilkan,Sembunyikan'],['revisionNote','Catatan khusus','textarea']]},
  {title:'Penandatanganan',fields:[['writer','Notulis'],['writerTitle','Jabatan notulis'],['manager','Penyetuju internal'],['managerTitle','Jabatan penyetuju']]},
  {title:'Persetujuan pelanggan',fields:[['approval','Blok persetujuan','select:Tampilkan,Sembunyikan']]},
  {title:'Penutup',fields:[['closing','Kalimat penutup','textarea']]},
];

export function momNumber(fields:Record<string,string>){
  return fields.number||'';
}

export function MomDocumentContents({data,project}:{data:MomDocumentData;project?:MomProjectFacts}){
  const f=data.fields;
  const modern=f.issued!=='true'||f.momLayout==='modern-v2';
  const historical=f.issued==='true'&&f.momLayout!=='modern'&&f.momLayout!=='modern-v2';
  const approvals=f.approval==='Tampilkan'?momCustomerApprovals(data):[];
  const photos=data.photos??[];
  const customer=f.customer||f.company;
  const number=momNumber(f);
  const photoColumns=Math.max(1,Math.min(3,Math.round(Number(f.columns)||2)));
  const photoRows=Array.from({length:Math.ceil(photos.length/photoColumns)},(_,index)=>photos.slice(index*photoColumns,(index+1)*photoColumns));
  const formatted=(value?:string)=>value?dateLabel(value):'-';
  const narrative=(label:string,value?:string)=><div className="mom-result" data-document-text><h4 data-keep-with-next>{label}</h4><p className="pre-wrap">{value?.trim()?value:'-'}</p></div>;
  const footer=<footer className="paper-footer" data-document-text style={{gridColumn:'1 / -1',marginTop:8}}>
    <p className="pre-wrap"><strong>Alamat:</strong> {f.address||'-'}</p>
    <p className="pre-wrap"><strong>Kontak:</strong> {f.contact||'-'}</p>
  </footer>;
  return <>
    <header className="document-letterhead">
      {data.logo!==''&&<SafeDocumentLogo className="paper-logo" logo={data.logo??defaultDocumentLogo} alt="Logo dokumen"/>}
      <h2>Notulen Rapat</h2>
      <p className="document-number">{number||(f.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')}</p>
    </header>
    <section className="paper-section">
      <h3 data-keep-with-next>Informasi Dokumen</h3>
      <PaperFacts rows={[['Tempat',f.place||'-'],['Tanggal rapat',formatted(f.date)]]}/>
    </section>
    <section className="paper-section">
      <h3 data-keep-with-next>Informasi Proyek</h3>
      {data.projectId?<PaperFacts rows={[
        ['Proyek',f.projectName||project?.name||'-'],
        ['Nomor proyek',f.projectNo||project?.code||data.projectId],
        ['Pelanggan proyek',f.projectCustomer||project?.customer||'-'],
      ]}/>:<p>Rapat Umum / Tidak terkait proyek</p>}
    </section>
    <section className="paper-section" data-document-text><h3 data-keep-with-next>Tujuan Rapat</h3><p className="pre-wrap">{f.purpose?.trim()?f.purpose:'-'}</p></section>
    <section className="paper-section">
      <h3 data-keep-with-next>Waktu &amp; media</h3>
      <PaperFacts rows={[['Waktu mulai',f.start],['Waktu selesai',f.end],['Lokasi luring',f.location],['Tautan daring',f.online]]}/>
    </section>
    <section className="paper-section">
      <h3 data-keep-with-next>Peserta</h3>
      <PaperFacts rows={[['Pihak internal',f.internal],['Pihak pelanggan',customer]]}/>
      {participantGroups.map(({key,label})=>{
        // Legacy participant entries may include duplicate pasted names. Keep
        // distinct groups (meaningful roles) while showing each group once.
        const names=[...new Map(participantNames(f[key]).map(name=>[name.toLocaleLowerCase('id'),name])).values()];
        if(key==='attendees'&&!names.length)return null;
        return <div key={key}><h4 data-keep-with-next>{label}</h4>
          {names.length?<ul className="mom-paper-attendees" style={{marginBlock:".2rem .35rem",paddingInlineStart:"1.25rem"}}>{names.map((name,index)=><li key={name+index}>{name}</li>)}</ul>:<p>-</p>}
        </div>;
      })}
    </section>
    <section className="paper-section">
      <h3 data-keep-with-next>Lampiran foto</h3>
      {photoRows.length?photoRows.map((row,index)=><div className="paper-photos" key={index}
        style={{gridTemplateColumns:'repeat('+photoColumns+',minmax(0,1fr))'}}>{row.map((src,column)=>
          <img src={src} alt={'Foto rapat '+(index*photoColumns+column+1)} key={column}/>)}</div>):<p>Belum ada lampiran foto.</p>}
    </section>
    <section className="paper-section">
      <h3 data-keep-with-next>Hasil rapat</h3>
      {(['previous','result'] as const).map((key,index)=><div className="mom-result" key={key} data-document-text>
        <h4 data-keep-with-next>{index===0?'Hasil Rapat Sebelumnya':'Hasil Rapat Saat Ini'}</h4>
        {f[key]?.trim()?<Outcome value={f[key]} plain={f[key+'Format']==='plain'}/>:<p>-</p>}
      </div>)}
    </section>
    <section className="paper-section">
      <h3 data-keep-with-next>Tindak lanjut</h3>
      {data.followups.length?<table className="space-top mom-paper-followups">
        <thead><tr><th>Pihak</th><th>Uraian</th><th>PIC</th><th>Tenggat</th></tr></thead>
        <tbody>{data.followups.map(row=><tr key={row.id}><td>{row.side||'-'}</td><td><div data-document-text><p className="pre-wrap">{row.note||'-'}</p></div></td><td>{row.pic||'-'}</td><td>{formatted(row.due)}</td></tr>)}</tbody>
      </table>:<p>Belum ada tindak lanjut.</p>}
    </section>
    {!modern?<section className="paper-section">
      <h3 data-keep-with-next>Catatan revisi</h3>
      <PaperFacts rows={[['Batas pengajuan',formatted(f.revisionDate)]]}/>
      {f.revisionMode==='Tampilkan'&&f.revisionDate&&<p>Mohon sampaikan koreksi atas notulen ini paling lambat {formatted(f.revisionDate)}.</p>}
      {narrative('Catatan khusus',f.revisionNote)}
    </section>:<section className="paper-section mom-modern-revision" data-document-text>
      <h3 data-keep-with-next>Catatan revisi</h3>
      {f.revisionDate&&<p><strong>Batas pengajuan: </strong>{formatted(f.revisionDate)}</p>}
      {f.revisionMode==='Tampilkan'&&f.revisionDate&&<p>Mohon sampaikan koreksi atas notulen ini paling lambat {formatted(f.revisionDate)}.</p>}
      {f.revisionNote?.trim()&&<p className="pre-wrap"><strong>Catatan khusus: </strong>{f.revisionNote}</p>}
      {!f.revisionDate&&!f.revisionNote?.trim()&&<p>Belum ada catatan revisi.</p>}
    </section>}
    {!historical&&f.closing?.trim()&&<section className={"paper-section"+(modern?" mom-modern-closing":"")} data-document-text>{!modern&&<h3 data-keep-with-next>Penutup</h3>}<p className="pre-wrap">{f.closing}</p></section>}
    <section className={'paper-section'+(modern?' mom-modern-signing':'')}>
      <h3 data-keep-with-next>Penandatanganan</h3>
      {historical&&<>{narrative('Kalimat penutup',f.closing)}<PaperFacts rows={[['Tanggal penutup',formatted(f.signDate)]]}/></>}
      <SignaturePreview signers={[{key:'writer',label:'Notulis',title:f.writerTitle},{key:'manager',label:'Penyetuju internal',title:f.managerTitle}]} data={data} modern={modern}>{historical&&!approvals.length&&footer}</SignaturePreview>
    </section>
    {approvals.map((entry,index)=><section className={'paper-section'+(modern?' mom-modern-signing mom-modern-approval':'')} key={entry.id}>
      <h3 data-keep-with-next>{entry.label||'Persetujuan pelanggan'}</h3>
      <SignaturePreview signers={[
        {key:momApprovalSignatureKey(entry.id,1),label:'Penyetuju pelanggan 1',name:entry.approver1},
        {key:momApprovalSignatureKey(entry.id,2),label:'Penyetuju pelanggan 2',name:entry.approver2}
      ]} data={data} modern={modern}>{historical&&index===approvals.length-1&&footer}</SignaturePreview>
    </section>)}
  </>;
}

function SignaturePreview({signers,data,children,modern=false}:{signers:{key:string;label:string;title?:string;name?:string}[];data:MomDocumentData;children?:ReactNode;modern?:boolean}){
  return <div className={"signature-preview"+(modern?" mom-modern-signatures":"")}>{signers.map(({key,label,title,name})=><div key={key}>
    <p><strong>{label}</strong></p>
    <div className="paper-signature-space">{data.signatures?.[key]&&<img src={data.signatures[key]} alt={'Tanda tangan '+label}/>}</div>
    <p className={modern?"mom-signature-name":undefined}>{(name??data.fields[key])||'-'}</p>{title&&<p>{title}</p>}
  </div>)}{children}</div>;
}
export function AssistantMomFile({mom}:{mom:MomData}){
  const logo=useDocumentLogo();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function download(){
    setBusy(true);setError('');
    try{await downloadMomWord(mom,logo)}
    catch(error){setError('Unduhan gagal. '+(error as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="assistant-mom-file">
    <div className="assistant-mom-file-title"><FileText size={16}/> <strong>{momWordFileName}</strong></div>
    <DownloadMenu available={['Word']} busy={busy} download={()=>void download()}/>
    {error&&<ErrorBox message={error}/>}
  </div>;
}
