import { parseFormNumber } from '../../../packages/shared/form-number';
import { formatRupiah } from "../../../packages/shared/money";
export const bastTemplates = {
  bast1:{label:'BAST 1',title:'Berita Acara Serah Terima Tahap 1',category:'Infrastructure',form:'work',narrative:'Pihak Pertama menerima hasil pekerjaan tahap pertama sesuai ruang lingkup, spesifikasi, dan kriteria penerimaan yang disepakati.'},
  bast2:{label:'BAST 2',title:'Berita Acara Serah Terima Tahap 2',category:'Infrastructure',form:'work',narrative:'Pihak Pertama menerima hasil pekerjaan tahap kedua setelah pemeriksaan atas kelengkapan dan kesesuaiannya.'},
  progress100:{label:'BA Pemeriksaan Progress 100%',title:'Berita Acara Pemeriksaan Prestasi Pekerjaan Progres 100%',category:'Infrastructure',form:'process',narrative:'Para pihak telah memeriksa penyelesaian seluruh ruang lingkup pekerjaan. Hasil pemeriksaan dinyatakan selesai 100% sesuai dokumen kontrak dan lampiran pemeriksaan.'},
  laporan100:{label:'BA Laporan Pekerjaan 100%',title:'Berita Acara Laporan Prestasi Pekerjaan Progres 100%',category:'Infrastructure',form:'acknowledgment',narrative:'Para pihak melakukan pemeriksaan bersama dan menyatakan laporan pelaksanaan pekerjaan telah mencapai 100% sesuai hasil pemeriksaan serta dokumen pendukung.'},
  parsial:{label:'BA Parsial',title:'Berita Acara Serah Terima Parsial',category:'Infrastructure',form:'work',narrative:'Serah terima ini berlaku untuk bagian pekerjaan yang tercantum dalam rincian dan lampiran, tanpa menghapus kewajiban atas bagian pekerjaan lainnya.'},
  ceklis:{label:'BA Ceklis',title:'Berita Acara Pemeriksaan dan Ceklis',category:'Infrastructure',form:'process',narrative:'Pemeriksaan dilakukan berdasarkan daftar cek yang disepakati. Status, catatan, dan tindak lanjut setiap butir dituangkan pada lampiran berita acara.'},
  tescom:{label:'BA Tescom',title:'Berita Acara Test Commissioning',category:'Infrastructure',form:'process',narrative:'Test commissioning dilaksanakan untuk memastikan perangkat dan sistem terpasang, berfungsi, serta memenuhi parameter teknis yang disepakati.'},
  trainingInfra:{label:'BA Training',title:'Berita Acara Training Infrastruktur',category:'Infrastructure',form:'process',narrative:'Pelatihan pengoperasian dan pemeliharaan infrastruktur telah diberikan kepada peserta. Materi, daftar hadir, dan hasil pelatihan menjadi lampiran.'},
  manualBook:{label:'BAST Manual Book',title:'Berita Acara Serah Terima Manual Book',category:'Infrastructure',form:'work',narrative:'Pihak Kedua menyerahkan dan Pihak Pertama menerima manual book yang mencakup petunjuk penggunaan, konfigurasi, dan pemeliharaan.'},
  fsdtsd:{label:'BA FSD & TSD',title:'Berita Acara Serah Terima FSD dan TSD',category:'Software',form:'process',narrative:'Dokumen Functional Specification Document (FSD) dan Technical Specification Document (TSD) telah diserahkan dan diperiksa terhadap kebutuhan serta rancangan teknis yang disepakati.'},
  sit:{label:'BA SIT',title:'Berita Acara Tes Pengujian System Integration Testing (SIT)',category:'Software',form:'process',narrative:'System Integration Test telah dilaksanakan untuk memeriksa integrasi antarmodul dan sistem. Skenario, hasil, temuan, dan tindak lanjut dicantumkan pada lampiran.'},
  uat:{label:'BA UAT',title:'Berita Acara User Acceptance Test (UAT)',category:'Software',form:'process',narrative:'User Acceptance Test telah dilaksanakan bersama pengguna untuk memastikan fungsi sistem memenuhi kebutuhan bisnis. Hasil persetujuan dan catatan pengujian menjadi lampiran.'},
  golive:{label:'BA GOLIVE',title:'Berita Acara Go Live',category:'Software',form:'process',narrative:'Para pihak menyatakan kesiapan dan persetujuan untuk mengoperasikan sistem pada lingkungan produksi setelah pemeriksaan prasyarat go-live.'},
  pir:{label:'BA PIR',title:'Berita Acara Post Implementation Review',category:'Software',form:'process',narrative:'Post Implementation Review dilakukan untuk mengevaluasi hasil implementasi, kendala, manfaat, serta rekomendasi perbaikan setelah sistem beroperasi.'},
  trainingSoftware:{label:'BA TRAINING',title:'Berita Acara Pelaksanaan Pelatihan Aplikasi',category:'Software',form:'process',narrative:'Pelatihan penggunaan aplikasi telah diberikan kepada peserta sesuai materi dan agenda. Daftar hadir serta evaluasi pelatihan menjadi lampiran.'},
  pekerjaan: { label:'BAST Pekerjaan', title:'Berita Acara Serah Terima Pekerjaan',category:'Managed Service',form:'work',narrative:'Pihak Pertama menerima pekerjaan layanan terkelola yang telah dilaksanakan sesuai ruang lingkup dan ketentuan kontrak.' },
  onboarding:{label:'BA Onboarding',title:'Berita Acara Onboarding Pekerjaan',category:'Managed Service',form:'acknowledgment',narrative:'Pihak Kedua telah melaksanakan onboarding tenaga ahli atau personel untuk pekerjaan yang disepakati. Identitas penugasan, posisi, periode, dan rincian pekerjaan dicantumkan pada berita acara ini.'},
  sla:{label:'BA SLA',title:'Berita Acara Evaluasi Service Level Agreement',category:'Managed Service',form:'process',narrative:'Para pihak telah mengevaluasi pencapaian Service Level Agreement (SLA) pada periode yang dicantumkan. Metrik layanan, bukti, pengecualian, dan tindak lanjut tercantum pada lampiran.'},
  monitoring:{label:'BA MONITORING PDN',title:'Laporan Monitoring Capaian PDN',category:'Lain-lain',form:'monitoring',narrative:'Monitoring dilakukan terhadap komitmen dan capaian Produk Dalam Negeri (PDN) pada pekerjaan ini.'},
  verifikasi:{label:'BA CAPAIAN PDN',title:'Pernyataan Verifikasi Akhir PDN',category:'Lain-lain',form:'verification',narrative:'Capaian Produk Dalam Negeri (PDN) diverifikasi berdasarkan dokumen pendukung dan hasil pemeriksaan yang disepakati.'},
  monitoringTkdn:{label:'BA MONITORING TKDN',title:'Laporan Monitoring Capaian TKDN',category:'Lain-lain',form:'monitoring',narrative:'Monitoring dilakukan terhadap komitmen dan realisasi Tingkat Komponen Dalam Negeri (TKDN) pada pekerjaan ini.'},
  capaianTkdn:{label:'BA CAPAIAN TKDN',title:'Pernyataan Verifikasi Akhir TKDN',category:'Lain-lain',form:'verification',narrative:'Capaian Tingkat Komponen Dalam Negeri (TKDN) diverifikasi berdasarkan dokumen pendukung dan hasil pemeriksaan yang disepakati.'},
};

export type BastKind = keyof typeof bastTemplates;
export type BastFields = {
  work:string; location:string; date:string; city:string; attachments:string; start:string; end:string;
  customer:string; division:string; customerSigner:string; customerRole:string;
  provider:string; providerSigner:string; providerRole:string; address:string;
  spk:string; spkDate:string; pks:string; pksDate:string; ppn:string; details:string; tableRows:string; additionalSigners:string; documentNumber:string; periodLabel:string; contractValue:string; finalContractValue:string; spml:string; spmlDate:string; deadline:string; maintenanceDays:string; signatureDate:string; consultant:string; consultantSigner:string; consultantRole:string;
  commitment:string; progress:string; interim:string; final:string;
};
export function bastRequiredFields(kind:BastKind):Array<keyof BastFields>{
  const form=bastTemplates[kind].form;
  return ['work','date','city','provider','providerSigner','providerRole',
    ...(form==='work'?['customer','customerSigner','customerRole','start','end'] as const:
      form==='acknowledgment'?['customer','customerSigner','customerRole'] as const:
      form==='monitoring'?['commitment','progress','interim'] as const:form==='verification'?['commitment','final'] as const:[])];
}
export type BillingRow = { id:string; document:string; description:string; amount:string };
export type BastDraft = { fields:BastFields; projectId:string; billing:BillingRow[]; showLogo?:boolean; htmlData?:import('./bast-html-source').BastHtmlData };

export const billingLimit = 50;
export const maxBillingAmount = 999_999_999_999;
export const blankBillingRow = ():BillingRow=>({
  id:crypto.randomUUID(),document:'Berita Acara Serah Terima Pekerjaan',description:'',amount:'',
});

export const blankBastFields:BastFields={
  work:'',location:'',date:'',city:'',attachments:'',start:'',end:'',
  customer:'',division:'',customerSigner:'',customerRole:'',
  provider:'PT Swadharma Duta Data',providerSigner:'',providerRole:'',address:'',
  spk:'',spkDate:'',pks:'',pksDate:'',ppn:'Termasuk PPN',details:'',tableRows:'',additionalSigners:'',documentNumber:'',periodLabel:'',contractValue:'',finalContractValue:'',spml:'',spmlDate:'',deadline:'',maintenanceDays:'',signatureDate:'',consultant:'',consultantSigner:'',consultantRole:'',
  commitment:'',progress:'',interim:'',final:'',
};

export function newBastDraft(kind:BastKind):BastDraft{
  return {
    fields:{...blankBastFields},
    projectId:'',
    showLogo:false,
    billing:bastTemplates[kind].form==='work'?[blankBillingRow()]:[],
  };
}

export function sampleBastDraft(kind:BastKind):BastDraft{
  const draft=newBastDraft(kind);
  return {
    ...draft,
    fields:{
      ...draft.fields,work:'Portal Layanan Aurora',location:'Kantor Koperasi Cahaya Fiktif\nJakarta',
      date:'2026-11-16',city:'Jakarta',start:'2026-08-01',end:'2026-10-31',
      attachments:bastTemplates[kind].form==='work'?'Daftar hasil pemeriksaan\nDokumen serah terima':kind==='monitoring'||kind==='monitoringTkdn'?'Rekap realisasi dan bukti pendukung':'',
      customer:'Koperasi Cahaya Fiktif',division:'Divisi Teknologi',customerSigner:'Rani Fiktif',customerRole:'Kepala Divisi',
      providerSigner:'Naya Fiktif',providerRole:'Project Manager',address:'Kantor Proyek Aurora, Jakarta',
      spk:'SPK/DEMO/2026-014',spkDate:'2026-07-21',pks:'PKS/DEMO/2026-021',pksDate:'2026-07-24',
      commitment:'80',progress:'75',interim:'82,5',final:'84',
      details:'Pekerjaan dan hasil pemeriksaan sesuai lampiran contoh.',
      tableRows:'',additionalSigners:'',
    },
    billing:bastTemplates[kind].form==='work'?[{...blankBillingRow(),description:'Pelaksanaan pekerjaan sesuai ruang lingkup dan dokumen kontrak',amount:'145000000'}]:[],
  };
}

const digits=['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'];
export function terbilang(num:number):string{
  if(num===0)return 'nol';
  if(num<12)return digits[num];
  if(num<20)return terbilang(num-10)+' belas';
  if(num===100)return 'seratus';
  if(num===1000)return 'seribu';
  for(const [value,unit] of [[1e12,'triliun'],[1e9,'miliar'],[1e6,'juta'],[1000,'ribu'],[100,'ratus'],[10,'puluh']] as const){
    if(num<value)continue;
    const quotient=Math.floor(num/value), rest=num%value;
    const prefix=value===100&&quotient===1?'seratus':value===1000&&quotient===1?'seribu':terbilang(quotient)+' '+unit;
    return prefix+(rest?' '+terbilang(rest):'');
  }
  return '';
}

const decimal=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
export const currencyLabel=formatRupiah;
export function readPercentage(value:string){
  return parseFormNumber(value,{max:100,allowDotDecimal:true});
}
export function percentLabel(value:string){
  const number=readPercentage(value);
  return number===null?'—':decimal.format(number)+'%';
}
export function verificationComparison(fields:BastFields,subject:'PDN'|'TKDN'='PDN'){
  const commitment=readPercentage(fields.commitment), verified=readPercentage(fields.final);
  if(commitment===null||verified===null)return 'Perbandingan terhadap komitmen '+subject+' belum tersedia.';
  const difference=verified-commitment;
  if(difference===0)return 'Nilai hasil verifikasi sama dengan nilai '+subject+' komitmen.';
  return 'Nilai hasil verifikasi '+decimal.format(Math.abs(difference))+' poin persentase '+(difference>0?'di atas':'di bawah')+' nilai '+subject+' komitmen.';
}
