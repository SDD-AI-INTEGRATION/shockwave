import type {Workbook} from 'exceljs';
import {cumulativeTarget,type PortfolioTargetInfo} from '../../../packages/shared/corporate-target';
import {monitoringProjectHeaders,projectDataHeaders,projectDataMoneyUnit,projectDataSheet,snapshotConclusion,snapshotMoney,snapshotDashboardCategory,snapshotOperationalCategory,snapshotOwnerDepartment,snapshotPillarValue,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotProjectAge,snapshotAgeRisk,snapshotDateKey} from '../../../packages/shared/snapshot-table';
import {snapshotViewRows} from '../../../packages/shared/snapshot-view';
import {assertReportRows,isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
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
  const headers=orderedRows.some(row=>row.source_values.length===35)?monitoringProjectHeaders(year):projectDataHeaders(year,true,true);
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

const tableSource:Record<string,number>={name:2,alias:3,customer:4,division:5,subpillar:7,sales:27,pm:28,'contract-note':33};
function tableAmount(value:string|null){
  if(value===null)return null;
  const rupiah=BigInt(value),million=BigInt(projectDataMoneyUnit),asNumber=Number(rupiah);
  if(Number.isSafeInteger(asNumber))return asNumber/projectDataMoneyUnit;
  const fraction=(rupiah<0n?-rupiah:rupiah)%million;
  const sign=rupiah<0n?'-':'';
  const integer=(rupiah<0n?-rupiah:rupiah)/million;
  return sign+integer+(fraction?'.'+String(fraction).padStart(6,'0').replace(/0+$/,''):'');
}

function tableCell(row:SnapshotRow,id:string,index:number,compact=false){
  const invoice=/^invoice-(\d|1[01])$/.exec(id);
  if(invoice)return tableAmount(row.monthly_amounts[Number(invoice[1])]??null);
  if(Object.hasOwn(tableSource,id))return row.source_values[tableSource[id]]??null;
  switch(id){
    case 'number':return index+1;
    case 'code':return row.project_code;
    case 'pillar':return snapshotPillarValue(row.source_values[6])??row.source_values[6];
    case 'owner':return snapshotOwnerDepartment(row)||null;
    case 'start':case 'end':{
      const raw=row.source_values[id==='start'?8:9],date=snapshotDateKey(raw,true);
      return date===null?raw:new Date(date);
    }
    case 'contract':return tableAmount(row.contract_amount);
    case 'actual':return tableAmount(row.actual_amount);
    case 'status':return snapshotOperationalCategory(id,row.source_values[24]);
    case 'operational-status':return row.operational_status??null;
    case 'billing':return (compact?snapshotDashboardCategory:snapshotOperationalCategory)(id,row.source_values[25]);
    case 'docs':return (compact?snapshotDashboardCategory:snapshotOperationalCategory)(id,row.source_values[26]);
    case 'conclusion':return snapshotProjectAge(row)==='Kosong'?null:snapshotProjectAge(row);
    case 'project-risk':return snapshotAgeRisk(row);
    case 'last-week':return row.source_values.length>32?row.source_values[31]:null;
    case 'note':return row.source_values[row.source_values.length>32?32:31]??null;
    default:return null;
  }
}

export async function buildSnapshotTableWorkbook(rows:SnapshotRow[],columns:{id:string;label:string}[],align?:(id:string)=>'start'|'center'|'end'):Promise<Workbook>{
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  const fields=columns.filter(column=>column.id!=='detail');
  const sheet=workbookTable(book,projectDataSheet,fields.map(column=>column.label),
    fields.map(({id})=>id==='number'?8:id==='name'?48:['last-week','note','contract-note'].includes(id)?42:22));
  for(const [index,{id}] of fields.entries()){
    const column=sheet.getColumn(index+1);
    if(id==='start'||id==='end')column.numFmt=align?'dd/mm/yy':'dd/mm/yyyy';
    if(id==='number'||id==='contract'||id==='actual'||id.startsWith('invoice-')){
      column.numFmt='#,##0';
      column.alignment={horizontal:'right'};
    }
    if(['last-week','note','contract-note'].includes(id))column.alignment={wrapText:true,vertical:'top'};
    if(align){const direction=align(id);column.alignment={...column.alignment,horizontal:direction==='start'?'left':direction==='end'?'right':'center'};}
  }
  rows.forEach((row,index)=>sheet.addRow(fields.map(({id})=>tableCell(row,id,index,Boolean(align)))));
  addGuide(book,[
    'Data proyek mengikuti filter dan urutan baris pada saat ekspor. Semua halaman dalam hasil dan urutan kolom terpilih tercakup. Untuk impor, gunakan template Master Proyek standar.',
    'Nominal pada lembar Data proyek berskala jutaan. Format sel menampilkan bilangan bulat dan menyimpan nilai sumber.',
  ]);
  return book;
}
