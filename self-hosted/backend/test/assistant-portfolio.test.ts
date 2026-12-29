import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioRights,portfolioResult,parsePortfolio,pillarOf,planQuestion} from '../src/assistant-portfolio.js';
import type {User} from '../src/security.js';
import type {ProjectHealth} from '../src/insights.js';
import type {Menu} from '../src/menu-access.js';
const date='2026-12-29';
const projects=Array.from({length:217},(_,i)=>({id:String(i),code:'P'+i,name:'Example '+i,
  pillar:'Managed Services',status:i===0?'completed':'active',progress:0,days_late:0,days_to_end:2,
  start_date:'2026-01-01',end_date:'2026-12-31',week:2,risks:{high:0},actual:null})) as unknown as ProjectHealth[];
const extras=new Map(projects.map(p=>[p.id,{pillar:'Infrastruktur & Jaringan',contract:String(Number(p.id)+1000),workspace:{phases:[{items:[{name:'Setup',w:100,s:0,v:[50,80],actual:{2:0}}]}]}}]));
const query='Top 5 proyek pilar infra dengan kontrak porsi paling banyak dan buatkan PDF.';
function user(name:string,menus:Menu[]):User{
  return {role:name==='Admin'?'admin':name==='Viewer'?'viewer':'pm',id:'test',name,email:'test@example.invalid',
    access_group:{id:'group',name,menus,edit:false,approve:false,pmoDepartment:name.includes('PMO'),
    pmoAuthority:name==='Staff PMO'?'staff':name==='Manager PMO'?'manager':'none',dataScope:'assigned_pm_sales',
    permissions:Object.fromEntries(menus.map(m=>[m,['read']]))}};
}
for(const name of ['Admin','Staff PMO','Manager PMO','PM','Sales','Finance','Viewer','Disabled']){
  test('portfolio contract permissions: '+name,()=>{
    const menus:Menu[]=name==='Disabled'?['finance']:['assistant','dashboard'];
    if(name==='Finance')menus.push('finance');
    const rights=portfolioRights(user(name,menus));
    const result=portfolioResult(parsePortfolio(query)!,projects,extras,rights,date);
    if(['Admin','Staff PMO','Finance'].includes(name)){
      assert.equal(result.sources.length,5);
      assert.equal(result.sources[0],'P216');
      assert.match(result.answer,/Rp 1[.]216/);
    }else{
      assert.equal(result.mode,'insufficient');
      assert.doesNotMatch(result.answer,/Rp 1[.]216/);
    }
  });
}
const admin=portfolioRights(user('Admin',[]));
const ask=(q:string)=>portfolioResult(parsePortfolio(q)!,projects,extras,admin,date);
test('exclude completed and distinguish unknown from stale',()=>{
  for(const q of ['Proyek mana yang progresnya di bawah 50% tetapi kontraknya segera berakhir?',
    'Proyek mana yang sudah berjalan 3 bulan tetapi progresnya masih 0%?',
    'Proyek mana yang berpotensi gagal selesai tepat waktu?']){
    assert.equal(ask(q).sources.length,216);
    assert.ok(!ask(q).sources.includes('P0'));
  }
  for(const q of ['Tampilkan seluruh proyek yang belum diperbarui selama 14 hari','Tampilkan proyek yang mengalami penurunan progres dibanding minggu lalu']){
    assert.equal(ask(q).mode,'insufficient');
  }
  assert.equal(ask('Bandingkan performa ketiga pilar tahun ini').sources.length,217);
  assert.equal(pillarOf('Software Development'),'Software Development');
  assert.equal(parsePortfolio('Ringkas rapat terbaru'),null);
});
test('confirmed weekly drop, scoped history and empty export',()=>{
  const p=projects[1];
  const data=new Map([[p.id,{logs:['2026-11-01'],ops:{phases:[{tasks:[{actual:{1:50,2:40},weight:100,start:1,duration:4}]}]}}]]) as unknown as Parameters<typeof portfolioResult>[2];
  const result=(q:string)=>portfolioResult(parsePortfolio(q)!,[p],data,admin,date);
  assert.deepEqual(result('penurunan progres dibanding minggu lalu').sources,['P1']);
  assert.deepEqual(result('belum diperbarui selama 14 hari').sources,['P1']);
  assert.equal(result(query).mode,'insufficient');
});
test('snapshot status, subpillar, period and progress evidence stay distinct',()=>{
  const group=projects.slice(0,3);
  const data=new Map(group.map(p=>[p.id,{...extras.get(p.id),status:p.id==='0'?'OPEN':'CLOSE',sub:'Jaringan'}]));
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,group,data,admin,date);
  assert.deepEqual(run('Tampilkan proyek aktif').sources,['P0']);
  assert.deepEqual(run('Tampilkan proyek selesai').sources,['P1','P2']);
  assert.equal(run('Tampilkan seluruh proyek di bawah 75%').sources.length,3);
  assert.match(run('Verifikasi klasifikasi pilar dan subpilar').answer,/Jaringan/);
  assert.equal(run('Tampilkan seluruh proyek Januari 2025').mode,'insufficient');
  assert.match(run('Top 2 proyek progres tertinggi').answer,/Tidak ada peringkat pembeda/);
  data.delete('2');
  assert.deepEqual(run('Tampilkan seluruh proyek di bawah 75%').sources,['P0','P1']);
  assert.match(run('Berapa jumlah seluruh proyek yang saya tangani?').answer,/1 proyek tanpa progres terverifikasi/);
});
test('logbook activities and WBS are different reports and do not disclose attachments',()=>{
  const data=new Map([['1',{...extras.get('1'),books:[{week:2,entries:[{date:'2026-01-15',owner:'PIC A',activity:'Review',result:'OK',status:'Done',files:[{data:'secret-file'}]}]}]}]]) as unknown as Parameters<typeof portfolioResult>[2];
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,[projects[1]],data,admin,date);
  const log=run('Tampilkan riwayat logbook seluruh proyek saya');
  assert.match(log.answer,/15\/01\/2026.*Review.*PIC A.*OK.*Done/);
  assert.doesNotMatch(log.answer,/secret-file|Setup/);
  const wbs=run('Tampilkan riwayat WBS proyek saya');
  assert.match(wbs.answer,/Setup.*100%.*100%.*0%.*-100%/);
  assert.doesNotMatch(wbs.answer,/PIC A/);
});
test('dated logbook excludes future activity and converts legacy HTML to plain text',()=>{
  const entries=[{date:'2026-12-12',activity:'<b>Review</b>',result:'<p>OK &amp; valid</p><script>unsafe()</script>'},
    {date:'2027-03-13',activity:'Future signing',result:'later'}];
  const data=new Map([['1',{books:[{week:1,entries}]}]]) as unknown as Parameters<typeof portfolioResult>[2];
  const run=()=>portfolioResult(parsePortfolio('riwayat logbook')!,[projects[1]],data,admin,date);
  const result=run();
  assert.match(result.answer,/OK & valid/);
  assert.match(result.answer,/1 entri bertanggal/);
  assert.doesNotMatch(result.answer,/unsafe|Future signing|<p>|<b>/);
  entries.shift();
  assert.equal(run().mode,'insufficient');
});
test('template matches and conflicting periods are flagged and not treated as actuals',()=>{
  const items=['Kick-off meeting and team mobilization','Project charter and work plan','Business requirements analysis (BRD)'].map(name=>({name,w:100/3,actual:{0:0,13:100}}));
  const data=new Map([['1',{bookStart:'2026-03-01',status:'Close',workspace:{phases:[{items}]}}]]);
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,[projects[1]],data,admin,date);
  assert.match(run('rekonsiliasi proyek').answer,/Periode workbook berbeda.*Indikasi data contoh/);
  assert.equal(run('riwayat WBS').mode,'insufficient');
  assert.match(run('audit progres').answer,/0\/1/);
});
test('P228 is not overdue, and an implementation within the contract is valid',()=>{
  const subset=[
    {...projects[0],code:'P228',start_date:'2026-12-12',end_date:'2026-12-12',days_to_end:-17},
    {...projects[1],code:'C004-636240058',start_date:'2024-05-28',end_date:'2027-05-27',days_to_end:149}];
  const data=new Map([['0',{status:'Open',opStart:'2026-12-12',opEnd:'2027-03-13'}],
    ['1',{status:'Open',opStart:'2026-12-23',opEnd:'2027-03-24'}]]);
  const report=portfolioResult(parsePortfolio('Tampilkan KPI keterlambatan kontrak dan periode WBS')!,subset,data,admin,date);
  assert.match(report.answer,/0 dari 1 proyek aktif/);
  assert.match(report.answer,/P228.*Perlu validasi/);
  assert.match(report.answer,/C004-636240058.*WBS dalam kontrak/);
  assert.doesNotMatch(report.answer,/17 hari terlambat/);
});
test('weekly comparison is permission-bound and never infers numeric progress',()=>{
  const notes=new Map([['1',{lastWeek:'Pengujian awal',currentWeek:'Menunggu tanda tangan BAST',noteSource:'Workbook aktif'}]]);
  const query=parsePortfolio('Bandingkan keterangan minggu lalu dan minggu ini')!;
  const run=(u:User)=>portfolioResult(query,[projects[1]],notes,portfolioRights(u),date);
  const staff=run(user('Staff PMO',['assistant','dashboard','operations']));
  assert.match(staff.answer,/Pengujian awal.*Menunggu tanda tangan BAST.*Berubah.*penandatangan/);
  assert.match(staff.answer,/0\/1 proyek/);
  for(const name of ['Viewer','Sales','Manager PMO','Staff PMO']){
    const denied=run(user(name,['assistant','dashboard']));
    assert.doesNotMatch(denied.answer,/Pengujian awal|BAST/);
  }
});
test('executive summary uses authorized signals, suppresses sample text and missing amounts',()=>{
  const data=new Map([['1',{lastWeek:'Contoh data',currentWeek:'Menunggu akses VPN',contract:'123456789'}]]);
  const staff=portfolioRights(user('Staff PMO',['assistant','operations']));
  const result=portfolioResult(parsePortfolio('Buat ringkasan eksekutif seluruh proyek saya')!,[projects[1]],data,staff,date);
  assert.match(result.answer,/tiket akses/);
  assert.doesNotMatch(result.answer,/Contoh data|123.456.789/);
});
test('weekly prompts choose different evidence, analysis, comparisons and actions',()=>{
  const data=new Map([['1',{lastWeek:'BA sirkulir',currentWeek:'BA sudah selesai, proses penagihan'}]]);
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,projects.slice(1,3),data,admin,date).answer;
  const outputs=['Bandingkan keterangan minggu lalu dan minggu ini','Analisis kualitatif seluruh proyek','Identifikasi kendala aktual dan rekomendasi','Analisis kualitatif berdasarkan keterangan minggu ini dan Logbook'].map(run);
  assert.equal(new Set(outputs).size,4);
  assert.match(outputs[0],/BA sirkulir.*Perkembangan positif/);
  assert.match(outputs[1],/Tahap penagihan/);
  assert.match(outputs[2],/Kendala dan tindakan.*[\s\S]*dokumen penagihan/);
  assert.match(outputs[3],/Logbook terakhir.*WBS dan progres/);
  assert.match(outputs[2],/0 dari 1 proyek/);
  assert.match(outputs[2],/1 proyek belum dapat dinilai/);
  assert.match(run('Diagnosis progres'),/WBS kosong/);
});
test('no eligible KPI denominator and no replacement of verified zero',()=>{
  const result=portfolioResult(parsePortfolio('KPI keterlambatan')!,[projects[0]],extras,admin,date);
  assert.match(result.answer,/KPI belum dapat dihitung/);
  assert.doesNotMatch(result.answer,/0 dari 0/);
  const diagnostic=portfolioResult(parsePortfolio('Validasi sumber')!,[projects[0]],extras,admin,date);
  assert.match(diagnostic.answer,/WBS workspace 0%/);
});
test('natural prompts cover the entire scope, including active projects with completed BA',()=>{
  const data=new Map([['216',{currentWeek:'BA selesai, proses penagihan'}],['215',{currentWeek:'BAST selesai, proses penagihan'}],['214',{currentWeek:'BA belum selesai, proses penagihan'}]]);
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,projects,data,admin,date);
  assert.deepEqual(run('Mana saja proyek yang BA-nya sudah selesai tetapi masih dalam proses penagihan?').sources,['P216']);
  for(const q of ['Mana yang harus saya follow up hari ini?','Tolong prioritaskan pekerjaan saya minggu ini berdasarkan kondisi proyek yang ada.']){
    assert.match(run(q).answer,/P216 \| P2/);
    assert.equal(run(q).sources.length,217);
  }
  assert.match(run('Kalau saya meeting dengan direksi hari ini, apa saja yang perlu saya sampaikan?').answer,/Bahan rapat direksi/);
  assert.match(run('Ada proyek yang minggu ini tidak menunjukkan perkembangan?').answer,/Bukti tidak cukup/);
});
test('weekly stagnation needs actual points in both weeks and supports multiple codes',()=>{
  const data=new Map([['1',{workspace:{phases:[{items:[{name:'UAT',w:100,s:0,v:[50,80],actual:{1:25,2:25}}]}]}}]]);
  const output=portfolioResult(parsePortfolio('Proyek stagnan P1 dan P2')!,projects,data,admin,date);
  assert.deepEqual(output.sources,['P1','P2']);
  assert.match(output.answer,/P1 .*25%.*25%.*Stagnan/);
  assert.match(output.answer,/P2 .*Bukti tidak cukup/);
});
test('classifier only selects known intents and cannot inject scope or SQL',async()=>{
  const q='Apa agenda mendesak saya?';
  assert.equal((await planQuestion(q,async()=>'actions'))?.taskKind,'actions');
  assert.equal((await planQuestion(q,async()=>'invoice'))?.taskKind,'search');
  assert.equal(await planQuestion(q,async()=>'actions P1'),null);
  assert.equal(await planQuestion(q,async()=>{throw Error('offline')}),null);
});
test('search filters inaccessible document metadata and ledger independently',()=>{
  const data=new Map([['1',{docs:['Invoice RAHASIA']}]]);const row={...projects[1],finance:{contract_value:50,billed:50,paid:0,outstanding:50,unbilled:0}};
  const run=(menus:Menu[])=>portfolioResult(parsePortfolio('Cari invoice')!,[row],data,portfolioRights(user('Staff PMO',['assistant','dashboard',...menus])),date).answer;
  assert.doesNotMatch(run([]),/RAHASIA|Ada nilai/);
  assert.match(run(['documents']),/RAHASIA/);
  assert.match(run(['finance']),/Ada nilai/);
  assert.doesNotMatch(run(['finance']),/RAHASIA/);
});
test('empty logbook keeps weekly evidence and reports missing dimensions separately',()=>{
  const data=new Map([['1',{currentWeek:'Sudah ditagihkan',sales:'Sales Contoh',pic:'PIC Contoh'}]]);
  const output=portfolioResult(parsePortfolio('Ringkasan eksekutif untuk direksi')!,[projects[1]],data,admin,date).answer;
  assert.match(output,/Catatan mingguan 1\/1.*Aktual WBS 0\/1.*Logbook 0\/1/);
  assert.match(output,/Verifikasi data: 1 proyek/);
  assert.match(output,/nomor invoice.*status pembayaran/);
  assert.match(output,/Sales Contoh.*PIC Contoh/);
  assert.match(output,/Distribusi pilar/);
  assert.match(output,/Distribusi status/);
});
test('a planned handover cannot verify a BAST',()=>{
  const data=new Map([['1',{workspace:{phases:[{items:[{name:'Dokumentasi serah terima',w:100}]}]},currentWeek:'BAST sudah dikirim'}]]);
  const plan=parsePortfolio('Cari bukti BAST')!;
  const report=portfolioResult(plan,[projects[1]],data,admin,date);
  assert.equal(report.mode,'insufficient');
  assert.match(report.answer,/Tidak ditemukan BAST terverifikasi/);
  const p={...projects[1],documents:{needs_review:0,failed:0,bast_verified:1}};
  assert.match(portfolioResult(plan,[p],data,admin,date).answer,/1 BAST terverifikasi/);
  assert.doesNotMatch(portfolioResult(plan,[p],data,portfolioRights(user('Viewer',['assistant'])),date).answer,/1 BAST/);
});
test('BAU deadline requires contract review, historic comparisons need two observations',()=>{
  const data=new Map([['1',{currentWeek:'BAU'}]]);
  const p={...projects[1],end_date:'2026-12-28',days_to_end:-1};
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,[p],data,admin,date).answer;
  assert.match(run('Agenda minggu ini'),/Kontrak 1 hari terlambat.*addendum/);
  assert.match(run('Jenis keterlambatan'),/akhir kontrak.*Belum ada bukti aktual/);
  assert.match(run('Proyek stagnan'),/Stagnasi belum dapat dinilai/);
  assert.doesNotMatch(run('Proyek stagnan'),/0 dari 0/);
});
test('closure review needs delivery and unfinished paperwork, not merely a WBS label',()=>{
  const data=new Map([['0',{currentWeek:'BAST belum ditandatangani'}],['1',{currentWeek:'BAST belum ditandatangani'}]]);
  const q=parsePortfolio('Ada proyek yang administrasinya belom beres meskipun pekerjaan udah selesai?')!;
  assert.deepEqual(portfolioResult(q,projects.slice(0,2),data,admin,date).sources,['P0']);
});
test('scoped action report retains only permitted owners and avoids fabricated payments',()=>{
  const data=new Map([['1',{currentWeek:'BA sirkulir',sales:'Restricted Sales',pic:'Restricted Owner'}]]);
  const rights=portfolioRights(user('Viewer',['assistant','operations']));
  const out=portfolioResult(parsePortfolio('Folup proyek P1 hari ini')!,projects,data,rights,date);
  assert.match(out.answer,/Cakupan 1 dari 217/);
  assert.doesNotMatch(out.answer,/Restricted|BA sirkulir/);
});

test('PIC is distinct from PM and sales. Only authorized roles see action owners',()=>{
  const p={...projects[1],manager_name:'PM A'};
  const data=new Map([['1',{sales:'Sales B',pic:'Owner C'}]]);
  const plan=parsePortfolio('Siapa PICnya untuk P1?')!;
  for(const role of ['Viewer','Sales','PM','Staff PMO','Manager PMO','Finance']){
    const limited=portfolioResult(plan,[p],data,portfolioRights(user(role,['assistant'])),date);
    assert.doesNotMatch(limited.answer,/Owner C|PM A|Sales B|Logbook|WBS/);
  }
  const result=portfolioResult(plan,[p],data,admin,date);
  assert.match(result.answer,/PM A.*Sales B.*Owner C/);
  assert.doesNotMatch(result.answer,/Progres terverifikasi/);
});
test('upcoming deadlines exclude closed, past, distant and invalid contracts',()=>{
  const input=[projects[0],projects[1],{...projects[2],end_date:'2026-12-28',days_to_end:-1},
    {...projects[3],end_date:'2027-01-25',days_to_end:27},{...projects[4],end_date:projects[4].start_date}];
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,input,new Map(),admin,date);
  assert.deepEqual(run('Tampilkan proyek yang memiliki risiko tenggat dalam waktu dekat.').sources,['P1']);
  assert.deepEqual(run('Tampilkan tenggat bulan depan').sources,['P3']);
  assert.deepEqual(run('Apa pekerjaan yang perlu saya kejar sebelum akhir tahun?').sources,['P1']);
  assert.deepEqual(run('Tenggat yang sudah lewat').sources,['P2']);
  assert.deepEqual(run('Tenggat besok').sources,[]);
  assert.match(run('Deadline minggu depan').answer,/04\/01\/2027.*10\/01\/2027/);
  assert.match(run('Deadline kuartal berikutnya').answer,/01\/01\/2027.*31\/03\/2027/);
});
test('task deadline and restricted actions do not inherit the contract owner',()=>{
  const tasks=new Map([['1',{tasks:[{due:date,text:'Check review',pic:'Owner D'}]}]]);
  const q=parsePortfolio('Tampilkan deadline tugas hari ini beserta PIC dan rekomendasi')!;
  const report=portfolioResult(q,[projects[1]],tasks,admin,date);
  assert.match(report.answer,/Check review.*Owner D/);
  assert.match(report.answer,/Konfirmasi kesiapan/);
  assert.doesNotMatch(portfolioResult(q,[projects[1]],tasks,portfolioRights(user('Viewer',['assistant'])),date).answer,/Owner D/);
});
test('waiting for scheduled work is not the same as missing SLA',()=>{
  const run=(currentWeek:string)=>portfolioResult(parsePortfolio('Analisis kualitatif')!,[projects[1]],new Map([['1',{currentWeek}]]),admin,date).answer;
  assert.doesNotMatch(run('Menunggu Januari 2027'),/Berisiko/);
  assert.match(run('Menunggu UAT pelanggan'),/Ketergantungan eksternal.*jadwal pelanggan/);
  assert.match(run('Menunggu approval melewati SLA'),/Berisiko/);
});
test('trend uses the last observed weekly actual in each month and skips missing periods',()=>{
  const data=new Map([['1',{opStart:'2026-01-01',workspace:{phases:[{items:[{name:'QA',w:100,s:0,v:[25,40],actual:{0:10,1:15,10:40}}]}]}}]]);
  const run=(q:string)=>portfolioResult(parsePortfolio(q)!,[projects[1]],data,admin,date);
  assert.match(run('Tren progres bulanan').answer,/2026-03.*40%.*25 poin/);
  assert.equal(run('Tren progres kuartalan').mode,'insufficient');
});
test('short and detailed reports preserve the aggregate denominator',()=>{
  const run=(q:string)=>portfolioResult(parsePortfolio('Ringkasan eksekutif '+q)!,projects.slice(0,10),extras,admin,date).answer;
  assert.match(run('versi ringkas'),/5 prioritas teratas dari 10/);
  assert.match(run('terperinci'),/Dasar pemeriksaan/);
  assert.doesNotMatch(run('standar'),/Dasar pemeriksaan/);
});
