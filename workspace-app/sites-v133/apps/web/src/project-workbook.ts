import { contractAmount, projectStatuses, resolvePillar, type Project } from '../../../packages/shared/domain';
import { formatMoneyNumber, parseRupiahInput } from '../../../packages/shared/money';
import { masterFields, projectDraft, validateProjectDraft, type ProjectCatalog, type ProjectImportRow, type ProjectOption } from '../../../packages/shared/project-entry';
import { contractNotesColumn, projectCode, projectDataColumns, projectDataHeaders, projectDataMoneyUnit, projectDataSheet, sourceText, weeklyNoteColumns } from '../../../packages/shared/workbook-migration';
import { normalizedProjectName } from '../../../packages/shared/workspace-admin';
import { downloadFile, excel } from './download';
import { readColumns, spreadsheetType, workbookTable, workbookText } from './workspace-workbooks';

const columns=['Nama proyek','Pilar','Pelanggan','Project Manager','Sales','Status','Tanggal mulai','Tanggal akhir',
  'Nilai kontrak (Rp)','Ketentuan penagihan','Jumlah sumber daya','Catatan SPK/PKS','Prognosa 2026 (Rp)','Realisasi 2026 (Rp)'];
export type ImportReview={year?:number;row:number;name:string;status:'valid'|'invalid'|'missing-reference'|'duplicate'|'empty';message:string;project?:ProjectImportRow};

export async function projectImportTemplate(year=2026){
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  const headers=[...projectDataHeaders(year,true),contractNotesColumn];
  const sheet=workbookTable(book,projectDataSheet,headers,
    headers.map((_,i)=>i===0?8:i===2?50:i===4||i===31?34:22));
  sheet.getColumn(2).numFmt='@';
  for(const col of [9,10])sheet.getColumn(col).numFmt='yyyy-mm-dd';
  for(let col=11;col<=24;col++)sheet.getColumn(col).numFmt='#,##0.00';
  const buffer=await book.xlsx.writeBuffer();
  downloadFile(new Blob([new Uint8Array(buffer)],{type:spreadsheetType}),'Template-Kosong-Data-Proyek.xlsx');
}

function matchOption(label:string,options:readonly ProjectOption[]){
  const key=normalizedProjectName(label);
  const exact=options.find(option=>option.id===label);
  if(exact)return exact.id;
  const matches=options.filter(option=>normalizedProjectName(option.label)===key);
  return matches.length===1?matches[0].id:label;
}

const pillarAliases:Record<string,string>={
  infrastructure:'IT Infrastructure',
  'manage services':'Managed Services',
  software:'Software Development',
};
const statusAliases:Record<string,string>={open:'Aktif',close:'Selesai',closed:'Selesai'};

export async function readProjectImport(file:File,catalog:ProjectCatalog,existing:Pick<Project,'detail'|'migrationSource'|'id'>[],beforeValidation?:()=>Promise<void>):Promise<ImportReview[]>{
  if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw new Error('Pilih file .xlsx dengan ukuran maksimal 5 MB.');
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  try{await book.xlsx.load(await file.arrayBuffer());}
  catch{throw new Error('File Excel tidak dapat dibaca. Pastikan file .xlsx utuh dan gunakan templat terbaru.');}
  const dataSheet=book.getWorksheet(projectDataSheet);
  const sheet=dataSheet??book.getWorksheet('Proyek');
  if(!sheet)throw new Error('Lembar Data proyek atau Proyek tidak ditemukan.');
  const years=dataSheet?(sheet.getRow(1).values as unknown[]).flatMap(cell=>{
    const year=/^kontrak porsi (20\d{2})$/i.exec(String(cell??'').trim())?.[1];
    return year?[Number(year)]:[];
  }):[];
  if(dataSheet&&years.length!==1)throw new Error('Isi satu kolom Kontrak porsi dengan tahun, misalnya Kontrak porsi 2026.');
  const weekly=dataSheet&&(sheet.getRow(1).values as unknown[]).some(value=>
    weeklyNoteColumns.some(label=>label.toLowerCase()===String(value??'').trim().toLowerCase()));
  const hasContractNotes=!!weekly&&(sheet.getRow(1).values as unknown[]).some(value=>
    String(value??'').trim().toLowerCase()===contractNotesColumn.toLowerCase());
  const headers=dataSheet?[...projectDataHeaders(years[0],Boolean(weekly)),...(hasContractNotes?[contractNotesColumn]:[])]:columns;
  await beforeValidation?.();
  const index=readColumns(sheet,headers);
  if(new Set(index).size!==headers.length||headers.some(label=>(sheet.getRow(1).values as unknown[])
    .filter(value=>String(value??'').trim().toLowerCase()===label.toLowerCase()).length!==1))
    throw new Error('Judul kolom berulang. Gunakan templat terbaru.');
  const reviews:ImportReview[]=[];
  const existingNames=new Set(existing.map(project=>normalizedProjectName(project.detail.name)));
  const fileNames=new Map<string,ImportReview[]>();
  sheet.eachRow({includeEmpty:false},(row,number)=>{
    if(number===1)return;
    const cells=index.map(i=>row.getCell(i));
    const item:ImportReview={year:years[0],row:number,name:cells[dataSheet?2:0].text.trim(),status:'invalid',message:''};
    reviews.push(item);
    try{
      const values=cells.map(workbookText);
      if(cells.every(cell=>!cell.text.trim())){
        item.status='empty';item.message='Baris kosong.';return;
      }
      if(dataSheet){
        const code=values[1];
        if(!code)throw new Error('Isi No project.');
        const key=projectCode(code);
        fileNames.set(key,[...(fileNames.get(key)??[]),item]);
        const source=cells.map((cell,i)=>{
          const raw=cell.value;
          if(!values[i])return null;
          if(raw instanceof Date)return raw.toISOString().slice(0,10);
          if(i>=10&&i<=23){
            const number=typeof raw==='number'?raw:parseRupiahInput(values[i]);
            if(number===null||!Number.isFinite(number))throw new Error('Isi angka pada '+headers[i]+'.');
            return number;
          }
          return i===1?code:typeof raw==='number'||typeof raw==='boolean'?raw:values[i];
        });
        const pillar=values[6].toLowerCase();
        const status=values[24].toLowerCase();
        const draft={...projectDraft(),name:values[2],pillarId:resolvePillar(pillarAliases[pillar]??values[6])?.id??values[6],
          status:statusAliases[status]??projectStatuses.find(option=>option.toLowerCase()===status)??(status||'Aktif'),
          start:sourceText(source[8]),end:sourceText(source[9]),billing:values[25],
          lastWeek:weekly?values[31].replace(/^[—–-]$/,''):'',currentWeek:values[weekly?32:31].replace(/^[—–-]$/,'')};
        const validation=validateProjectDraft(draft,catalog);
        if(!validation.fields)throw new Error(Object.values(validation.errors).join(' '));
        const actual=typeof source[11]==='number'&&source[11]>=0?source[11]*projectDataMoneyUnit:undefined;
        item.status='valid';item.message='Siap diimpor.';item.project={row:number,draft,actual,source:source.slice(0,projectDataColumns.length),contractNotes:hasContractNotes?values[33]:undefined};
        return;
      }
      const [name,pillar,customer,pm,sales,status,start,end,amount,billing,resourceCount,notes]=values;
      const key=normalizedProjectName(name);
      if(key)fileNames.set(key,[...(fileNames.get(key)??[]),item]);
      const date=(i:number,text:string)=>{
        const raw=cells[i].value;
        return raw instanceof Date?raw.toISOString().slice(0,10):text;
      };
      function money(i:number,legacy=false){
        const cell=cells[i];
        if(!cell.text.trim())return undefined;
        const value=typeof cell.value==='number'?cell.value:parseRupiahInput(cell.text)??(legacy?contractAmount(cell.text):null);
        if(value===null||!Number.isFinite(value)||value<0||value>(legacy?Number.MAX_SAFE_INTEGER:1e15))
          throw new Error('Nilai Rupiah tidak valid pada '+columns[i]+'.');
        if(legacy&&Math.abs(value*100-Math.round(value*100))>Math.max(1e-7,Math.abs(value)*Number.EPSILON*100))
          throw new Error('Nilai kontrak mendukung maksimal dua desimal.');
        return value;
      }
      const contract=amount?money(8,true):undefined;
      const draft={...projectDraft(),name,pillarId:resolvePillar(pillar)?.id??pillar,
        customerId:matchOption(customer,catalog.customerId),pmId:matchOption(pm,catalog.pmId),salesId:matchOption(sales,catalog.salesId),
        status:projectStatuses.find(option=>option.toLowerCase()===status.toLowerCase())??(status||'Aktif'),
        start:date(6,start),end:date(7,end),value:contract===undefined?'':formatMoneyNumber(contract),billing,resourceCount,notes};
      const plan=money(12),actual=money(13);
      const validation=validateProjectDraft(draft,catalog);
      if(!validation.fields){
        if((pillar&&validation.errors.pillarId)||masterFields.some(field=>draft[field]&&validation.errors[field])){
          item.status='missing-reference';
        }
        item.message=Object.values(validation.errors).join(' ');
        return;
      }
      item.status='valid';item.message='Siap ditambahkan.';item.project={row:number,draft,plan,actual};
    }catch(error){item.message=(error as Error).message;}
  });
  if(!reviews.length)throw new Error('Isi minimal satu proyek di lembar '+sheet.name+'.');
  for(const [name,items] of fileNames){
    const exists=!dataSheet&&existingNames.has(name);
    if(!exists&&items.length===1)continue;
    for(const item of items){
      if(item.status!=='valid')continue;
      item.status='duplicate';
      const identity=dataSheet?'Nomor proyek':'Nama proyek';
      item.message=exists?identity+' yang sama sudah ada di daftar proyek.':identity+' yang sama muncul beberapa kali dalam file.';
    }
  }
  const results:ImportReview[]=[];
  let previousRow=1;
  // Report gaps between populated rows without instantiating large blank ranges from the workbook.
  for(const item of reviews){
    if(item.row>previousRow+1)results.push({row:previousRow+1,name:'',status:'empty',message:
      item.row===previousRow+2?'Baris kosong.':'Baris '+(previousRow+1)+'–'+(item.row-1)+' kosong.'});
    results.push(item);previousRow=item.row;
  }
  return results;
}

export function downloadImportReport(rows:ImportReview[],saved:boolean,commitError:string){
  return excel('Laporan-Impor-Proyek','Hasil Impor',[
    ['Baris','Proyek','Hasil','Keterangan'],
    ...rows.map(row=>[row.row,row.name,
      row.status==='valid'?(saved?'Berhasil':commitError?'Gagal':'Belum disimpan'):['invalid','missing-reference'].includes(row.status)?'Gagal':'Dilewati',
      row.status==='valid'?(commitError||(saved?'Proyek diimpor.':row.message)):row.message]),
  ]);
}
