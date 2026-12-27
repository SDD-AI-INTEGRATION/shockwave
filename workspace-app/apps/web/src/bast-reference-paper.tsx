import {SafeDocumentLogo} from './safe-document-logo';
import type {BastDraft,BastFields,BastKind} from './bast-templates';
import {percentLabel,verificationComparison,currencyLabel,terbilang} from './bast-templates';
import {parseRupiahInput} from '../../../packages/shared/money';
import {bastTableSpecs,parsedBastRows,sourceHasTable} from './bast-source-layouts';
import {dateLabel} from './ui';
import {useDocumentLogo} from './document-branding';
import './bast-reference-paper.css';

// Only types represented by the supplied source documents are rendered here.
// Existing BA categories and document IDs are unchanged.
const sourceKinds:BastKind[]=[
  'bast1','progress100','laporan100','parsial','ceklis','tescom','trainingInfra','manualBook',
  'sit','uat','golive','pekerjaan','onboarding','sla',
  'monitoring','monitoringTkdn','verifikasi','capaianTkdn',
];
export const hasBastSourceLayout=(kind:BastKind)=>sourceKinds.includes(kind);
const shown=(value?:string)=>value?.trim()||'—';
const date=(value?:string)=>value?dateLabel(value):'—';
const line=(...items:(string|undefined)[])=>items.filter(Boolean).join(' · ');
type Props={kind:BastKind;draft:BastDraft;showLogo:boolean;savedLogo?:string};

function Intro({f}:{f:BastFields}){
  return <p>Pada hari ini, <strong>{date(f.date)}</strong>, para pihak yang bertanda tangan di bawah ini
    melaksanakan kegiatan terkait pekerjaan <strong>{shown(f.work)}</strong>{f.location?' di '+f.location:''}.</p>;
}

type BaHeaderVariant='infrastructure'|'managed'|'software'|'compliance';
function SourceHeader({f,title,logo,showLogo,compact=false,subtitle,variant='compliance'}:{
  f:BastFields;title:string;logo:string;showLogo:boolean;compact?:boolean;subtitle?:string;variant?:BaHeaderVariant;
}){
  if(compact)return <header className="ba-source-title">
    <h2>BERITA ACARA</h2><h3>{title}</h3><h3>PEKERJAAN {shown(f.work).toUpperCase()}</h3><div className="ba-source-blue-rule"/>
  </header>;
  if(variant==='infrastructure')return <header className="ba-source-heading ba-source-heading-infrastructure">
    {showLogo&&<SafeDocumentLogo className="paper-logo" logo={logo} alt="Logo dokumen"/>}
    <table className="ba-source-infrastructure-header" aria-label="Identitas berita acara pekerjaan"><tbody>
      <tr><th rowSpan={3} className="ba-source-infra-project">{shown(f.work).toUpperCase()}</th>
        <th>Berita Acara</th><td className="ba-source-infra-colon">:</td><td>{title.replace(/^BERITA ACARA\s*/i,'')}</td></tr>
      <tr><th>Tanggal</th><td className="ba-source-infra-colon">:</td><td>{date(f.date)}</td></tr>
      <tr><th>Nomor</th><td className="ba-source-infra-colon">:</td><td>{shown(f.documentNumber)}</td></tr>
      <tr><th>LOKASI: {shown(f.location)}</th><th>Lampiran</th><td className="ba-source-infra-colon">:</td><td>{shown(f.attachments)}</td></tr>
    </tbody></table>
  </header>;
  if(variant==='managed')return <header className="ba-source-heading ba-source-heading-managed">
    {showLogo&&<SafeDocumentLogo className="paper-logo" logo={logo} alt="Logo dokumen"/>}
    <table className="ba-source-managed-header" aria-label="Identitas berita acara layanan"><tbody>
      <tr><th className="ba-source-managed-project">{shown(f.work).toUpperCase()}</th>
        <th className="ba-source-managed-type">{title.toUpperCase()}
          {f.periodLabel&&<span>PERIODE {f.periodLabel}</span>}</th></tr>
      <tr><td>LOKASI: {shown(f.location)}</td><td>
        {f.documentNumber&&<div>Nomor BA: {f.documentNumber}</div>}
        <div>SPK No: {shown(f.spk)} {f.spkDate?'tanggal '+date(f.spkDate):''}</div>
        <div>PKS No: {shown(f.pks)} {f.pksDate?'tanggal '+date(f.pksDate):''}</div>
      </td></tr>
    </tbody></table>
  </header>;
  if(variant==='software')return <header className="ba-source-heading ba-source-heading-software">
    {showLogo&&<SafeDocumentLogo className="paper-logo" logo={logo} alt="Logo dokumen"/>}
    <table className="ba-source-software-header" aria-label="Identitas berita acara aplikasi"><tbody>
      <tr><th>{title.toUpperCase()}</th><td rowSpan={2}>
        <div>SPK: {shown(f.spk)}</div>
        <div>Tanggal SPK: {date(f.spkDate)}</div>
        {f.attachments&&<p>Lampiran: {f.attachments}</p>}
      </td></tr>
      <tr><td>Nama Proyek: {shown(f.work)}</td></tr>
    </tbody></table>
  </header>;
  return <header className="ba-source-heading ba-source-heading-compliance">
    {showLogo&&<SafeDocumentLogo className="paper-logo" logo={logo} alt="Logo dokumen"/>}
    <table className="ba-source-heading-grid" aria-label="Identitas laporan monitoring/verifikasi"><tbody>
      <tr><td>
        <strong>{shown(f.work).toUpperCase()}</strong>
        <p>PEKERJAAN: {shown(f.work)}</p><p>LOKASI: {shown(f.location)}</p>
      </td><td><strong>{title.toUpperCase()}</strong>
        {subtitle&&<p>{subtitle}</p>}
        <p>Tanggal: {date(f.date)}</p>
        <p>Lampiran: {shown(f.attachments)}</p>
        {f.periodLabel&&<p>Periode: {f.periodLabel}</p>}
        {f.documentNumber&&<p>No. Dokumen: {f.documentNumber}</p>}
        {f.spk&&<p>SPK No: {f.spk}</p>}
      </td></tr>
    </tbody></table>
  </header>;
}
type Signer={label:string;organization:string;name:string;role:string};
function signatures(f:BastFields,kind:BastKind):Signer[]{
  const customer={label:kind==='ceklis'?'Pemberi tugas':'PIHAK PERTAMA',organization:shown(f.customer),name:shown(f.customerSigner),role:shown(f.customerRole)};
  const consultant={label:'Konsultan pengawas',organization:shown(f.consultant),name:shown(f.consultantSigner),role:shown(f.consultantRole)};
  const provider={label:kind==='ceklis'||kind==='tescom'?'Kontraktor Pelaksana':kind==='laporan100'||kind==='progress100'?'Kontraktor Pelaksana':'PIHAK KEDUA',
    organization:shown(f.provider),name:shown(f.providerSigner),role:shown(f.providerRole)};
  if(['monitoring','monitoringTkdn','verifikasi','capaianTkdn'].includes(kind))return [{...provider,label:'Penyedia Barang dan/atau Jasa'}];
  if(['ceklis','tescom'].includes(kind))return [customer,consultant,provider];
  if(['laporan100','progress100','parsial'].includes(kind))return [provider,consultant];
  if(kind==='bast1')return [provider,customer];
  return [customer,provider];
}
function Signatures({f,kind}:{f:BastFields;kind:BastKind}){
  const people=signatures(f,kind);
  return <section className="ba-source-signatures">
    <p className="ba-source-sign-date">{shown(f.city)}, {date(kind==='ceklis'?f.signatureDate||f.date:f.date)}</p>
    <table aria-label="Penanda tangan berita acara" className="ba-source-sign-table"><tbody>
      <tr>{people.map((person,i)=><td key={i}><strong>{person.label}</strong><div>{person.organization}</div></td>)}</tr>
      <tr data-export-row-height="84">{people.map((_,i)=><td className="ba-source-sign-space" key={i}/>)}</tr>
      <tr>{people.map((person,i)=><td key={i}><strong><u>{person.name}</u></strong><div>{person.role}</div></td>)}</tr>
    </tbody></table>
    {f.additionalSigners&&<div className="ba-source-approval"><strong>Mengetahui dan menyetujui</strong><p className="pre-wrap">{f.additionalSigners}</p></div>}
  </section>;
}
function CommonParties({f,withConsultant=false}:{f:BastFields;withConsultant?:boolean}){
  return <div className="ba-source-parties">
    <p><strong>I.</strong> {shown(f.customer)} — {shown(f.customerSigner)} ({shown(f.customerRole)}), selanjutnya sebagai <strong>Pihak Pertama</strong>.</p>
    {withConsultant&&<p><strong>II.</strong> {shown(f.consultant)} — {shown(f.consultantSigner)} ({shown(f.consultantRole)}), sebagai <strong>Konsultan Pengawas</strong>.</p>}
    <p><strong>{withConsultant?'III.':'II.'}</strong> {shown(f.provider)} — {shown(f.providerSigner)} ({shown(f.providerRole)}), selanjutnya sebagai <strong>Pihak Kedua</strong>.</p>
  </div>;
}
function ReferenceTable({kind,f}:{kind:BastKind;f:BastFields}){
  const spec=bastTableSpecs[kind];
  if(!spec||kind==='ceklis'||(!sourceHasTable(kind)&&!f.tableRows.trim()))return null;
  const original=f.tableRows.split(/\r?\n/).filter(line=>line.trim());
  const legacySit=kind==='sit'&&original.every(line=>line.split('|').length===4);
  const parsed=parsedBastRows(f.tableRows,spec.columns.length).filter(row=>row.some(cell=>cell.trim()));
  const rows=legacySit?parsed.map(row=>['Modul belum diisi',...row.slice(0,4)]):parsed;
  const shownRows=rows.length?rows:kind==='sla'?[
    ['Total SLA tercapai '+(f.periodLabel||'periode laporan'),'—'],
    ['SLA Final','—'],
  ]:[];
  return <section className="ba-source-table-section">
    <h4>{sourceHasTable(kind)?spec.heading:'Lampiran rincian tabel dari draf sebelumnya'}</h4>
    <table className="ba-source-data-table" aria-label={spec.heading}>
      <thead><tr>{(kind==='sit'?spec.columns.slice(1):spec.columns).map((h,i)=><th key={i} scope="col">{h}</th>)}</tr></thead>
      <tbody>{shownRows.length?shownRows.map((cells,i)=>{
        if(kind==='sit'){
          const previous=i?shownRows[i-1][0]:'';
          return <>{(i===0||cells[0]!==previous)&&<tr key={'group-'+i} className="ba-source-group-row"><th colSpan={4}>{shown(cells[0])}</th></tr>}
            <tr key={'script-'+i}>{cells.slice(1).map((cell,j)=><td key={j}>{shown(cell)}</td>)}</tr></>;
        }
        return <tr key={i}>{cells.map((cell,j)=><td key={j}>{shown(cell)}</td>)}</tr>;
      }):
        <tr>{(kind==='sit'?spec.columns.slice(1):spec.columns).map((_,i)=><td key={i} className="ba-source-empty-cell">—</td>)}</tr>}</tbody>
    </table>
  </section>;
}
const checklistGroups=[
  ['A','PEKERJAAN KOMUNIKASI TELEPON'],
  ['B','PEKERJAAN KOMUNIKASI DATA LAN'],
  ['C','PEKERJAAN INSTALASI TATA SUARA'],
  ['D','PEKERJAAN INSTALASI VOIP IP PHONE'],
] as const;
function ChecklistPaper({f}:{f:BastFields}){
  const raw=f.tableRows.split(/\r?\n/).filter(line=>line.trim());
  const legacy=raw.some(row=>row.split('|').length===6);
  const rows=raw.map(row=>{
    const cells=row.split('|').map(cell=>cell.trim());
    return cells.length===6?['A',cells[0],cells[1],cells[2],'unit',cells[3],'unit',cells[4],'',cells[5]]:
      [...cells.slice(0,10),...Array(Math.max(0,10-cells.length)).fill('')];
  });
  const groups=checklistGroups.map(([code,title])=>({code,title,rows:rows.filter(row=>row[0].toUpperCase()===code)}));
  const others=rows.filter(row=>!checklistGroups.some(([code])=>row[0].toUpperCase()===code));
  return <div className="ba-source ba-source-checklist">
    <SourceHeader f={f} title="CEK LIST JARINGAN IT, INTERNET, IP PHONE DAN SOUND SYSTEM" logo="" showLogo={false} compact/>
    <p>Pada hari ini <strong>{date(f.date)}</strong>, telah dilaksanakan cek list jaringan IT, internet, IP Phone, dan Sound System
      untuk pekerjaan <strong>{shown(f.work)}</strong>{f.location?' di '+f.location:''}. Adapun item pekerjaan yang diperiksa adalah:</p>
    <table className="ba-source-checklist-table" aria-label="Cek list jaringan IT, internet, IP Phone dan Sound System">
      <colgroup><col style={{width:'5%'}}/><col style={{width:'36%'}}/><col style={{width:'7%'}}/><col style={{width:'7%'}}/>
        <col style={{width:'7%'}}/><col style={{width:'7%'}}/><col style={{width:'7%'}}/><col style={{width:'9%'}}/><col style={{width:'15%'}}/></colgroup>
      <thead>
        <tr><th rowSpan={2}>No.</th><th rowSpan={2}>URAIAN PEKERJAAN</th><th colSpan={2}>Volume BQ</th>
          <th colSpan={2}>Vol Terpasang</th><th colSpan={2}>Keterangan</th><th rowSpan={2}>Keterangan</th></tr>
        <tr><th>Unit</th><th>Satuan</th><th>Unit</th><th>Satuan</th><th>Diterima</th><th>Tidak Diterima</th></tr>
      </thead>
      <tbody>
        {groups.map(group=><FragmentGroup key={group.code} code={group.code} title={group.title} rows={group.rows}/>)}
        {others.length>0&&<FragmentGroup code="E" title={legacy?'DATA CEKLIS DARI DRAF SEBELUMNYA':'PEKERJAAN LAINNYA'} rows={others}/>}
      </tbody>
    </table>
    {f.attachments&&<p className="ba-source-small">Lampiran/catatan: {f.attachments}</p>}
    <section data-document-page-break className="ba-source-checklist-confirmation">
      <SourceHeader f={f} title="CEK LIST JARINGAN IT, INTERNET, IP PHONE DAN SOUND SYSTEM" logo="" showLogo={false} compact/>
      <p>Berdasarkan hasil cek list atas pekerjaan tersebut, hasil yang telah diperiksa dapat diterima dan digunakan
        sebagaimana mestinya sepanjang seluruh butir memenuhi kriteria penerimaan yang disepakati.</p>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <p>Demikian Berita Acara ini dibuat dan ditandatangani di {shown(f.city)} pada tanggal tersebut di atas untuk dipergunakan sebagaimana mestinya.</p>
      <Signatures f={f} kind="ceklis"/>
    </section>
  </div>;
}
function FragmentGroup({code,title,rows}:{code:string;title:string;rows:string[][]}){
  return <>
    <tr className="ba-source-group-row"><th scope="row">{code}</th><th colSpan={8}>{title}</th></tr>
    {rows.length?rows.map((row,i)=><tr key={i}>{row.slice(1,10).map((cell,j)=><td key={j}>{shown(cell)}</td>)}</tr>):
      <tr className="ba-source-blank-row">{Array.from({length:9},(_,i)=><td key={i}> </td>)}</tr>}
  </>;
}

function ComplianceIdentity({f}:{f:BastFields}){
  return <table className="ba-source-person"><tbody>
    <tr><th>Nama</th><td>: {shown(f.providerSigner)}</td></tr>
    <tr><th>Jabatan</th><td>: {shown(f.providerRole)}</td></tr>
    <tr><th>Perusahaan</th><td>: {shown(f.provider)}</td></tr>
    <tr><th>Alamat</th><td>: {shown(f.address)}</td></tr>
  </tbody></table>;
}
function MonitoringPaper({kind,f,logo,showLogo}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean}){
  const subject=kind==='monitoringTkdn'?'TKDN':'PDN';
  const title='LAPORAN MONITORING CAPAIAN '+subject;
  return <div className={'ba-source ba-source-compliance ba-source-monitoring-'+subject.toLowerCase()}>
    <h2 className="ba-source-section-title">{title}</h2>
    <SourceHeader f={f} title={title} logo={logo} showLogo={showLogo}/>
    <p>Pada hari ini <strong>{date(f.date)}</strong>, kami yang bertanda tangan di bawah ini:</p>
    <ComplianceIdentity f={f}/>
    <p>Dengan ini menyatakan telah dilakukan Monitoring Capaian {subject} untuk
      pekerjaan <strong>{shown(f.work)}</strong> oleh <strong>{shown(f.provider)}</strong>,
      maka diperoleh hasil sebagai berikut:</p>
    <ol className="ba-source-alpha">
      <li>Nilai {subject} komitmen sebesar <strong>{percentLabel(f.commitment)}</strong>.</li>
      <li>Pada saat progres pekerjaan <strong>{percentLabel(f.progress)}</strong>,
        maka nilai {subject} capaian sementara sebesar <strong>{percentLabel(f.interim)}</strong>.</li>
    </ol>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Laporan ini dibuat dan ditandatangani di {shown(f.city)}
      pada tanggal tersebut di atas dalam rangkap secukupnya untuk dipergunakan seperlunya.</p>
    <Signatures f={f} kind={kind}/>
  </div>;
}
function VerificationPaper({kind,f,logo,showLogo}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean}){
  const subject=kind==='capaianTkdn'?'TKDN':'PDN';
  const title='PERNYATAAN VERIFIKASI AKHIR '+subject;
  return <div className={'ba-source ba-source-compliance ba-source-verification-'+subject.toLowerCase()}>
    <h2 className="ba-source-section-title">{title}</h2>
    <SourceHeader f={f} title={title} logo={logo} showLogo={showLogo}/>
    <p>Pada hari ini <strong>{date(f.date)}</strong>, yang bertanda tangan di bawah ini:</p>
    <ComplianceIdentity f={f}/>
    <p>Dengan ini menyatakan:</p>
    <ol className="ba-source-verification-list">
      <li>Setelah dilakukan Verifikasi Akhir {subject} untuk pekerjaan
        <strong> {shown(f.work)}</strong> oleh <strong>{shown(f.provider)}</strong>,
        maka diperoleh hasil sebagai berikut:
        <ol type="a">
          <li>Nilai {subject} komitmen sebesar <strong>{percentLabel(f.commitment)}</strong>.</li>
          <li>Nilai {subject} hasil verifikasi akhir sebesar <strong>{percentLabel(f.final)}</strong>.</li>
        </ol>
      </li>
      <li>Pada saat progres pekerjaan mencapai 100%, maka nilai {subject} capaian
        final hasil verifikasi akhir sebesar <strong>{percentLabel(f.final)}</strong>.
        Hasil perbandingan terhadap komitmen: {verificationComparison(f,subject)}</li>
    </ol>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Pernyataan Verifikasi Akhir {subject} ini dibuat dan
      ditandatangani di {shown(f.city)} pada tanggal tersebut di atas
      untuk dipergunakan sebagaimana mestinya.</p>
    <Signatures f={f} kind={kind}/>
  </div>;
}
function SavedBillingAnnex({billing}:{billing:BastDraft['billing']}){
  if(!billing.some(row=>row.amount||row.description))return null;
  return <section className="ba-source-billing-attachment">
    <h4>Lampiran rincian tagihan dari draf tersimpan</h4>
    <table className="ba-source-data-table"><thead><tr>
      <th>No.</th><th>Dokumen</th><th>Deskripsi</th><th>Total tagihan</th>
    </tr></thead><tbody>{billing.map((row,index)=><tr key={row.id}>
      <td>{index+1}</td><td>{shown(row.document)}</td><td>{shown(row.description)}</td>
      <td>{row.amount?currencyLabel(parseRupiahInput(row.amount)??0):'—'}</td>
    </tr>)}</tbody></table>
  </section>;
}
function InfrastructurePaper({kind,f,logo,showLogo,billing}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean;billing:BastDraft['billing']}){
  const titles:Partial<Record<BastKind,string>>={
    bast1:'SERAH TERIMA I',
    laporan100:'LAPORAN PRESTASI PEKERJAAN PROGRES 100%',
    progress100:'PEMERIKSAAN PRESTASI PEKERJAAN PROGRES 100%',
    parsial:'SERAH TERIMA PARSIAL – PENGGUNAAN LEBIH DAHULU',
    tescom:'TEST COMMISSIONING',
    trainingInfra:'TRAINING',
    manualBook:'SERAH TERIMA PANDUAN',
  };
  const withConsultant=['laporan100','progress100','parsial','tescom'].includes(kind);
  const contracts=<dl className="ba-source-contract-list">
    <div><dt>Paket pekerjaan</dt><dd>{shown(f.work)}</dd></div>
    <div><dt>Pemilik proyek</dt><dd>{shown(f.customer)}</dd></div>
    <div><dt>Konsultan pengawas</dt><dd>{shown(f.consultant)}</dd></div>
    <div><dt>Kontraktor pelaksana</dt><dd>{shown(f.provider)}</dd></div>
    <div><dt>Surat Perintah Kerja (SPK)</dt><dd>{line(shown(f.spk),f.spkDate?date(f.spkDate):'')}</dd></div>
    {f.spml&&<div><dt>Surat Perintah Mulai Kerja (SPML)</dt><dd>{line(f.spml,f.spmlDate?date(f.spmlDate):'')}</dd></div>}
    {f.contractValue&&<div><dt>Nilai kontrak / harga borongan</dt><dd>{f.contractValue}</dd></div>}
    {f.finalContractValue&&<div><dt>Harga akhir pekerjaan</dt><dd>{f.finalContractValue}</dd></div>}
    {f.deadline&&<div><dt>Jatuh tempo masa proyek</dt><dd>{date(f.deadline)}</dd></div>}
  </dl>;
  return <div className={'ba-source ba-source-infrastructure ba-source-'+kind}>
    <SourceHeader f={f} title={'BERITA ACARA '+titles[kind]} logo={logo} showLogo={showLogo} variant="infrastructure"/>
    {kind==='bast1'?<>
      <p>Kami yang bertanda tangan di bawah ini:</p>
      <div className="ba-source-parties">
        <p><strong>PIHAK PERTAMA</strong> — {shown(f.customer)}; perwakilan {shown(f.customerSigner)}, jabatan {shown(f.customerRole)}.</p>
        <p><strong>PIHAK KEDUA</strong> — {shown(f.provider)}; perwakilan {shown(f.providerSigner)}, jabatan {shown(f.providerRole)}.</p>
      </div>
      {f.details&&<p className="pre-wrap">Dasar kewenangan para pihak: {f.details}</p>}
      <p><strong>Berdasarkan:</strong></p>{contracts}
      <p><strong>Dengan ini menyatakan sebagai berikut:</strong></p>
      <h4>PASAL - 1</h4>
      <p>PIHAK KEDUA melakukan Serah Terima Pekerjaan kepada PIHAK PERTAMA dan
        PIHAK PERTAMA menerima dari PIHAK KEDUA. Serah Terima Parsial/Penggunaan Lebih Dahulu
        yang telah dilaksanakan dan lingkup pekerjaan yang dimanfaatkan menjadi bagian dari
        pelaksanaan serah terima sesuai dokumen kontrak.</p>
      <h4>PASAL - 2</h4>
      <p>Serah Terima Pertama (STI) pekerjaan <strong>{shown(f.work)}</strong> terhitung sejak
        {f.start?' '+date(f.start):' tanggal yang disepakati para pihak'}.
        Selanjutnya pekerjaan masuk masa pemeliharaan
        {f.maintenanceDays?' selama '+f.maintenanceDays+' hari kalender':''}
        sesuai ketentuan kontrak.</p>
      <h4>PASAL - 3</h4>
      <p>Sebagai kelengkapan Berita Acara Serah Terima Pekerjaan ini dilampirkan:</p>
      <ol><li>Berita Acara Pemeriksaan Prestasi Pekerjaan Progres 100%.</li>
        <li>Laporan Prestasi Pekerjaan Progres 100%.</li>
        <li>Foto Dokumentasi Pekerjaan Progres 100%.</li></ol>
      <p>Demikian Berita Acara ini dibuat dan ditandatangani dalam rangkap secukupnya
        untuk dapat dipergunakan sebagaimana mestinya.</p>
      <ReferenceTable kind={kind} f={f}/>
    </>:kind==='laporan100'?<>
      <Intro f={f}/><CommonParties f={f} withConsultant/>
      <p>Dengan uraian pekerjaan sebagai berikut:</p>
      <ReferenceTable kind={kind} f={f}/>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <p>Demikianlah Laporan Prestasi Pekerjaan Progres 100% ini dibuat dan
        ditandatangani di {shown(f.city)} pada tanggal tersebut di atas,
        dalam rangkap secukupnya untuk dipergunakan sebagaimana mestinya.</p>
    </>:kind==='progress100'?<>
      <Intro f={f}/><CommonParties f={f} withConsultant/>
      <p><strong>Dengan ini menyatakan:</strong></p>
      <p>Berdasarkan Laporan Prestasi Pekerjaan, telah diadakan pemeriksaan dan penilaian atas:</p>
      {contracts}
      <p>Berdasarkan hasil pemeriksaan Laporan Prestasi Pekerjaan, pekerjaan
        <strong> {shown(f.work)}</strong> telah dilaksanakan dengan prestasi
        <strong> 100% (seratus persen)</strong> sesuai dokumen pendukung.</p>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <ReferenceTable kind={kind} f={f}/>
      <p>Demikianlah Berita Acara ini dibuat dan ditandatangani pada hari dan tanggal tersebut
        di atas dalam rangkap secukupnya untuk dipergunakan sebagaimana mestinya.</p>
    </>:kind==='parsial'?<>
      <Intro f={f}/><CommonParties f={f}/>
      <p><strong>Dengan ini menyatakan:</strong> berdasarkan prestasi penyelesaian di lapangan,
        para pihak telah melakukan pemeriksaan bersama atas hasil pekerjaan:</p>
      {contracts}
      <p>Berdasarkan hasil pemeriksaan atas pekerjaan tersebut, diperoleh penjelasan sebagai berikut:</p>
      <ol>
        <li>Kontraktor pelaksana telah menyelesaikan pekerjaan sehingga hasil pekerjaan dapat
          dimanfaatkan oleh pengguna sesuai jangka waktu pelaksanaan yang ada.</li>
        <li>Kontraktor telah menyelesaikan pekerjaan dengan kualitas pekerjaan yang cukup baik
          tanpa cacat yang berarti.</li>
        <li>Pihak pengguna dapat menggunakan terlebih dahulu hasil pekerjaan agar kebutuhan
          operasional pengguna dapat terakomodasi sesuai perjanjian pekerjaan.</li>
        <li>Penyesuaian pekerjaan yang telah terpasang dan belum terpasang akan dituangkan
          dalam dokumen addendum kontrak dan/atau berita acara lainnya.</li>
        <li>Hasil pemeriksaan dapat dilihat dalam lampiran Berita Acara ini.</li>
      </ol>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <ReferenceTable kind={kind} f={f}/>
      <p>Demikianlah Berita Acara ini dibuat dan ditandatangani pada hari dan tanggal tersebut
        di atas dalam rangkap secukupnya untuk dipergunakan sebagaimana mestinya.</p>
    </>:kind==='tescom'?<>
      <Intro f={f}/><CommonParties f={f} withConsultant/>
      <p>Dengan ini menyatakan telah melaksanakan kegiatan Test Commissioning atas pekerjaan
        instalasi dan implementasi jaringan IT, internet, IP Phone dan Sound System oleh
        <strong> {shown(f.provider)}</strong> selaku kontraktor pelaksana pekerjaan
        bersama <strong>{shown(f.customer)}</strong> selaku pihak penerima pekerjaan.</p>
      <p>Pelaksanaan Test Commissioning dilakukan untuk memastikan bahwa seluruh perangkat
        dan infrastruktur yang telah terpasang dapat berfungsi dengan baik serta sesuai
        kebutuhan dan spesifikasi teknis pekerjaan yang telah disepakati.</p>
      <p>Pengujian jaringan IT mencakup pemeriksaan konektivitas jaringan, koneksi
        antarperangkat, jalur kabel, sambungan patch panel dan fungsi port yang dikonfigurasi.</p>
      <p>Pengujian layanan internet mencakup konektivitas ke jaringan internet, akses
        layanan, dan penggunaan sesuai kebutuhan operasional. Pengujian Sound System
        mencakup koneksi audio, microphone, speaker, amplifier dan keluaran suara.</p>
      <p>Hasil pengujian secara keseluruhan dinyatakan
        <strong> baik dan berfungsi sesuai kebutuhan</strong> sepanjang item pengujian
        telah memenuhi kriteria penerimaan yang disepakati. Catatan atau temuan
        ditindaklanjuti bersama sesuai ruang lingkup pekerjaan.</p>
      {f.details&&<p className="pre-wrap">Catatan hasil Test Commissioning: {f.details}</p>}
      <ReferenceTable kind={kind} f={f}/>
      <p>Demikian Berita Acara Test Commissioning ini dibuat sebagai bukti pelaksanaan
        pengujian untuk dipergunakan sebagaimana mestinya.</p>
    </>:kind==='trainingInfra'?<>
      <Intro f={f}/>
      <CommonParties f={f}/>
      <p>Dengan ini PIHAK PERTAMA menyatakan bahwa PIHAK KEDUA telah melaksanakan
        training mencakup penyampaian materi, penjelasan fungsi dan penggunaan
        sistem/perangkat, demonstrasi proses operasional, serta sesi diskusi dan
        tanya jawab terkait perangkat dalam pekerjaan <strong>{shown(f.work)}</strong>
        untuk mendukung kegiatan operasional sehari-hari.</p>
      <p>Dengan ditandatanganinya Berita Acara ini, kedua belah pihak menyatakan
        kegiatan training telah dilaksanakan sebagaimana mestinya dan dapat dijadikan
        bukti pelaksanaan kegiatan transfer knowledge.</p>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <ReferenceTable kind={kind} f={f}/>
      <p>Demikianlah Berita Acara ini dibuat dan ditandatangani pada hari dan tanggal
        tersebut di atas dalam rangkap secukupnya untuk dipergunakan seperlunya.</p>
    </>:<>
      <Intro f={f}/><CommonParties f={f}/>
      <p>Dengan ini PIHAK PERTAMA menyatakan bahwa PIHAK KEDUA telah
        menyerahkan dokumen panduan penggunaan perangkat kepada PIHAK PERTAMA,
        dan PIHAK PERTAMA telah menerima dokumen tersebut dalam kondisi baik
        untuk digunakan sebagai acuan kegiatan operasional, pemeliharaan dan
        kebutuhan teknis lainnya.</p>
      <p>Dokumen yang diserahterimakan merupakan dokumentasi teknis yang mencakup
        panduan operasional, informasi instalasi dan konfigurasi perangkat, serta
        informasi pendukung lain yang berkaitan dengan pekerjaan <strong>{shown(f.work)}</strong>.</p>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <ReferenceTable kind={kind} f={f}/>
      <p>Demikianlah Berita Acara ini dibuat dan ditandatangani pada hari dan tanggal
        tersebut di atas dalam rangkap secukupnya untuk dipergunakan seperlunya.</p>
    </>}
    <Signatures f={f} kind={kind}/>
    <SavedBillingAnnex billing={billing}/>
  </div>;
}

type ApprovalRow={unit:string;name:string;role:string};
function approvalRows(f:BastFields):ApprovalRow[]{
  return f.additionalSigners.split(/\r?\n/).map(row=>{
    const [unit='',name='',role='']=row.split('|').map(cell=>cell.trim());
    return {unit,name,role};
  }).filter(row=>row.unit||row.name||row.role).slice(0,30);
}
function ApprovalGrid({label,organization,rows}:{label:string;organization:string;rows:ApprovalRow[]}){
  return <section className="ba-source-approval-grid">
    <h4>{label}<span>{organization}</span></h4>
    <table><tbody>
      {Array.from({length:Math.ceil(rows.length/3)},(_,r)=><tr key={r}>
        {Array.from({length:3},(_,c)=>{
          const participant=rows[r*3+c];
          return <td key={c}>{participant&&<><div className="ba-source-approval-role">{shown(participant.unit)}</div>
            <div className="ba-source-approval-space"/>
            <strong><u>{shown(participant.name)}</u></strong><div>{shown(participant.role)}</div></>}</td>;
        })}
      </tr>)}
    </tbody></table>
  </section>;
}
function SitPaper({f}:{f:BastFields}){
  const rows=approvalRows(f);
  const sourceParticipants=rows.length?rows:[{unit:'Unit Pengguna',name:'',role:''},{unit:'Penyedia Jasa',name:'',role:''}];
  return <div className="ba-source ba-source-sit">
    <p className="ba-source-sit-annex">Lampiran 7 Surat Edaran<br/>Template Berita Acara SIT</p>
    <div className="ba-source-sit-title">BERITA ACARA TES PENGUJIAN<br/>
      <em>SYSTEM INTEGRATION TESTING (SIT)</em>
      <small>No. {shown(f.documentNumber)}</small>
    </div>
    <table className="ba-source-sit-metadata" aria-label="Telah dilakukan pengujian"><tbody>
      <tr><th colSpan={2}>Telah Dilakukan Pengujian</th></tr>
      <tr><td>Nama Pengembangan/Proyek/Aplikasi</td><td>{shown(f.work)}</td></tr>
      <tr><td>No. CRF</td><td>{shown(f.spk)}</td></tr>
      <tr><td>Pada</td><td>{line(f.start?date(f.start):'',f.end?date(f.end):'')}</td></tr>
      <tr><td>Media</td><td>{shown(f.location)}</td></tr>
      <tr><td>Lampiran</td><td className="pre-wrap">{shown(f.attachments)}</td></tr>
    </tbody></table>
    <ReferenceTable kind="sit" f={f}/>
    <section className="ba-source-sit-end">
      <h4>Pernyataan</h4>
      <p>Berdasarkan skenario tes yang telah dilakukan, dapat disimpulkan bahwa
        pengujian SIT ini telah sesuai ruang lingkup pengembangan/proyek/aplikasi
        sehingga dapat dilakukan pengujian lanjutan yaitu pengujian UAT.</p>
      {f.details&&<p className="pre-wrap">{f.details}</p>}
      <h4>Pelaksana</h4>
      <table className="ba-source-data-table">
        <thead><tr><th>No</th><th>Nama</th><th>Jabatan</th><th>Unit/Penyedia Jasa</th><th>Tanda Tangan</th></tr></thead>
        <tbody>{sourceParticipants.map((p,i)=><tr key={i}><td>{i+1}</td><td>{shown(p.name)}</td>
          <td>{shown(p.role)}</td><td>{shown(p.unit)}</td><td> </td></tr>)}</tbody>
      </table>
      <div className="ba-source-sit-approval"><h4>Mengetahui &amp; Menyetujui</h4>
        <p>{shown(f.division)}</p><div className="ba-source-sign-space"/>
        <p><strong><u>{shown(f.customerSigner)}</u></strong></p><p>{shown(f.customerRole)}</p>
      </div>
    </section>
  </div>;
}
function UatPaper({f,logo,showLogo}:{f:BastFields;logo:string;showLogo:boolean}){
  const approvers=approvalRows(f);
  const primary=approvers.length?approvers:[
    {unit:'Grup Operasional',name:'',role:'Pemimpin'},
    {unit:'Grup IT Application Development',name:'',role:'Pemimpin'},
    {unit:'Grup Digital Banking',name:'',role:'Pemimpin'},
  ];
  return <div className="ba-source ba-source-software ba-source-uat">
    <SourceHeader f={f} title="BERITA ACARA USER ACCEPTANCE TEST (UAT)" logo={logo} showLogo={showLogo} variant="software"
      subtitle={f.attachments?'Lampiran: '+f.attachments:'Lampiran: Test Script UAT'}/>
    <p>Pada hari <strong>{date(f.date)}</strong>, telah selesai dilakukan
      <strong> User Acceptance Test (UAT)</strong> untuk pekerjaan <strong>{shown(f.work)}</strong> oleh
      tim dari <strong>{shown(f.provider)}</strong> dan <strong>{shown(f.customer)}</strong>.</p>
    <p>Skenario UAT telah dilaksanakan bersama dengan rincian sebagai berikut:</p>
    <ol className="ba-source-uat-list">
      <li><strong>UAT dilakukan dengan positif test.</strong> Positif test adalah uji coba yang
        dilakukan sesuai prosedur penggunaan aplikasi.</li>
      <li><strong>UAT dilakukan dengan negatif test.</strong> Negatif test adalah uji coba yang
        dilakukan tidak sesuai prosedur penggunaan aplikasi.</li>
      <li><strong>UAT dilakukan dengan abnormal test.</strong> Abnormal test adalah uji coba
        ketika kondisi lingkungan mengalami hambatan.</li>
    </ol>
    <p>Agenda tersebut dilaksanakan secara bersama-sama oleh tim
      <strong> {shown(f.provider)}</strong> dan <strong>{shown(f.customer)}</strong>.</p>
    {f.details&&<p className="pre-wrap">Catatan pelaksanaan: {f.details}</p>}
    <ReferenceTable kind="uat" f={f}/>
    <p>Demikian Berita Acara ini ditandatangani oleh para pihak sebagai bukti
      pelaksanaan pekerjaan dan untuk dipergunakan sebagaimana mestinya.</p>
    <ApprovalGrid label="PIHAK PERTAMA" organization={shown(f.customer)} rows={primary}/>
    <ApprovalGrid label="PIHAK KEDUA" organization={shown(f.provider)}
      rows={[{unit:'',name:f.providerSigner,role:f.providerRole}]}/>
  </div>;
}
function GoLivePaper({f,logo,showLogo}:{f:BastFields;logo:string;showLogo:boolean}){
  const approvers=approvalRows(f);
  const primary=approvers.length?approvers:[
    {unit:'Grup Operasional',name:'',role:'Pemimpin'},
    {unit:'Grup IT Operation & Infrastructure',name:'',role:'Pemimpin'},
    {unit:'Grup Digital Banking',name:'',role:'Pemimpin'},
    {unit:'Grup Pengembangan Jaringan',name:'',role:'Pemimpin'},
    {unit:'Grup Pengadaan & Pengelolaan Aset',name:'',role:'Pemimpin'},
    {unit:'Grup Akuntansi & Keuangan',name:'',role:'Pemimpin'},
  ];
  return <div className="ba-source ba-source-software ba-source-golive">
    <SourceHeader f={f} title="BERITA ACARA GO LIVE" logo={logo} showLogo={showLogo} variant="software"/>
    <p>Pada hari <strong>{date(f.date)}</strong>, telah selesai dilaksanakan
      <strong> Test Operation (TO)</strong> untuk pekerjaan <strong>{shown(f.work)}</strong>.</p>
    <p>Rangkaian agenda tersebut telah dilaksanakan bersama-sama oleh tim
      <strong> {shown(f.provider)}</strong> dan <strong>{shown(f.customer)}</strong>
      {f.start||f.end?' sejak '+date(f.start)+' hingga '+date(f.end):''}.
      Dengan selesainya seluruh tahapan ini, aplikasi dinyatakan telah berhasil
      <strong> GO-LIVE</strong> sesuai hasil pelaksanaan dan persetujuan para pihak.</p>
    {f.details&&<p className="pre-wrap">Hasil Test Operation: {f.details}</p>}
    <ReferenceTable kind="golive" f={f}/>
    <p>Demikian Berita Acara ini dibuat dan ditandatangani oleh para pihak
      sebagai bukti sah pelaksanaan pekerjaan untuk dipergunakan sebagaimana mestinya.</p>
    <ApprovalGrid label="PIHAK PERTAMA" organization={shown(f.customer)} rows={primary}/>
    <ApprovalGrid label="PIHAK KEDUA" organization={shown(f.provider)}
      rows={[{unit:'Pelaksana',name:f.providerSigner,role:f.providerRole}]}/>
  </div>;
}

function ServiceParties({f}:{f:BastFields}){
  return <div className="ba-source-service-parties">
    <ol>
      <li><strong>{shown(f.customer)}</strong> — untuk selanjutnya disebut <strong>PIHAK PERTAMA</strong>.</li>
      <li><strong>{shown(f.provider)}</strong> — untuk selanjutnya disebut <strong>PIHAK KEDUA</strong>.</li>
    </ol>
  </div>;
}
function ServiceContract({f}:{f:BastFields}){
  return <div className="ba-source-contract-lines">
    <p><strong>Pekerjaan</strong><span>:</span> {shown(f.work)}</p>
    <p><strong>SPK</strong><span>:</span> {line(shown(f.spk),f.spkDate?date(f.spkDate):'')}</p>
    <p><strong>PKS</strong><span>:</span> {line(shown(f.pks),f.pksDate?date(f.pksDate):'')}</p>
  </div>;
}
function OnboardingPaper({f,logo,showLogo}:{f:BastFields;logo:string;showLogo:boolean}){
  return <div className="ba-source ba-source-service ba-source-onboarding">
    <SourceHeader f={f} title="BERITA ACARA ONBOARDING" logo={logo} showLogo={showLogo} variant="managed"/>
    <Intro f={f}/><ServiceParties f={f}/>
    <p>Kedua belah pihak berdasarkan Surat Perintah Kerja
      <strong> {shown(f.spk)}</strong>{f.spkDate?' tanggal '+date(f.spkDate):''}.</p>
    <p>PIHAK KEDUA telah melaksanakan penyediaan jasa tenaga ahli untuk pekerjaan
      <strong> {shown(f.work)}</strong> yang diperlukan oleh PIHAK PERTAMA
      {f.periodLabel?' pada '+f.periodLabel:''} dengan rincian:</p>
    <ReferenceTable kind="onboarding" f={f}/>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Berita Acara ini dibuat dan ditandatangani di {shown(f.city)}
      pada tanggal tersebut di atas dalam rangkap secukupnya untuk dipergunakan seperlunya.</p>
    <Signatures f={f} kind="onboarding"/>
  </div>;
}
function SlaPaper({f,logo,showLogo}:{f:BastFields;logo:string;showLogo:boolean}){
  return <div className="ba-source ba-source-service ba-source-sla">
    <SourceHeader f={f} title="BERITA ACARA LAPORAN SLA" logo={logo} showLogo={showLogo} variant="managed"
      subtitle={'PERIODE '+shown(f.periodLabel||f.start||'—')}/>
    <Intro f={f}/><ServiceParties f={f}/>
    <p>Dengan ini menyatakan bahwa berdasarkan Surat Perintah Kerja
      <strong> {shown(f.spk)}</strong>{f.spkDate?' tanggal '+date(f.spkDate):''}
      {f.pks?' dan Perjanjian Kerja Sama '+f.pks:''}
      {f.pksDate?' tanggal '+date(f.pksDate):''}, PIHAK KEDUA telah melaksanakan
      pekerjaan <strong>{shown(f.work)}</strong> dengan evaluasi pencapaian
      Service Level Agreement (SLA) untuk periode
      <strong> {shown(f.periodLabel||f.start)}</strong>, sebagai berikut:</p>
    <ReferenceTable kind="sla" f={f}/>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Berita Acara ini dibuat dan ditandatangani di {shown(f.city)}
      pada tanggal tersebut di atas dalam rangkap secukupnya untuk dipergunakan semestinya.</p>
    <Signatures f={f} kind="sla"/>
  </div>;
}
function WorkHandoverPaper({f,logo,showLogo,billing}:{f:BastFields;logo:string;showLogo:boolean;billing:BastDraft['billing']}){
  return <div className="ba-source ba-source-service ba-source-pekerjaan">
    <SourceHeader f={f} title="BERITA ACARA SERAH TERIMA PEKERJAAN" logo={logo} showLogo={showLogo} variant="managed"
      subtitle={'PERIODE '+shown(f.periodLabel||f.start||'—')}/>
    <Intro f={f}/><ServiceParties f={f}/>
    <p>Kedua belah pihak berdasarkan:</p><ServiceContract f={f}/>
    <p>PIHAK KEDUA menyatakan bahwa pelaksanaan pekerjaan <strong>{shown(f.work)}</strong>
      yang diperlukan oleh PIHAK PERTAMA untuk periode
      <strong> {shown(f.periodLabel||f.start)}</strong> telah dilaksanakan dengan
      rincian dan bukti pendukung terlampir.</p>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <ReferenceTable kind="pekerjaan" f={f}/>
    {billing.some(row=>row.amount||row.description)&&<section className="ba-source-billing-attachment">
      <h4>Lampiran rincian tagihan draf sebelumnya</h4>
      <table className="ba-source-data-table"><thead><tr>
        <th>No.</th><th>Dokumen</th><th>Deskripsi</th><th>Total tagihan</th>
      </tr></thead><tbody>{billing.map((row,index)=><tr key={row.id}>
        <td>{index+1}</td><td>{shown(row.document)}</td><td>{shown(row.description)}</td>
        <td>{row.amount?currencyLabel(parseRupiahInput(row.amount)??0):'—'}</td>
      </tr>)}</tbody></table>
      {billing.some(row=>row.amount)&&<p>Terbilang: {terbilang(billing.reduce((sum,row)=>sum+(parseRupiahInput(row.amount)??0),0))} rupiah.</p>}
    </section>}
    <p>Berita Acara ini dibuat dalam rangkap tiga asli, masing-masing mempunyai
      kekuatan hukum yang sama setelah ditandatangani oleh wakil sah para pihak.</p>
    <Signatures f={f} kind="pekerjaan"/>
  </div>;
}
export function BastReferencePaper({kind,draft,showLogo,savedLogo}:Props){
  const logo=useDocumentLogo('bast');
  const f=draft.fields;
  const src=savedLogo??logo;
  if(kind==='ceklis')return <ChecklistPaper f={f}/>;
  if(kind==='monitoring'||kind==='monitoringTkdn')return <MonitoringPaper kind={kind} f={f} logo={src} showLogo={showLogo}/>;
  if(kind==='verifikasi'||kind==='capaianTkdn')return <VerificationPaper kind={kind} f={f} logo={src} showLogo={showLogo}/>;
  if(['bast1','progress100','laporan100','parsial','tescom','trainingInfra','manualBook'].includes(kind))
    return <InfrastructurePaper kind={kind} f={f} logo={src} showLogo={showLogo} billing={draft.billing}/>;
  if(kind==='sit')return <SitPaper f={f}/>;
  if(kind==='uat')return <UatPaper f={f} logo={src} showLogo={showLogo}/>;
  if(kind==='golive')return <GoLivePaper f={f} logo={src} showLogo={showLogo}/>;
  if(kind==='onboarding')return <OnboardingPaper f={f} logo={src} showLogo={showLogo}/>;
  if(kind==='sla')return <SlaPaper f={f} logo={src} showLogo={showLogo}/>;
  return <WorkHandoverPaper f={f} logo={src} showLogo={showLogo} billing={draft.billing}/>;
}
