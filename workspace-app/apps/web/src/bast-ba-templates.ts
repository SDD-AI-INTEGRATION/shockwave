export const baTemplates = {
  fsd: {label:'BA FSD', fields:['FSD_DOCUMENT','FSD_REVIEW']},
  sit: {label:'BA SIT', fields:['ENVIRONMENT','PARTICIPANTS','SUPPORTING_DOCS'], rows:'activities'},
  uat: {label:'BA UAT', fields:['SCOPE','PARTICIPANTS','ACTIVITY_DATE','NOTES']},
  'go-live-aplikasi': {label:'BA Go Live Aplikasi', fields:['SYSTEM','ACTIVITY_DATE','ENVIRONMENT','NOTES']},
  'go-live-pekerjaan': {label:'BA Go Live Pekerjaan', fields:['COMPLETION']},
  pir: {label:'BA PIR', fields:['SCOPE','REPORT_TITLE','REPORT_NUMBER','REPORT_DATE','REPORT_ISSUER']},
  'pemeriksaan-perangkat': {label:'BA Pemeriksaan Perangkat', fields:['SCOPE','NOTES']},
  instalasi: {label:'BA Instalasi', fields:['SCOPE','NOTES']},
  'serah-terima-perangkat': {label:'BA Serah Terima Perangkat', fields:[], rows:'devices'},
  'unit-test-checklist': {label:'BA Unit Test Checklist', fields:['SYSTEM','MODEL','SERIAL','ACTIVITY_DATE'], rows:'checks'},
} as const;

export type BaKind = keyof typeof baTemplates;
export type BaRowKind = 'activities'|'devices'|'checks'|'shipments';
export const isBaKind = (value:string):value is BaKind=>Object.hasOwn(baTemplates,value);
export type BaField = readonly [key:string,label:string,type?:'date'|'textarea',required?:boolean];

export const baIdentity:BaField[] = [
  ['WORK','Nama pekerjaan',undefined,true],['DATE','Tanggal dokumen','date',true],
  ['CITY','Kota penandatanganan'],['LOCATION','Lokasi pekerjaan','textarea'],['ATTACHMENTS','Lampiran','textarea'],
];
export const baFirstParty:BaField[] = [
  ['CUSTOMER','Perusahaan Pihak Pertama',undefined,true],['DIVISION','Divisi Pihak Pertama'],
  ['CUSTOMER_SIGNER','Penanda tangan Pihak Pertama',undefined,true],['CUSTOMER_ROLE','Jabatan Pihak Pertama'],
];
export const baSecondParty:BaField[] = [
  ['PROVIDER','Perusahaan penyedia',undefined,true],['PROVIDER_SIGNER','Nama penanda tangan',undefined,true],['PROVIDER_ROLE','Jabatan penanda tangan'],
];
export const baReferences:BaField[] = [
  ['SPK','Nomor SPK'],['SPK_DATE','Tanggal SPK','date'],['PKS','Nomor PKS'],['PKS_DATE','Tanggal PKS','date'],
  ['ST','Nomor Surat Tugas'],['ST_DATE','Tanggal Surat Tugas','date'],
];
export const baDelivery:BaField[] = [
  ['SENDER','Nama pengirim'],['SENDER_ROLE','Jabatan pengirim'],['RECEIVER','Nama penerima'],['RECEIVER_ROLE','Jabatan penerima'],
];
export const baSpecific:Record<string,BaField> = {
  FSD_DOCUMENT:['FSD_DOCUMENT','Dokumen yang diserahkan',undefined,true],
  FSD_REVIEW:['FSD_REVIEW','Catatan penerimaan atau pemeriksaan','textarea'],
  ENVIRONMENT:['ENVIRONMENT','Lingkungan',undefined,true],
  PARTICIPANTS:['PARTICIPANTS','Divisi atau tim yang terlibat',undefined,true],
  SUPPORTING_DOCS:['SUPPORTING_DOCS','Dokumen pendukung','textarea'],
  SCOPE:['SCOPE','Ruang lingkup atau objek pekerjaan',undefined,true],
  ACTIVITY_DATE:['ACTIVITY_DATE','Tanggal pelaksanaan','date'],
  NOTES:['NOTES','Catatan pelaksanaan','textarea'],
  SYSTEM:['SYSTEM','Nama perangkat, aplikasi, atau sistem',undefined,true],
  COMPLETION:['COMPLETION','Uraian penyelesaian pekerjaan','textarea',true],
  REPORT_TITLE:['REPORT_TITLE','Judul laporan PIR',undefined,true],
  REPORT_NUMBER:['REPORT_NUMBER','Nomor laporan PIR'],
  REPORT_DATE:['REPORT_DATE','Tanggal laporan PIR','date'],
  REPORT_ISSUER:['REPORT_ISSUER','Penerbit laporan PIR'],
  MODEL:['MODEL','Tipe / model'],
  SERIAL:['SERIAL','Nomor seri'],
};

export const baRows:Record<BaRowKind,{heading:string; add:string; columns:readonly string[]}> = {
  activities:{heading:'Kegiatan SIT',add:'Tambah kegiatan',columns:['Kegiatan']},
  devices:{heading:'Daftar perangkat',add:'Tambah perangkat',columns:['Jenis Barang','Merek / Tipe','Qty']},
  checks:{heading:'Checklist pengujian',add:'Tambah item uji',columns:['Kategori','Item pengujian','Hasil','Catatan']},
  shipments:{heading:'Daftar pengiriman',add:'Tambah pengiriman',columns:['Tanggal','Lokasi','Penerima']},
};
export type BaRow = {id:string;cells:string[]};
export type BaDraft = {projectId:string;values:Record<string,string>;rows:Record<BaRowKind,BaRow[]>};
export function blankBaRow(kind:BaRowKind):BaRow {
  return {id:crypto.randomUUID(),cells:baRows[kind].columns.map(()=> '')};
}
export function newBaDraft(kind:BaKind):BaDraft {
  return {
    projectId:'',
    values:{PROVIDER:'PT Swadharma Duta Data',PROVIDER_ROLE:'Project Manager',
      ...(kind==='fsd'?{FSD_DOCUMENT:'Functional Specification Document'}:{}),
      ...(kind==='go-live-aplikasi'?{ENVIRONMENT:'Production'}:{})},
    rows:{activities:[blankBaRow('activities')],devices:[blankBaRow('devices')],checks:[blankBaRow('checks')],shipments:[]},
  };
}
export function baFieldErrors(kind:BaKind,draft:BaDraft):string[] {
  const inputs=[...baIdentity,...baFirstParty,...baSecondParty,...baTemplates[kind].fields.map(key=>baSpecific[key])];
  const issues=inputs.filter(([key,,,required])=>required&&!draft.values[key]?.trim()).map(([,label])=>label);
  if(kind==='serah-terima-perangkat'){
    const rows=draft.rows.devices.filter(row=>row.cells.some(value=>value.trim()));
    if(!rows.length||rows.some(({cells:[item,,qty]})=>!item.trim()||!/^\d+$/.test(qty)||!Number.isSafeInteger(Number(qty))||Number(qty)<1)){
      issues.push('Nama barang dan Qty bilangan bulat positif pada daftar perangkat');
    }
  }
  if(kind==='unit-test-checklist'){
    const rows=draft.rows.checks.filter(row=>row.cells.some(value=>value.trim()));
    if(!rows.length||rows.some(({cells:[category,item,result]})=>!category.trim()||!item.trim()||!['OK','Tidak OK','N/A'].includes(result))){
      issues.push('Kategori, item, dan hasil pada checklist pengujian');
    }
  }
  if(kind==='sit'&&!draft.rows.activities.some(row=>row.cells[0].trim()))issues.push('Minimal satu kegiatan SIT');
  for(const row of draft.rows.shipments.filter(row=>row.cells.some(value=>value.trim()))){
    if(row.cells.some(cell=>!cell.trim())){issues.push('Tanggal, lokasi, dan penerima pengiriman');break}
  }
  return issues;
}
