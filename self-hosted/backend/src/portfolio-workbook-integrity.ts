import {BadRequestException,ConflictException} from '@nestjs/common';
import {createRequire} from 'node:module';
import {posix} from 'node:path';
import {unzipSync,zipSync,strToU8} from 'fflate';
import {readSheet} from 'read-excel-file/node';
import {workbookRowMax} from './portfolio-workbook.js';

type Attrs=Record<string,string>;
type Sax={
  ns(namespaces:Record<string,string>):void;
  on(event:'openTag',handler:(name:string,attrs:()=>Attrs,decode:(s:string)=>string)=>void):void;
  on(event:'closeTag',handler:(name:string)=>void):void;
  on(event:'error'|'warn'|'attention',handler:()=>never):void;
  parse(xml:string):unknown;
};
const {Parser}=createRequire(import.meta.url)('saxen') as {Parser:new()=>Sax};
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgRel='http://schemas.openxmlformats.org/package/2006/relationships';
const invalid=()=>new BadRequestException('Struktur Data proyek tidak valid, terlalu besar, atau mengandung format yang tidak didukung.');
type Value=string|number|boolean|null;
type Row={row:number;values:Value[]};
type Source={year:number;rows:Row[]};
const labels=[
  'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar',
  'Perode awal','Perode akhir','Kontrak porsi YYYY','Realisasi revenue',
  'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
  'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion',
];
const oldNote='Keterangan',lastNote='Keterangan Minggu Lalu',currentNote='Keterangan Saat Ini',contractNote='Catatan SPK / PKS';
const key=(v:unknown)=>String(v??'').trim().toLowerCase();
function xml(bytes:Uint8Array,visit:(name:string,a:Attrs,parent:string|undefined)=>void){
  const source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const parser=new Parser();
  // XML reserves the xml prefix implicitly (e.g. xml:space="preserve" in
  // inline and shared Excel strings). Saxen 11 seeds its namespace matrix
  // from this map, so register the reserved namespace explicitly rather than
  // suppressing parser warnings or rewriting the input document.
  parser.ns({[main]:'x',[rel]:'r',[pkgRel]:'p','http://www.w3.org/XML/1998/namespace':'xml'});
  const parents:string[]=[];
  let roots=0,tags=0;
  parser.on('error',()=>{throw invalid()});
  parser.on('warn',()=>{throw invalid()});
  parser.on('attention',()=>{throw invalid()});
  parser.on('openTag',(name,getAttrs,decode)=>{
    if((!parents.length&&++roots!==1)||parents.length>=64||++tags>1_000_000)throw invalid();
    const a=Object.fromEntries(Object.entries(getAttrs()||{}).map(([k,v])=>[k,decode(v)]));
    visit(name,a,parents.at(-1));parents.push(name);
  });
  parser.on('closeTag',name=>{if(parents.pop()!==name)throw invalid()});
  parser.parse(source);
  if(roots!==1||parents.length)throw invalid();
}
const maxRows=5000,maxCols=256,maxGrid=250000;
function coord(ref:string|undefined){
  const m=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref??'');
  if(!m)throw invalid();
  const col=[...m[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0),row=Number(m[2]);
  if(row>maxRows||col>maxCols)throw invalid();
  return {row,col};
}
function guardSheet(bytes:Uint8Array){
  let row=0,lastCol=0,maxRow=0,maxCol=0,cells=0;
  xml(bytes,(name,a,parent)=>{
    if(!parent&&name!=='x:worksheet')throw invalid();
    if(name==='x:f'||name==='x:mergeCells'||name==='x:mergeCell')
      throw new BadRequestException('Gunakan nilai tetap tanpa rumus atau sel gabungan pada lembar Data proyek.');
    if(name==='x:dimension'){
      const refs=a.ref?.split(':')??[];
      if(!refs.length||refs.length>2)throw invalid();
      for(const r of refs){const c=coord(r);maxRow=Math.max(maxRow,c.row);maxCol=Math.max(maxCol,c.col);}
    }
    if(name==='x:row'){
      if(parent!=='x:sheetData'||!/^[1-9]\d{0,6}$/.test(a.r??''))throw invalid();
      const next=Number(a.r);
      if(next<=row||next>maxRows)throw invalid();
      row=next;lastCol=0;maxRow=Math.max(row,maxRow);
    }
    if(name==='x:c'){
      if(parent!=='x:row'||a.t==='e')throw invalid();
      const c=coord(a.r);
      if(c.row!==row||c.col<=lastCol||++cells>maxGrid)throw invalid();
      lastCol=c.col;maxCol=Math.max(maxCol,c.col);
    }
    if(maxRow*maxCol>maxGrid)throw invalid();
  });
  if(!cells)throw invalid();
}
// The caller has already performed AV screening and bounded ZIP preflight.
// Repackage only the independently selected worksheet/styles/shared strings,
// avoiding other sheets, external links, and alternate ZIP interpretations.
function safeArchive(bytes:Buffer){
  const base=unzipSync(bytes,{filter:p=>p.name==='xl/workbook.xml'||p.name==='xl/_rels/workbook.xml.rels'});
  const workbook=base['xl/workbook.xml'],relationships=base['xl/_rels/workbook.xml.rels'];
  if(!workbook||!relationships)throw invalid();
  let sheetId:string|undefined,date1904=false;
  xml(workbook,(name,a,parent)=>{
    if(!parent&&name!=='x:workbook')throw invalid();
    if(name==='x:workbookPr'&&parent==='x:workbook')date1904=a.date1904==='1'||a.date1904==='true';
    if(name==='x:sheet'&&parent==='x:sheets'&&key(a.name)==='data proyek'){
      if(sheetId||a.name!=='Data proyek'||!a['r:id'])throw invalid();
      sheetId=a['r:id'];
    }
  });
  if(!sheetId)throw new BadRequestException('Lembar Data proyek tidak ditemukan.');
  const targets=new Map<string,string>(),ids=new Set<string>();
  xml(relationships,(name,a,parent)=>{
    if(!parent&&name!=='p:Relationships')throw invalid();
    if(name!=='p:Relationship')return;
    if(!a.Id||ids.has(a.Id))throw invalid();ids.add(a.Id);
    const kind=a.Type?.startsWith(rel+'/')?a.Type.slice(rel.length+1):'';
    if(a.Id===sheetId&&kind!=='worksheet')throw invalid();
    if(a.Id!==sheetId&&kind!=='styles'&&kind!=='sharedStrings')return;
    if(a.TargetMode==='External'||!a.Target||/[%\\?#:\x00-\x20]/.test(a.Target)||targets.has(kind))throw invalid();
    const path=posix.normalize(a.Target.startsWith('/')?a.Target.slice(1):'xl/'+a.Target);
    if(!/^xl\/[A-Za-z0-9_.\/-]+\.xml$/.test(path)||path.split('/').includes('..'))throw invalid();
    targets.set(kind,path);
  });
  if(!targets.has('worksheet'))throw invalid();
  const selected=unzipSync(bytes,{filter:p=>[...targets.values()].includes(p.name)});
  const sheet=selected[targets.get('worksheet')!];
  if(!sheet)throw invalid();
  guardSheet(sheet);
  const out:Record<string,Uint8Array>={
    'xl/workbook.xml':strToU8('<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><workbookPr date1904="'+(date1904?'1':'0')+'"/><sheets><sheet name="Data proyek" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/worksheets/sheet1.xml':sheet,
  };
  let links='<Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/>';
  let types='<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
  for(const [i,kind,root] of [[2,'styles','x:styleSheet'],[3,'sharedStrings','x:sst']] as const){
    const path=targets.get(kind);if(!path)continue;
    const data=selected[path];if(!data)throw invalid();
    xml(data,(name,_a,parent)=>{if(!parent&&name!==root)throw invalid()});
    out['xl/'+kind+'.xml']=data;
    links+='<Relationship Id="rId'+i+'" Type="'+rel+'/'+kind+'" Target="'+kind+'.xml"/>';
    types+='<Override PartName="/xl/'+kind+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+kind+'+xml"/>';
  }
  out['xl/_rels/workbook.xml.rels']=strToU8('<Relationships xmlns="'+pkgRel+'">'+links+'</Relationships>');
  out['_rels/.rels']=strToU8('<Relationships xmlns="'+pkgRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  out['[Content_Types].xml']=strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+types+'</Types>');
  return Buffer.from(zipSync(out,{level:0}));
}
export async function parsePortfolioWorkbook(bytes:Buffer):Promise<Source>{
  try{
    const rows=await readSheet(safeArchive(bytes));
    const header=rows[0]?.map(key)??[];
    const years=header.flatMap(h=>{const m=/^(?:kontrak|kont) porsi (20\d{2})$/.exec(h);return m?[Number(m[1])]:[]});
    if(years.length!==1)throw new BadRequestException('Gunakan tepat satu judul Kontrak porsi YYYY.');
    const last=header.includes(key(lastNote)),current=header.includes(key(currentNote)),old=header.includes(key(oldNote)),contract=header.includes(key(contractNote));
    if(last!==current||(last&&old)||(contract&&!last))throw invalid();
    const modern=header.includes('risk')&&header.includes('project desc');
    const headers=modern?[
      'No.','No project','Project Desc','Alias','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir',
      'Kont porsi '+years[0],'Real. Rev '+years[0],'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
      'Stat. Proyek','Stat. Penagihan','Dok.','Sales','PM','Dept','Usia Proyek',lastNote,currentNote,contractNote,'Risk',
    ]:[...labels.map((label,i)=>i===10?'Kontrak porsi '+years[0]:label),...(last?[lastNote,currentNote,...(contract?[contractNote]:[])]:[oldNote])];
    const indices=headers.map((h,n)=>{const k=key(h),i=header.indexOf(k);if((i<0&&!(modern&&(n===3||n===33)))||i!==header.lastIndexOf(k))throw invalid();return i});
    const parsed:Row[]=[];
    for(let i=1;i<rows.length;i++){
      const values=indices.map((column,index):Value=>{
        const v=rows[i]?.[column];
        if(v===null||v===undefined||String(v).trim()==='')return null;
        if(index>=10&&index<=23){if(typeof v!=='number'||!Number.isFinite(v))throw invalid();return v;}
        if(v instanceof Date)return v.toISOString().slice(0,10);
        // ExcelJS normalizes XML CRLF to LF. Match that representation without
        // folding any other whitespace or weakening original-workbook equality.
        if(index===1||index===2||typeof v==='string')return String(v).replace(/\r\n/g,'\n').trim();
        if(typeof v==='number'||typeof v==='boolean')return v;
        throw invalid();
      });
      if(values.every(v=>v===null))continue;
      if(parsed.length>=workbookRowMax||values.some(v=>typeof v==='string'&&(v.length>4000||v.includes('\u0000'))))throw invalid();
      parsed.push({row:i+1,values});
    }
    if(!parsed.length)throw invalid();
    return {year:years[0],rows:parsed};
  }catch(error){if(error instanceof BadRequestException)throw error;throw invalid();}
}
export async function verifyPortfolioWorkbook(bytes:Buffer,input:Source){
  const actual=await parsePortfolioWorkbook(bytes);
  if(actual.year!==input.year||JSON.stringify(actual.rows)!==JSON.stringify(input.rows))
    throw new ConflictException('Isi workbook asli tidak sama dengan pratinjau yang dikonfirmasi. Baca ulang workbook sebelum menerbitkan.');
  return actual;
}
