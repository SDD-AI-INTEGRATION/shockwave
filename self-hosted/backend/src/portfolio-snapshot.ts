import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Inject,Param,Post,Query,Req,Res,UnprocessableEntityException} from '@nestjs/common';
import type {Pool} from 'pg';
import type {Request,Response} from 'express';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {checkOrigin,currentUser,validId} from './access.js';
import {uploadName,readBoundedUpload,scanUpload} from './upload-screening.js';
import {workbookMime,workbookMax,workbookMetadataMax,splitWorkbookUpload,checkWorkbookContainer} from './portfolio-workbook.js';
import {checkUploadQuota} from './upload-quota.js';
import {positiveSetting} from './limits.js';
import {putObject,getObject,removeObject} from './storage.js';
import {audit,parse,transaction,visibleProjects} from './db.js';
import type {User} from './security.js';
import {projectPmUnitJoins,projectPmUnitSelect,projectPmLabel,masterPmCandidates,snapshotPmUnit} from './project-pm-unit.js';

const cell=z.union([z.string().max(4000),z.number().finite(),z.boolean(),z.null()]);
const source=z.object({row:z.number().int().min(2).max(1048576),values:z.array(cell).length(32)}).strict();
const payload=z.object({year:z.number().int().min(2000).max(2099),month:z.number().int().min(1).max(12),expectedSnapshotId:z.uuid().nullable(),rows:z.array(source).min(1).max(200)}).strict();
type Original={name:string;bytes:Buffer;scan:'clean'|'disabled'};
const querySchema=z.object({year:z.string().regex(/^20\d\d$/).transform(Number),month:z.string().regex(/^(?:[1-9]|1[0-2])$/).transform(Number),revision:z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).optional()}).strict();
const norm=(s:unknown)=>String(s??'').trim().normalize('NFKC').toLocaleLowerCase('id');
function amount(value:unknown){
  if(value===null)return null;
  if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e9)throw new BadRequestException('Nilai sumber harus berupa angka juta Rupiah dalam batas yang diizinkan.');
  const converted=value*1000000,rounded=Math.round(converted);
  if(!Number.isSafeInteger(rounded)||Math.abs(converted-rounded)>Math.max(1e-6,Math.abs(converted)*Number.EPSILON*2))throw new BadRequestException('Nilai sumber harus dapat dikonversi ke Rupiah utuh.');
  return String(rounded);
}
function allowed(u:User){if(u.role!=='admin'&&u.access_group?.menus.includes('finance')!==true)throw new ForbiddenException();}
const scope="($1='admin' OR ("+visibleProjects+"))";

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
      (s.revision=max(s.revision) OVER(PARTITION BY s.year,s.month)) AS latest_for_period
      FROM portfolio_snapshots s LEFT JOIN users u ON u.id=s.created_by LEFT JOIN portfolio_snapshot_files f ON f.snapshot_id=s.id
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
    const u=await currentUser(this.db,req);allowed(u);
    const result=await this.db.query(`SELECT s.id,s.year,s.month,s.revision,s.created_at FROM portfolio_snapshots s
      WHERE ($1='admin' OR EXISTS(SELECT 1 FROM portfolio_snapshot_rows r JOIN projects p ON p.id=r.project_id WHERE r.snapshot_id=s.id AND ${visibleProjects}))
      ORDER BY year DESC,month DESC,revision DESC`,[u.role,u.id]);
    return result.rows;
  }
  @Get('portfolio-snapshot') async read(@Req() req:Request,@Query() query:unknown){
    const u=await currentUser(this.db,req);allowed(u);const p=parse(querySchema,query);
    const result=await this.db.query(`WITH selected AS (SELECT * FROM portfolio_snapshots WHERE year=$3 AND month=$4 AND ($5::integer IS NULL OR revision=$5) ORDER BY revision DESC LIMIT 1)
      SELECT s.id,s.year,s.month,s.revision,s.created_at,r.source_row,r.project_code,
        CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN r.project_id ELSE NULL END AS project_id,
        CASE WHEN r.project_id IS NULL THEN 'unlinked' WHEN p.id IS NULL OR p.archived_at IS NOT NULL THEN 'unavailable' ELSE 'linked' END AS link_state,
        r.source_values,${projectPmUnitSelect} AS pm_unit,${projectPmLabel} AS pm_label,
        r.contract_amount::text,r.actual_amount::text,ARRAY(SELECT v::text FROM unnest(r.monthly_amounts) WITH ORDINALITY AS a(v,n) ORDER BY n) AS monthly_amounts,
        CASE WHEN r.project_id IS NULL OR p.id IS NULL OR p.archived_at IS NOT NULL THEN NULL ELSE
          (SELECT coalesce(sum(m.paid_amount),0)::text FROM billing_milestones m WHERE m.project_id=r.project_id
            AND m.paid_date>=make_date(s.year,1,1) AND m.paid_date<(make_date(s.year,s.month,1)+interval '1 month')) END AS paid_through_cutoff
      FROM selected s JOIN portfolio_snapshot_rows r ON r.snapshot_id=s.id LEFT JOIN projects p ON p.id=r.project_id ${projectPmUnitJoins}
      WHERE ${scope} ORDER BY r.source_row`,[u.role,u.id,p.year,p.month,p.revision??null]);
    const first=result.rows[0];
    if(!first)return {snapshot:null,rows:[],scope:u.role==='admin'?'all':'visible'};
    const {id,year,month,revision,created_at}=first;
    const candidates=u.role==='admin'&&result.rows.some(row=>row.link_state==='unlinked')?await masterPmCandidates(this.db):new Map();
    return {snapshot:{id,year,month,revision,created_at},scope:u.role==='admin'?'all':'visible',rows:result.rows.map(({id,year,month,revision,created_at,pm_label,pm_unit,...row})=>({...row,pm_unit:snapshotPmUnit({...row,pm_label,pm_unit},candidates)}))};
  }
  @Post('portfolio-snapshot') async save(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(u.role!=='admin')throw new ForbiddenException();
    // Retain the existing JSON-only API for older clients/revisions. It must
    // never claim to have an original file or bypass the file screening route.
    return this.publish(u,parse(payload,body));
  }
  @Post('portfolio-snapshot/import') async importOriginal(@Req() req:Request){
    checkOrigin(req);const u=await currentUser(this.db,req);
    if(u.role!=='admin')throw new ForbiddenException();
    if(String(req.headers['content-type']||'').split(';')[0]!=='application/octet-stream')
      throw new BadRequestException('Format unggahan workbook tidak didukung.');
    const name=uploadName(req);
    if(!/\.xlsx$/i.test(name))throw new BadRequestException('Pilih file .xlsx.');
    const max=Math.min(workbookMax,positiveSetting('UPLOAD_MAX_BYTES',20*1024*1024));
    const packet=await readBoundedUpload(req,max+workbookMetadataMax+4,'Ukuran workbook atau metadata melebihi batas.');
    const {bytes,metadata}=splitWorkbookUpload(packet,max);
    const input=parse(payload,metadata);
    const scan=await scanUpload(bytes);
    if(scan==='infected'){
      await audit(this.db,u,'portfolio.workbook.rejected','infected');
      throw new UnprocessableEntityException('Workbook ditolak oleh pemindai. Tidak ada revisi yang diterbitkan.');
    }
    checkWorkbookContainer(bytes);
    return this.publish(u,input,{name,bytes,scan});
  }
  private async publish(u:User,input:z.infer<typeof payload>,original?:Original){
    const codes=new Set<string>(),rowNumbers=new Set<number>();
    const rows=input.rows.map(row=>{
      const raw=row.values,code=typeof raw[1]==='string'?raw[1].trim():'';
      if(!code||code.length>200||typeof raw[2]!=='string'||!raw[2].trim()||raw[2].length>500)throw new BadRequestException('No project dan Nama project wajib diisi.');
      if(codes.has(norm(code))||rowNumbers.has(row.row))throw new BadRequestException('Nomor proyek atau baris duplikat.');
      codes.add(norm(code));rowNumbers.add(row.row);
      const contract=amount(raw[10]);
      if(contract!==null&&BigInt(contract)<0n)throw new BadRequestException('Kontrak porsi tidak boleh negatif.');
      return {row:row.row,code,raw,contract,actual:amount(raw[11]),monthly:raw.slice(12,24).map(amount)};
    });
    let writtenKey:string|undefined;
    try{return await transaction(this.db,async c=>{
      await c.query('SELECT pg_advisory_xact_lock(736492032)');
      const {rows:[prior]}=await c.query('SELECT id,revision FROM portfolio_snapshots WHERE year=$1 AND month=$2 ORDER BY revision DESC LIMIT 1',[input.year,input.month]);
      if((prior?.id??null)!==input.expectedSnapshotId)throw new ConflictException('Revisi snapshot berubah. Muat ulang sebelum mengimpor.');
      const {rows:[s]}=await c.query('INSERT INTO portfolio_snapshots(year,month,revision,created_by) VALUES($1,$2,$3,$4) RETURNING id,year,month,revision,created_at',[input.year,input.month,(prior?.revision??0)+1,u.id]);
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
        const {rows:[project]}=await c.query('SELECT id,name FROM projects WHERE code=$1 AND archived_at IS NULL FOR SHARE',[r.code]);
        const projectId=project&&norm(project.name)===norm(r.raw[2])?project.id:null;
        if(projectId)linked++;
        await c.query('INSERT INTO portfolio_snapshot_rows(snapshot_id,source_row,project_code,project_id,source_values,contract_amount,actual_amount,monthly_amounts) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[s.id,r.row,r.code,projectId,JSON.stringify(r.raw),r.contract,r.actual,r.monthly]);
      }
      await audit(c,u,'portfolio.snapshot.imported',s.id);
      return {snapshot:s,count:rows.length,linked,unlinked:rows.length-linked};
    });}catch(error){
      if(writtenKey)await removeObject(writtenKey).catch(()=>{});
      throw error;
    }
  }
}
