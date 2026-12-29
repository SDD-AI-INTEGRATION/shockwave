import type {Pool} from 'pg';
import type {User} from './security.js';
import {projectHealth,todayIso,type ProjectHealth} from './insights.js';
import {canReadStaffDashboardFinance,mayAct,type Menu} from './menu-access.js';
import {metrics,type Operations} from './pmo-models.js';
import {applyPortfolioEdit} from './project-portfolio-edits.js';

export function portfolioRights(u:User){
  const read=(menu:Menu)=>u.role==='admin'||Boolean(u.access_group&&mayAct(u.access_group,menu,'read'));
  return {assistant:read('assistant'),finance:read('finance')||canReadStaffDashboardFinance(u.access_group),
    dashboard:read('dashboard')||read('finance'),operations:read('operations'),risks:read('risks')};
}
const pillars=['IT Infrastructure','Managed Services','Software Development'];
export function pillarOf(value:unknown){
  const s=String(value??'').toLowerCase().replace(/[-_]/g,' ');
  if(/\b(infra|infrastruktur|infrastructure)\b/.test(s))return pillars[0];
  if(/\b(managed? services?|sumber daya ti)\b/.test(s))return pillars[1];
  if(/\b(software|aplikasi)\b/.test(s))return pillars[2];
  return '';
}
type Extra={pillar?:string;contract?:string|null;actual?:string|null;period?:string;logs?:string[];ops?:Operations;updated?:string};
type Rights=ReturnType<typeof portfolioRights>;
const day=86400000;
function previous(o:Operations|undefined,w:number){
  if(!o||w<1)return null;
  const tasks=o.phases.flatMap(p=>p.tasks);
  if(!tasks.length||![w-1,w].every(i=>tasks.some(t=>t.actual[i]!=null)))return null;
  return [metrics(o,w-1).actual,metrics(o,w).actual];
}
export function parsePortfolio(raw:string){
  const q=raw.split('\nBerikan isi jawaban')[0].toLowerCase()
    .replace(/\b(pekan lalu|minggu sebelumnya)\b/g,'minggu lalu')
    .replace(/\b(nol persen)\b/g,'0%')
    .replace(/\b(akan habis|mau habis|segera habis)\b/g,'segera berakhir')
    .replace(/\b(tidak ada update|belum diupdate|belum di update)\b/g,'belum diperbarui')
    .replace(/\b(diperbarui|update)\s+(?:selama\s+)?(\d+)\s+minggu\b/g,(_,term:string,n:string)=>term+' '+Number(n)*7+' hari')
    .replace(/\b(\d+)\s*persen\b/g,'$1%');
  const limit=Number(/\b(?:top|peringkat)\s*(\d+)\b/.exec(q)?.[1]);
  const compare=/banding|komparasi|performa/.test(q)&&/pilar/.test(q);
  const decline=/turun|penurunan|menurun/.test(q)&&/minggu|pekan/.test(q);
  const stale=/belum|tidak/.test(q)&&/update|diperbarui|diperbaharui|pembaruan/.test(q);
  const months=Number(/(\d{1,3})\s*bulan/.exec(q)?.[1]??0);
  const threshold=/di bawah|dibawah|kurang dari|</.test(q)?Number(/(\d+)\s*%/.exec(q)?.[1]):undefined;
  const due=/berakhir|tenggat|jatuh tempo|deadline/.test(q);
  const risk=/gagal selesai|tidak selesai tepat|berpotensi terlambat/.test(q);
  const history=/histori logbook|riwayat logbook|riwayat wbs/.test(q);
  if(!limit&&!compare&&!decline&&!stale&&!risk&&!history&&!(months&&/\b0\s*%/.test(q))&&!Number.isFinite(threshold))return null;
  return {q,limit,compare,decline,stale,months,threshold,due,risk,history};
}
export function portfolioResult(plan:NonNullable<ReturnType<typeof parsePortfolio>>,projects:ProjectHealth[],extras:Map<string,Extra>,rights:Rights,today:string){
  const {q,limit,compare,decline,stale,months,threshold,due,risk,history}=plan;
  const fail=(answer:string)=>({answer,mode:'insufficient',sources:[] as string[]});
  if(!rights.assistant)return fail('Akses Tanya Asisten dibatasi.');
  if((decline||stale||history)&&!rights.operations)return fail('Riwayat memerlukan izin baca Operasional.');
  if(/\b(?:pm|sales|customer|pelanggan|divisi|klien|c\d{3}-\d+)\b/.test(q))return fail('Filter khusus ini belum didukung dalam perhitungan portofolio. Gunakan cakupan proyek atau pilar.');
  const pillar=pillarOf(q);
  const days=Number(/(\d+)\s*hari/.exec(q)?.[1]??(stale?14:30));
  const year=Number(/\b(20\d\d)\b/.exec(q)?.[1]??today.slice(0,4));
  if(limit&&/invoice|penagihan|outstanding|tagihan|beban kerja|pembayaran/.test(q))return fail('Metrik peringkat ini belum tersedia. Tidak ada laporan yang dibuat.');
  const delayed=/terhambat|terlambat|molor|terkendala|overdue/.test(q);
  const all=projects.map(p=>{
    const e=extras.get(p.id);
    const logs=e?.ops?.logbook||[];
    const updated=[e?.updated,p.report_updated_at,...logs.map(l=>l.date),...e?.logs??[]].filter((d):d is string=>!!d&&d.slice(0,10)<=today).map(d=>d.slice(0,10)).sort().at(-1);
    return {p,e,pillar:pillarOf(e?.pillar)||pillarOf(p.pillar),updated,pair:decline||history?previous(e?.ops,p.week):null,
      active:/^(active|aktif|ongoing|in progress)$/i.test(p.status)};
  });
  let rows=all.filter(r=>!pillar||r.pillar===pillar);
  if(compare||/tahun ini|\b20\d\d\b/.test(q))rows=rows.filter(({p})=>p.start_date<=year+'-12-31'&&p.end_date>=year+'-01-01');
  if(limit&&/aktif|belum selesai/.test(q))rows=rows.filter(r=>r.active);
  if(delayed&&!risk)rows=rows.filter(({active,p})=>active&&(p.days_late>0||(rights.risks&&p.rag==='red')));
  const lines:string[]=[],sources=new Set<string>();
  const table=(title:string,headers:string[],values:string[][])=>{
    lines.push('**'+title+'**','| '+headers.join(' | ')+' |','| '+headers.map(()=>'---').join(' | ')+' |',
      ...values.map(row=>'| '+row.map(c=>c.replace(/[|\r\n]/g,' ')).join(' | ')+' |'));
  };
  if(limit&&Number.isFinite(threshold))rows=rows.filter(r=>r.p.progress<(threshold??100));
  if(!rows.length)return fail('Tidak ada proyek yang cocok dalam '+projects.length+' proyek yang diizinkan. Periksa cakupan dan klasifikasi pilar.');
  if(compare){
    table('Perbandingan pilar '+year+' · proyek yang periodenya beririsan dengan tahun tersebut',['Pilar','Total','Aktif','Selesai','Terlambat','Rata-rata progres'],
      [...pillars,'Belum terklasifikasi'].map(label=>{
        const members=rows.filter(r=>(r.pillar||'Belum terklasifikasi')===label);
        members.forEach(r=>sources.add(r.p.code));
        return [label,String(members.length),String(members.filter(r=>r.active).length),String(members.filter(r=>r.p.status==='completed').length),String(members.filter(r=>r.active&&r.p.days_late>0).length),members.length?(members.reduce((a,r)=>a+r.p.progress,0)/members.length).toFixed(1)+'%':'—'];
      }));
  }else if(limit){
    const explicit=/kontrak|porsi|revenue|pendapatan|progres|risiko|terlama/.test(q)&&!q.includes('semua');
    const money=explicit?/kontrak|porsi|revenue|pendapatan/.test(q):!delayed;
    function rank(label:string,unit:string,get:(r:typeof rows[number])=>number|string|null|undefined,asc=/terendah|terkecil|paling kecil/.test(q)){
      const sorted=rows.flatMap(r=>{
        const value=get(r);
        return value==null||String(value).trim()===''||!Number.isFinite(Number(value))?[]:[{p:r.p,n:Number(value)}];
      }).sort((a,b)=>(asc?a.n-b.n:b.n-a.n)||a.p.code.localeCompare(b.p.code));
      const selected=sorted.slice(0,limit);
      if(!selected.length){lines.push(label+': data tidak tersedia.');return}
      table('Top '+limit+' · '+label+' · '+sorted.length+'/'+rows.length+' nilai tersedia',['Kode','Proyek',unit],selected.map(({p,n})=>{
        sources.add(p.code);return [p.code,p.name,String(n)];
      }));
    }
    if(money&&rights.finance){
      const period=rows.find(r=>r.e?.period)?.e?.period;
      if(period&&/tahun ini|\b20\d\d\b/.test(q)&&!period.startsWith(String(year)))return fail('Tahun snapshot aktif berbeda dari periode permintaan.');
      if(period)lines.push('Snapshot aktif '+period);
      if(!explicit||/kontrak|porsi/.test(q))rank('Kontrak porsi','Rp',r=>r.e?.contract);
      if(!explicit||/revenue|pendapatan/.test(q))rank('Realisasi revenue','Rp',r=>r.e?.actual);
    }else if(money)lines.push('Akses angka keuangan dibatasi.');
    if(delayed&&!explicit||q.includes('terlama'))rank('Keterlambatan','Hari',r=>r.p.days_late);
    if(!explicit||q.includes('progres'))rank('Progres','%',r=>r.p.progress,q.includes('terendah')||(delayed&&!q.includes('tertinggi')));
    if(delayed&&!explicit||q.includes('risiko')){
      if(rights.risks)rank('Risiko tinggi','Jumlah',r=>r.p.risks.high);
      else lines.push('Akses risiko dibatasi.');
    }
  }else{
    rows=rows.filter(r=>r.active||history||decline);
    const unknown=rows.filter(r=>decline?!r.pair:stale?!r.updated:risk?(!rights.operations||r.p.actual==null):false).length;
    const cutoff=new Date(today);cutoff.setUTCDate(1);cutoff.setUTCMonth(cutoff.getUTCMonth()-months);
    const monthEnd=new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate();
    cutoff.setUTCDate(Math.min(Number(today.slice(-2)),monthEnd));
    const selected=rows.filter(({p,pair,updated})=>{
      if(decline)return pair&&pair[1]<pair[0];
      if(stale)return updated&&Date.parse(today)-Date.parse(updated)>=days*day;
      if(history)return true;
      if(risk)return p.days_late>0||p.days_to_end<=days&&p.progress<100||rights.operations&&Number(p.deviation)<0||rights.risks&&p.risks.high>0;
      if(!due&&threshold!==undefined)return p.progress<threshold;
      if(due)return p.days_to_end>=0&&p.days_to_end<=days&&p.progress<(threshold??100);
      return p.start_date<=cutoff.toISOString().slice(0,10)&&p.progress===0;
    });
    const title=decline?'Penurunan progres WBS antarpekan':stale?'Tanpa pembaruan minimal '+days+' hari':history?'Riwayat Logbook dan WBS':risk?'Indikasi risiko jadwal, bukan prediksi pasti':due?'Aktif · tenggat dalam '+days+' hari':threshold!==undefined?'Aktif · progres di bawah '+threshold+'%':'Aktif · progres 0% minimal '+months+' bulan';
    if(unknown)lines.push(unknown+' proyek dengan data pembanding atau pembaruan tidak lengkap.');
    if(!selected.length)return fail([title,'Tidak ada kecocokan yang dapat dikonfirmasi. Data yang kosong tidak membuktikan semua proyek aman.',...lines].join('\n'));
    table(title,['Kode','Proyek','Progres','Target','Keterangan'],selected.map(({p,e,pair,updated})=>{
      sources.add(p.code);
      const detail=history||decline?[pair?pair.join('% → ')+'%':'WBS tidak lengkap',history?'Logbook: '+([...new Set([...(e?.logs??[]),...(e?.ops?.logbook??[]).map(l=>l.date)])].sort().slice(-3).join(', ')||'belum tersedia'):''].join(' '):
        stale?'Terakhir '+updated:risk?[p.days_to_end+' hari ke target',rights.operations&&p.deviation!=null?'Deviasi '+p.deviation+'%':'',rights.risks?'Risiko tinggi '+p.risks.high:''].filter(Boolean).join(' · '):'Mulai '+p.start_date;
      return [p.code,p.name,p.progress+'%',p.end_date,detail];
    }));
  }
  if(!sources.size)return fail(lines.join('\n')||'Data belum memadai.');
  const anomalies=all.filter(({p})=>p.status==='completed'&&p.progress===0).length;
  if(anomalies)lines.push('Perlu verifikasi: '+anomalies+' proyek selesai dengan progres 0% dalam cakupan.');
  return {answer:['Cakupan '+projects.length+' proyek · '+(pillar||'seluruh pilar')+' · '+today,...lines].join('\n'),sources:[...sources],mode:'portfolio'};
}

// IDs come exclusively from workflowScope or projectAccess + assertWorkflowProject.
export async function answerPortfolio(db:Pool,user:User,ids:string[],question:string){
  const plan=parsePortfolio(question);
  if(!plan)return null;
  const rights=portfolioRights(user);
  const today=todayIso();
  const extras=new Map<string,Extra>();
  if(!rights.assistant||!ids.length)return portfolioResult(plan,[],extras,rights,today);
  const projects=await projectHealth(db,ids,today);
  if(rights.dashboard){
    const {rows}=await db.query(`SELECT r.project_id,r.project_code,r.source_values,
      r.contract_amount::text,r.actual_amount::text,e.fields,s.year,s.month
      FROM portfolio_active_publication a JOIN portfolio_snapshots s ON s.id=a.snapshot_id
      JOIN portfolio_snapshot_rows r ON r.snapshot_id=s.id
      LEFT JOIN project_portfolio_edits e ON e.snapshot_id=s.id AND e.project_id=r.project_id
      WHERE a.singleton AND r.project_id=ANY($1::uuid[])`,[ids]);
    const seen=new Set<string>();
    for(const row of rows){
      const id=String(row.project_id);
      if(seen.has(id)){extras.delete(id);continue}
      seen.add(id);
      const edited=applyPortfolioEdit({source_values:row.source_values,contract_amount:row.contract_amount,
        actual_amount:row.actual_amount,monthly_amounts:[]},row.fields);
      extras.set(id,{pillar:String(edited.source_values[6]??''),...(rights.finance?{
        contract:edited.contract_amount,actual:edited.actual_amount,period:row.year+'-'+String(row.month).padStart(2,'0')
      }:{})});
    }
  }
  if(rights.operations&&(plan.stale||plan.decline||plan.history)){
    const {rows}=await db.query(`SELECT p.id,m.data,greatest(w.updated_at,books.last_change) AS updated_at,books.dates FROM projects p
      LEFT JOIN LATERAL (
        SELECT max(d.updated) AS last_change,array_agg(DISTINCT entry->>'date') AS dates
        FROM workspace_documents d CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(d.data->'entries')='array' THEN d.data->'entries' ELSE '[]'::jsonb END) entry
        WHERE d.kind='logbook' AND d.project_id=p.id AND entry->>'date' IS NOT NULL
      ) books ON true
      LEFT JOIN project_modules m ON m.project_id=p.id AND m.kind='operations'
      LEFT JOIN project_weekly_notes w ON w.project_id=p.id WHERE p.id=ANY($1::uuid[])`,[ids]);
    for(const row of rows)extras.set(row.id,{...extras.get(row.id),ops:row.data,logs:row.dates??[],updated:row.updated_at?new Date(row.updated_at).toISOString():undefined});
  }
  return portfolioResult(plan,projects,extras,rights,today);
}
