// Synthetic, public test data only. No published customer/people/project seed.
// The deliberately nonalphabetic workbook order distinguishes source order
// from an accidentally sorted project selector.
import {createRequire} from 'node:module';

// The workspace-only CI gate also consumes this fixture. Resolve its existing
// audited ZIP dependency without requiring a self-hosted/backend installation.
const {zipSync,strToU8}=createRequire(new URL('../../workspace-app/package.json',import.meta.url))('fflate');

// Public, non-secret credentials for the isolated synthetic preview only.
// The digest is a literal input to the unmodified historical verifier, not a
// password-hashing implementation supplied by this acceptance harness.
// Real self-hosted test users use a separate random password and Argon2.
export const publicReferenceLogin={
  email:'reviewer@shockwave.test',
  password:'phase5-public-reference-fixture',
  digest:'27b53d4f7f0e8f1789056071b89fd4a4a757236f3f4912dd8a0034dd4de6a900',
};

export const phase5Fixture={
  year:2027,month:9,filename:'phase5-synthetic-v133.xlsx',
  target:{year:2027,amount:137_000_000,weights:[0,0,100,0]},
  headers:[
    'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar','Perode awal','Perode akhir',
    'Kontrak porsi 2027','Realisasi revenue','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
    'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion',
    'Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS',
  ],
  rows:[
    {row:2,values:[1,'QA-P5-Z','Zulu acceptance','Zulu','Synthetic customer Z','Synthetic division','Managed Services','Synthetic service',
      '2027-01-01','2027-12-31',100,60,0,0,0,0,0,0,0,0,0,0,10,20,
      'Open','N','Lengkap','Synthetic sales Z','Synthetic manager Z','PMO','Hijau',
      'Zulu previous source week','Zulu current source week','Zulu source contract note']},
    {row:3,values:[2,'QA-P5-A','Alpha acceptance','Alpha','Synthetic customer A','Synthetic division','Software Development','Synthetic application',
      '2027-01-01','2027-12-31',20,0,0,-0.001,0.001,0,0,0,0,0,0,0,0,0,
      'Close','Y','Lengkap','Synthetic sales A','Synthetic manager A','PMO','Hijau',
      'Alpha previous source week','Alpha current source week','Alpha source contract note']},
  ],
  notes:{lastWeek:'Phase 5 previous week edited in browser',currentWeek:'Phase 5 current week edited in browser'},
};

export const parityExpectations={
  sourceCodes:['QA-P5-Z','QA-P5-A'],
  alphabeticalCodes:['QA-P5-A','QA-P5-Z'],
  contract:120_000_000,actual:60_000_000,futureForecast:30_000_000,projectedRevenue:90_000_000,
  positiveBaBalance:60_000_000,netBalance:60_000_000,remainingAfterProjection:30_000_000,target:137_000_000,achievement:43.8,
};

const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgRel='http://schemas.openxmlformats.org/package/2006/relationships';
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const col=i=>i<26?String.fromCharCode(65+i):'A'+String.fromCharCode(65+i-26);

// Independent literal OOXML fixture, not either application's export code.
// Both browsers receive these exact bytes; tests inspect their real downloads.
export function workbookBytes(fixture=phase5Fixture){
  const xmlRow=(n,values)=>'<row r="'+n+'">'+values.map((value,index)=>{
    const reference=col(index)+n;
    if(value===null||value===undefined)return '';
    if(typeof value==='number')return '<c r="'+reference+'"><v>'+value+'</v></c>';
    if(typeof value==='boolean')return '<c r="'+reference+'" t="b"><v>'+Number(value)+'</v></c>';
    return '<c r="'+reference+'" t="inlineStr"><is><t xml:space="preserve">'+escape(value)+'</t></is></c>';
  }).join('')+'</row>';
  const headers=fixture.headers??phase5Fixture.headers.map((label,index)=>index===10?'Kontrak porsi '+fixture.year:label);
  return Buffer.from(zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+pkgRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Data proyek" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkgRel+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+main+'"><sheetData>'+xmlRow(1,headers)+fixture.rows.map(row=>xmlRow(row.row,row.values)).join('')+'</sheetData></worksheet>',
  }).map(([path,content])=>[path,strToU8(content)])),{mtime:new Date('2027-01-01T00:00:00Z')}));
}
