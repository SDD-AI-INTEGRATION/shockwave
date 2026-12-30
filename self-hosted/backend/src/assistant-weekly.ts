import {isoDay,plain,sampleEntry} from './assistant-evidence.js';

export type WeeklyEvidence={
  lastWeek?:string;currentWeek?:string;noteSource?:string;publication?:string;
  billing?:string;documents?:string;riskLabel?:string;invalidBookDates?:boolean;
};
export function noteText(input:unknown){
  const value=plain(input);
  return !value||/^(?:[-–—]|n\/a|null|belum ada data)$/i.test(value)||sampleEntry(value)||
    /^(?:dummy|contoh|sample|template)\b/i.test(value)?'':value;
}
export function workbookNotes(cells:unknown[]){
  return {
    lastWeek:cells.length>32?noteText(cells[31]):'',
    currentWeek:noteText(cells.length>32?cells[32]:cells[31])
  };
}
export function scheduleCheck(start:string,end:string,bookStart?:string,bookEnd?:string,opStart?:string,opEnd?:string){
  const a=isoDay(start),b=isoDay(end);
  const conflict=Boolean((bookStart&&bookStart!==a)||(bookEnd&&bookEnd!==b));
  const valid=Boolean(a&&b&&a<b&&!conflict);
  const implementation=!opStart&&!opEnd?'Belum ada jadwal WBS':
    !opStart||!opEnd||opEnd<opStart?'Periksa tanggal WBS':
    !valid?'Kontrak perlu validasi':
    opStart<a||opEnd>b?'WBS di luar kontrak':'WBS dalam kontrak';
  return {valid,implementation};
}
export function qualitative(prev:string,now:string,log:string){
  const change=!now?prev?'Catatan baru belum ada':'Tanpa catatan':
    !prev?'Catatan baru':prev.toLowerCase()===now.toLowerCase()?'Tidak berubah':'Berubah';
  const pending=(s:string)=>/\b(menunggu|pending|belum|tertunda|terhambat|blocker|blocked|kendala|terkendala|gagal|terlambat|macet)\b/i.test(
    s.replace(/(?:tidak ada|tanpa) (?:kendala|hambatan)|kendala (?:sudah )?(?:selesai|teratasi)|belum ada kendala|tidak (?:terhambat|terlambat)/gi,''));
  const waiting=/menunggu|menanti|terjadwal/i.test(now||log);
  const missed=/melewati (?:sla|target|jatuh tempo)|terlambat|tertunda|terhambat|terkendala|gagal|macet|overdue|lewat sla/i.test((now||log).replace(/(?:tidak|tanpa|belum) (?:terlambat|terhambat|melewati sla|tertunda)/gi,''));
  const blocked=missed||pending(now||log)&&!waiting;
  const dependency=dependencyFor(now||log);
  const evidence=now||log;
  const billing=/penagihan|invoice|tagihan|ditagih|pembayaran|lunas|dibayar/i;
  const review=/review|reviu|sirkulir/i;
  const done=/\b(done|selesai|teratasi|disetujui|diterima|didapatkan|lunas)\b/i;
  const maju=!blocked&&!!now&&change==='Berubah'&&
    ((done.test(now)&&!done.test(prev))||(billing.test(now)&&!billing.test(prev)&&/\bba\b|bast|termin|sirkulir/i.test(prev)));
  const state=blocked?'Berisiko':waiting?dependency?'Ketergantungan eksternal':'Menunggu konfirmasi jadwal':!evidence?'Belum diketahui':maju?'Perkembangan positif':
    /stagnan|tidak ada (?:kemajuan|perkembangan)/i.test(evidence)?'Stagnan':
    /\bbau\b|business as usual/i.test(evidence)?'Operasional rutin':
    change==='Tidak berubah'?'Catatan tetap, progres belum pasti':'Perlu pemantauan';
  let action='Konfirmasi target berikut dan PIC.';
  let meaning=maju?'Ada tahapan yang dilaporkan selesai.':blocked?'Periksa indikasi kendala pada bukti.':
    !evidence?'Belum ada catatan terkini atau Logbook valid.':'Belum cukup bukti untuk menilai perubahan capaian.';
  if(!evidence)action='Minta PM melengkapi keterangan terbaru.';
  else if(/akses|vpn|akun/i.test(evidence))action='Konfirmasi tiket akses, PIC dan target penyelesaian.';
  else if(/uat|testing|pengujian/i.test(evidence))action=blocked?'Tinjau kasus uji yang tertunda dan jadwalkan pengujian ulang.':'Verifikasi hasil uji dan persetujuan pengguna.';
  else if(/adendum|addendum|perpanjangan|renewal/i.test(evidence))action='Verifikasi addendum, masa berlaku baru dan persetujuan kelanjutan layanan.';
  else if(billing.test(evidence)){
    meaning=maju?'Tahap penagihan muncul setelah catatan BA atau termin.':'Ada aktivitas terkait tagihan.';
    const settled=!/belum|tidak|sebagian|parsial/i.test(evidence)&&/lunas|sudah dibayar/i.test(evidence);
    action=settled?'Cocokkan bukti pembayaran dengan invoice.':'Periksa dokumen penagihan, nomor invoice, jatuh tempo dan status pembayaran bersama Finance.';
    if(/sudah ditagih|telah ditagih/i.test(evidence)&&!settled)meaning='Penagihan dilaporkan. Pembayaran belum terkonfirmasi.';
    if(review.test(evidence))action+=' Konfirmasi target review BA yang masih berjalan.';
  }else if(/bast|tanda tangan|persetujuan|approval|sign.off|\bba\b|termin/i.test(evidence))
    action='Konfirmasi penandatangan dan tanggal persetujuan.';
  else if(state==='Operasional rutin')action='Pantau SLA dan catat pengecualian layanan.';
  else if(blocked)action='Tentukan PIC kendala dan tanggal tindak lanjut.';
  if(waiting&&!blocked){
    meaning='Belum ada bukti tenggat terlewati.';
    if(!dependency&&/jadwal|20\d\d/i.test(evidence))action='Konfirmasi jadwal dan tanggal evaluasi berikutnya.';
  }
  if(dependency)action=dependency;
  if(missed&&billing.test(evidence))action='Periksa jatuh tempo dan konfirmasi tunggakan dengan Finance sebelum eskalasi.';
  return {change,action,blocked,state,meaning};
}

export function weeklyIntent(q:string){
  if(/kendala aktual|identifikasi kendala|hambatan|rekomendasi|tindak lanjut|mitigasi/.test(q))return 'actions';
  if(/log ?book|\bwbs\b/.test(q))return 'evidence';
  if(/kualitatif|analisis perkembangan|stagnan/.test(q))return 'analysis';
  return 'compare';
}

const topics={
  ba:/\bba\b|berita acara(?! serah terima)/i,
  bast:/\bbast\b|serah terima/i,
  invoice:/invoice|faktur/i,
  billing:/penagihan|tagihan|billing|ditagih/i,
  payment:/pembayaran|dibayar|lunas|pelunasan/i,
  testing:/\buat\b|pengujian|testing|uji terima/i,
  access:/akses|vpn|izin masuk/i,
  delivery:/implementasi|deployment|go.live|rilis/i,
  procurement:/pengadaan|vendor|pemasok/i
};
type Topic=keyof typeof topics;
const keys=Object.keys(topics) as Topic[];
export function businessIntent(q:string){
  if(/tren[d]? (?:aktual|wbs|progres|mingguan|bulanan|kuartalan)|perkembangan (?:bulanan|kuartalan)/.test(q))return 'trend';
  if(!/jenis keterlambatan|ringkasan eksekutif|direksi|kpi keterlambatan|gagal selesai|progres.*(?:di bawah|kurang dari)/.test(q)&&
    (/tenggat|deadline|jatuh tempo|kontrak.*berakhir|habis kontrak|kontrak.*habis/.test(q)&&!/jenis keterlambatan|dalam proses penagihan|invoice|pembayaran/.test(q)||
    /(?:kejar|pekerjaan|agenda|tugas|follow up).*(?:akhir tahun|akhir bulan|besok|minggu depan|bulan depan|kuartal|triwulan)/.test(q)))return 'deadline';
  if(/siapa|tampilkan|daftar|sebutkan|^pic|^pm |^sales /.test(q)&&/\b(?:pic|pm|sales|penanggung jawab|project manager)(?:nya)?\b/.test(q)&&!/rekomendasi|prioritas|kendala aktual|eksekutif/.test(q))return 'owner';
  if(/ringkasan operasional|laporan operasional|risiko (?:penagihan|administrasi|pembayaran)|ketergantungan/.test(q))return 'actions';
  if(/administrasi|adminnya|dokumen penutupan|berkas.*belum|kelengkapan dokumen/.test(q)&&/belum|tertunda|kurang|selesai|beres/.test(q))return 'admin';
  if(/jenis keterlambatan|risiko (?:keterlambatan|tenggat)|potensi telat|sebelum jatuh tempo/.test(q))return 'exposure';
  if(/direksi|pimpinan|bahan rapat manajemen|briefing manajemen/.test(q))return 'board';
  if(/stagn|jalan di tempat|(?:tidak|belum|tanpa|nggak|ga )[^.]{0,24}(?:perkembangan|kemajuan|progres bertambah)|progres(?:nya)? (?:tetap|mandek)/.test(q))return 'flat';
  if(/agenda (?:hari|minggu)|ringkasan (?:hari|pekerjaan)|tugas (?:hari|minggu)|prioritas (?:hari|minggu)|follow[ -]?up|prioritas(?:kan)? pekerjaan|perlu (?:saya )?(?:kejar|tindak lanjuti)|harus saya kerjakan/.test(q))return 'actions';
  if(/kualitatif|kendala aktual|ringkasan eksekutif|rekomendasi mingguan|histori |riwayat |top \d/.test(q))return '';
  if(topics.ba.test(q)&&topics.billing.test(q)&&/selesai|done|rampung|tuntas/.test(q))return 'collection';
  if(/cari|telusuri|mana|status|temukan|bukti|terkait|tampilkan|daftar|sudah|belum/.test(q)&&keys.some(k=>topics[k].test(q)))return 'search';
  return '';
}
export function findTopic(q:string){
  return keys.filter(k=>topics[k].test(q));
}
export function matchEvidence(topic:Topic,s:string){return topics[topic].test(s)}
export function baDone(s:string){
  return s.split(/[.,;\n]/).some(part=>topics.ba.test(part)&&!/\b(belum|tidak|batal|gagal)\b/i.test(part)&&
    /\b(ba|berita acara)\b.{0,45}\b(done|selesai|rampung|diterima|didapatkan|disetujui|ditandatangani|tuntas)\b/i.test(part));
}
export function collectionStage(prev:string,now:string){
  if(!topics.billing.test(now)||/sudah ditagih|telah ditagih/i.test(now)||/belum (?:ada |proses )?penagihan|(?:penagihan|tagihan) (?:sudah )?(selesai|lunas)|\bsudah (?:dibayar|lunas)\b/i.test(now))return '';
  return baDone(now)?'BA selesai dan penagihan disebut bersama':baDone(prev)?'BA periode lalu, konfirmasi kesamaan termin':'';
}

// All dates are Jakarta calendar days represented as ISO strings, without clock time.
export function deadlineWindow(q:string,today:string){
  const d=new Date(today+'T00:00:00Z'),y=d.getUTCFullYear(),m=d.getUTCMonth();
  const iso=(date:Date)=>date.toISOString().slice(0,10);
  const offset=(n:number)=>iso(new Date(d.getTime()+n*86400000));
  const month=(n:number,day=1)=>iso(new Date(Date.UTC(y,n,day)));
  let from=today,to=offset(14);
  if(/besok/.test(q))from=to=offset(1);
  else if(/hari ini/.test(q))to=today;
  else if(/akhir tahun/.test(q))to=month(12,0);
  else if(/akhir bulan/.test(q))to=month(m+1,0);
  else if(/bulan (?:depan|berikut)/.test(q)){from=month(m+1);to=month(m+2,0)}
  else if(/bulan ini/.test(q))to=month(m+1,0);
  else if(/kuartal|triwulan/.test(q)){
    const next=3*(Math.floor(m/3)+1);
    if(/depan|berikut/.test(q)){from=month(next);to=month(next+3,0)}else to=month(next,0);
  }else if(/(?:minggu|pekan) (?:depan|berikut|ini)/.test(q)){
    const monday=8-(d.getUTCDay()||7);
    if(/depan|berikut/.test(q)){from=offset(monday);to=offset(monday+6)}else to=offset(monday-1);
  }else{
    const days=/\b(\d{1,4}) hari/.exec(q);
    if(days)to=offset(Number(days[1]));
    const dates=q.match(/\b20\d\d-\d\d-\d\d\b/g)?.filter(v=>isoDay(v)===v);
    if(dates?.length){from=dates[0];to=dates[1]||from}
  }
  return {from,to};
}
export function dependencyFor(value:string){
  if(/menunggu|bergantung|tertahan|pending/i.test(value)){
    if(/pelanggan|klien|customer/i.test(value))return 'Konfirmasi jadwal pelanggan sebelum menetapkan kegiatan lanjutan.';
    if(/persetujuan|approval|ttd|tanda tangan/i.test(value))return 'Konfirmasi penandatangan dan pemberi persetujuan sebelum melanjutkan tahap berikut.';
    if(/vendor|pemasok/i.test(value))return 'Konfirmasi komitmen pemasok dan dampaknya pada pekerjaan lanjutan.';
  }
  return '';
}
