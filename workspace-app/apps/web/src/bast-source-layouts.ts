import type {BastKind} from './bast-templates';

// Structures observed in the supplied BA references. The references are not
// committed: this public repository contains only blank, reusable layouts.
export type BastTableSpec={heading:string;columns:readonly string[];example:string};
export const bastTableSpecs:Partial<Record<BastKind,BastTableSpec>>={
  ceklis:{heading:'Cek List Jaringan IT, Internet, IP Phone dan Sound System',columns:['Bagian (A/B/C/D)','No.','Uraian pekerjaan','Volume BQ - Unit','Volume BQ - Satuan','Vol Terpasang - Unit','Vol Terpasang - Satuan','Diterima','Tidak Diterima','Keterangan'],example:'A | 1 | Pengujian perangkat contoh | 1 | unit | 1 | unit | Ya | | Sesuai spesifikasi'},
  laporan100:{heading:'Laporan prestasi pekerjaan',columns:['No.','Uraian pekerjaan','Prestasi'],example:'1 | Penyelesaian instalasi dan pengujian | 100%'},
  progress100:{heading:'Ringkasan pemeriksaan prestasi pekerjaan',columns:['No.','Uraian pekerjaan','Hasil pemeriksaan'],example:'1 | Lingkup pekerjaan sesuai kontrak | 100%'},
  tescom:{heading:'Hasil test commissioning',columns:['No.','Objek pengujian','Hasil','Catatan'],example:'1 | Pengujian konektivitas perangkat | Baik | Sesuai kriteria'},
  trainingInfra:{heading:'Materi dan pelaksanaan training',columns:['No.','Materi','Peserta/Unit','Hasil'],example:'1 | Penggunaan perangkat | Tim operasional | Selesai'},
  manualBook:{heading:'Dokumen panduan yang diserahterimakan',columns:['No.','Dokumen panduan','Versi','Keterangan'],example:'1 | Panduan penggunaan | 1.0 | Telah diterima'},
  parsial:{heading:'Pekerjaan yang digunakan lebih dahulu',columns:['No.','Lingkup pekerjaan','Status','Keterangan'],example:'1 | Infrastruktur jaringan | Dapat digunakan | Berfungsi baik'},
  bast1:{heading:'Kelengkapan serah terima pertama',columns:['No.','Dokumen pendukung','Keterangan'],example:'1 | Laporan prestasi pekerjaan | Terlampir'},
  onboarding:{heading:'Rincian tenaga ahli yang di-onboard',columns:['No.','Kriteria tenaga ahli','Nama tenaga ahli','Tanggal mulai'],example:'1 | Full Stack Developer | Tenaga Ahli Contoh | 2026-12-01'},
  sla:{heading:'Evaluasi pencapaian SLA',columns:['Keterangan','SLA tercapai'],example:'Total SLA tercapai periode laporan | 100%'},
  pekerjaan:{heading:'Rincian pelaksanaan pekerjaan',columns:['No.','Uraian pekerjaan','Periode/Hasil'],example:'1 | Pelaksanaan layanan pemeliharaan | Bulan laporan'},
  sit:{heading:'Daftar hasil pengujian SIT',columns:['Modul/Kategori','No.','Jenis','Test script','Status SIT'],example:'Master Data | 1 | Positif | Validasi perubahan data | OK'},
  uat:{heading:'Daftar skenario UAT',columns:['No.','Jenis uji','Skenario','Status UAT'],example:'1 | Positif | Penggunaan fitur utama | Diterima'},
  golive:{heading:'Hasil test operation / bukti go-live',columns:['No.','Hasil test operation','Status','Bukti/Lampiran'],example:'1 | Simulasi transaksi | Berhasil | Bukti pengujian'},
};
// Only these reference documents actually contain structured tables in their bodies.
// Older draft rows for other kinds remain stored and may be edited as legacy attachments.
export const sourceTableKinds:readonly BastKind[]=['ceklis','laporan100','onboarding','sla','sit'];
export const sourceHasTable=(kind:BastKind)=>sourceTableKinds.includes(kind);
export const bastCounterpartyKinds:readonly BastKind[]=['ceklis','tescom','trainingInfra','sit','uat','golive','progress100','sla'];
export const bastConsultantKinds:readonly BastKind[]=['ceklis','tescom','laporan100','progress100','parsial'];
export const bastAdditionalApprovalKinds:readonly BastKind[]=['sit','uat','golive'];
export function encodeBastRows(rows:readonly (readonly string[])[]):string{return rows.map(row=>row.join(' | ')).join('\n')}
export function parsedBastRows(value:string,columns:number):string[][]{
  return value.split(/\r?\n/).filter(line=>line.trim()).slice(0,350).map(line=>{
    const cells=line.split('|').map(cell=>cell.trim());
    return [...cells.slice(0,columns),...Array(Math.max(0,columns-cells.length)).fill('')];
  });
}
export function invalidBastRows(value:string,columns:number):boolean {
  return value.split(/\r?\n/).filter(line=>line.trim()).length>350||
    value.split(/\r?\n/).filter(line=>line.trim()).some(line=>line.split('|').length!==columns);
}
