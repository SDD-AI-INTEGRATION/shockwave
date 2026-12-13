import {ConflictException} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {audit} from './db.js';
import type {User} from './security.js';

type Source={row:number;code:string;raw:unknown[]};
type Existing={id:string;code:string;name:string;archived_at:Date|null};
type Master={id:string;kind:string;label:string};
type NewProject={
  customer:string;sales:string;pmLabel:string;customerId:string|null;pmId:string|null;salesId:string|null;
  pillar:string;subpillar:string;status:'active'|'completed';start:string|null;end:string|null;notes:string;
};
export type ReconciliationRow={
  row:number;code:string;name:string;action:'link'|'review'|'create'|'conflict';
  projectId?:string;projectCode?:string;projectName?:string;messages:string[];create?:NewProject;
};
const key=(value:unknown)=>String(value??'').trim().normalize('NFKC').toLocaleLowerCase('id');
const labelKey=(value:unknown)=>key(value).replace(/\s+/g,' ');
const clean=(value:unknown)=>String(value??'').trim().replace(/^[—–-]$/,'');
const pillars=[
  ['IT Infrastructure','Infrastructure','Infrastruktur & Jaringan','pilar-infrastruktur-jaringan'],
  ['Managed Services','Manage Services','Sumber Daya TI','pilar-sumber-daya-ti'],
  ['Software Development','Software','Solusi Aplikasi','pilar-solusi-aplikasi'],
];
function add<T>(map:Map<string,T[]>,k:string,value:T){
  const items=map.get(k)??[];items.push(value);map.set(k,items);
}

/** Resolve stable workbook codes. Same-name/different-code candidates need
 * explicit administrator approval; historical UUID links remain stable. */
export async function planWorkbookProjects(c:PoolClient,sources:Source[]){
  const {rows:projects}=await c.query<Existing>('SELECT id,code,name,archived_at FROM projects ORDER BY id');
  const {rows:history}=await c.query<{project_code:string;project_id:string}>(
    'SELECT DISTINCT project_code,project_id FROM portfolio_snapshot_rows WHERE project_id IS NOT NULL ORDER BY project_code,project_id');
  const {rows:masters}=await c.query<Master>(`SELECT m.id,m.kind,coalesce(u.name,m.name) AS label
    FROM master_entries m LEFT JOIN users u ON u.id=m.user_id WHERE m.active ORDER BY m.id`);
  const byId=new Map(projects.map(p=>[p.id,p]));
  const byCode=new Map<string,Existing[]>(),byName=new Map<string,Existing[]>();
  const byHistory=new Map<string,Set<string>>(),historyCodes=new Map<string,Set<string>>();
  const byMaster=new Map<string,Master[]>(),sourceNames=new Map<string,number[]>();
  for(const p of projects){add(byCode,key(p.code),p);add(byName,labelKey(p.name),p)}
  for(const h of history){
    const code=key(h.project_code);
    const ids=byHistory.get(code)??new Set<string>();ids.add(h.project_id);byHistory.set(code,ids);
    const codes=historyCodes.get(h.project_id)??new Set<string>();codes.add(code);historyCodes.set(h.project_id,codes);
  }
  for(const m of masters)add(byMaster,m.kind+':'+labelKey(m.label),m);
  for(const s of sources)add(sourceNames,labelKey(s.raw[2]),s.row);
  const plan:ReconciliationRow[]=sources.map(s=>{
    const code=key(s.code),name=String(s.raw[2]).trim(),nameKey=labelKey(name);
    const row:ReconciliationRow={row:s.row,code:s.code,name,action:'conflict',messages:[]};
    const conflict=(message:string):ReconciliationRow=>({...row,action:'conflict',messages:[message]});
    if((sourceNames.get(nameKey)?.length??0)>1)return conflict('Nama proyek berulang pada kode berbeda di workbook.');
    const direct=byCode.get(code)??[];
    const ids=new Set([...(byHistory.get(code)??[]),...direct.map(p=>p.id)]);
    if(ids.size>1)return conflict('Kode workbook menunjuk lebih dari satu UUID historis atau operasional.');
    let project:Existing|undefined;
    let review=false;
    if(ids.size===1){
      project=byId.get([...ids][0]);
      if(!project)return conflict('UUID historis tidak ditemukan.');
    }else{
      const sameName=byName.get(nameKey)??[];
      if(sameName.length>1)return conflict('Nama sama ditemukan pada beberapa proyek. Rekonsiliasi manual diperlukan.');
      project=sameName[0];review=Boolean(project);
    }
    if(project){
      row.projectId=project.id;row.projectCode=project.code;row.projectName=project.name;
      if(project.archived_at)return conflict('Proyek diarsipkan; pulihkan secara terpisah jika disetujui.');
      if(labelKey(project.name)!==nameKey)return conflict('Kode sama tetapi nama berbeda. Periksa identitas proyek sebelum menerbitkan.');
      if([...(historyCodes.get(project.id)??[])].some(old=>old!==code))
        return conflict('UUID sudah memiliki relasi ke kode workbook lain.');
      row.action=review?'review':'link';
      row.messages.push(review?'Kode berbeda; konfirmasi eksplisit relasi UUID diperlukan.':'Relasi kode/UUID terverifikasi.');
      row.messages.push('Data operasional, pemilik akses, dokumen dan pembayaran existing dipertahankan.');
      return row;
    }
    const pillar=pillars.find(options=>options.some(option=>labelKey(option)===labelKey(s.raw[6])))?.[0];
    if(!pillar)return conflict('Pilar tidak dikenali. Gunakan pilar master yang valid.');
    const state=labelKey(s.raw[24]);
    const status=!state||state==='open'||state==='aktif'?'active': ['close','closed','selesai'].includes(state)?'completed':null;
    if(!status)return conflict('Status proyek tidak dikenali.');
    const start=clean(s.raw[8])||null,end=clean(s.raw[9])||null;
    if(Boolean(start)!==Boolean(end)||(start&&end&&(!z.iso.date().safeParse(start).success||!z.iso.date().safeParse(end).success||end<start)))
      return conflict('Periode kontrak harus kosong atau sepasang tanggal ISO yang valid.');
    function master(kind:string,value:unknown){
      const text=clean(value);
      if(!text)return {id:null,label:''};
      const candidates=byMaster.get(kind+':'+labelKey(text))??[];
      if(candidates.length!==1){
        row.messages.push(kind.toUpperCase()+' belum terpetakan secara unik: '+text);
        return {id:null,label:text};
      }
      return {id:candidates[0].id,label:candidates[0].label};
    }
    const customer=master('customer',s.raw[4]),sales=master('sales',s.raw[27]),pm=master('pm',s.raw[28]);
    if(row.messages.length)return row;
    row.action='create';
    row.create={customer:customer.label,sales:sales.label,pmLabel:pm.id?pm.label:'',customerId:customer.id,pmId:pm.id,salesId:sales.id,
      pillar,subpillar:clean(s.raw[7]),status,start,end,notes:clean(s.raw[33])};
    row.messages.unshift('Buat UUID baru; administrator pengunggah menjadi pemilik akses. PM master hanya metadata.');
    row.messages.push('Keuangan porsi tahunan tetap di snapshot; tidak mengisi nilai kontrak keseluruhan atau pembayaran.');
    return row;
  });
  const byTarget=new Map<string,ReconciliationRow[]>();
  for(const row of plan)if(row.projectId&&row.action!=='conflict')add(byTarget,row.projectId,row);
  for(const group of byTarget.values())if(group.length>1)for(const row of group){
    row.action='conflict';row.messages=['Beberapa kode workbook menunjuk UUID yang sama.'];
  }
  return plan;
}

export function reconciliationSummary(rows:ReconciliationRow[]){
  return {rows,linked:rows.filter(r=>r.action==='link').length,review:rows.filter(r=>r.action==='review').length,
    created:rows.filter(r=>r.action==='create').length,conflicts:rows.filter(r=>r.action==='conflict').length};
}

/** Called inside locked publication transaction after preview verification. */
export async function applyWorkbookProjects(c:PoolClient,u:User,rows:ReconciliationRow[],approveNameMatches:boolean){
  if(rows.some(r=>r.action==='conflict'))throw new ConflictException('Selesaikan konflik rekonsiliasi sebelum menerbitkan.');
  if(rows.some(r=>r.action==='review')&&!approveNameMatches)throw new ConflictException('Konfirmasi relasi UUID dengan kode berbeda diperlukan.');
  const ids=new Map<number,string>();
  for(const row of rows){
    if(row.action!=='create'){
      if(!row.projectId)throw new ConflictException('Relasi UUID tidak tersedia.');
      ids.set(row.row,row.projectId);continue;
    }
    const p=row.create;
    if(!p)throw new ConflictException('Rencana pembuatan proyek tidak tersedia.');
    const {rows:[project]}=await c.query<{id:string}>(`INSERT INTO projects
      (code,name,customer,manager_id,pillar,sub_pillar,status,start_date,end_date,contract_dates_unset,pm_unassigned,
       source,sales_contact,contract_notes,master_customer_id,master_pm_id,master_sales_id,master_pm_name)
      VALUES($1,$2,$3,$4,$5,$6,$7,coalesce($8::date,current_date),coalesce($9::date,current_date),$8::date IS NULL,true,
        'excel',$10,$11,$12,$13,$14,$15) RETURNING id`,
      [row.code,row.name,p.customer,u.id,p.pillar,p.subpillar,p.status,p.start,p.end,p.sales,p.notes,p.customerId,p.pmId,p.salesId,p.pmLabel]);
    await c.query('INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,0,$2)',[project.id,u.id]);
    await audit(c,u,'project.created',project.id);
    ids.set(row.row,project.id);
  }
  return ids;
}
