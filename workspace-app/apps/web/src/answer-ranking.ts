type RankProject={id:string; code:string; pillar?:string};
type RankRow={code:string;name:string;progress:number;days_overdue:number;high_risks:number|null};
type RankSnapshot={snapshot:{year:number;month:number}|null;rows:{project_id:string|null;contract_amount:string|null;actual_amount:string|null}[]};
type RankSection={heading:string;columns:string[];rows:string[][]};

export async function rankedAnswer(input:string,finance:boolean,getProjects:()=>Promise<RankProject[]>,
  report:(kind:string)=>Promise<{rows:RankRow[]}>,snapshot:()=>Promise<RankSnapshot>){
  const q=input.toLowerCase().replace(/[^a-z0-9]+/g,' ');
  const limit=Number(/\b(?:top|peringkat) *(\d+)\b/.exec(q)?.[1]);
  if(!limit || !Number.isSafeInteger(limit))return null;
  const delayed=/\b(terlambat|terhambat|terkendala|delayed|overdue|molor)\b/.test(q);
  const pillar=/\b(managed? services?|sumber daya ti)\b/.test(q)?/managed? services?|sumber daya ti/i:
    /\b(infra|infrastruktur|infrastructure)\b/.test(q)?/infra/i:
    /\b(software development|aplikasi)\b/.test(q)?/software development|aplikasi/i:null;
  if(!delayed&&!pillar)return null;
  // Leave extra filters to the conversational assistant instead of silently dropping them.
  const extra=q.replace(/\b(?:top|peringkat|\d+|proyek|project|pilar|managed?|services?|sumber|daya|ti|it|infra|infrastruktur|infrastructure|software|development|aplikasi|terlambat|terhambat|terkendala|delayed|overdue|molor|yang|yg|dan|tolong|buatkan|buat|bikin|jadikan|ekspor|export|unduh|download|ke|dalam|file|format|nya|versi|laporan|tampilkan|berikan|saya|berdasarkan|dengan|nilai|kontrak|porsi|paling|banyak|terbesar|tertinggi|terendah|terlama|risiko|tinggi|progres|progress|realisasi|revenue|pendapatan|semua|semuanya|(?:pdf|excel|xlsx|word|docx|csv)(?:nya)?)\b/g,'').trim();
  if(extra||/\b20\d\d\b/.test(q))return null;
  const projects=await getProjects();
  const scoped=projects.filter(p=>!pillar||pillar.test(p.pillar||''));
  const ids=new Map(scoped.map(p=>[p.code.toUpperCase(),p.id]));
  const data=await report(delayed?'delayed':'all');
  const rows=data.rows.filter(r=>ids.has(r.code.toUpperCase()));
  const explicit=/kontrak|porsi|revenue|pendapatan|progres|risiko|terlama/.test(q)&&!q.includes('semua');
  const wantMoney=explicit?/kontrak|porsi|revenue|pendapatan/.test(q):!delayed;
  const published=finance&&wantMoney?await snapshot():null;
  const values=new Map(published?.rows.map(r=>[r.project_id,r]));
  const sections:RankSection[]=[];
  const sources=new Set<string>();
  function rank(heading:string,label:string,read:(r:RankRow)=>unknown,ascending=false){
    const sorted=rows.flatMap(r=>{
      const v=read(r);
      return v==null||String(v).trim()===''||!Number.isFinite(Number(v))?[]:[{r,n:Number(v)}];
    }).sort((a,b)=>(ascending?a.n-b.n:b.n-a.n)||a.r.code.localeCompare(b.r.code));
    const selected=sorted.slice(0,limit);
    sections.push({heading:heading+' ('+sorted.length+' dari '+rows.length+' tersedia)',columns:['No','Kode','Proyek',label],
      rows:selected.map(({r,n},i)=>{sources.add(r.code);return [String(i+1),r.code,r.name,String(n)]})});
  }
  if(wantMoney&&finance){
    if(!explicit||/kontrak|porsi/.test(q))rank('Kontrak porsi terbesar','Rp',r=>values.get(ids.get(r.code.toUpperCase())!)?.contract_amount);
    if(!explicit||/revenue|pendapatan/.test(q))rank('Realisasi revenue terbesar','Rp',r=>values.get(ids.get(r.code.toUpperCase())!)?.actual_amount);
  }
  if((delayed&&!explicit)||q.includes('terlama'))rank('Keterlambatan terlama','Hari',r=>r.days_overdue);
  if(!explicit||q.includes('progres')){
    const lowest=q.includes('terendah')||(delayed&&!q.includes('tertinggi'));
    rank(lowest?'Progres terendah':'Progres tertinggi','%',r=>r.progress,lowest);
  }
  if((delayed&&!explicit)||q.includes('risiko'))rank('Jumlah risiko tinggi terbanyak','Risiko tinggi',r=>r.high_risks);
  const period=published?.snapshot;
  const title='Top '+limit+' · '+(delayed?'Proyek terhambat':'Proyek')+(pillar?' · '+(scoped[0]?.pillar||'pilar terpilih'):'');
  const subtitle=rows.length+' proyek dalam cakupan'+(period?' · Keuangan '+period.month+'/'+period.year:'')+
    (wantMoney&&!finance?' · Data keuangan dibatasi':'')+' · Nilai kosong dikecualikan.';
  const text=[title,subtitle,...sections.flatMap(s=>[s.heading,s.columns.join(' | '),...s.rows.map(r=>r.join(' | '))])].join('\n');
  return {title,subtitle,sections,text,sources:[...sources]};
}
