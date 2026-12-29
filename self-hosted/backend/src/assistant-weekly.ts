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
  const blocked=pending(now)||pending(log);
  const evidence=pending(now)?now:pending(log)?log:now||log;
  const billing=/penagihan|invoice|tagihan|ditagih|pembayaran|lunas|dibayar/i;
  const review=/review|reviu|sirkulir/i;
  const done=/\b(done|selesai|teratasi|disetujui|diterima|didapatkan|lunas)\b/i;
  const maju=!blocked&&!!now&&change==='Berubah'&&
    ((done.test(now)&&!done.test(prev))||(billing.test(now)&&!billing.test(prev)&&/\bba\b|bast|termin|sirkulir/i.test(prev)));
  const state=blocked?'Berisiko':!evidence?'Belum diketahui':maju?'Perkembangan positif':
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
