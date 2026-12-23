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
function SourceHeader({f,title,logo,showLogo,compact=false,subtitle}:{f:BastFields;title:string;logo:string;showLogo:boolean;compact?:boolean;subtitle?:string}){
  if(compact)return <header className="ba-source-title">
    <h2>BERITA ACARA</h2><h3>{title}</h3><h3>PEKERJAAN {shown(f.work).toUpperCase()}</h3><div className="ba-source-blue-rule"/>
  </header>;
  return <header className="ba-source-heading">
    {showLogo&&<img className="paper-logo" src={logo} alt="Logo dokumen"/>}
    <table className="ba-source-heading-grid">
      <tbody><tr>
        <td><strong>{shown(f.work).toUpperCase()}</strong><p>PEKERJAAN : {shown(f.work)}</p><p>LOKASI : {shown(f.location)}</p></td>
        <td><strong>{title.toUpperCase()}</strong>{subtitle&&<p>{subtitle}</p>}
          <p>Tanggal : {date(f.date)}</p>
          {f.documentNumber&&<p>Nomor BA : {f.documentNumber}</p>}
          {f.periodLabel&&<p>Periode : {f.periodLabel}</p>}
          {f.spk&&<p>SPK No : {f.spk}{f.spkDate?' / '+date(f.spkDate):''}</p>}
          {f.pks&&<p>PKS No : {f.pks}{f.pksDate?' / '+date(f.pksDate):''}</p>}
          <p>Lampiran : {shown(f.attachments)}</p>
        </td>
      </tr></tbody>
    </table>
  </header>;
}
type Signer={label:string;organization:string;name:string;role:string};
function signatures(f:BastFields,kind:BastKind):Signer[]{
  const customer={label:kind==='ceklis'?'Pemberi tugas':'PIHAK PERTAMA',organization:shown(f.customer),name:shown(f.customerSigner),role:shown(f.customerRole)};
  const consultant={label:'Konsultan pengawas',organization:shown(f.consultant),name:shown(f.consultantSigner),role:shown(f.consultantRole)};
  const provider={label:kind==='ceklis'||kind==='tescom'?'Kontraktor Pelaksana':kind==='laporan100'||kind==='progress100'?'Kontraktor Pelaksana':'PIHAK KEDUA',
    organization:shown(f.provider),name:shown(f.providerSigner),role:shown(f.providerRole)};
  if(['monitoring','monitoringTkdn','verifikasi','capaianTkdn'].includes(kind))return [{...provider,label:'Penyedia Barang dan/atau Jasa'}];
  if(['ceklis','tescom','laporan100','progress100','parsial'].includes(kind))return [customer,consultant,provider];
  return [customer,provider];
}
function Signatures({f,kind}:{f:BastFields;kind:BastKind}){
  const people=signatures(f,kind);
  return <section className="ba-source-signatures">
    <p className="ba-source-sign-date">{shown(f.city)}, {date(f.date)}</p>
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
function CompliancePaper({kind,f,logo,showLogo}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean}){
  const isTkdn=kind==='monitoringTkdn'||kind==='capaianTkdn';
  const subject=isTkdn?'TKDN':'PDN';
  const verification=kind==='verifikasi'||kind==='capaianTkdn';
  const title=(verification?'PERNYATAAN VERIFIKASI AKHIR ':'LAPORAN MONITORING CAPAIAN ')+subject;
  return <div className="ba-source ba-source-compliance">
    <h2 className="ba-source-section-title">{title}</h2>
    <SourceHeader f={f} title={title} logo={logo} showLogo={showLogo}/>
    <p>Pada hari ini <strong>{date(f.date)}</strong>, yang bertanda tangan di bawah ini:</p>
    <table className="ba-source-person"><tbody>
      <tr><th>Nama</th><td>{shown(f.providerSigner)}</td></tr>
      <tr><th>Jabatan</th><td>{shown(f.providerRole)}</td></tr>
      <tr><th>Perusahaan</th><td>{shown(f.provider)}</td></tr>
      <tr><th>Alamat</th><td>{shown(f.address)}</td></tr>
    </tbody></table>
    <p>Dengan ini menyatakan bahwa {verification?'verifikasi akhir':'monitoring capaian'} {subject} atas pekerjaan
      <strong> {shown(f.work)}</strong> telah dilaksanakan dengan hasil sebagai berikut:</p>
    <ol className="ba-source-ol">
      <li>Nilai {subject} Komitmen sebesar <strong>{percentLabel(f.commitment)}</strong>.</li>
      {verification?<><li>Nilai {subject} Hasil Verifikasi sebesar <strong>{percentLabel(f.final)}</strong>.</li>
        {f.progress&&<li>Pada progres pekerjaan {percentLabel(f.progress)}, nilai {subject} capaian sebesar {percentLabel(f.final)}.</li>}</>:
        <li>Pada progres pekerjaan <strong>{percentLabel(f.progress)}</strong>, nilai {subject} capaian sementara sebesar <strong>{percentLabel(f.interim)}</strong>.</li>}
    </ol>
    {verification&&<p>{shown(f.provider)} menyatakan bahwa verifikasi akhir capaian {subject} telah diselesaikan sesuai prosedur dan ketentuan yang berlaku.</p>}
    {verification&&f.final&&<p>{verificationComparison(f,subject)}</p>}
    <p>Demikian {verification?'pernyataan':'laporan'} ini dibuat dan ditandatangani di {shown(f.city)} untuk dipergunakan sebagaimana mestinya.</p>
    <Signatures f={f} kind={kind}/>
  </div>;
}
function InfrastructurePaper({kind,f,logo,showLogo}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean}){
  const titles:Partial<Record<BastKind,string>>={
    laporan100:'LAPORAN PRESTASI PEKERJAAN PROGRES 100%',progress100:'PEMERIKSAAN PRESTASI PEKERJAAN PROGRES 100%',
    bast1:'SERAH TERIMA I',parsial:'SERAH TERIMA PARSIAL – PENGGUNAAN LEBIH DAHULU',
    tescom:'TEST COMMISSIONING',trainingInfra:'TRAINING',manualBook:'SERAH TERIMA PANDUAN',
  };
  const withConsultant=['laporan100','progress100','bast1','parsial','tescom'].includes(kind);
  return <div className="ba-source ba-source-infrastructure">
    <SourceHeader f={f} title={'BERITA ACARA '+(titles[kind]??'')} logo={logo} showLogo={showLogo}/>
    <Intro f={f}/><CommonParties f={f} withConsultant={withConsultant}/>
    {['progress100','parsial','bast1'].includes(kind)&&<section className="ba-source-details">
      <p><strong>Dasar pelaksanaan pekerjaan dan pemeriksaan:</strong></p>
      <ol>
        <li>Paket pekerjaan: {shown(f.work)}</li>
        <li>Pemilik proyek: {shown(f.customer)}</li>
        <li>Konsultan pengawas: {shown(f.consultant)}</li>
        <li>Kontraktor pelaksana: {shown(f.provider)}</li>
        <li>Surat Perintah Kerja (SPK): {line(shown(f.spk),f.spkDate?date(f.spkDate):'')}</li>
        {f.pks&&<li>Perjanjian Kerja Sama (PKS): {line(f.pks,f.pksDate?date(f.pksDate):'')}</li>}
        {f.spml&&<li>Surat Perintah Mulai Kerja (SPML): {line(f.spml,f.spmlDate?date(f.spmlDate):'')}</li>}
        {f.contractValue&&<li>Nilai kontrak awal: {f.contractValue}</li>}
        {f.finalContractValue&&<li>Nilai kontrak akhir: {f.finalContractValue}</li>}
        {f.deadline&&<li>Jatuh tempo proyek: {date(f.deadline)}</li>}
      </ol>
    </section>}
    {kind==='laporan100'&&<p>Dengan uraian pekerjaan yang dicantumkan dalam laporan prestasi berikut,
      Pihak Kedua menyampaikan penyelesaian pelaksanaan pekerjaan dengan progres 100% untuk diperiksa dan diketahui para pihak.</p>}
    {kind==='progress100'&&<p>Berdasarkan laporan prestasi pekerjaan, para pihak telah melaksanakan pemeriksaan serta penilaian
      terhadap penyelesaian pekerjaan. Hasil pemeriksaan dicatat dalam tabel dan lampiran.</p>}
    {kind==='parsial'&&<ol className="ba-source-ol">
      <li>Pekerjaan yang telah terpasang dapat digunakan lebih dahulu sesuai kebutuhan operasional pengguna.</li>
      <li>Penyesuaian pekerjaan dan item yang belum terpasang tetap ditindaklanjuti sesuai ketentuan kontrak dan addendum.</li>
      <li>Hasil pemeriksaan terperinci dituangkan dalam lampiran berita acara ini.</li>
    </ol>}
    {kind==='bast1'&&<><h4>PASAL – 1</h4><p>Pihak Kedua menyerahkan hasil pekerjaan kepada Pihak Pertama dan
      Pihak Pertama menerima hasil pekerjaan berdasarkan pemeriksaan serta dokumen pendukung yang tercantum.</p>
      <h4>PASAL – 2</h4><p>Sejak serah terima pertama, masa pemeliharaan
      {f.maintenanceDays?' selama '+f.maintenanceDays+' hari kalender':''} dan kewajiban pascaserah terima
      mengikuti ketentuan kontrak.</p>
      <h4>PASAL – 3</h4><p>Dokumen pemeriksaan, laporan prestasi dan dokumentasi pekerjaan merupakan kelengkapan serah terima.</p></>}
    {kind==='tescom'&&<p>Test Commissioning dilakukan bersama para pihak untuk memastikan fungsi perangkat, konektivitas,
      kesesuaian instalasi dan kesiapan operasional jaringan, internet, IP Phone serta Sound System sesuai spesifikasi teknis.</p>}
    {kind==='trainingInfra'&&<p>Pihak Kedua telah melaksanakan kegiatan training, meliputi penyampaian materi,
      demonstrasi penggunaan perangkat, diskusi dan transfer pengetahuan untuk mendukung operasional.</p>}
    {kind==='manualBook'&&<p>Pihak Kedua menyerahkan dokumen panduan penggunaan, instalasi,
      konfigurasi dan pemeliharaan perangkat, dan Pihak Pertama telah menerima panduan tersebut.</p>}
    <ReferenceTable kind={kind} f={f}/>
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Berita Acara ini dibuat dan ditandatangani oleh para pihak sebagai bukti pelaksanaan
      {kind==='bast1'||kind==='parsial'?' serah terima':' kegiatan'} untuk dipergunakan sebagaimana mestinya.</p>
    <Signatures f={f} kind={kind}/>
  </div>;
}
function SoftwarePaper({kind,f,logo,showLogo}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean}){
  const title=kind==='sit'?'BERITA ACARA TES PENGUJIAN SYSTEM INTEGRATION TESTING (SIT)':
    kind==='uat'?'BERITA ACARA USER ACCEPTANCE TEST (UAT)':'BERITA ACARA GO LIVE';
  return <div className="ba-source ba-source-software">
    <SourceHeader f={f} title={title} logo={logo} showLogo={showLogo}/>
    {kind==='sit'&&<div className="ba-source-sit-meta">
      <table><tbody>
        <tr><th>Nama pengembangan / proyek / aplikasi</th><td>{shown(f.work)}</td></tr>
        <tr><th>No. CRF / SPK</th><td>{shown(f.documentNumber||f.spk)}</td></tr>
        <tr><th>Periode pelaksanaan</th><td>{line(date(f.start),date(f.end))}</td></tr>
        <tr><th>Media / lokasi</th><td>{shown(f.location)}</td></tr>
        <tr><th>Lampiran</th><td>{shown(f.attachments)}</td></tr>
      </tbody></table>
    </div>}
    {kind!=='sit'&&<Intro f={f}/>}
    {kind==='sit'&&<p>Pengujian integrasi sistem dilaksanakan berdasarkan skenario yang telah disepakati
      untuk memastikan hasil antarmodul, proses bisnis, dan aliran data sesuai dengan kebutuhan.</p>}
    {kind==='uat'&&<><p>Pengujian penerimaan pengguna telah dilaksanakan bersama Pihak Pertama dan Pihak Kedua dengan jenis skenario:</p>
      <ol className="ba-source-ol"><li>Pengujian positif sesuai prosedur penggunaan aplikasi.</li>
        <li>Pengujian negatif untuk memastikan pembatasan dan validasi.</li>
        <li>Pengujian abnormal saat kondisi lingkungan atau operasional mengalami hambatan.</li></ol></>}
    {kind==='golive'&&<p>Setelah rangkaian Test Operation dan pemenuhan persyaratan operasional,
      para pihak menyatakan hasil kesiapan go-live aplikasi dan mencatat bukti pengujian dalam lampiran.</p>}
    <ReferenceTable kind={kind} f={f}/>
    {f.details&&<div className="ba-source-details"><h4>Catatan dan hasil pengujian</h4><p className="pre-wrap">{f.details}</p></div>}
    {kind==='sit'&&<p><strong>Pernyataan:</strong> Pengujian SIT menjadi dasar untuk melanjutkan kegiatan UAT
      apabila seluruh kriteria penerimaan dan temuan yang disepakati telah dipenuhi.</p>}
    {kind==='uat'&&<p>Dengan ditandatanganinya berita acara ini, para pihak menyatakan bahwa hasil UAT
      dan catatan pengujian telah diketahui sesuai kondisi yang dibuktikan dalam lampiran.</p>}
    {kind==='golive'&&<p>Pelaksanaan go-live beserta hasil Test Operation telah dicatat sebagai bukti implementasi
      dan kesiapan aplikasi pada lingkungan yang disepakati.</p>}
    <Signatures f={f} kind={kind}/>
  </div>;
}
function ServicePaper({kind,f,logo,showLogo,billing}:{kind:BastKind;f:BastFields;logo:string;showLogo:boolean;billing:BastDraft['billing']}){
  const titles:Partial<Record<BastKind,string>>={
    onboarding:'BERITA ACARA ONBOARDING',
    sla:'BERITA ACARA LAPORAN SLA',
    pekerjaan:'BERITA ACARA SERAH TERIMA PEKERJAAN',
  };
  return <div className="ba-source ba-source-service">
    <SourceHeader f={f} title={titles[kind]??'BERITA ACARA'} logo={logo} showLogo={showLogo}/>
    <Intro f={f}/>
    <div className="ba-source-parties">
      <p><strong>I.</strong> {shown(f.customer)} selanjutnya disebut <strong>Pihak Pertama</strong>.</p>
      <p><strong>II.</strong> {shown(f.provider)} selanjutnya disebut <strong>Pihak Kedua</strong>.</p>
    </div>
    <p>Kedua belah pihak berdasarkan Surat Perintah Kerja <strong>{shown(f.spk)}</strong>
      {f.pks?' dan Perjanjian Kerja Sama '+f.pks:''} menyatakan sebagai berikut:</p>
    {kind==='onboarding'&&<p>Pihak Kedua telah melaksanakan onboarding tenaga ahli yang diperlukan
      oleh Pihak Pertama untuk pekerjaan <strong>{shown(f.work)}</strong>. Posisi, identitas tenaga ahli dan tanggal mulai
      dicantumkan dalam tabel berikut.</p>}
    {kind==='sla'&&<p>Pihak Kedua telah menyelesaikan layanan untuk periode
      {f.periodLabel?' '+f.periodLabel:f.start||f.end?' '+date(f.start)+' – '+date(f.end):' yang dilaporkan'}, dengan hasil evaluasi
      Service Level Agreement sebagaimana dirinci di bawah.</p>}
    {kind==='pekerjaan'&&<p>Pihak Kedua menyatakan telah melaksanakan pekerjaan layanan sesuai SPK/PKS,
      dengan rincian pekerjaan dan dokumen pendukung terlampir.</p>}
    <ReferenceTable kind={kind} f={f}/>
    {kind==='pekerjaan'&&billing.length>0&&<section className="ba-source-table-section">
      <h4>Rincian tagihan</h4>
      <table className="ba-source-data-table"><thead><tr><th>No.</th><th>Dokumen</th><th>Deskripsi</th><th>Total tagihan</th></tr></thead>
        <tbody>{billing.map((row,index)=><tr key={row.id}><td>{index+1}</td><td>{row.document}</td><td>{row.description}</td>
          <td>{row.amount?currencyLabel(parseRupiahInput(row.amount)??0):'—'}</td></tr>)}</tbody>
      </table>
      {billing.some(row=>row.amount)&&<p>Terbilang: {terbilang(billing.reduce((sum,row)=>sum+(parseRupiahInput(row.amount)??0),0))} rupiah.</p>}
    </section>}
    {f.details&&<p className="pre-wrap">{f.details}</p>}
    <p>Demikian Berita Acara ini dibuat sebagai bukti pelaksanaan pekerjaan dan ditandatangani
      oleh pihak-pihak yang berwenang.</p>
    <Signatures f={f} kind={kind}/>
  </div>;
}
export function BastReferencePaper({kind,draft,showLogo,savedLogo}:Props){
  const logo=useDocumentLogo('bast');
  const f=draft.fields;
  const src=savedLogo??logo;
  if(kind==='ceklis')return <ChecklistPaper f={f}/>;
  if(['monitoring','monitoringTkdn','verifikasi','capaianTkdn'].includes(kind))return <CompliancePaper kind={kind} f={f} logo={src} showLogo={showLogo}/>;
  if(['bast1','progress100','laporan100','parsial','tescom','trainingInfra','manualBook'].includes(kind))
    return <InfrastructurePaper kind={kind} f={f} logo={src} showLogo={showLogo}/>;
  if(['sit','uat','golive'].includes(kind))return <SoftwarePaper kind={kind} f={f} logo={src} showLogo={showLogo}/>;
  return <ServicePaper kind={kind} f={f} logo={src} showLogo={showLogo} billing={draft.billing}/>;
}
