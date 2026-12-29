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
  const evidence=now||log;
  let action='Konfirmasi target berikut dan PIC.';
  if(!evidence)action='Minta PM melengkapi keterangan terbaru.';
  else if(/tidak ada (?:kendala|hambatan)|kendala (?:selesai|teratasi)|sudah disetujui/i.test(evidence))
    action='Konfirmasi hasil dan catat jadwal berikutnya.';
  else if(/\b(menunggu|pending|belum|tertunda|terhambat|blocker|blocked|kendala|terkendala|gagal|terlambat|macet)\b/i.test(evidence)){
    if(/bast|tanda tangan|persetujuan|approval|sign.off/i.test(evidence))action='Konfirmasi penandatangan dan tanggal persetujuan.';
    else if(/invoice|pembayaran|tagihan/i.test(evidence))action='Periksa dokumen penagihan dan tanggal jatuh tempo bersama Finance.';
    else if(/akses|vpn|akun/i.test(evidence))action='Konfirmasi tiket akses, PIC dan target penyelesaian.';
    else if(/uat|testing|pengujian/i.test(evidence))action='Tinjau kasus uji yang tertunda dan jadwalkan pengujian ulang.';
    else action='Tentukan PIC kendala dan tanggal tindak lanjut.';
    return {change,action,blocked:true};
  }
  return {change,action,blocked:false};
}
