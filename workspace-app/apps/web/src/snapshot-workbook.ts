import type {Workbook} from 'exceljs';
import {cumulativeTarget,type PortfolioTargetInfo} from '../../../packages/shared/corporate-target';
import {projectDataHeaders,projectDataSheet,snapshotMoney,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotViewRows} from '../../../packages/shared/snapshot-view';
import {assertReportRows} from '../../../packages/shared/snapshot-dashboard';
import {addGuide,workbookTable} from './workspace-workbooks';

function excelDate(value:string|number|boolean|null):string|number|boolean|Date|null{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number(value.slice(0,4))<1900)return value;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?date:value;
}

// orderedRows is the complete filtered/sorted result set, independent of the
// table's current page and presentation-only column visibility preferences.
export async function buildSnapshotWorkbook(year:number,orderedRows:SnapshotRow[],month:number,revision:number,target:PortfolioTargetInfo|undefined,active:boolean):Promise<Workbook>{
  assertReportRows(orderedRows);
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  const headers=projectDataHeaders(year,true,true);
  const sheet=workbookTable(book,projectDataSheet,headers,
    headers.map((_,index)=>index===0?8:index===2?50:index===4||index>=31?34:22));
  sheet.getColumn(2).numFmt='@';
  for(const column of [9,10])sheet.getColumn(column).numFmt='yyyy-mm-dd';
  for(let column=11;column<=24;column++)sheet.getColumn(column).numFmt='#,##0.00';
  for(const column of [32,33,34])sheet.getColumn(column).alignment={wrapText:true,vertical:'top'};
  const rows=snapshotViewRows(orderedRows,[],false);
  for(const [index,row] of rows.entries()){
    const values:Array<string|number|boolean|Date|null>=[...row.source_values];
    values[0]=index+1;
    values[1]=String(row.source_values[1]??row.project_code);
    values[8]=excelDate(row.source_values[8]);
    values[9]=excelDate(row.source_values[9]);
    sheet.addRow(values);
  }
  const reconciliation=workbookTable(book,'Rekonsiliasi',
    ['No project','Realisasi workbook (Rp)','Termin dibayar saat ini (Rp)','Relasi'],[28,32,34,22]);
  for(const row of rows)reconciliation.addRow([row.project_code,row.actual_amount,row.paid_through_cutoff,
    row.project_id?'Terhubung':row.link_state==='unavailable'?'Tidak tersedia':'Belum terhubung']);
  addGuide(book,[
    'Portofolio '+year+' / '+month+' revisi '+revision,
    active?'Versi workbook aktif; identitas dan keterangan proyek terhubung mengikuti data operasional yang dapat diakses saat ekspor.':'Revisi historis; data mengikuti snapshot yang dipilih.',
    'Ekspor mencakup seluruh baris laporan dalam hasil filter dan urutan tabel, sesuai hak akses. Pengaturan kolom dan halaman tabel tidak mengurangi kolom atau baris laporan yang diekspor.',
    'Nominal Data proyek dalam juta Rupiah. Tampilan dua desimal tidak membulatkan nilai sel; angka sumber tetap lengkap.',
    'Kolom Rupiah pada Rekonsiliasi disimpan sebagai teks untuk menjaga ketepatan. Termin dibayar adalah pembanding operasional saat ekspor, tidak dijumlahkan dengan realisasi workbook.',
    'Target kumulatif korporat saat ini: '+(target?.target?snapshotMoney(BigInt(cumulativeTarget(target.target,month))):'belum ditetapkan'),
    'File ini adalah ekspor data. Workbook unggahan asli tetap tersedia di Riwayat unggahan.',
    'Proyek yang belum tercakup laporan tidak dimasukkan ke workbook keuangan. Gunakan Daftar proyek saat ini (Rupiah) untuk mengekspor proyek yang dapat diakses dari daftar saat ini.',
  ]);
  return book;
}
