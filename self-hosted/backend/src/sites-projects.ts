import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,HttpCode,Inject,Param,Patch,Post,Req} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import type {Request} from 'express';
import {z} from 'zod';
import {checkOrigin,currentUser,projectAccess,validId,writeAccess} from './access.js';
import {canImportProjects,canEditAssignedWorkbook,isPmoAdministrator,isManagerPmo,isStaffPmo} from './menu-access.js';
import {audit,parse,transaction} from './db.js';
import type {User} from './security.js';
import {appendWorkflowProjects,lockWorkflowScope,touchWorkflowScope} from './project-workflow.js';
import {syncWorkflowMeetings} from './meeting-project-sync.js';
import {mayUse,mayAct} from './menu-access.js';
import {mayReadWeeklyNotes,readWeeklyNotes,weeklyNotesInput,updateWeeklyNotes,rolloverInput,previewWeeklyRollover,applyWeeklyRollover} from './project-weekly-notes.js';
import {portfolioEdit,savePortfolioEdit} from './project-portfolio-edits.js';

const text=z.string().trim().max(16000);
const amount=z.number().finite().nonnegative().max(1e15);
const input=z.object({
  name:text.min(1).max(500),customer:text,pm:z.uuid().nullable(),sales:text,pillar:z.enum(['IT Infrastructure','Managed Services','Software Development']),
  status:z.enum(['Aktif','Selesai']),start:z.iso.date().nullable(),end:z.iso.date().nullable(),value:amount.nullable(),
  resource:z.number().int().nonnegative().nullable(),billing:text,notes:text,plan:amount.optional(),actual:amount.optional(),
  weeklyNotes:weeklyNotesInput.optional(),
  masterPmId:z.uuid().nullable().optional(),masterCustomerId:z.uuid().nullable().optional(),masterSalesId:z.uuid().nullable().optional(),
  pmUserId:z.uuid().optional(),salesUserId:z.uuid().optional(),
  projectCode:z.string().trim().min(1).max(200).optional(),subpillar:z.string().trim().max(100).optional(),
  departmentId:z.uuid().nullable().optional(),
  portfolio:portfolioEdit.optional(),
}).refine(p=>!!p.start===!!p.end&&(!p.start||p.end!>=p.start),'Tanggal kontrak tidak valid.');
type Input=z.infer<typeof input>;

@Controller('api/v1/projects')
export class SitesProjectsController {
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get('catalog') async catalog(@Req() req:Request){
    const u=await currentUser(this.db,req);
    if(!mayUse(u.access_group,'projects')&&!mayAct(u.access_group,'operations','update'))throw new ForbiddenException();
    const [{rows},{rows:departments}]=await Promise.all([
      this.db.query(`SELECT id,name AS label,'customer' AS kind,'master:' || id AS choice,NULL::uuid AS department_id
        FROM master_entries WHERE kind='customer' AND active
        UNION ALL
        SELECT u.id,u.name,k.kind,CASE WHEN m.active THEN 'master:' || m.id ELSE 'user:' || u.id END,u.master_unit_id
        FROM users u CROSS JOIN (VALUES ('pm'),('sales')) k(kind)
        LEFT JOIN master_entries m ON m.kind=k.kind AND m.user_id=u.id WHERE u.active
        ORDER BY label,id`),
      this.db.query('SELECT id,code,name FROM master_units WHERE active ORDER BY code,name'),
    ]);
    const options=(kind:string)=>rows.filter(row=>row.kind===kind).map(row=>({id:row.choice,label:row.label,departmentId:row.department_id}));
    return {pmId:options('pm'),customerId:options('customer'),salesId:options('sales'),departments};
  }
  @Get(':id/operations-edit-detail') async operationsEditDetail(@Req() req:Request,@Param('id') id:string){
    const user=await currentUser(this.db,req);
    if(!canEditAssignedWorkbook(user.access_group))throw new ForbiddenException('Izin Ubah Operasional dan akses workbook proyek diperlukan.');
    return transaction(this.db,async c=>{
      await projectAccess(c,user,validId(id));
      const {rows:[values]}=await c.query('SELECT contract_value::text AS value,billing_terms AS billing,contract_notes AS notes FROM projects WHERE id=$1',[id]);
      return {...values,weeklyNotes:await readWeeklyNotes(c,id)};
    });
  }
  private async write(c:PoolClient,user:User,project:Input,id:string|null,source:string){
    const p={...project};
    // Match the master CRUD lock so deactivation and deletion cannot race new references.
    await c.query('SELECT pg_advisory_xact_lock(736492031)');
    await lockWorkflowScope(c);
    if(p.weeklyNotes){
      if(!mayReadWeeklyNotes(user)&&!(id&&canEditAssignedWorkbook(user.access_group)))throw new ForbiddenException('Akses proyek dan keuangan diperlukan untuk keterangan mingguan.');
      if(id)await updateWeeklyNotes(c,user,id,p.weeklyNotes);
    }
    if(id){
      await projectAccess(c,user,validId(id));
      await c.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE',[id]);
    }
    const existing=id?await projectAccess(c,user,validId(id)):null;
    if(existing&&!mayAct(user.access_group,'projects','update')){
      if((p.pm!==null&&p.pm!==existing.manager_id)||(p.departmentId!==undefined&&p.departmentId!==existing.owner_department_id)||
        (p.masterPmId!==undefined&&p.masterPmId!==existing.master_pm_id)||
        (p.masterSalesId!==undefined&&p.masterSalesId!==existing.master_sales_id)||
        (p.pmUserId!==undefined&&p.pmUserId!==existing.manager_id)||p.salesUserId!==undefined)
        throw new ForbiddenException('Perubahan penanggung jawab atau cakupan proyek memerlukan izin Ubah Proyek.');
    }
    if(!existing&&isStaffPmo(user))throw new ForbiddenException('Staff PMO hanya dapat mengakses proyek yang ditugaskan.');
    const resolve=async(kind:'pm'|'customer'|'sales',requested:string|null|undefined,prior:string|null|undefined,snapshot:string)=>{
      if(requested===undefined)return {id:prior??null,label:snapshot};
      if(requested===null)return {id:null,label:snapshot};
      if(requested===prior)return {id:requested,label:snapshot};
      const {rows:[row]}=await c.query("SELECT coalesce(u.name,m.name) AS label FROM master_entries m LEFT JOIN users u ON u.id=m.user_id WHERE m.kind=$1 AND m.id=$2 AND m.active",[kind,requested]);
      if(!row)throw new BadRequestException('Pilih data master aktif yang sesuai.');
      return {id:requested,label:row.label as string};
    };
    async function accountMaster(kind:'pm'|'sales',userId:string|undefined,masterId:string|null|undefined){
      if(!userId)return masterId;
      const {rows:[entry]}=await c.query(`INSERT INTO master_entries(kind,name,user_id)
        SELECT $1,u.name,u.id FROM users u WHERE u.id=$2 AND u.active
        ON CONFLICT (kind,user_id) WHERE user_id IS NOT NULL DO UPDATE SET active=true RETURNING id`,[kind,userId]);
      if(!entry)throw new BadRequestException('Pilih pengguna aktif yang tersedia.');
      return entry.id as string;
    }
    const pm=await resolve('pm',await accountMaster('pm',p.pmUserId,p.masterPmId),existing?.master_pm_id,existing?.master_pm_name??'');
    const customer=await resolve('customer',p.masterCustomerId,existing?.master_customer_id,existing?.master_customer_id?existing.customer:p.customer);
    const sales=await resolve('sales',await accountMaster('sales',p.salesUserId,p.masterSalesId),existing?.master_sales_id,existing?.master_sales_id?existing.sales_contact:p.sales);
    // Authorize the requested ACL transition before validating business metadata.
    // Selecting a master PM remains independent of the project ACL owner.
    const manager=(pm.id?null:p.pm)||existing?.manager_id||user.id;
    if(manager!==(existing?.manager_id??user.id)&&user.role!=='admin')throw new ForbiddenException('Perubahan pemilik akses proyek hanya oleh Super Admin atau melalui Change Request yang disetujui.');
    const department=p.departmentId===undefined?existing?.owner_department_id??null:p.departmentId;
    const departmentChanged=department!==(existing?.owner_department_id??null);
    if(departmentChanged&&user.role!=='admin'){
      const activePmo=isManagerPmo(user)&&!!(await c.query("SELECT 1 FROM users u JOIN master_units d ON d.id=u.master_unit_id WHERE u.id=$1 AND u.active AND d.active AND lower(trim(d.code))='pmo'",[user.id])).rowCount;
      if(!(isPmoAdministrator(user)||activePmo)||!mayAct(user.access_group,'projects',existing?'update':'create'))
        throw new ForbiddenException('Perubahan Department pemegang proyek memerlukan kewenangan pengelolaan cakupan proyek.');
    }
    if(departmentChanged&&department&&!(await c.query('SELECT 1 FROM master_units WHERE id=$1 AND active',[department])).rowCount)
      throw new BadRequestException('Pilih Department pemegang proyek yang aktif.');
    const previousPm=existing?.master_pm_id??(existing?.pm_unassigned?null:existing?.manager_id)??null;
    const selectedPm=pm.id??p.pm;
    if(department&&selectedPm&&(departmentChanged||selectedPm!==previousPm)){
      const match=pm.id
        ?await c.query(`SELECT 1 FROM master_entries m LEFT JOIN users u ON u.id=m.user_id
          WHERE m.id=$1 AND CASE WHEN m.user_id IS NOT NULL THEN u.active AND u.master_unit_id=$2 ELSE m.unit_id=$2 END`,[pm.id,department])
        :await c.query('SELECT 1 FROM users WHERE id=$1 AND active AND master_unit_id=$2',[p.pm,department]);
      if(!match.rowCount)throw new BadRequestException('Project Manager harus berasal dari Department pemegang proyek.');
    }
    if(customer.id)p.customer=customer.label;
    if(sales.id)p.sales=sales.label;
    // Master identity is business metadata only. Keep the current ACL owner (or the creator).
    if(pm.id)p.pm=null;
    const financeWrite=source==='excel'&&canImportProjects(user)||mayAct(user.access_group,'finance',existing?'update':'create')||Boolean(existing&&canEditAssignedWorkbook(user.access_group));
    if(!financeWrite){
      // Read-only callers may submit unchanged form values, but never modify financial fields.
      const prior=existing?(await c.query('SELECT contract_value,billing_terms,contract_notes FROM projects WHERE id=$1',[id])).rows[0]:null;
      const changed=p.portfolio||p.actual!==undefined||p.plan!==undefined||
        (p.value!==null&&p.value!==Number(prior?.contract_value??0))||
        (p.billing!==''&&p.billing!==(prior?.billing_terms??''))||
        (p.notes!==''&&p.notes!==(prior?.contract_notes??''));
      if(changed)throw new ForbiddenException('Izin ubah keuangan diperlukan.');
    }
    if(existing&&p.projectCode&&p.projectCode!==existing.code){
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended(lower($1),2))',[p.projectCode]);
      if((await c.query('SELECT 1 FROM projects WHERE lower(code)=lower($1) AND id<>$2',[p.projectCode,id])).rowCount)
        throw new ConflictException('Nomor proyek sudah digunakan.');
      await c.query('UPDATE projects SET code=$2 WHERE id=$1',[id,p.projectCode]);
    }
    // Imported rows may already share a display name. Preserve their UUID
    // identity and validate uniqueness only when creating or changing a name.
    if(!existing||p.name!==existing.name.trim()){
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended(lower($1),1))',[p.name]);
      if((await c.query('SELECT 1 FROM projects WHERE lower(trim(name))=lower($1) AND archived_at IS NULL AND id IS DISTINCT FROM $2',[p.name,id])).rowCount)
        throw new ConflictException('Nama proyek sudah digunakan.');
    }
    if(!(await c.query('SELECT 1 FROM users WHERE id=$1 AND active AND role IN (\'admin\',\'pm\')',[manager])).rowCount)throw new BadRequestException('PM tidak tersedia.');
    const vals=[p.name,p.customer,manager,p.sales,p.pillar,p.status==='Selesai'?'completed':'active',p.start,p.end,p.value,p.resource,p.billing,p.notes,!p.start,!p.pm];
    if(!id){
      let code:string;
      if(p.projectCode){
        code=p.projectCode;
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended(lower($1),2))',[code]);
        if((await c.query('SELECT 1 FROM projects WHERE lower(code)=lower($1)',[code])).rowCount)
          throw new ConflictException('Nomor proyek sudah digunakan.');
      }else do{const {rows:[r]}=await c.query("SELECT nextval('workspace_project_codes') AS n");code='P'+String(r.n).padStart(3,'0');}
      while((await c.query('SELECT 1 FROM projects WHERE code=$1',[code])).rowCount);
      const {rows:[r]}=await c.query(`INSERT INTO projects(name,customer,manager_id,sales_contact,pillar,status,start_date,end_date,contract_value,resource_count,billing_terms,contract_notes,contract_dates_unset,pm_unassigned,code,source,revenue_forecast,revenue_actual)
        VALUES($1,$2,$3,$4,$5,$6,coalesce($7,current_date),coalesce($8,current_date),coalesce($9::numeric,0),$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,[...vals,code,source,p.plan??0,p.actual??0]);
      id=r.id;
      await c.query('INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,0,$2)',[id,user.id]);
    }else{
      await c.query(`UPDATE projects SET name=$1,customer=$2,manager_id=$3,sales_contact=$4,pillar=$5,status=$6,start_date=coalesce($7,start_date),end_date=coalesce($8,end_date),
        contract_value=CASE WHEN $16 THEN coalesce($9::numeric,0) ELSE contract_value END,resource_count=$10,billing_terms=CASE WHEN $16 THEN $11 ELSE billing_terms END,
        contract_notes=CASE WHEN $16 THEN $12 ELSE contract_notes END,contract_dates_unset=$13,pm_unassigned=$14 WHERE id=$15`,[...vals,id,financeWrite]);
    }
    await c.query('UPDATE projects SET master_pm_id=$2,master_customer_id=$3,master_sales_id=$4,master_pm_name=$5 WHERE id=$1',[id,pm.id,customer.id,sales.id,pm.id?pm.label:'']);
    if(p.subpillar!==undefined)await c.query('UPDATE projects SET sub_pillar=$2 WHERE id=$1',[id,p.subpillar]);
    if(departmentChanged)await c.query('UPDATE projects SET owner_department_id=$2 WHERE id=$1',[id,department]);
    if(p.portfolio)await savePortfolioEdit(c,id!,p.portfolio);
    // Preserve existing membership on edit; do not silently grant an editor persistent access.
    if(!existing&&manager!==user.id)await c.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,user.id]);
    if(!existing&&p.weeklyNotes)await updateWeeklyNotes(c,user,id!,{...p.weeklyNotes,weeklyBaseline:{lastWeek:'',currentWeek:''}});
    if(!existing)await appendWorkflowProjects(c,user,[id!]);
    else await touchWorkflowScope(c,[id!]);
    await audit(c,user,existing?'project.updated':'project.created',id!);
    return {id};
  }
  @Post() async create(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);writeAccess(u);
    return transaction(this.db,async c=>{const saved=await this.write(c,u,parse(input,body),null,'manual');await syncWorkflowMeetings(c,u);return saved});
  }
  private async weeklyEditor(req:Request){
    const u=await currentUser(this.db,req);writeAccess(u);
    if(!mayReadWeeklyNotes(u))throw new ForbiddenException('Akses proyek dan keuangan diperlukan untuk keterangan mingguan.');
    return u;
  }
  @Get('weekly-notes/rollover') async previewRollover(@Req() req:Request){
    const u=await this.weeklyEditor(req);
    return previewWeeklyRollover(this.db,u);
  }
  @Post('weekly-notes/rollover') @HttpCode(200) async rollover(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await this.weeklyEditor(req);
    const {token}=parse(rolloverInput,body);
    return transaction(this.db,c=>applyWeeklyRollover(c,u,token));
  }
  @Patch(':id/weekly-notes') async weeklyNotes(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
    checkOrigin(req);const u=await this.weeklyEditor(req);
    const changes=parse(weeklyNotesInput,body);
    return transaction(this.db,c=>updateWeeklyNotes(c,u,validId(id),changes));
  }
  @Patch(':id') async edit(@Req() req:Request,@Param('id') id:unknown,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);writeAccess(u);
    if(typeof id!=='string')throw new BadRequestException('ID tidak valid.');
    const projectId=validId(id);
    if(!mayAct(u.access_group,'projects','update')&&!mayAct(u.access_group,'operations','update'))throw new ForbiddenException();
    return transaction(this.db,async c=>{const saved=await this.write(c,u,parse(input,body),projectId,'manual');await syncWorkflowMeetings(c,u);return saved});
  }
  @Post('import/check') async checkImport(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(!canImportProjects(u))throw new ForbiddenException();
    const names=parse(z.array(text.min(1).max(500)).min(1).max(1000),body);
    const {rows}=await this.db.query<{name:string}>(
      'SELECT name FROM projects WHERE archived_at IS NULL AND lower(btrim(name))=ANY($1::text[])',
      [names.map(name=>name.trim().toLowerCase())]);
    return {names:rows.map(row=>row.name)};
  }
  @Post('import') async bulk(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(!canImportProjects(u))throw new ForbiddenException();
    if(!Array.isArray(body))throw new BadRequestException('Data impor harus berupa daftar proyek.');
    const rows=parse(z.array(input).min(1).max(1000),body);
    return transaction(this.db,async c=>{for(const row of rows)await this.write(c,u,row,null,'excel');await syncWorkflowMeetings(c,u);return {count:rows.length}});
  }
}
