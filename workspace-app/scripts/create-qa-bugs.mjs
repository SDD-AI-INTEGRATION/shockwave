import ExcelJS from 'exceljs';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const out=resolve('..','outputs','shockwave-qa-20261219',process.argv[2]??'Daftar_Bug_Shockwave_PMO_2026-12-19.xlsx');
const book=new ExcelJS.Workbook();
book.creator='Shockwave PMO QA';
book.subject='Hasil pengujian lokal dan daftar bug';
book.created=new Date();
const navy='071162', blue='E8EEFF', pale='F3F6FC', red='FCE8E6', amber='FFF2D2', green='E2F3E9';
function sheet(name,headers,widths,rows){
  const ws=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
  ws.columns=headers.map((header,i)=>({header,key:'c'+i,width:widths[i]}));
  ws.getRow(1).height=32;
  ws.getRow(1).eachCell(cell=>{cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+navy}};cell.alignment={vertical:'middle',horizontal:'center',wrapText:true}});
  rows.forEach((row,index)=>{
    const line=ws.addRow(row);
    line.height=index===0&&name==='Ringkasan'?34:name==='Daftar Bug'?94:name==='Cakupan Uji'?56:32;
    line.eachCell({includeEmpty:true},cell=>{cell.font={name:'Aptos',size:10,color:{argb:'FF1C2940'}};cell.alignment={vertical:'top',wrapText:true};if(index%2===1)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+pale}}});
  });
  ws.autoFilter={from:{row:1,column:1},to:{row:Math.max(2,rows.length+1),column:headers.length}};
  ws.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
  ws.properties.defaultRowHeight=20;
  return ws;
}
const summary=sheet('Ringkasan',['Area','Hasil','Keterangan'],[29,22,98],[
  ['Lingkungan','localhost:8080','Aplikasi lokal sehat (halaman dan API HTTP 200). Tes tulis memakai database QA terpisah, bukan data utama.'],
  ['Bug terkonfirmasi','2 diperbaiki','Migrasi database baru dan penerbitan template BAST telah lolos uji integrasi terisolasi.'],
  ['Suite backend','70 lulus, 18 gagal','Migrasi dan validasi baru lulus. Sisa kegagalan terutama berasal dari fixture tes lama yang tidak memberi Department pada pengguna atau grup.'],
  ['Matriks BAST','20 lulus','Seluruh 20 jenis berhasil diterbitkan melalui API pada skema QA yang baru.'],
  ['Suite UI referensi','Lulus','8 rangkaian pemeriksaan yang dilaporkan oleh npm test di workspace-app.'],
  ['Browser multi-menu','Belum dijalankan ulang','Suite browser lama memakai fixture pengguna dan grup tanpa Department. Suite UI dari salinan deployment juga tidak menyertakan sites-v133.'],
  ['Batas hasil','Belum semua fitur teruji','Uji API 20 template dan migrasi bersih lulus. Alur end-to-end dengan akun dan data nyata tidak dijalankan.'],
]);
for(const row of [3,5,6])summary.getCell('B'+row).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+green}};
for(const row of [4,7,8])summary.getCell('B'+row).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+amber}};
const bugs=sheet('Daftar Bug',['ID','Prioritas','Modul','Ringkasan bug','Langkah reproduksi','Hasil yang diharapkan','Hasil aktual','Dampak','Bukti uji','Lokasi kode','Status'],[12,12,22,36,52,44,50,42,40,42,14],[
  ['BUG-001','P1','Instalasi / database','Migrasi skema baru gagal pada role tanpa Department','1. Siapkan PostgreSQL 18 kosong. 2. Jalankan migrasi pada skema QA. 3. Periksa grup bawaan PMO.','Migrasi selesai; aplikasi dan tes integrasi dapat menggunakan skema baru.','Sebelumnya ERROR 23502 karena grup bawaan tanpa Department. Sekarang grup bawaan tanpa anggota diberi Department PMO sebelum NOT NULL.','Instalasi baru dapat menyelesaikan migrasi. Fixture tes lama tanpa Department masih perlu penyesuaian.','Uji API terisolasi: migrasi skema baru lulus; tidak ada access_groups.master_unit_id kosong.','self-hosted/database/029-department-role-hierarchy.sql','Diperbaiki'],
  ['BUG-002','P1','BAST / BA Template','15 dari 20 template BA tidak dapat diterbitkan','1. Pilih salah satu dari 20 jenis BA. 2. Isi isian wajib sesuai jenis. 3. Terbitkan dokumen.','Dokumen dapat diterbitkan jika isian wajib sesuai jenis BA terisi.','Sebelumnya 15 jenis ditolak karena server meminta metrik PDN/TKDN. Sekarang validasi server mengikuti empat bentuk template.','Seluruh 20 jenis dapat diterbitkan melalui API dengan isian relevan.','Uji unit 20/20 lulus; uji integrasi API 20/20 lulus pada skema QA baru.','self-hosted/backend/src/sites-bast.ts','Diperbaiki'],
]);
for(let r=2;r<=3;r++){bugs.getCell('B'+r).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+red}};bugs.getCell('K'+r).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+green}}}
const coverage=sheet('Cakupan Uji',['Area fitur','Metode','Hasil','Bukti / rincian','Batas pengujian'],[28,34,22,81,70],[
  ['Aplikasi lokal dan API','HTTP / kesehatan container','Lulus','Halaman dan API mengembalikan 200; backend, frontend, database sehat.','Tidak memverifikasi setiap aksi pengguna.'],
  ['Build UI localhost','Build Docker self-hosted','Lulus','Vite dan Next.js berhasil dikompilasi; TypeScript selesai.','Build tidak membuktikan alur tulis.'],
  ['UI referensi lintas modul','npm test workspace-app','Lulus','8 rangkaian PASS: workbook, operasi, master, assignment, otorisasi, seed, impor dan ekspor.','Tes referensi, bukan semua skenario UI produksi.'],
  ['Backend lintas modul','npm test dengan DB QA terpisah','Gagal parsial','88 tes: 70 lulus, 18 gagal. Migrasi baru lulus; sebagian fixture lama melanggar aturan Department.','Kegagalan tersisa bukan hasil uji fungsi yang berhasil dijalankan.'],
  ['BAST 20 template','Validasi unit dan penerbitan API sintetis','Lulus','Seluruh 20 jenis lulus validasi dan berhasil diterbitkan pada skema QA terpisah.','Ekspor PDF/Word per jenis belum diuji.'],
  ['Browser end-to-end multi-menu','sites-assistant-smoke / browser-smoke','Belum diuji ulang','Runner lama memakai fixture tanpa Department; pengujian browser menyeluruh belum diulang.','Tidak boleh ditafsirkan sebagai lulus pada masing-masing fitur.'],
  ['Suite UI salinan deployment','npm test self-hosted/workspace-app','Terhalang','Folder sites-v133 yang dirujuk runner tidak tersedia pada salinan deployment.','Kendala harness pengujian, bukan bukti bug UI.'],
  ['OCR, antivirus, integrasi eksternal','Belum dijalankan end-to-end','Belum diuji','Memerlukan fixture dan layanan terkait; tidak ada hasil fungsi yang dapat disimpulkan.','Tidak ada klaim lulus.'],
]);
for(let r=2;r<=coverage.rowCount;r++){const status=String(coverage.getCell('C'+r).value);coverage.getCell('C'+r).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+(status==='Lulus'?green:status.startsWith('Gagal')?red:amber)}}}
const matrix=[
  ['Infrastructure','BAST 1','bast1'],['Infrastructure','BAST 2','bast2'],['Infrastructure','BA Pemeriksaan Progress 100%','progress100'],['Infrastructure','BA Parsial','parsial'],['Infrastructure','BA Ceklis','ceklis'],['Infrastructure','BA Tescom','tescom'],['Infrastructure','BA Training','trainingInfra'],['Infrastructure','BAST Manual Book','manualBook'],
  ['Software','BA FSD & TSD','fsdtsd'],['Software','BA SIT','sit'],['Software','BA UAT','uat'],['Software','BA GOLIVE','golive'],['Software','BA PIR','pir'],['Software','BA TRAINING','trainingSoftware'],
  ['Managed Service','BAST Pekerjaan','pekerjaan'],['Managed Service','BA SLA','sla'],
  ['Lain-lain','BA MONITORING PDN','monitoring'],['Lain-lain','BA CAPAIAN PDN','verifikasi'],['Lain-lain','BA MONITORING TKDN','monitoringTkdn'],['Lain-lain','BA CAPAIAN TKDN','capaianTkdn'],
];
const bast=sheet('Matriks BAST',['Kategori','Jenis dokumen','Kode','Terbitkan (uji server)','Keterangan'],[23,42,22,23,76],matrix.map(([category,label,kind])=>[category,label,kind,'Lulus','Berhasil diterbitkan melalui API pada skema QA baru dengan isian sesuai jenis.']));
for(let r=2;r<=bast.rowCount;r++){const cell=bast.getCell('D'+r);cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+(cell.value==='Lulus'?green:red)}}}
book.views=[{firstSheet:0,activeTab:0,visibility:'visible'}];
await mkdir(resolve('..','outputs','shockwave-qa-20261219'),{recursive:true});
await book.xlsx.writeFile(out);
const check=new ExcelJS.Workbook();await check.xlsx.readFile(out);
if(check.worksheets.length!==4||check.getWorksheet('Daftar Bug').rowCount!==3||check.getWorksheet('Matriks BAST').rowCount!==21)throw Error('Verifikasi workbook gagal');
console.log(out);
