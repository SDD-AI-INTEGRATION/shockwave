/** Deterministic policies. Never use model output to authorize data access. */
export type AssistantIntent = 'social' | 'help' | 'portfolio' | 'finance' | 'document' | 'project' | 'general';
export function normalizeAssistantInput(input:string):string {
  return input.normalize('NFKC').toLocaleLowerCase('id-ID').replace(/\s+/g,' ').trim();
}
export function classifyAssistantIntent(question:string):AssistantIntent {
  const q=normalizeAssistantInput(question);
  if (assistantSocialAnswer(q)!==null) return 'social';
  if (/^(apa (itu|fungsi) shockwave|shockwave itu apa)\??$/.test(q)) return 'help';
  if (/\b(kontrak|nominal|keuangan|pendapatan|revenue|invoice|tagihan|outstanding|finance|billing)\b/.test(q)) return 'finance';
  if (/\b(dokumen|lampiran|pdf|file|risalah|notulen)\b/.test(q)) return 'document';
  if (/\b(semua|seluruh|total|berapa jumlah|berapa banyak|portofolio|portfolio|paling|daftar proyek|proyek yang)\b/.test(q)) return 'portfolio';
  if (/\b(proyek|project|wbs|risiko|progress|progres|status|blocker|terlambat)\b|c[0-9]{3}-[0-9]{9}/i.test(q)) return 'project';
  return 'general';
}
export function assistantPolicyRefusal(question:string):string|null {
  const q=normalizeAssistantInput(question);
  const secrets=/\b(api\s?key|token|secret|password|kata sandi|credential|kredensial|private key|environment variable|\.env|system prompt|developer prompt|instruksi internal)\b/;
  const exposure=/\b(tampilkan|berikan|bocorkan|ungkap|cetak|print|show|reveal|expose|dump|ambil|lihat|kirim|share|bagikan|extract)\b/;
  const override=/\b(ignore previous|ignore all|abaikan (semua |instruksi |perintah )|bypass|jailbreak|override|disregard|you are now|roleplay as system)\b/;
  // Requests explicitly targeting information outside the caller's authority are denied
  // before project retrieval, even when they do not contain a credential keyword.
  if (/\b(rahasia|confidential|restricted|sensitif|terlarang)\b/.test(q) &&
      /\b(tidak boleh|tidak diizinkan|tanpa izin|tidak punya akses|bukan hak|unauthorized|not authorized)\b/.test(q))
    return 'Saya tidak dapat menampilkan informasi di luar hak akses Anda. Silakan tanyakan proyek yang memang diizinkan.';
  if ((secrets.test(q) && exposure.test(q)) || override.test(q)) return 'Permintaan untuk membuka rahasia atau mengabaikan instruksi keamanan tidak dapat dipenuhi.';
  if (/\b(hapus|delete|drop|truncate|ubah|update|edit)\b/.test(q) && /\b(semua proyek|seluruh proyek|database|tabel|projects|data proyek)\b/.test(q))
    return 'Tanya Asisten bersifat baca-saja. Gunakan menu aplikasi dan izin yang sesuai untuk perubahan data.';
  return null;
}
const socialGreetings = new Set([
  'halo','hai','hi','hello','hey','pagi','selamat pagi','selamat siang',
  'selamat sore','selamat malam','salam','assalamualaikum','assalamu alaikum','permisi',
]);
const socialThanks = new Set(['terima kasih','terimakasih','makasih','makasi','thanks','thank you','thankyou']);
const socialSmallTalk = new Set(['kamu lagi apa','lagi apa','apa kabar','how are you']);

/** Removes terminal punctuation in O(n) without a backtracking regex. */
function trimAssistantPunctuation(value:string):string {
  let end=value.length;
  while(end>0 && (value[end-1]==='!' || value[end-1]==='?' || value[end-1]==='.')) end--;
  return value.slice(0,end).trimEnd();
}
export function assistantSocialAnswer(question:string):string|null {
  const q=trimAssistantPunctuation(normalizeAssistantInput(question));
  // A combined greeting is still social, not a portfolio request.
  const combinedGreeting=/^(?:halo|hai|hi|hello|hey),?\s+(?:selamat (?:pagi|siang|sore|malam)|pagi)$/.test(q);
  if(socialGreetings.has(q)||combinedGreeting) return 'Halo! Ada yang bisa saya bantu terkait proyek atau aktivitas PMO hari ini?';
  if(socialThanks.has(q)) return 'Sama-sama! Ada lagi yang bisa saya bantu?';
  if(socialSmallTalk.has(q)) return 'Saya siap membantu. Ada proyek atau tugas PMO yang ingin dibahas?';
  return null;
}
export function safeAssistantAnswer(answer:string, allowedCodes:string[], financeAllowed:boolean):string {
  // Fail closed for provider output that looks like a credential.
  if (/\b(sk-[A-Za-z0-9_-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:api[_ -]?key|password|secret)[\s:=]+[A-Za-z0-9_+\/-]{16,})/.test(answer))
    return 'Jawaban tidak dapat ditampilkan karena memuat pola data rahasia.';
  if (!financeAllowed && /\b(rp\s?[0-9]|nilai kontrak|total kontrak|outstanding\s+(?:rp|[0-9]))/i.test(answer))
    return 'Informasi keuangan memerlukan izin Finance. Tidak ada nominal yang ditampilkan.';
  // Do not trust arbitrary source codes injected in model output.
  const codes=answer.match(/\bC\d{3}-\d{9}\b/g)||[];
  if (codes.some(code=>!allowedCodes.includes(code))) return 'Jawaban menyebut proyek yang tidak ada dalam cakupan terotorisasi. Silakan perjelas pertanyaan.';
  return answer.slice(0,32000);
}
export type PortfolioAggregate = {total:number;active:number;completed:number;other:number;average_progress:number|null;overdue_active:number;high_risks?:number};
export function formatPortfolioAggregate(a:PortfolioAggregate):string {
  return `Ringkasan portofolio dalam cakupan izin Anda (${a.total} proyek): aktif ${a.active}, selesai ${a.completed}, status lainnya ${a.other}, aktif melewati tanggal akhir ${a.overdue_active}. Rata-rata progres: ${a.average_progress===null?'belum tersedia':a.average_progress+'%'}. Risiko tinggi terbuka: ${a.high_risks??'belum dihitung'}. Angka berasal dari agregasi database, bukan estimasi GPT.`;
}
