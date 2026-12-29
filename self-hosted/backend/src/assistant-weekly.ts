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
  const billing=/penagihan|invoice|tagihan|pembayaran/i;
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
  else if(billing.test(evidence)){
    meaning=maju?'Tahap penagihan muncul setelah catatan BA atau termin.':'Ada aktivitas terkait tagihan.';
    action=/lunas|sudah dibayar/i.test(evidence)?'Cocokkan bukti pembayaran dengan invoice.':'Periksa dokumen penagihan dan tanggal jatuh tempo bersama Finance.';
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
