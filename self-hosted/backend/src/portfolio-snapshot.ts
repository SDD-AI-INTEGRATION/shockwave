import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,HttpCode,Inject,Param,Post,Query,Req,Res,UnprocessableEntityException} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import type {Request,Response} from 'express';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {checkOrigin,currentUser,projectAccess,validId} from './access.js';
import {canImportProjects,canReadAssignedWorkbook,canReadStaffDashboardFinance,mayAct} from './menu-access.js';
import {uploadName,readBoundedUpload,scanUpload} from './upload-screening.js';
import {workbookMime,workbookMax,workbookMetadataMax,workbookRowMax,splitWorkbookUpload,checkWorkbookContainer} from './portfolio-workbook.js';
import {checkUploadQuota} from './upload-quota.js';
import {verifyPortfolioWorkbook} from './portfolio-workbook-integrity.js';
import {positiveSetting} from './limits.js';
import {putObject,getObject,removeObject} from './storage.js';
import {audit,parse,transaction,visibleProjects} from './db.js';
import type {User} from './security.js';
import {replaceWorkflowScope} from './project-workflow.js';
import {syncWorkflowMeetings} from './meeting-project-sync.js';
import {projectOwnerDepartmentJoin,projectOwnerDepartmentSelect,projectPmUnitJoins,projectPmUnitSelect,projectPmLabel,masterPmCandidates,snapshotPmUnit} from './project-pm-unit.js';
import {planWorkbookProjects,reconciliationReferences,reconciliationSummary,applyWorkbookProjects,type ReconciliationRow} from './portfolio-project-reconciliation.js';
import {applyPortfolioEdit} from './project-portfolio-edits.js';

const cell=z.union([z.string().max(4000),z.number().finite(),z.boolean(),z.null()]);
const source=z.object({row:z.number().int().min(2).max(1048576),values:z.array(cell).min(32).max(35)}).strict();
const payload=z.object({year:z.number().int().min(2000).max(2099),month:z.number().int().min(1).max(12),expectedSnapshotId:z.uuid().nullable(),rows:z.array(source).min(1).max(workbookRowMax)}).strict();
const resolutions=z.array(z.object({row:z.number().int().min(2).max(1048576),customerId:z.uuid().optional(),salesId:z.uuid().optional(),pmId:z.uuid().optional(),departmentId:z.uuid().optional()}).strict()).max(workbookRowMax).optional();
const previewPayload=payload.omit({expectedSnapshotId:true}).extend({integrateProjects:z.boolean().optional(),resolutions});
const publishPayload=payload.extend({integrateProjects:z.boolean().optional(),resolutions,approveNameMatches:z.boolean().optional(),expectedActiveSnapshotId:z.uuid().nullable(),previewToken:z.string().regex(/^[a-f0-9]{64}$/)});
type Original={name:string;bytes:Buffer;scan:'clean'|'disabled';expectedActiveSnapshotId:string|null;previewToken:string;approveNameMatches?:boolean};
type PublicationInput=z.infer<typeof payload>&Pick<SourceInput,"integrateProjects"|"resolutions">;
type SourceInput=z.infer<typeof previewPayload>;
type Header={id:string;year:number;month:number;revision:number;created_at:Date};
const querySchema=z.object({year:z.string().regex(/^20\d\d$/).transform(Number),month:z.string().regex(/^(?:[1-9]|1[0-2])$/).transform(Number),revision:z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).optional()}).strict();
const norm=(s:unknown)=>String(s??'').trim().normalize('NFKC').toLocaleLowerCase('id');
function amount(value:unknown,roundRupiah=false){
  if(value===null)return null;
  if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e9)throw new BadRequestException('Nilai sumber harus berupa angka juta Rupiah dalam batas yang diizinkan.');
  const converted=value*1000000,rounded=Math.round(converted);
  if(!Number.isSafeInteger(rounded)||(!roundRupiah&&Math.abs(converted-rounded)>Math.max(1e-6,Math.abs(converted)*Number.EPSILON*2)))throw new BadRequestException('Nilai sumber harus dapat dikonversi ke Rupiah utuh.');
  return String(rounded);
}
function allowed(u:User){if(u.role!=='admin'&&(!u.access_group||!mayAct(u.access_group,'finance','read')))throw new ForbiddenException();}
function dashboardAllowed(u:User){if(u.role!=='admin'&&(!u.access_group||!(mayAct(u.access_group,'finance','read')||mayAct(u.access_group,'dashboard','read'))))throw new ForbiddenException();}
function dashboardRow<T extends {source_row:number;source_values:(string|number|boolean|null)[];contract_amount:string|null;actual_amount:string|null;monthly_amounts:(string|null)[];paid_through_cutoff:string|null}>(row:T,financeRead:boolean,staffFinanceRead:boolean,index:number){
  if(financeRead)return row;
  // Scoped staff finance does not grant the original workbook or freeform notes.
  const source_values=row.source_values.map((value,column)=>{
    if(column===0)return index+1;
    if(column>=30&&column!==34)return null;
    if(!staffFinanceRead && ((column>=10 && column<=23) || column===25))return null;
    return value;
  });
  const scopedRow={...row,source_row:index+2,source_values};
  if(staffFinanceRead)return scopedRow;
  return {...scopedRow,contract_amount:null,actual_amount:null,monthly_amounts:Array(12).fill(null),paid_through_cutoff:null};
}
const scope="($1='admin' OR ("+visibleProjects+"))";
function validatedRows(input:SourceInput){
    // Bound both preview and historical JSON callers, not just binary metadata.
    // Reserve 4 KiB for cutoff, expected revision, and confirmation fields.
    if(Buffer.byteLength(JSON.stringify({year:input.year,rows:input.rows}),'utf8')>workbookMetadataMax-4096)
      throw new BadRequestException('Metadata workbook melebihi batas aman 1 MB.');
    const codes=new Set<string>(),rowNumbers=new Set<number>();
    if(new Set(input.rows.map(row=>row.values.length)).size!==1)throw new BadRequestException('Gunakan satu format kolom per workbook.');
    if(input.resolutions?.length){
      const corrections=new Set(input.resolutions.map(r=>r.row));
      if(!input.integrateProjects||input.rows[0]?.values.length!==35||corrections.size!==input.resolutions.length||input.resolutions.some(r=>!input.rows.some(s=>s.row===r.row)))throw new BadRequestException('Koreksi harus menunjuk baris monitoring yang unik.');
    }
    const rows=input.rows.map(row=>{
      const raw=row.values,code=typeof raw[1]==='string'?raw[1].trim():'';
      if(!code||code.length>200||typeof raw[2]!=='string'||!raw[2].trim()||raw[2].length>500)throw new BadRequestException('No project dan Nama project wajib diisi.');
      if(codes.has(norm(code))||rowNumbers.has(row.row))throw new BadRequestException('Nomor proyek atau baris duplikat.');
      codes.add(norm(code));rowNumbers.add(row.row);
      const modern=raw.length===35;
      if(modern&&(!['merah','kuning','hijau',''].includes(norm(raw[30]))||!['perlu atensi','bau',''].includes(norm(raw[34]))))throw new BadRequestException('Usia Proyek atau Risk tidak valid.');
      const contract=amount(raw[10],modern);
      if(contract!==null&&BigInt(contract)<0n)throw new BadRequestException('Kontrak porsi tidak boleh negatif.');
      return {row:row.row,code,raw,contract,actual:amount(raw[11],modern),monthly:raw.slice(12,24).map(value=>amount(value,modern))};
    });
    return rows;
}
async function publication(c:PoolClient,input:SourceInput){
  const {rows:[active]}=await c.query<Header>(`SELECT s.id,s.year,s.month,s.revision,s.created_at FROM portfolio_active_publication a
    JOIN portfolio_snapshots s ON s.id=a.snapshot_id WHERE a.singleton`);
  const {rows:[prior]}=await c.query<{id:string;revision:number}>('SELECT id,revision FROM portfolio_snapshots WHERE year=$1 AND month=$2 ORDER BY revision DESC LIMIT 1',[input.year,input.month]);
  const {rows:[workflow]}=await c.query<{version:number}>('SELECT version FROM project_workflow_scope WHERE singleton');
  return {active:active??null,expectedSnapshotId:prior?.id??null,nextRevision:(prior?.revision??0)+1,workflowVersion:workflow?.version??0};
}
function previewToken(u:User,input:SourceInput,activeId:string|null,priorId:string|null,plan?:ReconciliationRow[],workflowVersion=0){
  const data=[u.id,activeId,priorId,input.year,input.month,input.rows];
  return createHash('sha256').update(JSON.stringify(input.integrateProjects?[...data,'integrate-projects',plan,workflowVersion,...(input.resolutions?.length?[input.resolutions]:[])]:data)).digest('hex');
}
// Compare by normalized project code. Ignore spreadsheet display ordinal, not
// the underlying source facts. Normalize the legacy single weekly-note column
// to the same comparison layout as the v133 split notes.
function comparable(values:z.infer<typeof source>['values']){
  return JSON.stringify([...values.slice(1,31),...(values.length===32?[null,values[31],null]:[values[31],values[32],values[33]??null]),values[34]??null]);
}
async function comparePublication(c:PoolClient,active:Header|null,rows:ReturnType<typeof validatedRows>){
  const previous=active?(await c.query<{project_code:string;values:z.infer<typeof source>['values']}>(
    'SELECT project_code,source_values||source_extra_values AS values FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[active.id])).rows:[];
  const old=new Map(previous.map(row=>[norm(row.project_code),comparable(row.values)]));
  let added=0,updated=0,unchanged=0;
  for(const row of rows){
    const key=norm(row.code);
    if(!old.has(key))added++;
    else if(old.get(key)!==comparable(row.raw))updated++;
    else unchanged++;
    old.delete(key);
  }
  return {added,updated,unchanged,removed:old.size,count:rows.length};
}

@Controller('api/v1/projects')
export class PortfolioSnapshotController{
  constructor(@Inject('DB') private readonly db:Pool){}
  // G5.1/G5.2: metadata only; original bytes have their own Super Admin ACL.
  @Get('master-project-history') async masterHistory(@Req() req:Request){
    const u=await currentUser(this.db,req);
    if(u.role!=='admin')throw new ForbiddenException();
    const {rows}=await this.db.query(`SELECT s.id,s.year,s.month,s.revision,s.created_at,
      u.name AS uploaded_by,f.name AS file_name,f.size_bytes,f.scan_state,
      (SELECT count(*)::int FROM portfolio_snapshot_rows r WHERE r.snapshot_id=s.id) AS project_count,
      (s.revision=max(s.revision) OVER(PARTITION BY s.year,s.month)) AS latest_for_period,
      (a.snapshot_id IS NOT NULL) AS is_active
      FROM portfolio_snapshots s LEFT JOIN users u ON u.id=s.created_by LEFT JOIN portfolio_snapshot_files f ON f.snapshot_id=s.id
      LEFT JOIN portfolio_active_publication a ON a.snapshot_id=s.id
      ORDER BY s.year DESC,s.month DESC,s.revision DESC`);
    return {entries:rows};
  }
  @Get('master-project-history/:id/file') async original(@Req() req:Request,@Param('id') id:string,@Res() res:Response){
    const u=await currentUser(this.db,req);
    if(u.role!=='admin')throw new ForbiddenException();
    const {rows:[f]}=await this.db.query('SELECT name,storage_key,size_bytes,checksum FROM portfolio_snapshot_files WHERE snapshot_id=$1',[validId(id)]);
    if(!f)throw new ConflictException('File Excel asli tidak tersedia untuk revisi ini.');
    const bytes=await getObject(f.storage_key).catch(()=>{throw new ConflictException('File Excel asli tidak dapat dibaca. Hubungi administrator.');});
    if(bytes.length!==f.size_bytes||createHash('sha256').update(bytes).digest('hex')!==f.checksum)
      throw new ConflictException('Integritas file tidak cocok. Hubungi administrator.');
    await audit(this.db,u,'portfolio.workbook.downloaded',id);
    res.setHeader('Content-Type',workbookMime);
    res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(f.name).replace(/['()]/g,c=>'%'+c.charCodeAt(0).toString(16)));
    res.setHeader('X-Content-Type-Options','nosniff');
    res.send(bytes);
  }
  @Get('portfolio-periods') async periods(@Req() req:Request){
    const u=await currentUser(this.db,req);dashboardAllowed(u);
    const result=await this.db.query(`SELECT s.id,s.year,s.month,s.revision,s.created_at,(a.snapshot_id IS NOT NULL) AS is_active FROM portfolio_snapshots s
      LEFT JOIN portfolio_active_publication a ON a.snapshot_id=s.id
      WHERE ($1='admin' OR EXISTS(SELECT 1 FROM portfolio_snapshot_rows r JOIN projects p ON p.id=r.project_id WHERE r.snapshot_id=s.id AND ${visibleProjects}))
      ORDER BY s.year DESC,s.month DESC,s.revision DESC`,[u.role,u.id]);
    return result.rows;
  }
  @Get(':id/portfolio-detail') async detail(@Req() req:Request,@Param('id') id:string){
    const user=await currentUser(this.db,req);
    if(!canReadAssignedWorkbook(user.access_group))allowed(user);
    const project=await projectAccess(this.db,user,validId(id));
    const {rows:[entry]}=await this.db.query(`
      SELECT s.id,s.year,s.month,s.revision,s.created_at,
        r.source_row,r.source_values||r.source_extra_values AS source_values,
        r.contract_amount::text,r.actual_amount::text,
        ARRAY(SELECT value::text FROM unnest(r.monthly_amounts) WITH ORDINALITY AS m(value,ordinal) ORDER BY ordinal) AS monthly_amounts,
        e.fields,coalesce(e.version,0) AS version,${projectOwnerDepartmentSelect} AS owner_department
      FROM portfolio_active_publication a JOIN portfolio_snapshots s ON s.id=a.snapshot_id
      JOIN projects p ON p.id=$1 ${projectOwnerDepartmentJoin}
      LEFT JOIN LATERAL (
        SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=s.id AND project_id=$1 ORDER BY source_row LIMIT 1
      ) r ON true
      LEFT JOIN project_portfolio_edits e ON e.snapshot_id=s.id AND e.project_id=$1
      WHERE a.singleton`,[project.id]);
    if(!entry)return null;
    const {id:periodId,year,month,revision,created_at,source_row,fields,version,...row}=entry;
    const sourceValues=row.source_values??Array.from({length:34},()=>null);
    const detailRow=applyPortfolioEdit({...row,source_row:source_row??0,source_values:sourceValues,project_code:project.code,
      project_id:project.id,link_state:'linked',paid_through_cutoff:null,
      monthly_amounts:source_row?row.monthly_amounts:Array.from({length:12},()=>null)},fields);
    return {period:{id:periodId,year,month,revision,created_at,is_active:true},row:detailRow,version};
  }
  @Get('portfolio-snapshot') async read(@Req() req:Request,@Query() query:unknown){
    const u=await currentUser(this.db,req);dashboardAllowed(u);const p=parse(querySchema,query);
    const financeRead=u.role==='admin'||mayAct(u.access_group,'finance','read');
    const staffFinanceRead=canReadStaffDashboardFinance(u.access_group);
    const result=await this.db.query(`WITH selected AS (SELECT * FROM portfolio_snapshots WHERE year=$3 AND month=$4 AND ($5::integer IS NULL OR revision=$5) ORDER BY revision DESC LIMIT 1)
      SELECT s.id,s.year,s.month,s.revision,s.created_at,r.source_row,r.project_code,
        CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN r.project_id ELSE NULL END AS project_id,
        CASE WHEN r.project_id IS NULL THEN 'unlinked' WHEN p.id IS NULL OR p.archived_at IS NOT NULL THEN 'unavailable' ELSE 'linked' END AS link_state,
        (r.source_values||r.source_extra_values) AS source_values,${projectPmUnitSelect} AS pm_unit,${projectPmLabel} AS pm_label,e.fields AS edit_fields,
        ${projectOwnerDepartmentSelect} AS owner_department,
        r.contract_amount::text,r.actual_amount::text,ARRAY(SELECT v::text FROM unnest(r.monthly_amounts) WITH ORDINALITY AS a(v,n) ORDER BY n) AS monthly_amounts,
        CASE WHEN r.project_id IS NULL OR p.id IS NULL OR p.archived_at IS NOT NULL THEN NULL ELSE
          (SELECT coalesce(sum(m.paid_amount),0)::text FROM billing_milestones m WHERE m.project_id=r.project_id
            AND m.paid_date>=make_date(s.year,1,1) AND m.paid_date<(make_date(s.year,s.month,1)+interval '1 month')) END AS paid_through_cutoff
      FROM selected s JOIN portfolio_snapshot_rows r ON r.snapshot_id=s.id LEFT JOIN projects p ON p.id=r.project_id ${projectPmUnitJoins} ${projectOwnerDepartmentJoin}
      LEFT JOIN project_portfolio_edits e ON e.snapshot_id=s.id AND e.project_id=p.id AND p.archived_at IS NULL
        AND EXISTS (SELECT 1 FROM portfolio_active_publication a WHERE a.snapshot_id=s.id AND a.singleton)
      WHERE ${scope} ORDER BY r.source_row`,[u.role,u.id,p.year,p.month,p.revision??null]);
    const first=result.rows[0];
    if(!first)return {snapshot:null,rows:[],scope:u.role==='admin'?'all':'visible'};
    const {id,year,month,revision,created_at}=first;
    const candidates=u.role==='admin'&&result.rows.some(row=>row.link_state==='unlinked')?await masterPmCandidates(this.db):new Map();
    return {snapshot:{id,year,month,revision,created_at},scope:u.role==='admin'?'all':'visible',rows:result.rows.map(({id,year,month,revision,created_at,pm_label,pm_unit,edit_fields,...row},index)=>
      dashboardRow(applyPortfolioEdit({...row,pm_unit:snapshotPmUnit({...row,pm_label,pm_unit},candidates)},edit_fields),financeRead,staffFinanceRead,index))};
  }
  @Post('portfolio-snapshot') async save(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(!canImportProjects(u))throw new ForbiddenException();
    // Retain the existing JSON-only API for older clients/revisions. It must
    // never claim to have an original file or bypass the file screening route.
    return this.publish(u,parse(payload,body));
  }
  @Post('portfolio-publication-preview') @HttpCode(200) async previewPublication(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(!canImportProjects(u))throw new ForbiddenException();
    const input=parse(previewPayload,body),rows=validatedRows(input);
    if(rows.some(row=>row.raw.length===35)&&u.role!=='admin')throw new ForbiddenException();
    return transaction(this.db,async c=>{
      if(input.integrateProjects)await c.query('SELECT pg_advisory_xact_lock(736492031)');
      await c.query('SELECT pg_advisory_xact_lock(736492032)');
      const state=await publication(c,input);
      const plan=input.integrateProjects?await planWorkbookProjects(c,rows,input.resolutions):undefined;
      const corrections=new Map(plan?.map(r=>[r.row,r.resolvedValues])??[]);
      const effective=rows.map(r=>({...r,raw:r.raw.map((value,index)=>corrections.get(r.row)?.[index]??value)}));
      return {...state,...await comparePublication(c,state.active,effective),
        ...(plan?{reconciliation:reconciliationSummary(plan)}:{}),
        ...(plan&&rows[0]?.raw.length===35?{references:await reconciliationReferences(c)}:{}),
        expectedActiveSnapshotId:state.active?.id??null,
        token:previewToken(u,input,state.active?.id??null,state.expectedSnapshotId,plan,state.workflowVersion)};
    });
  }
  @Post('portfolio-snapshot/import') async importOriginal(@Req() req:Request){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(!canImportProjects(u))throw new ForbiddenException();
    if(String(req.headers['content-type']||'').split(';')[0]!=='application/octet-stream')
      throw new BadRequestException('Format unggahan workbook tidak didukung.');
    const name=uploadName(req);
    if(!/\.xlsx$/i.test(name))throw new BadRequestException('Pilih file .xlsx.');
    const max=Math.min(workbookMax,positiveSetting('UPLOAD_MAX_BYTES',20*1024*1024));
    const packet=await readBoundedUpload(req,max+workbookMetadataMax+4,'Ukuran workbook atau metadata melebihi batas.');
    const {bytes,metadata}=splitWorkbookUpload(packet,max);
    const {expectedActiveSnapshotId,previewToken:token,approveNameMatches,...input}=parse(publishPayload,metadata);
    const scan=await scanUpload(bytes);
    if(scan==='infected'){
      await audit(this.db,u,'portfolio.workbook.rejected','infected');
      throw new UnprocessableEntityException('Workbook ditolak oleh pemindai. Tidak ada revisi yang diterbitkan.');
    }
    checkWorkbookContainer(bytes);
    const verified=await verifyPortfolioWorkbook(bytes,input);
    return this.publish(u,{...input,...verified},{name,bytes,scan,expectedActiveSnapshotId,previewToken:token,approveNameMatches});
  }
  private async publish(u:User,input:PublicationInput,original?:Original){
    const rows=validatedRows(input);
    if(rows.some(row=>row.raw.length===35)&&(u.role!=='admin'||!original||!input.integrateProjects))throw new ForbiddenException('Impor monitoring memerlukan integrasi dan konfirmasi administrator.');
    let writtenKey:string|undefined;
    try{return await transaction(this.db,async c=>{
      // Match lock order of combined project/weekly-note writes (#62).
      if(input.integrateProjects){
        if(!original)throw new BadRequestException('Integrasi memerlukan workbook asli.');
        await c.query('SELECT pg_advisory_xact_lock(736492031)');
      }
      await c.query('SELECT pg_advisory_xact_lock(736492032)');
      // Serialize operational inserts/edits/archive with identity reconciliation.
      if(input.integrateProjects)await c.query('LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE');
      const state=await publication(c,input);
      const plan=input.integrateProjects?await planWorkbookProjects(c,rows,input.resolutions):undefined;
      if(state.expectedSnapshotId!==input.expectedSnapshotId)throw new ConflictException('Revisi snapshot berubah. Periksa ulang pratinjau sebelum mengimpor.');
      if(original&&(original.expectedActiveSnapshotId!==(state.active?.id??null)||
        original.previewToken!==previewToken(u,input,state.active?.id??null,state.expectedSnapshotId,plan,state.workflowVersion)))
        throw new ConflictException('Versi aktif atau isi pratinjau berubah. Periksa ulang sebelum menerbitkan.');
      const integrated=plan?await applyWorkbookProjects(c,u,plan,original?.approveNameMatches===true):undefined;
      const corrected=new Map(plan?.map(r=>[r.row,r.resolvedValues])??[]);
      const {rows:[s]}=await c.query('INSERT INTO portfolio_snapshots(year,month,revision,created_by) VALUES($1,$2,$3,$4) RETURNING id,year,month,revision,created_at',[input.year,input.month,state.nextRevision,u.id]);
      if(original){
        await checkUploadQuota(c,u.id,null,1,original.bytes.length,false);
        const key='workbooks/'+s.id+'.xlsx';
        writtenKey=key;
        await putObject(key,original.bytes,workbookMime);
        await c.query('INSERT INTO portfolio_snapshot_files(snapshot_id,name,storage_key,size_bytes,checksum,scan_state) VALUES($1,$2,$3,$4,$5,$6)',
          [s.id,original.name,key,original.bytes.length,createHash('sha256').update(original.bytes).digest('hex'),original.scan]);
        await audit(c,u,'portfolio.workbook.uploaded',s.id);
      }
      let linked=0;
      for(const r of rows){
        let projectId:string|null;
        if(integrated){
          projectId=integrated.get(r.row)??null;
          if(!projectId)throw new ConflictException('Relasi proyek tidak lengkap.');
        }else{
          const {rows:[project]}=await c.query('SELECT id,name FROM projects WHERE code=$1 AND archived_at IS NULL FOR SHARE',[r.code]);
          projectId=project&&norm(project.name)===norm(r.raw[2])?project.id:null;
        }
        if(projectId)linked++;
        const publishedValues=r.raw.map((value,index)=>corrected.get(r.row)?.[index]??value);
        await c.query('INSERT INTO portfolio_snapshot_rows(snapshot_id,source_row,project_code,project_id,source_values,contract_amount,actual_amount,monthly_amounts,source_extra_values) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[s.id,r.row,r.code,projectId,JSON.stringify(publishedValues.slice(0,32)),r.contract,r.actual,r.monthly,JSON.stringify(publishedValues.slice(32))]);
      }
      // JSON-only legacy clients can still append immutable historical cutoff
      // revisions; only a screened original with a confirmed preview becomes
      // the globally active workbook. Both writes share the same transaction.
      if(original){
        await c.query('SELECT fill_project_owner_departments($1)',[s.id]);
        await c.query('INSERT INTO portfolio_active_publication(singleton,snapshot_id) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET snapshot_id=EXCLUDED.snapshot_id',[s.id]);
        await audit(c,u,'portfolio.snapshot.published',s.id);
      }
      await audit(c,u,'portfolio.snapshot.imported',s.id);
      if(plan){
        await replaceWorkflowScope(c,u,s.id,rows.some(row=>row.raw.length===35));
        await syncWorkflowMeetings(c,u);
        await audit(c,u,'portfolio.projects.reconciled',s.id);
        if(input.resolutions?.length)await audit(c,u,'portfolio.projects.resolved',s.id);
      }
      return {snapshot:s,count:rows.length,linked,unlinked:rows.length-linked,...(plan?{reconciliation:reconciliationSummary(plan)}:{})};
    });}catch(error){
      if(writtenKey)await removeObject(writtenKey).catch(()=>{});
      throw error;
    }
  }
}
