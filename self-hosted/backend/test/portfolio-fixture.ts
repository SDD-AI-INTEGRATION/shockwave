import {zipSync,strToU8} from 'fflate';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgRel='http://schemas.openxmlformats.org/package/2006/relationships';
const labels=['No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar','Perode awal','Perode akhir','Kontrak porsi YYYY','Realisasi revenue','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion'];
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const col=(i:number)=>i<26?String.fromCharCode(65+i):'A'+String.fromCharCode(65+i-26);
export function portfolioFixture(input:{year:number;rows:{row:number;values:(string|number|boolean|null)[]}[]},compactMonitoring=false){
  const length=input.rows[0].values.length;
  const headers=length===35?['No.','No project','Project Desc','Alias','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir','Kont porsi '+input.year,'Real. Rev '+input.year,...labels.slice(12,24),'Stat. Proyek','Stat. Penagihan','Dok.','Sales','PM','Dept','Usia Proyek','Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS','Risk']:[...labels.map((h,i)=>i===10?'Kontrak porsi '+input.year:h),...(length===32?['Keterangan']:['Keterangan Minggu Lalu','Keterangan Saat Ini',...(length===34?['Catatan SPK / PKS']:[])])];
  const indices=compactMonitoring?[0,1,2,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,30,34,27,28,29,31,32]:headers.map((_,i)=>i);
  const xmlRow=(n:number,values:(string|number|boolean|null)[])=>'<row r="'+n+'">'+values.map((v,i)=>{
    const ref=col(i)+n;
    return v===null?'':typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':typeof v==='boolean'?'<c r="'+ref+'" t="b"><v>'+Number(v)+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+escape(v)+'</t></is></c>';
  }).join('')+'</row>';
  return Buffer.from(zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+pkgRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Data proyek" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkgRel+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+main+'"><sheetData>'+xmlRow(1,indices.map(i=>headers[i]))+input.rows.map(r=>xmlRow(r.row,indices.map(i=>r.values[i]))).join('')+'</sheetData></worksheet>'
  }).map(([k,v])=>[k,strToU8(v)]))));
}
