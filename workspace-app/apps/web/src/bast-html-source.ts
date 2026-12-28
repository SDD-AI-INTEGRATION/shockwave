import type {BastKind,BastFields} from './bast-templates';

// Field definitions transcribed from "Shockwave-BAST-Template-Workspace(1).html".
// This is a DATA-ONLY manifest; it cannot run the uploaded HTML's localStorage,
// scripts, or standalone access-control logic in the hosted Shockwave application.
export type SourceControl='text'|'date'|'textarea'|'number'|'percent'|'select'|'images';
export type SourceField={key:string;label:string;control:SourceControl;required:boolean;options?:readonly string[];defaultValue?:string};
export type SourceGroup={title:string;fields:SourceField[]};
export type SourceRows={key:string;title:string;columns:SourceField[];min:number;initial?:Record<string,string>[]};
export type SourceTemplate={kind:BastKind;category:string;source:string;title:string;groups:SourceGroup[];rows:SourceRows[]};
const F=(key:string,label:string,control:SourceControl='text',required=true,options?:readonly string[],defaultValue?:string):SourceField=>
  ({key,label,control,required,options,defaultValue});
const O=(key:string,label:string,control:SourceControl='text')=>F(key,label,control,false);
const A=(key:string,label:string,defaultValue='')=>F(key,label,'textarea',true,undefined,defaultValue);
const D=(key:string,label:string)=>F(key,label,'date');
const P=(key:string,label:string)=>F(key,label,'percent');
const G=(title:string,...fields:SourceField[]):SourceGroup=>({title,fields});
const R=(key:string,title:string,columns:SourceField[],min=1,initial?:Record<string,string>[]):SourceRows=>({key,title,columns,min,initial});
const doc=(attachment=true,attachmentDate=true)=>G('Informasi dokumen',D('date','Tanggal berita acara'),F('city','Kota penandatanganan'),
  ...(attachment?[O('attachment','Lampiran','textarea'),...(attachmentDate?[O('attachmentDate','Tanggal lampiran','date')]:[])]:[]));
const project=(location=true)=>G('Informasi proyek',F('work','Nama pekerjaan / proyek','textarea'),
  ...(location?[F('location','Lokasi pekerjaan','textarea')]:[]));
const person=(prefix:'c'|'p'|'m',label:string,withAddress=false)=>G(label,
  F(prefix+'Org','Instansi / perusahaan'),
  F(prefix+'Name','Nama penandatangan'),F(prefix+'Role','Jabatan'),
  ...(withAddress?[F(prefix+'Address','Alamat','textarea')]:[]));
const customer=(address=false)=>person('c','Pemberi tugas / pihak pertama',address);
const provider=(address=false)=>person('p','Kontraktor / penyedia',address);
const consultant=(address=false)=>person('m','Konsultan pengawas',address);
const party=()=>G('Pihak pertama',F('cOrg','Perusahaan pihak pertama'),O('cDivision','Divisi / unit'),
  F('cName','Nama penandatangan'),F('cRole','Jabatan'));
const second=()=>G('Pihak kedua',F('pOrg','Perusahaan pihak kedua','text',true,undefined,'PT Swadharma Duta Data'),
  F('pName','Nama penandatangan'),F('pRole','Jabatan'));
const refs=(pks=false)=>G('Dasar pekerjaan',F('spk','Nomor SPK'),D('spkDate','Tanggal SPK'),
  ...(pks?[F('pks','Nomor PKS'),D('pksDate','Tanggal PKS')]:[]));
const knowing=()=>G('Mengetahui',F('approvalOrg','Instansi yang mengetahui'),
  F('approvalUnit','Divisi / unit'),O('approvalName','Nama penandatangan'),O('approvalRole','Jabatan'));
const contract=(kind:'parsial'|'progress100'|'bast1')=>G('Data kontrak dan pemeriksaan',
  F('package','Paket pekerjaan','textarea'),
  ...(kind==='parsial'?[F('projectName','Proyek','textarea'),F('appointment','Nomor surat penunjukan pelaksana'),
    D('appointmentDate','Tanggal surat penunjukan')]:[]),
  F('spk','Nomor SPK'),D('spkDate','Tanggal SPK'),F('spml','Nomor SPML'),
  D('spmlDate','Tanggal SPML'),F('contractValue',kind==='parsial'?'Nilai perjanjian / kontrak (Rp)':'Harga borongan (Rp)','number'),
  ...(kind==='parsial'?[O('taxNote','Keterangan jasa dan PPN')]:[]),
  D('deadline',kind==='parsial'?'Jatuh tempo awal proyek':'Jatuh tempo masa proyek'),
  ...(kind==='progress100'?[O('addendum','Addendum','textarea'),F('finalValue','Harga akhir (Rp)','number'),
    D('reportDate','Tanggal laporan prestasi'),P('achievement','Prestasi hasil pemeriksaan (%)')]:[]));
const signerCols=[F('unit','Unit / grup'),F('name','Nama'),F('role','Jabatan')];
const BA:SourceTemplate[]=[
 {kind:'ceklis',category:'Infrastructure',source:'Draft BA Ceklis.docx',title:'CEK LIST JARINGAN IT, INTERNET, IP PHONE DAN SOUND SYSTEM',
  groups:[G('Informasi dokumen',D('date','Tanggal pelaksanaan ceklis'),D('signatureDate','Tanggal pengesahan'),F('city','Kota penandatanganan')),
    project(),G('Hasil pemeriksaan',A('conclusion','Kesimpulan hasil ceklis')),customer(),consultant(),provider()],
  rows:[R('checklist','Cek list berdasarkan bagian pekerjaan',[
    F('group','Bagian','select',true,['A','B','C','D']),F('sub','Lokasi / subbagian'),O('no','No.'),
    F('item','Uraian pekerjaan','textarea'),F('bq','Volume BQ — Unit','number'),F('bqu','Volume BQ — Satuan'),
    F('installed','Vol terpasang — Unit','number'),F('insunit','Vol terpasang — Satuan'),
    F('result','Keterangan penerimaan','select',true,['Diterima','Tidak diterima']),O('note','Keterangan','textarea')])]},
 {kind:'laporan100',category:'Infrastructure',source:'Draft BA Laporan Pekerjaan 100%.docx',title:'Laporan Prestasi Pekerjaan Progres 100%',
  groups:[doc(true,false),project(),customer(true),consultant(true),provider(true),knowing()],
  rows:[R('prestasi','Uraian pekerjaan dan prestasi',[O('no','No.'),F('description','Uraian pekerjaan','textarea'),P('percent','Prestasi (%)')])]},
 {kind:'progress100',category:'Infrastructure',source:'Draft BA Pemeriksaan Progres 100%.docx',title:'Pemeriksaan Prestasi Pekerjaan Progres 100%',
  groups:[doc(),project(),provider(true),consultant(true),customer(true),contract('progress100'),knowing()],rows:[]},
 {kind:'tescom',category:'Infrastructure',source:'Draft BA Tescom Emerald - BNI.doc',title:'Test Commissioning',
  groups:[doc(),project(),customer(true),consultant(true),provider(true),
    G('Pelaksanaan test commissioning',F('scope','Objek pekerjaan / sistem','textarea'),
      A('network','Pengujian jaringan IT'),A('internet','Pengujian layanan internet'),
      A('audio','Pengujian IP Phone / Sound System'),A('result','Hasil keseluruhan dan kriteria penerimaan'),
      O('findings','Temuan dan tindak lanjut','textarea'))],rows:[]},
 {kind:'trainingInfra',category:'Infrastructure',source:'Draft BA Training Emerald - BNI.doc',title:'Training',
  groups:[doc(),project(),party(),G('Perwakilan pihak pertama tambahan',O('cName2','Nama perwakilan kedua'),O('cRole2','Jabatan perwakilan kedua')),
    second(),G('Pelaksanaan training',F('system','Sistem / perangkat yang dilatih'),A('materials','Materi dan lingkup training'),
      A('result','Pernyataan hasil pelaksanaan'))],rows:[]},
 {kind:'manualBook',category:'Infrastructure',source:'Draft BAST Manual Book Emerald - BNI.doc',title:'Serah Terima Panduan',
  groups:[doc(),project(),party(),G('Perwakilan pihak pertama tambahan',O('cName2','Nama perwakilan kedua'),O('cRole2','Jabatan perwakilan kedua')),
    second(),G('Dokumen panduan',F('system','Sistem / perangkat'),F('manual','Nama dokumen panduan'),
      A('contents','Cakupan dokumentasi teknis'),A('condition','Kondisi dokumen dan pernyataan penerimaan'))],rows:[]},
 {kind:'parsial',category:'Infrastructure',source:'Draft BAST Parsial.doc',title:'Serah Terima Parsial – Penggunaan Lebih Dahulu',
  groups:[doc(),project(),customer(true),provider(true),consultant(),contract('parsial'),
    G('Hasil pemeriksaan parsial',A('completion','Penyelesaian pekerjaan dan jangka waktu'),
      A('quality','Kualitas hasil pekerjaan'),A('usage','Penggunaan lebih dahulu oleh pengguna'),
      A('addendumNotes','Penyesuaian / addendum pekerjaan'),A('inspectionEvidence','Hasil pemeriksaan / lampiran')),knowing()],rows:[]},
 {kind:'bast1',category:'Infrastructure',source:'Draft FIX BAST I.docx',title:'Serah Terima I',
  groups:[doc(),project(),customer(),G('Dasar kewenangan pihak pertama',
    F('cDivision','Divisi / departemen pemberi kuasa'),F('cPowerNo','Nomor surat kuasa dan pemberian wewenang'),
    D('cPowerDate','Tanggal surat kuasa'),F('cDeedNo','Nomor akta kuasa direksi'),D('cDeedDate','Tanggal akta kuasa'),
    F('cDeedNotary','Notaris akta kuasa'),F('cConfirmNo','Nomor akta penegasan wewenang dan kuasa'),
    D('cConfirmDate','Tanggal akta penegasan'),F('cConfirmNotary','Notaris akta penegasan'),
    F('cRupsNo','Nomor akta keputusan RUPS / AD'),D('cRupsDate','Tanggal akta keputusan RUPS / AD'),
    F('cRupsNotary','Notaris keputusan RUPS / AD'),F('cAhuNo','Nomor surat AHU / pencatatan'),
    D('cAhuDate','Tanggal surat AHU'),F('cDomicile','Kedudukan'),F('cAddress','Alamat kantor pusat','textarea'),
    O('cAuthority','Keterangan dasar kewenangan lain','textarea')),provider(),
    G('Dasar kewenangan pihak kedua',F('pDeedNo','Nomor akta pendirian'),D('pDeedDate','Tanggal akta pendirian'),
      F('pDeedNotary','Notaris akta pendirian'),F('pDeedPlace','Kedudukan notaris'),F('pAmendNo','Nomor akta perubahan'),
      D('pAmendDate','Tanggal akta perubahan'),F('pAmendNotary','Notaris akta perubahan'),
      F('pLastNo','Nomor akta perubahan terakhir'),D('pLastDate','Tanggal akta perubahan terakhir'),
      F('pLastNotary','Notaris perubahan terakhir'),F('pLastPlace','Kedudukan notaris perubahan terakhir'),
      F('pAhuNo','Nomor AHU / pemberitahuan perubahan data perseroan'),D('pAhuDate','Tanggal pemberitahuan'),
      F('pDomicile','Kedudukan perseroan'),F('pAddress','Alamat perseroan','textarea'),
      O('pAuthority','Dasar kewenangan lain','textarea')),
    G('Konsultan pengawas',F('mOrg','Instansi konsultan')),contract('bast1'),
    G('Pasal 1 – Serah terima parsial',D('partialDate','Tanggal serah terima parsial'),A('scope','Lingkup pekerjaan termasuk tambahan')),
    G('Pasal 2 – Serah terima pertama & pemeliharaan',D('stiDate','Tanggal mulai STI'),
      F('maintenanceDays','Masa pemeliharaan (hari kalender)','number')),
    G('Pasal 3 – Kelengkapan lampiran',A('supporting','Daftar kelengkapan'))],rows:[]},
 {kind:'sit',category:'Software',source:'BA SIT.pdf',title:'BERITA ACARA TES PENGUJIAN SYSTEM INTEGRATION TESTING (SIT)',
  groups:[G('Informasi dokumen',F('number','Nomor BA SIT'),O('circular','Lampiran surat edaran')),
    G('Telah dilakukan pengujian',F('work','Nama pengembangan / proyek / aplikasi','textarea'),O('crf','No. CRF'),
      D('start','Tanggal mulai SIT'),D('end','Tanggal selesai SIT'),F('media','Media pengujian'),
      A('attachment','Lampiran')),G('Pernyataan',A('notes','Catatan hasil SIT'),A('conclusion','Pernyataan hasil dan tindak lanjut')),
    G('Mengetahui & Menyetujui',F('approvalUnit','Grup / unit'),F('approvalName','Nama penandatangan'),F('approvalRole','Jabatan'))],
  rows:[R('sitTests','Skenario tes SIT',[F('module','Modul / kategori'),O('no','No.'),
      F('type','Jenis','select',true,['Positif','Negatif','Abnormal']),F('script','Test Script','textarea'),
      F('status','Status SIT','select',true,['OK','Not OK','N/A','Pending'])]),
    R('sitActors','Pelaksana SIT',[F('name','Nama'),F('role','Jabatan'),F('unit','Unit / penyedia jasa')])]},
 {kind:'uat',category:'Software',source:'BA UAT.pdf',title:'BERITA ACARA USER ACCEPTANCE TEST (UAT)',
  groups:[G('Informasi dokumen',D('date','Tanggal UAT'),F('spk','Nomor SPK'),D('spkDate','Tanggal SPK'),
      F('attachment','Lampiran','text',true,undefined,'Test Script UAT')),project(false),
    G('Pihak yang melaksanakan',F('cOrg','Perusahaan pihak pertama'),F('pOrg','Perusahaan pihak kedua')),
    G('Skenario pengujian',F('scope','Siklus transaksi / objek uji','textarea'),
      A('positive','Positif test'),A('negative','Negatif test'),A('abnormal','Abnormal test')),
    G('Penandatangan pihak kedua',F('pName','Nama'),F('pRole','Jabatan'))],
  rows:[R('approvers','Penandatangan pihak pertama',signerCols,1,
    [{unit:'Grup Operasional'},{unit:'Grup IT Application Development'},{unit:'Grup Digital Banking'}])]},
 {kind:'golive',category:'Software',source:'BA Go Live.pdf',title:'BERITA ACARA GO LIVE',
  groups:[G('Informasi dokumen',D('date','Tanggal selesai Test Operation / Go Live'),F('spk','Nomor SPK'),
      D('spkDate','Tanggal SPK'),F('number','Nomor BA Go Live (lampiran)')),project(false),
    G('Pelaksanaan Test Operation',F('system','Nama aplikasi'),D('start','Tanggal awal agenda TO'),
      D('end','Tanggal akhir agenda TO'),F('cOrg','Pihak pertama'),F('pOrg','Pihak kedua'),
      F('outcome','Status Go Live','select',true,['Berhasil GO-LIVE','Belum GO-LIVE','GO-LIVE bersyarat'])),
    G('Penandatangan pihak kedua',F('pName','Nama'),F('pRole','Jabatan'))],
  rows:[R('approvers','Penandatangan pihak pertama',signerCols,1,
      [{unit:'Grup Operasional'},{unit:'Grup IT Operation & Infrastructure'},{unit:'Grup Digital Banking'},
       {unit:'Grup Pengembangan Jaringan'},{unit:'Grup Pengadaan & Pengelolaan Aset'},{unit:'Grup Akuntansi & Keuangan'}]),
    R('operation','Lampiran hasil Test Operation',[O('no','No.'),F('scenario','Langkah uji','textarea'),
      F('status','Status / hasil aktual','textarea'),O('evidence','Keterangan bukti gambar','textarea')]),
    R('paraf','Unit paraf pada lampiran',[F('unit','Unit paraf')],0,
      [{unit:'GRUP OPS'},{unit:'GRUP GIB'},{unit:'GRUP PPA'},{unit:'GRUP JAR'},{unit:'GRUP AKT'},{unit:'GRUP IOI'}])]},
 {kind:'onboarding',category:'Managed Service',source:'BA Onboarding.docx',title:'BERITA ACARA ONBOARDING',
  groups:[doc(false),project(),party(),second(),refs(),
    G('Pelaksanaan onboarding',F('period','Bulan / periode onboarding'),F('position','Posisi tenaga ahli'))],
  rows:[R('staff','Rincian tenaga ahli',[F('criteria','Kriteria tenaga ahli'),F('name','Nama'),D('start','Tanggal mulai')])]},
 {kind:'sla',category:'Managed Service',source:'BA SLA.docx',title:'BERITA ACARA LAPORAN SLA',
  groups:[doc(true,false),project(),G('Periode laporan',F('period','Periode SLA')),party(),second(),refs(true),
    G('Capaian SLA',P('totalSla','Total SLA tercapai (%)'),P('finalSla','SLA Final (%)'),
      A('evaluation','Evaluasi pencapaian dan pemenuhan target'))],rows:[]},
 {kind:'pekerjaan',category:'Managed Service',source:'BAST Pekerjaan.docx',title:'BERITA ACARA SERAH TERIMA PEKERJAAN',
  groups:[G('Informasi dokumen',D('date','Tanggal berita acara'),O('attachment','Lampiran','textarea')),
    project(),G('Periode pekerjaan',F('period','Periode dokumen'),F('executionPeriod','Periode pelaksanaan pekerjaan'),
      F('copies','Jumlah rangkap asli','number',true,undefined,'3')),
    party(),second(),refs(true),G('Pelaksanaan dan lampiran',A('details','Rincian pekerjaan / keterangan pendukung'))],rows:[]},
 ...(['PDN','TKDN'] as const).flatMap(subject=>([false,true] as const).map(final=>{
   const kind=(subject==='PDN'?(final?'verifikasi':'monitoring'):(final?'capaianTkdn':'monitoringTkdn')) as BastKind;
   return {kind,category:'Lain-lain',source:(final?'Pernyataan Verifikasi Akhir ':'Monitoring Capaian ')+subject+'.pdf',
     title:(final?'PERNYATAAN VERIFIKASI AKHIR ':'LAPORAN MONITORING CAPAIAN ')+subject,
     groups:[doc(),project(),
       ...(subject==='PDN'&&final?[G('Periode verifikasi',F('period','Periode verifikasi')),refs(true)]:[]),
       person('p','Penyedia Barang dan/atau Jasa',true),
       G('Capaian '+subject,P('commitment','Nilai '+subject+' komitmen (%)'),
         ...(final?[P('final','Nilai '+subject+' hasil verifikasi akhir (%)'),
           ...(subject==='PDN'?[P('progress','Progres pekerjaan (%)'),P('achievement','Nilai PDN capaian (%)')]:[])]:
           [P('progress','Progres pekerjaan (%)'),P('interim','Nilai '+subject+' capaian sementara (%)')]))],
     rows:[]};
 })) 
];
export const bastHtmlTemplates:Partial<Record<BastKind,SourceTemplate>>=Object.fromEntries(BA.map(item=>[item.kind,item]));
export const sourceFieldsBase:Partial<Record<string,keyof BastFields>>={
  work:'work',date:'date',city:'city',location:'location',attachment:'attachments',start:'start',end:'end',
  cOrg:'customer',cName:'customerSigner',cRole:'customerRole',cDivision:'division',
  pOrg:'provider',pName:'providerSigner',pRole:'providerRole',pAddress:'address',
  mOrg:'consultant',mName:'consultantSigner',mRole:'consultantRole',
  number:'documentNumber',period:'periodLabel',spk:'spk',spkDate:'spkDate',pks:'pks',pksDate:'pksDate',finalValue:'finalContractValue',
  spml:'spml',spmlDate:'spmlDate',contractValue:'contractValue',finalContractValue:'finalContractValue',
  deadline:'deadline',maintenanceDays:'maintenanceDays',signatureDate:'signatureDate',
  details:'details',commitment:'commitment',progress:'progress',interim:'interim',final:'final',
};
export type BastHtmlData={version:1;fields:Record<string,string>;rows:Record<string,Record<string,string>[]>};
export const emptyBastHtmlData=():BastHtmlData=>({version:1,fields:{},rows:{}});
export function valueForSourceField(field:SourceField,base:BastFields,html?:BastHtmlData){
  const baseKey=sourceFieldsBase[field.key];
  return baseKey?(base[baseKey]??''):(html?.fields[field.key]??field.defaultValue??'');
}
export function sourceRecordRows(kind:BastKind,key:string,html?:BastHtmlData){
  const spec=bastHtmlTemplates[kind]?.rows.find(row=>row.key===key);
  if(!spec)return [];
  const rows=html?.rows[key];
  return rows?.length?rows:(spec.initial?.length?spec.initial:Array.from({length:spec.min},()=>({})));
}


export function bastHtmlRequiredIssues(kind:BastKind,base:BastFields,html?:BastHtmlData):string[]{
  if(!html)return [];
  const source=bastHtmlTemplates[kind];if(!source)return [];
  const issues:string[]=[];
  function check(field:SourceField,value:string,context:string){
    if(field.required&&!value.trim())issues.push('Lengkapi '+context+' — '+field.label);
    if(!value.trim())return;
    if(field.control==='percent'||field.control==='number'){
      const amount=Number(value.trim().replace(',','.'));
      if(!Number.isFinite(amount)||amount<0||(field.control==='percent'&&amount>100))
        issues.push('Periksa nilai '+context+' — '+field.label);
    }
    if(field.control==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))))
      issues.push('Periksa tanggal '+context+' — '+field.label);
    if(field.control==='select'&&field.options&&!field.options.includes(value))
      issues.push('Pilihan tidak valid '+context+' — '+field.label);
  }
  for(const group of source.groups)
    for(const field of group.fields)check(field,valueForSourceField(field,base,html),group.title);
  for(const table of source.rows){
    const rows=sourceRecordRows(kind,table.key,html);
    if(rows.length<table.min)issues.push('Minimal '+table.min+' baris pada '+table.title);
    for(const [i,row] of rows.entries())for(const col of table.columns)
      check(col,row[col.key]??col.defaultValue??'',table.title+' baris '+(i+1));
  }
  return issues.slice(0,100);
}
