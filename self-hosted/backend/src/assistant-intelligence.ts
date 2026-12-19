/**
 * Evidence retrieval and read-only project radar.
 * Caller MUST pass only current-request, RBAC-filtered project context.
 * Never take IDs, ACLs, permissions or financial fields from conversation history.
 */
export type IntelligenceProject = {
  code:string;name:string;status:string;progress:number;days_to_end:number;
  report_updated_at?:string|null;
  warnings?:{code:string;level:string;message:string}[];
  open_risks?:{risk:string;severity:string;response:string;pic:string}[];
  open_issues?:{description:string;impact:string;action:string;pic:string;due:string}[];
  overdue_actions?:{text:string;pic:string;due:string;source:string}[];
  last_report?:{week:number;notes:string;done:string;todo:string;next:string}|null;
  verified_documents?:{name:string;category:string;fields:Record<string,string>}[];
};
export type Evidence = {
  code:string;section:string;source:string;excerpt:string;citation:string;
};
export type RadarSignal = {
  code:string;name:string;severity:'critical'|'warning';
  indicator:string;recommendation:string;source:string;
};
const stopWords=new Set(['yang','dengan','untuk','dari','pada','atau','ini','itu','apa','ada','saya','kami','proyek','project','tolong','berikan','tampilkan','jelaskan','bagaimana','terkait','semua','seluruh','dan','berapa']);
export function queryTerms(value:string):string[]{
  return [...new Set(value.normalize('NFKC').toLocaleLowerCase('id-ID')
    .split(/[^a-z0-9-]+/g).filter(v=>v.length>=3&&!stopWords.has(v)))].slice(0,32);
}
export function isRadarQuestion(question:string):boolean{
  return /\b(radar proyek|deteksi dini|pantau risiko|monitor risiko|analisis proaktif|early warning|peringatan dini)\b/i.test(question);
}
export function isAnalyticalQuestion(question:string):boolean{
  return /\b(analisis|analisa|evaluasi|bandingkan|perbandingan|mengapa|kenapa|penyebab|akar masalah|root cause|rekomendasi|mitigasi|prediksi|dampak|strategi|risiko|terhambat|terlambat|proaktif|deteksi dini|trend|tren)\b/i.test(question);
}
function clean(value:unknown,max=380):string{
  return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
}
export function projectEvidence(project:IntelligenceProject):Evidence[]{
  const result:Evidence[]=[];
  const add=(section:string,source:string,value:unknown)=>{
    const excerpt=clean(value);
    if(excerpt)result.push({code:project.code,section,source,excerpt,citation:project.code+' / '+source});
  };
  // Date and status are structured database facts, not inferred root causes.
  add('status','Data Master Proyek','Status: '+project.status+'; progres: '+project.progress+'%; sisa hari: '+project.days_to_end);
  for(const warning of project.warnings||[])if(['late','deadline','behind','report_stale'].includes(warning.code))
    add('warning','Indikator Proyek ('+warning.code+')',warning.message);
  for(const issue of (project.open_issues||[]).slice(0,8))
    add('issue','Kendala Operasional',issue.description+'; PIC: '+issue.pic+'; tindakan: '+issue.action+'; target: '+issue.due);
  for(const risk of (project.open_risks||[]).slice(0,8))
    add('risk','Risk Register',risk.risk+'; severity: '+risk.severity+'; PIC: '+risk.pic+'; mitigasi: '+risk.response);
  for(const action of (project.overdue_actions||[]).slice(0,8))
    add('action','Action Items',action.text+'; PIC: '+action.pic+'; target: '+action.due);
  if(project.last_report) {
    const r=project.last_report;
    add('report','Weekly Report W'+r.week,[r.notes,r.done,r.todo,r.next].filter(Boolean).join(' | '));
  }
  // Document names alone are safe for the already authorized Documents menu.
  // Never insert arbitrary verified_fields: contract and finance fields need a separate authority.
  for(const doc of (project.verified_documents||[]).slice(0,8))
    add('document','Dokumen Terverifikasi',doc.name+' ['+doc.category+']');
  return result;
}
export function retrieveEvidence(question:string,projects:IntelligenceProject[],max=12):Evidence[]{
  const terms=queryTerms(question);
  const normalized=question.toLocaleLowerCase('id-ID');
  const wantsRisk=/risiko|risk|mitigasi/i.test(normalized);
  const wantsIssue=/kendala|blocker|hambatan|masalah|penyebab|akar masalah/i.test(normalized);
  const wantsReport=/minggu|laporan|progres|progress|update|status/i.test(normalized);
  const wantsDocument=/dokumen|bast|lampiran|file/i.test(normalized);
  const ranked=projects.flatMap(projectEvidence).map((item,index)=>{
    const text=(item.code+' '+item.source+' '+item.excerpt).toLocaleLowerCase('id-ID');
    const hits=terms.reduce((score,term)=>score+(text.includes(term)?2:0),0);
    const kindBonus=(wantsRisk&&item.section==='risk'||wantsIssue&&item.section==='issue'||
      wantsReport&&item.section==='report'||wantsDocument&&item.section==='document')?7:0;
    const codeBonus=normalized.includes(item.code.toLowerCase())?20:0;
    const warningBonus=item.section==='warning'&&isAnalyticalQuestion(question)?4:0;
    return {item,index,score:hits+kindBonus+codeBonus+warningBonus};
  });
  ranked.sort((a,b)=>b.score-a.score||a.index-b.index);
  return ranked.slice(0,Math.max(0,Math.min(max,24))).map(v=>v.item);
}
export function citedEvidence(answer:string,evidence:Evidence[],max=10):Evidence[]{
  const used=new Set<string>();
  return evidence.filter(item=>{
    if(!answer.includes(item.code)||used.has(item.citation))return false;
    used.add(item.citation);return true;
  }).slice(0,max);
}
export function proactiveSignals(projects:IntelligenceProject[],today:string):RadarSignal[]{
  const result:RadarSignal[]=[];
  const active=(status:string)=>!['completed','complete','done','selesai','cancelled','canceled','archived'].includes(status.toLowerCase());
  for(const p of projects){
    if(!active(p.status))continue;
    const add=(severity:RadarSignal['severity'],indicator:string,recommendation:string,source:string)=>{
      result.push({code:p.code,name:p.name,severity,indicator:clean(indicator),recommendation,source});
    };
    if(p.days_to_end<0&&p.progress<100)
      add('critical','Target akhir terlewati '+(-p.days_to_end)+' hari; progres '+p.progress+'%.',
        'Validasi milestone dan recovery plan bersama PM.','Data Master Proyek');
    const behind=(p.warnings||[]).find(w=>w.code==='behind');
    if(behind)add('critical',behind.message,'Periksa baseline dan kemajuan WBS bersama PM.','Indikator Proyek');
    if(p.days_to_end>=0&&p.days_to_end<=14&&p.progress<80)
      add('warning','Tenggat '+p.days_to_end+' hari lagi dengan progres '+p.progress+'%.',
        'Konfirmasi kapasitas dan target penyelesaian.','Data Master Proyek');
    const high=(p.open_risks||[]).filter(r=>r.severity.toLowerCase()==='high');
    if(high.length)add('warning',high.length+' risiko tinggi masih terbuka.',
      'Tinjau PIC dan mitigasi pada risk register.','Risk Register');
    if((p.overdue_actions||[]).length)add('warning',p.overdue_actions!.length+' action item melewati tenggat.',
      'Eskalasi tindak lanjut kepada PIC terkait.','Action Items');
    if(p.report_updated_at){
      const age=Math.floor((Date.parse(today+'T00:00:00Z')-Date.parse(p.report_updated_at))/86400000);
      if(Number.isFinite(age)&&age>14)add('warning','Data laporan operasional terakhir diperbarui '+age+' hari lalu.',
        'Minta pembaruan laporan mingguan sebelum menyimpulkan kesehatan proyek.','Data Laporan Operasional');
    }
  }
  return result.sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical')||
    a.code.localeCompare(b.code));
}
export function formatRadar(signals:RadarSignal[],totalProjects:number,max=12):string{
  const top=signals.slice(0,max);
  if(!top.length)return 'Tidak ditemukan indikator risiko dini dari '+totalProjects+' proyek yang dapat diakses. Ini bukan jaminan tidak ada masalah; pastikan data operasional terbaru.';
  const lines=top.map(s=>'- '+s.code+' ['+(s.severity==='critical'?'KRITIS':'PERHATIAN')+'] '+s.indicator+
    '\n  Rekomendasi: '+s.recommendation+' (Sumber: '+s.source+')');
  return 'Radar proyek: '+signals.length+' indikator dari '+totalProjects+' proyek terotorisasi. '+(signals.length>max?'Menampilkan '+max+' teratas. ':'')+
    'Indikator bukan root cause yang telah diverifikasi.\n'+lines.join('\n');
}
