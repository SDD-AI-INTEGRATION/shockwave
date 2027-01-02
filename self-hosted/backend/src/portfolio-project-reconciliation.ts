import {ConflictException} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {audit} from './db.js';
import type {User} from './security.js';
import {saveWeeklyNotes,weeklyNotesJoins,weeklyNotesSelect} from './project-weekly-notes.js';

type Source={row:number;code:string;raw:unknown[]};
type Existing={id:string;code:string;name:string;archived_at:Date|null;customer?:string;sales_contact?:string;master_customer_id?:string|null;master_sales_id?:string|null;master_pm_id?:string|null;master_pm_name?:string;owner_department_id?:string|null;pillar?:string;sub_pillar?:string;status?:string;start_date?:string;end_date?:string;contract_dates_unset?:boolean;weekly_notes?:{lastWeek:string;currentWeek:string}};
export type Resolution={row:number;customerId?:string;pmId?:string;salesId?:string;departmentId?:string};
type Department={id:string;code:string;name:string};
type Master={id:string;kind:string;label:string;unit_id?:string|null;user_active?:boolean|null};
type NewProject={
  customer:string;sales:string;pmLabel:string;customerId:string|null;pmId:string|null;salesId:string|null;
  pillar:string;subpillar:string;status:'planning'|'active'|'at_risk'|'completed';start:string|null;end:string|null;notes:string;departmentId?:string|null;weeklyNotes?:{lastWeek:string;currentWeek:string};
};
export type ReconciliationRow={
  row:number;code:string;name:string;action:'link'|'review'|'create'|'conflict';
  projectId?:string;projectCode?:string;projectName?:string;messages:string[];suggestions?:string[];resolvedValues?:Record<number,string>;create?:NewProject;update?:NewProject;before?:Existing;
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
export async function planWorkbookProjects(c:PoolClient,sources:Source[],resolutions:Resolution[]=[]){
  const modern=sources.some(s=>s.raw.length===35);
  const {rows:projects}=await c.query<Existing>(modern?`SELECT p.id,p.code,p.name,p.archived_at,p.customer,p.sales_contact,p.master_customer_id,p.master_sales_id,p.master_pm_id,p.master_pm_name,p.owner_department_id,p.pillar,p.sub_pillar,p.status,p.start_date::text,p.end_date::text,p.contract_dates_unset,${weeklyNotesSelect} AS weekly_notes FROM projects p ${weeklyNotesJoins} ORDER BY p.id`:'SELECT id,code,name,archived_at FROM projects ORDER BY id');
  const departments=modern?(await c.query<Department>('SELECT id,code,name FROM master_units WHERE active ORDER BY id')).rows:[];
  const {rows:history}=await c.query<{project_code:string;project_id:string}>(
    'SELECT DISTINCT project_code,project_id FROM portfolio_snapshot_rows WHERE project_id IS NOT NULL ORDER BY project_code,project_id');
  const {rows:masters}=await c.query<Master>(`SELECT m.id,m.kind,coalesce(u.name,m.name) AS label,CASE WHEN m.user_id IS NOT NULL THEN u.master_unit_id ELSE m.unit_id END AS unit_id,u.active AS user_active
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
  const byResolution=new Map(resolutions.map(r=>[r.row,r]));
  const plan:ReconciliationRow[]=sources.map(s=>{
    const correction=byResolution.get(s.row);
    const code=key(s.code),name=String(s.raw[2]).trim(),nameKey=labelKey(name);
    const row:ReconciliationRow={row:s.row,code:s.code,name,action:'conflict',messages:[]};
    const conflict=(message:string):ReconciliationRow=>({...row,action:'conflict',messages:[message],suggestions:[
      message.includes('arsip')?'Pulihkan proyek yang tepat melalui Recycle Bin jika memang ingin digunakan kembali.':
      message.includes('Periode')?'Perbaiki tanggal awal dan akhir di Excel; gunakan format YYYY-MM-DD.':
      message.includes('Pilar')?'Pilih Pilar yang valid dari lembar Referensi template.':
      message.includes('Status')?'Gunakan status Open atau Close sesuai kondisi proyek.':
      'Periksa nomor proyek dan relasi pada Master Proyek; jangan membuat UUID baru sebelum identitas terkonfirmasi.'
    ]});
    const monitoring=s.raw.length===35;
    if(correction&&!monitoring)return conflict("Koreksi hanya tersedia untuk format monitoring.");
    if(!monitoring&&(sourceNames.get(nameKey)?.length??0)>1)return conflict('Nama proyek berulang pada kode berbeda di workbook.');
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
      if(!monitoring){
        if(sameName.length>1)return conflict('Nama sama ditemukan pada beberapa proyek. Rekonsiliasi manual diperlukan.');
        project=sameName[0];review=Boolean(project);
      }else if(sameName.length)row.messages.push('Nama sudah digunakan oleh nomor lain; nomor baru tetap proyek terpisah.');
    }
    if(project){
      row.projectId=project.id;row.projectCode=project.code;row.projectName=project.name;
      if(project.archived_at)return conflict('Proyek diarsipkan; pulihkan secara terpisah jika disetujui.');
      if(labelKey(project.name)!==nameKey){
        if(!monitoring)return conflict('Kode sama tetapi nama berbeda. Periksa identitas proyek sebelum menerbitkan.');
        review=true;
      }
      if([...(historyCodes.get(project.id)??[])].some(old=>old!==code))
        return conflict('UUID sudah memiliki relasi ke kode workbook lain.');
      row.action=review?'review':'link';
      row.messages.push(review?'Kode berbeda; konfirmasi eksplisit relasi UUID diperlukan.':'Relasi kode/UUID terverifikasi.');
      row.messages.push('UUID, dokumen dan pembayaran existing dipertahankan.');
      if(!monitoring)return row;
      if(review)row.messages[0]='Nomor cocok, nama akan diperbarui: '+project.name+' → '+name+'.';
      row.before=project;
    }
    const pillar=pillars.find(options=>options.some(option=>labelKey(option)===labelKey(s.raw[6])))?.[0];
    if(!pillar)return conflict('Pilar tidak dikenali. Gunakan pilar master yang valid.');
    const state=labelKey(s.raw[24]);
    const status=!state||state==='open'||state==='aktif'?'active': ['close','closed','selesai'].includes(state)?'completed':null;
    if(!status)return conflict('Status proyek tidak dikenali.');
    const start=clean(s.raw[8])||null,end=clean(s.raw[9])||null;
    if(Boolean(start)!==Boolean(end)||(start&&end&&(!z.iso.date().safeParse(start).success||!z.iso.date().safeParse(end).success||end<start)))
      return conflict('Periode kontrak harus kosong atau sepasang tanggal ISO yang valid.');
    const issues:string[]=[];
    const companyKey=(v:unknown)=>labelKey(v).replace(/\b(?:pt|tbk|perum)\b\.?/g,'').replace(/[^a-z0-9]+/g,' ').trim();
    const aliases:Record<string,string[]>={bsi:['bank syariah indonesia'],bjb:['bank bjb','bpd bjb'],'dapen bni':['dana pensiun bni'],csl:['pt csl','pt. cipta srigati lestari']};
    function master(kind:string,value:unknown,current?:string|null){
      const text=clean(value);
      const selected=kind==='customer'?correction?.customerId:kind==='sales'?correction?.salesId:correction?.pmId;
      if(selected){
        const picked=masters.find(m=>m.id===selected&&m.kind===kind&&m.user_active!==false);
        if(!picked){issues.push('Pilihan '+kind.toUpperCase()+' tidak aktif atau tidak valid.');return {id:null,label:text};}
        const column=kind==='customer'?4:kind==='sales'?27:28;
        (row.resolvedValues??={})[column]=picked.label;
        row.messages.push('Koreksi '+kind.toUpperCase()+': '+(text||'-')+' → '+picked.label);
        return {id:picked.id,label:picked.label};
      }

      if(!text)return {id:null,label:''};
      let candidates=byMaster.get(kind+':'+labelKey(text))??[];
      if(monitoring&&kind==='customer'&&!candidates.length)candidates=masters.filter(m=>m.kind==='customer'&&
        (companyKey(m.label)===companyKey(text)||(aliases[labelKey(text)]??[]).includes(labelKey(m.label))));
      if(monitoring&&candidates.length>1&&current){
        const match=candidates.find(m=>m.id===current);if(match)candidates=[match];
      }
      if(candidates.length!==1){
        issues.push(kind.toUpperCase()+' belum terpetakan secara unik: '+text);
        if(monitoring){
          const existing=masters.find(m=>m.kind===kind&&m.id===current);
          const advice=candidates.length>1?'Pilih salah satu '+kind.toUpperCase()+' dari master: '+candidates.map(m=>m.label).join(' / ')+'. Gunakan ejaan master yang dipilih pada Excel.':
            existing?'Periksa '+kind.toUpperCase()+' existing: '+existing.label+'. Jika masih benar, gunakan nama master tersebut pada Excel.':
            kind==='customer'?'Validasi nama badan usaha. Jika belum terdaftar, tambahkan melalui Master Customer, lalu periksa ulang impor.':
            'Pilih satu '+kind.toUpperCase()+' yang aktif dari lembar Referensi. Jika ada co-PM, tentukan PM utama terlebih dahulu.';
          (row.suggestions??=[]).push(advice);
        }
        return {id:null,label:text};
      }
      if(monitoring&&labelKey(candidates[0].label)!==labelKey(text))row.messages.push(kind.toUpperCase()+': '+text+' → '+candidates[0].label);
      return {id:candidates[0].id,label:candidates[0].label};
    }
    const customer=master('customer',s.raw[4],project?.master_customer_id),sales=master('sales',s.raw[27],project?.master_sales_id),pm=master('pm',s.raw[28],project?.master_pm_id);
    let departmentId:string|null|undefined;
    if(monitoring){
      const dept=labelKey(s.raw[29]),matches=correction?.departmentId?departments.filter(d=>d.id===correction.departmentId):departments.filter(d=>labelKey(d.code)===(dept==='sls'?'slg':dept)||labelKey(d.name)===dept);
      if(correction?.departmentId){
        if(matches.length!==1)issues.push('Pilihan Department tidak aktif atau tidak valid.');
        else{(row.resolvedValues??={})[29]=matches[0].code;row.messages.push('Koreksi Department: '+String(s.raw[29]??'-')+' → '+matches[0].code);}
      }
      if(dept&&matches.length!==1){issues.push('Department belum terpetakan secara unik: '+String(s.raw[29]));(row.suggestions??=[]).push('Pilih kode Department aktif yang sesuai dari lembar Referensi.');}
      departmentId=matches[0]?.id??null;
      if(project&&departmentId!==project.owner_department_id)row.messages.push('Department proyek akan berubah; cakupan akses dapat ikut berubah.');
      if(project&&(pm.id!==project.master_pm_id||sales.id!==project.master_sales_id))row.messages.push('Relasi PM/Sales berubah; cakupan akses dapat ikut berubah.');
      if(departmentId&&pm.id&&(!project||departmentId!==project.owner_department_id||pm.id!==project.master_pm_id)){
        const manager=masters.find(m=>m.id===pm.id);
        if(manager?.unit_id!==departmentId||manager.user_active===false){
          issues.push('Project Manager harus berasal dari Department pemegang proyek yang aktif.');
          const unit=departments.find(d=>d.id===manager?.unit_id);
          (row.suggestions??=[]).push('PM '+pm.label+' berada di '+(unit?.code??'Department lain / tidak aktif')+'. Konfirmasi Department yang tepat atau pilih PM aktif dari Department proyek; perubahan relasi dapat memengaruhi hak akses.');
        }
      }
    }
    if(issues.length){row.action='conflict';row.messages.push(...issues);return row;}
    const fields:NewProject={customer:customer.label,sales:sales.label,pmLabel:pm.id?pm.label:'',customerId:customer.id,pmId:pm.id,salesId:sales.id,
      pillar,subpillar:clean(s.raw[7]),status,start,end,notes:clean(s.raw[33]),...(monitoring?{departmentId,weeklyNotes:{lastWeek:clean(s.raw[31]),currentWeek:clean(s.raw[32])}}:{})};
    if(project){
      row.update={...fields,status:project.status==='planning'||project.status==='active'||project.status==='at_risk'||project.status==='completed'?project.status:fields.status};
      row.messages.push('Perbarui detail dan catatan mingguan dari workbook. Stat Opr dipertahankan; ubah melalui Operasional. Data keuangan porsi tahunan masuk snapshot.');
    }else{
      row.action='create';row.create=fields;
      row.messages.unshift('Buat UUID baru; administrator pengunggah menjadi pemilik akses. PM master hanya metadata.');
      row.messages.push('Keuangan porsi tahunan tetap di snapshot; tidak mengisi nilai kontrak keseluruhan atau pembayaran.');
    }
    return row;
  });
  const byTarget=new Map<string,ReconciliationRow[]>();
  for(const row of plan)if(row.projectId&&row.action!=='conflict')add(byTarget,row.projectId,row);
  for(const group of byTarget.values())if(group.length>1)for(const row of group){
    row.action='conflict';row.messages=['Beberapa kode workbook menunjuk UUID yang sama.'];row.suggestions=['Periksa nomor proyek dan pastikan setiap baris menunjuk UUID yang berbeda.'];
  }
  return plan;
}

export async function reconciliationReferences(c:PoolClient){
  const {rows:entries}=await c.query<{id:string;kind:string;label:string;unit_id:string|null}>(`SELECT m.id,m.kind,coalesce(u.name,m.name) AS label,CASE WHEN m.user_id IS NOT NULL THEN u.master_unit_id ELSE m.unit_id END AS unit_id
    FROM master_entries m LEFT JOIN users u ON u.id=m.user_id WHERE m.active AND (m.user_id IS NULL OR u.active) AND m.kind IN ('customer','sales','pm') ORDER BY label,m.id`);
  const {rows:departments}=await c.query<Department>('SELECT id,code,name FROM master_units WHERE active ORDER BY code,id');
  return {entries,departments};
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
      if(row.update){
        const p=row.update;
        await c.query(`UPDATE projects SET name=$2,customer=$3,pillar=$4,sub_pillar=$5,
          start_date=coalesce($6::date,current_date),end_date=coalesce($7::date,current_date),contract_dates_unset=$6::date IS NULL,
          sales_contact=$8,master_customer_id=$9,master_pm_id=$10,master_sales_id=$11,master_pm_name=$12,owner_department_id=$13,
          contract_notes=coalesce(nullif($14,''),contract_notes)
          WHERE id=$1 AND archived_at IS NULL`,[row.projectId,row.name,p.customer,p.pillar,p.subpillar,p.start,p.end,p.sales,p.customerId,p.pmId,p.salesId,p.pmLabel,p.departmentId,p.notes]);
        if(p.weeklyNotes)await saveWeeklyNotes(c,u,row.projectId,p.weeklyNotes);
        await audit(c,u,'project.updated',row.projectId);
      }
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
    if(p.departmentId)await c.query('UPDATE projects SET owner_department_id=$2 WHERE id=$1',[project.id,p.departmentId]);
    if(p.weeklyNotes)await saveWeeklyNotes(c,u,project.id,p.weeklyNotes);
    await c.query('INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,0,$2)',[project.id,u.id]);
    await audit(c,u,'project.created',project.id);
    ids.set(row.row,project.id);
  }
  return ids;
}
