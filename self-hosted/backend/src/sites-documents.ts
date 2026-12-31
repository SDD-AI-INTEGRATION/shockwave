import {BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, Put, Query, Req} from '@nestjs/common';
import {z} from 'zod';
import {isDeepStrictEqual} from 'node:util';
import type {Pool,PoolClient} from 'pg';
import type {Request} from 'express';
import {currentUser,checkOrigin,validId,writeAccess,projectAccess} from './access.js';
import {audit,parse,transaction,visibleProjects} from './db.js';
import {prepareAssignment} from './assignment.js';
import {riskRegisterSchema} from './risk-register.js';
import {checkUploadQuota} from './upload-quota.js';
import {positiveSetting} from './limits.js';
import {base64Bytes,type Logbook,logbookSchema,logbookScope,logbookWbsOptions,projectedLegacyEntries} from './sites-logbook.js';
import {defaultDocumentBranding,effectiveDocumentLogo} from './sites-branding.js';
import {sessionCookie} from './sessions.js';
import {tokenHash} from './security.js';
import {balancedWeights,riskDate,riskNumber,recordRevision} from './document-workflow.js';
import {autoMomNumber,manualNumber,requireDocumentNumber,reserveDocumentNumber,validateNumberMode} from './document-numbering.js';
import {lockWorkflowScope,assertWorkflowProject} from './project-workflow.js';

import {validateSitesBast} from './sites-bast.js';
import {documentSignatures,prepareSitesMom,workspaceDocumentImages,workspaceDocumentImageValues} from './sites-mom.js';
import { mayAct, workspaceDocumentMenus } from './menu-access.js';
import { documentSignersQuery, riskProjectAuthor } from './document-directory.js';
type AuthorshipBook={id:string;version:number;ownerId?:string;entries:Array<{id:string;createdBy?:string}>};
async function logbookAuthors(db:Pool|PoolClient,books:AuthorshipBook[]){
  const unknown=books.filter(book=>book.entries.some(entry=>!entry.createdBy));
  const identified=new Map<string,string>();
  if(!unknown.length)return identified;
  const {rows}=await db.query<{document_id:string;version:number;actor_id:string|null;entries:string[]}>(`SELECT document_id,version,actor_id,
    ARRAY(SELECT e->>'id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(content->'entries')='array' THEN content->'entries' ELSE '[]'::jsonb END) e) AS entries
    FROM workspace_document_revisions WHERE kind='logbook' AND document_id=ANY($1::text[]) AND content IS NOT NULL ORDER BY version`,[unknown.map(book=>book.id)]);
  for(const book of unknown){
    const revisions=rows.filter(row=>row.document_id===book.id);
    for(const entry of book.entries){
      if(entry.createdBy)continue;
      const first=revisions.find(row=>row.entries.includes(entry.id));
      const preceding=first&&revisions.find(row=>row.version===first.version-1);
      const author=first&&(first.version===1||preceding&&!preceding.entries.includes(entry.id))?first.actor_id:book.version===1?book.ownerId:undefined;
      if(author)identified.set(book.id+':'+entry.id,author);
    }
  }
  return identified;
}
const kinds=z.enum(['mom','assignment','risk','operations','logbook','bast']);
const accessible='((d.project_id IS NULL AND (d.owner_id=$2 OR $1=\'admin\')) OR (d.project_id IS NOT NULL AND '+visibleProjects+'))';
const from=' FROM workspace_documents d LEFT JOIN projects p ON p.id=d.project_id WHERE '+accessible;
const fields='d.id,d.version,d.data,d.updated';
const imageKinds=new Set(['mom','risk','assignment']);
const documentBytesLimit=16*1024*1024;
const archiveFields=`d.id,d.version,jsonb_build_object('projectId',d.data->>'projectId','fields',jsonb_strip_nulls(jsonb_build_object(
  'projectName',left(d.data#>>'{fields,projectName}',500),'projectNo',left(d.data#>>'{fields,projectNo}',500),
  'purpose',left(d.data#>>'{fields,purpose}',500),'number',left(d.data#>>'{fields,number}',500),
  'numberMode',left(d.data#>>'{fields,numberMode}',500),'division',left(d.data#>>'{fields,division}',500),
  'date',left(d.data#>>'{fields,date}',500),'writer',left(d.data#>>'{fields,writer}',500),
  'author',left(d.data#>>'{fields,author}',500),'manager',left(d.data#>>'{fields,manager}',500),
  'pm',left(d.data#>>'{fields,pm}',500),'signerName',left(d.data#>>'{fields,signerName}',500),
  'customer',left(d.data#>>'{fields,customer}',500),'company',left(d.data#>>'{fields,company}',500),
  'issued',left(d.data#>>'{fields,issued}',20)))) AS data,d.updated`;
@Controller('api/v1/documents')
export class SitesDocumentsController {
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get(':kind') async list(@Req() req:Request,@Param('kind') kind:string,@Query('limit') requestedLimit?:string,@Query('offset') requestedOffset?:string){
    const u=await currentUser(this.db,req);
    const parsedKind=parse(kinds,kind);
    if(!imageKinds.has(parsedKind))return (await this.db.query('SELECT '+fields+from+' AND d.kind=$3 ORDER BY updated DESC',[u.role,u.id,parsedKind])).rows;
    const limit=requestedLimit===undefined?100:parse(z.coerce.number().int().min(1).max(100),requestedLimit);
    const offset=requestedOffset===undefined?0:parse(z.coerce.number().int().min(0).max(1_000_000),requestedOffset);
    return (await this.db.query('SELECT '+archiveFields+from+' AND d.kind=$3 ORDER BY d.updated DESC,d.id DESC LIMIT $4 OFFSET $5',[u.role,u.id,parsedKind,limit,offset])).rows;
  }
  @Get(':kind/by-project/:projectId') async projectRisks(@Req() req:Request,@Param('kind') kind:string,@Param('projectId') projectId:string){
    const user=await currentUser(this.db,req);
    if(kind==='logbook'){
      if(user.role!=='admin'&&(!user.access_group||!mayAct(user.access_group,'operations','read')))throw new ForbiddenException();
      const project=await projectAccess(this.db,user,validId(projectId));
      // Summary only, never duplicate potentially large attachment payloads.
      return (await this.db.query(`SELECT d.id,d.data->'week' AS week,e.value-'files' AS entry
      FROM workspace_documents d LEFT JOIN projects p ON p.id=d.project_id CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.data->'entries')='array' THEN d.data->'entries' ELSE '[]'::jsonb END) e WHERE ${accessible}
      AND d.kind='logbook' AND d.project_id=$3 AND e.value->>'type'='Issue'
      ORDER BY (d.data->>'week')::int DESC,d.updated DESC`,[user.role,user.id,project.id])).rows;
    }
    if(kind!=='risk')throw new NotFoundException();
    if(user.role!=='admin'&&(!user.access_group||!mayAct(user.access_group,'operations','read')||!mayAct(user.access_group,'risks','read')))
      throw new ForbiddenException();
    const project=await projectAccess(this.db,user,validId(projectId));
    // Exclude signatures and other document metadata from the Operations view.
    const result=await this.db.query(`SELECT d.id,d.project_id AS "projectId",d.updated,
      d.data#>>'{fields,number}' AS number,d.data#>>'{fields,date}' AS date,
      coalesce(d.data#>>'{fields,issued}','false')='true' AS issued,
      d.data->'risks' AS risks
      ${from} AND d.kind='risk' AND d.project_id=$3 AND jsonb_typeof(d.data->'risks')='array'
      ORDER BY issued DESC,d.updated DESC,d.id`,[user.role,user.id,project.id]);
    return result.rows;
  }
  @Get(':kind/project-index/:projectId') async logbookProjectIndex(@Req() req:Request,@Param('kind') kind:string,@Param('projectId') projectId:string){
    const user=await currentUser(this.db,req);
    if(kind!=='logbook')throw new NotFoundException();
    if(user.role!=='admin'&&(!user.access_group||!mayAct(user.access_group,'operations','read')))throw new ForbiddenException();
    const project=await projectAccess(this.db,user,validId(projectId));
    const {rows}=await this.db.query(`SELECT d.id,d.data->'week' AS week,d.version,d.owner_id AS "ownerId",
      coalesce((SELECT jsonb_agg((e.value-'files') || jsonb_build_object('fileRefs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.value->'id','name',f.value->'name')) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.value->'files')='array' THEN e.value->'files' ELSE '[]'::jsonb END) f),'[]'::jsonb))) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d.data->'entries')='array' THEN d.data->'entries' ELSE '[]'::jsonb END) e),'[]'::jsonb) AS entries,
      coalesce(d.data->'legacyDeleted','[]'::jsonb) AS "legacyDeleted"
      ${from} AND d.kind='logbook' AND d.project_id=$3
      ORDER BY (d.data->>'week')::int DESC`,[user.role,user.id,project.id]);
    const authors=await logbookAuthors(this.db,rows);
    return rows.map(({id,...row})=>({...row,entries:row.entries.map((entry:{id:string;createdBy?:string})=>({...entry,authorId:entry.createdBy??authors.get(id+':'+entry.id)}))}));
  }
  @Get(':kind/archive-index') async archiveIndex(@Req() req:Request,@Param('kind') kind:string){
    const u=await currentUser(this.db,req);
    if(kind!=='logbook')throw new NotFoundException('Arsip tidak ditemukan.');
    return (await this.db.query(`SELECT d.id,d.project_id AS "projectId",d.data->'week' AS week,d.updated,
      CASE WHEN jsonb_typeof(d.data->'entries')='array' THEN jsonb_array_length(d.data->'entries') ELSE 0 END AS entries
      ${from} AND d.kind='logbook' ORDER BY d.updated DESC`,[u.role,u.id])).rows;
  }
  @Get(':kind/:id') async get(@Req() req:Request,@Param('kind') kind:string,@Param('id') id:string){
    const u=await currentUser(this.db,req);
    const {rows:[row]}=await this.db.query('SELECT '+fields+(kind==='logbook'?',d.owner_id AS "ownerId"':'')+from+' AND d.kind=$3 AND d.id=$4',[u.role,u.id,parse(kinds,kind),id]);
    if(row){
      if(kind==='logbook'){
        const authors=await logbookAuthors(this.db,[{id,version:row.version,ownerId:row.ownerId,entries:row.data.entries??[]}]);
        return {...row,data:{...row.data,entries:(row.data.entries??[]).map((entry:{id:string;createdBy?:string})=>({...entry,authorId:entry.createdBy??authors.get(id+':'+entry.id)}))}};
      }
      return row;
    }
    if(kind==='operations'){await projectAccess(this.db,u,id);return null}
    const scope=kind==='logbook'&&logbookScope(id);
    if(scope){await projectAccess(this.db,u,scope.projectId);return {id,version:0,updated:'',data:{...scope,entries:[]}}}
    throw new NotFoundException('Dokumen tidak ditemukan.');
  }
  @Get(':kind/:id/revisions') async revisions(@Req() req:Request,@Param('kind') kind:string,@Param('id') id:string){
    const u=await currentUser(this.db,req);parse(kinds,kind);
    const result=await this.db.query(`SELECT r.version,r.recorded_at,r.event,r.content_hash,r.content
      FROM workspace_document_revisions r JOIN workspace_documents d ON d.kind=r.kind AND d.id=r.document_id
      LEFT JOIN projects p ON p.id=d.project_id
      WHERE ${accessible} AND d.kind=$3 AND d.id=$4
      AND ($1='admin' OR (r.project_id IS NOT NULL AND r.project_id=d.project_id) OR (r.project_id IS NULL AND r.owner_id=$2))
      ORDER BY r.version DESC LIMIT 100`,[u.role,u.id,kind,id]);
    if(!result.rowCount)throw new NotFoundException('Dokumen tidak ditemukan.');
    return result.rows;
  }
  @Put(':kind/:id') async save(@Req() req:Request,@Param('kind') kind:string,@Param('id') id:string,@Body() body:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);writeAccess(u);parse(kinds,kind);
    const input=parse(z.object({version:z.number().int().nonnegative(),data:z.record(z.string(),z.unknown()),publish:z.boolean().optional()}),body);
    const data=input.data;
    if(kind==='bast')validateSitesBast(data,input.publish);
    let project=typeof data.projectId==='string'&&data.projectId?validId(data.projectId):null;
    let book:Logbook|undefined;
    if(kind==='logbook'){
      const scope=logbookScope(id);
      book=parse(logbookSchema,data);
      if(!scope||scope.projectId!==book.projectId||scope.week!==book.week)throw new BadRequestException('Minggu atau proyek tidak sesuai.');
      project=book.projectId;
    }else validId(id);
    if(kind==='operations'){project=id;if(!balancedWeights(data))throw new BadRequestException('Total bobot WBS harus 100%.');}
    if(project)await projectAccess(this.db,u,project);
    if(kind==='risk'){
      const risk=parse(riskRegisterSchema,data);
      if(!project)throw new BadRequestException('Pilih proyek untuk daftar risiko.');
      if(input.publish&&(!risk.risks.length||risk.risks.some(row=>!row.description.trim())))
        throw new BadRequestException('Lengkapi identifikasi dan sedikitnya satu risiko sebelum menerbitkan.');
      delete (data.fields as Record<string,string>).issued;
      if(data.signatures!==undefined)parse(documentSignatures,data.signatures);
    }
    if(kind==='mom')data.fields=prepareSitesMom(data,input.publish===true);
    if(['risk','assignment'].includes(kind))parse(z.record(z.string(),z.string()),data.fields);
    if(kind==='assignment'&&data.signatures!==undefined)parse(documentSignatures,data.signatures);
    const embeddedImages=workspaceDocumentImages(kind,data);
    return transaction(this.db,async c=>{
      await lockWorkflowScope(c);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[kind+':'+id]);
      const {rows:[old]}=await c.query('SELECT data,version,project_id,owner_id,attachment_bytes FROM workspace_documents WHERE kind=$1 AND id=$2 FOR UPDATE',[kind,id]);
      const priorBook=book&&old?parse(logbookSchema,old.data):undefined;
      const removalOnly=Boolean(book&&priorBook&&mayAct(u.access_group,'operations','delete')&&
        book.entries.every(entry=>priorBook.entries.some(prior=>isDeepStrictEqual(prior,entry)))&&
        (priorBook.entries.length>book.entries.length||(book.legacyDeleted??[]).some(key=>!(priorBook.legacyDeleted??[]).includes(key))));
      if(!removalOnly&&!mayAct(u.access_group,workspaceDocumentMenus[kind],old?'update':'create'))
        throw new ForbiddenException('Grup Anda tidak memiliki izin menyimpan dokumen ini.');
      if(old){
        if(old.project_id)await projectAccess(c,u,old.project_id);
        else if(old.owner_id!==u.id&&u.role!=='admin')throw new ForbiddenException();
      }
      if(kind==='bast'&&old&&(old.data.kind!==data.kind||old.project_id!==project))throw new ConflictException('Jenis dan proyek BAST tersimpan tidak dapat diganti. Buat draf baru.');
      if(kind==='bast'&&old?.data.published===true)throw new ConflictException('Dokumen BAST terbit terkunci.');
      if(kind==='mom'&&old?.data.fields?.issued==='true')throw new ConflictException('Notulen terbit terkunci.');
      if(kind==='risk'&&old?.data.fields?.issued==='true')throw new ConflictException('Daftar risiko terbit terkunci.');
      const changingProject=Boolean(old?.project_id&&old.project_id!==project);
      if(changingProject&&(!project||!['assignment','risk'].includes(kind)))
        throw new ConflictException('Proyek dokumen yang tersimpan tidak dapat diganti.');
      if(changingProject&&data.signatures){
        const signatures=data.signatures as Record<string,string>;
        const key=kind==='assignment'?'signer':kind==='risk'?'author':'manager';
        if(signatures[key]===old.data.signatures?.[key])delete signatures[key];
      }
      if(project){
        await projectAccess(c,u,project);
        if(!old||old.project_id!==project)await assertWorkflowProject(c,u,project);
      }
      if(!old&&(await c.query('SELECT 1 FROM workspace_document_revisions WHERE kind=$1 AND document_id=$2 LIMIT 1',[kind,id])).rowCount)throw new ConflictException('ID dokumen telah digunakan.');
      if((old?.version??0)!==input.version)throw new ConflictException('Dokumen telah diubah. Muat ulang versi terbaru.');
      let attachmentBytes=0;
      if(book){
        const oldEntries=new Map<string,Logbook['entries'][number]>(((old?.data as Logbook|undefined)?.entries??[]).map(entry=>[entry.id,entry]));
        const {rows:[operations]}=await c.query("SELECT data FROM workspace_documents WHERE kind='operations' AND id=$1 AND project_id::text=$1",[book.projectId]);
        const options=logbookWbsOptions(operations?.data);
        const original=new Map(projectedLegacyEntries(operations?.data).filter(entry=>entry.legacyKey).map(entry=>[entry.legacyKey!,entry]));
        const oldDeleted=new Set<string>((old?.data as Logbook|undefined)?.legacyDeleted??[]);
        const deleted=new Set([...oldDeleted,...(book.legacyDeleted??[])]);
        const oldByKey=new Map([...oldEntries.values()].filter(entry=>entry.legacyKey).map(entry=>[entry.legacyKey!,entry]));
        const activeKeys=new Set<string>();
        const authors=await logbookAuthors(c,old?[{id,version:old.version,ownerId:old.owner_id,entries:[...oldEntries.values()]}]:[]);
        const authorOf=(entry:Logbook['entries'][number])=>entry.createdBy??authors.get(id+':'+entry.id);
        if(u.role!=='admin'){
          const removed=[...oldEntries.values()].filter(entry=>!book!.entries.some(next=>next.id===entry.id));
          if(removed.some(entry=>authorOf(entry)!==u.id))
            throw new ForbiddenException('Catatan milik pengguna lain tidak dapat dihapus.');
          if([...deleted].some(key=>!oldDeleted.has(key)&&(!oldByKey.has(key)||authorOf(oldByKey.get(key)!)!==u.id)))
            throw new ForbiddenException('Catatan arsip tanpa pemilik terverifikasi hanya dapat dihapus administrator.');
        }
        for(const entry of book.entries){
          const prior=oldEntries.get(entry.id);
          entry.createdBy=prior?authorOf(prior):u.id;
        }
        const keys=[...deleted,...book.entries.flatMap(entry=>entry.legacyKey?[entry.legacyKey]:[])];
        if(keys.length&&new Set(keys).size!==keys.length)throw new BadRequestException('Catatan arsip terduplikasi atau telah dihapus.');
        const {rows:foreign}=keys.length?await c.query(`SELECT d.id FROM workspace_documents d WHERE d.kind='logbook' AND d.project_id=$1 AND d.id<>$2
          AND (coalesce(d.data->'legacyDeleted','[]'::jsonb) ?| $3::text[] OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(d.data->'entries','[]'::jsonb)) e WHERE e->>'legacyKey'=ANY($3::text[])))`,[book.projectId,id,keys]):{rows:[]};
        if(foreign.length)throw new ConflictException('Catatan arsip sudah tercatat pada minggu lain.');
        for(const key of deleted){
          if(oldDeleted.has(key))continue;
          if(!mayAct(u.access_group,workspaceDocumentMenus[kind],'delete'))throw new ForbiddenException('Tidak memiliki izin menghapus catatan.');
          if(!oldByKey.has(key)&&original.get(key)?.originWeek!==book.week)throw new BadRequestException('Catatan arsip tidak tersedia pada minggu ini.');
        }
        // Document version guards remain; deleting any entry also requires the
        // explicit Operations delete grant, not merely updating the book.
        if([...oldEntries.keys()].some(key=>!book!.entries.some(entry=>entry.id===key))&&!mayAct(u.access_group,workspaceDocumentMenus[kind],'delete'))
          throw new ForbiddenException('Tidak memiliki izin menghapus catatan.');
        if(!removalOnly&&book.entries.some(entry=>entry.legacyKey)&&!mayAct(u.access_group,workspaceDocumentMenus[kind],'update'))
          throw new ForbiddenException('Tidak memiliki izin mengubah catatan arsip.');
        for(const entry of book.entries){
          if(!entry.legacyKey)continue;
          activeKeys.add(entry.legacyKey);
          const oldOverride=oldByKey.get(entry.legacyKey);
          if(oldOverride&&oldOverride.id!==entry.id)throw new ConflictException('Identitas catatan arsip tidak dapat berubah.');
          if(!oldOverride&&original.get(entry.legacyKey)?.originWeek!==book.week)throw new BadRequestException('Catatan arsip tidak tersedia pada minggu ini.');
        }
        for(const key of oldByKey.keys())if(!activeKeys.has(key)&&!deleted.has(key))throw new ConflictException('Catatan arsip harus dihapus secara eksplisit.');
        for(const entry of book.entries)if(oldEntries.get(entry.id)?.legacyKey!==undefined&&oldEntries.get(entry.id)?.legacyKey!==entry.legacyKey)throw new ConflictException('Identitas catatan arsip tidak dapat berubah.');
        if(deleted.size||book.legacyDeleted!==undefined)data.legacyDeleted=[...deleted];
        for(const entry of book.entries){
          if(!entry.wbsUid){delete entry.wbsCode;delete entry.wbsName;continue;}
          const existing=oldEntries.get(entry.id);
          const option=options.find(row=>row.uid===entry.wbsUid);
          if(option){entry.wbsCode=option.code;entry.wbsName=option.name;}
          else if(existing?.wbsUid===entry.wbsUid){entry.wbsCode=existing.wbsCode;entry.wbsName=existing.wbsName;}
          else if(entry.legacyKey&&original.get(entry.legacyKey)?.wbsUid===entry.wbsUid){entry.wbsCode=original.get(entry.legacyKey)?.wbsCode;entry.wbsName=original.get(entry.legacyKey)?.wbsName;}
          else throw new BadRequestException('WBS terkait tidak tersedia pada proyek ini.');
        }
        data.entries=book.entries;
        const oldFiles=new Map<string,string>();
        for(const entry of (old?.data as Logbook|undefined)?.entries??[])
          for(const file of entry.files??[]) oldFiles.set(entry.id+':'+file.id,file.data);
        let changed=0;
        for(const entry of book.entries){
          for(const file of entry.files??[]){
            const bytes=base64Bytes(file.data);
            attachmentBytes+=bytes;
            if(oldFiles.get(entry.id+':'+file.id)===file.data) continue;
            if(bytes>positiveSetting('UPLOAD_MAX_BYTES',20971520)) throw new BadRequestException('Lampiran terlalu besar.');
            changed++;
          }
        }
        if(changed){
          await checkUploadQuota(c,u.id,book.projectId,changed,attachmentBytes-Number(old?.attachment_bytes??0),false);
          await audit(c,u,'logbook.files.uploaded',String(changed));
        }
      }
      if(kind==='risk'||kind==='assignment'){
        const f=data.fields as Record<string,string>;
        if(kind==='assignment'&&old?.data.fields?.issued==='true')throw new ConflictException('Surat yang telah diterbitkan terkunci.');
        if(project){
          const p=await projectAccess(c,u,project);
          f.projectName=p.name;
          if(kind==='assignment'){f.projectNo=p.code;f.customer=p.customer;}
          if(kind==='risk'&&input.publish)f.manager=p.master_pm_id?p.master_pm_name:p.pm_unassigned?'':p.manager_name;
        }
        if(kind==='assignment'&&f.pmId){
          const pmId=validId(f.pmId.replace(/^master:/,''));
          const {rows:[pm]}=await c.query(`SELECT m.id,coalesce(a.name,m.name) AS name,coalesce(unit.name,'') AS unit
            FROM master_entries m LEFT JOIN users a ON a.id=m.user_id LEFT JOIN master_units unit ON unit.id=coalesce(a.master_unit_id,m.unit_id)
            WHERE m.kind='pm' AND m.id=$1 AND m.active`,[pmId]);
          if(!pm)throw new BadRequestException('Pilih PM dari master aktif.');
          f.pmId=pm.id;f.pm=pm.name;f.pmTitle='Project Manager';f.pmUnit=pm.unit;
        }
        if(kind==='assignment'&&input.publish&&(!project||!f.pmId))throw new BadRequestException('Pilih proyek dan PM dari master aktif sebelum menerbitkan.');
        if(kind==='assignment'){
          delete f.signer;
          delete f.signerUnit;
          const selection=f.signerId??(input.publish?u.id:'');
          if(input.publish&&!selection)throw new BadRequestException('Pilih nama penanda tangan.');
          if(selection){
            const signerId=validId(selection);
            if(signerId!==u.id&&u.role!=='admin'&&old?.data.fields?.signerId!==signerId)
              throw new ForbiddenException('Penanda tangan tidak dapat dipilih.');
            const {rows:[signer]}=await c.query(documentSignersQuery+' AND u.id=$1',[signerId]);
            if(!signer)throw new BadRequestException('Penanda tangan sudah tidak aktif.');
            f.signerId=signer.id;
            f.signerName=signer.name;
            f.signerTitle=signer.title;
            f.signerDepartment=signer.department;
          }else{
            delete f.signerName;
            delete f.signerTitle;
            delete f.signerDepartment;
          }
        }
        if(kind==='risk'){
          riskDate(f.date??'');
          const mode=f.authorMode??(f.authorId?'manual':'project-pm');
          if(mode!=='project-pm'&&mode!=='manual')throw new BadRequestException('Pilihan penyusun tidak valid.');
          let author;
          if(mode==='project-pm'){
            author=await riskProjectAuthor(c,await projectAccess(c,u,project!));
            if(!author)throw new BadRequestException('PM proyek belum terhubung ke akun aktif. Pilih penandatangan yang diizinkan.');
          }else{
            const authorId=validId(f.authorId??'');
            const previousAllowed=old?.data.fields?.authorId===authorId&&old.data.fields.authorMode!=='project-pm';
            if(authorId!==u.id&&u.role!=='admin'&&!previousAllowed)throw new ForbiddenException('Penyusun tidak dapat dipilih.');
            ({rows:[author]}=await c.query(documentSignersQuery+' AND u.id=$1',[authorId]));
            if(!author)throw new BadRequestException('Penyusun tidak aktif.');
          }
          if(old?.data.fields?.authorId&&old.data.fields.authorId!==author.id&&data.signatures){
            const signatures=data.signatures as Record<string,string>;
            if(signatures.author===old.data.signatures?.author)delete signatures.author;
          }
          f.authorMode=mode;f.authorId=author.id;f.author=author.name;f.authorTitle=author.title;f.authorDepartment=author.department;
          // Old automatically numbered drafts had a permanent reservation. Do
          // not renumber them; new manual draft values aren't reserved until issue.
          validateNumberMode(f);
          const legacy=old?.data.fields?.number&&old.data.fields.numberMode!=='Manual';
          if(legacy){
            f.number=old.data.fields.number;
            f.numberMode='Otomatis';
            if(input.publish)await requireDocumentNumber(c,'risk',f.number,id,true);
          }else if(f.numberMode==='Manual'){
            f.number=manualNumber(f.number,!!input.publish);
            if(input.publish)await requireDocumentNumber(c,'risk',f.number,id);
          }else if(input.publish){
            do { f.number=await riskNumber(c,f.date); }
            while(!await reserveDocumentNumber(c,'risk',f.number,id));
          }else delete f.number;
          if(input.publish)f.issued='true';
        }
      }
      if(kind==='assignment'){
        if(input.publish&&u.access_group?.approve===false)throw new ForbiddenException();
        const f=data.fields as Record<string,string>;
        validateNumberMode(f);
        if(f.numberMode==='Manual')f.number=manualNumber(f.number,!!input.publish);
        else if(!input.publish)delete f.number;
        for(;;){
          let number=0;
          if(input.publish&&f.numberMode!=='Manual'&&/^\d{4}-\d\d-\d\d$/.test(f.date)){
            const result=await c.query('INSERT INTO assignment_sequences VALUES($1,1) ON CONFLICT(year) DO UPDATE SET last_number=assignment_sequences.last_number+1 RETURNING last_number',[Number(f.date.slice(0,4))]);
            number=result.rows[0].last_number;
          }
          try{prepareAssignment(f,!!input.publish,old?.data.fields,()=>number);}catch(e){throw new ConflictException((e as Error).message);}
          if(!input.publish)break;
          if(await reserveDocumentNumber(c,'assignment',f.number,id))break;
          if(f.numberMode==='Manual')throw new ConflictException('Nomor surat sudah digunakan.');
        }
        if(input.publish){
          const session=await c.query('SELECT sites_branding FROM sessions WHERE token_hash=$1',[tokenHash(req.cookies[sessionCookie])]);
          data.logo=effectiveDocumentLogo(session.rows[0].sites_branding,'assignment');
          if(project&&!(await c.query('INSERT INTO issued_assignment_numbers VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[f.number,project,id,data.logo])).rowCount)throw new ConflictException('Nomor surat sudah digunakan.');
        }
      }
      if(kind==='mom'&&input.publish){
        const f=data.fields as Record<string,string>;
        f.number=f.numberMode==='Manual'
          ?await requireDocumentNumber(c,'mom',manualNumber(f.number),id)
          :await autoMomNumber(c,id,f.date,f.division);
      }
      if((kind==='bast'||kind==='mom'||kind==='risk')&&input.publish){
        const session=await c.query('SELECT sites_branding FROM sessions WHERE token_hash=$1',[tokenHash(req.cookies[sessionCookie])]);
        if(kind==='bast')data.published=true;
        data.logo=effectiveDocumentLogo(session.rows[0]?.sites_branding??defaultDocumentBranding,kind);
      }
      if(imageKinds.has(kind)){
        // Use the same canonical JSONB byte representation as the migration and stored payload.
        const {rows:[size]}=await c.query('SELECT octet_length($1::jsonb::text) AS bytes',[JSON.stringify(data)]);
        attachmentBytes=Number(size.bytes);
        if(attachmentBytes>documentBytesLimit)throw new BadRequestException('Ukuran dokumen maksimal 16 MB.');
        const prior=new Map<string,number>();
        for(const value of workspaceDocumentImageValues(kind,(old?.data??{}) as Record<string,unknown>))prior.set(value,(prior.get(value)??0)+1);
        let changedImages=0;
        for(const value of embeddedImages.values){
          const count=prior.get(value)??0;
          if(count)prior.set(value,count-1);else changedImages++;
        }
        const previousBytes=Number(old?.attachment_bytes??0);
        const globalDelta=attachmentBytes-previousBytes;
        const projectDelta=old?.project_id!==project?attachmentBytes:globalDelta;
        if(changedImages||globalDelta>0||projectDelta>0)
          await checkUploadQuota(c,u.id,project,changedImages,globalDelta,false,projectDelta);
        if(changedImages)await audit(c,u,'workspace.images.uploaded',String(changedImages));
      }
      const published=input.publish&&(kind==='bast'||kind==='mom'||kind==='risk');
      await audit(c,u,'workspace.'+kind+(published?'.published':'.saved'),id);
      const saved=(await c.query('INSERT INTO workspace_documents(kind,id,owner_id,project_id,data,version,attachment_bytes) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(kind,id) DO UPDATE SET project_id=excluded.project_id,data=excluded.data,version=excluded.version,attachment_bytes=excluded.attachment_bytes,updated=now() RETURNING id,version,data,updated',[kind,id,u.id,project,data,input.version+1,attachmentBytes])).rows[0];
      await recordRevision(c,kind,id,saved.version,old?.owner_id??u.id,project,u.id,published||kind==='assignment'&&input.publish?'published':'saved',data);
      return saved;
    });
  }
  @Delete(':kind/:id') async remove(@Req() req:Request,@Param('kind') kind:string,@Param('id') id:string,@Body() body?:unknown){
    checkOrigin(req);const u=await currentUser(this.db,req);writeAccess(u);
    parse(kinds,kind);
    if(kind==='operations'&&u.role!=='admin')throw new ForbiddenException('Izin Hapus Operasional hanya berlaku untuk Log Book.');
    if(!mayAct(u.access_group,workspaceDocumentMenus[kind],'delete'))
      throw new ForbiddenException('Grup Anda tidak memiliki izin menghapus dokumen ini.');
    const version=['assignment','bast','mom','risk'].includes(kind)?parse(z.object({version:z.number().int().positive().optional()}),body??{}).version:undefined;
    return transaction(this.db,async c=>{
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[kind+':'+id]);
      if(kind==='logbook'){
        const {rows:[book]}=await c.query('SELECT d.data,d.owner_id,d.version'+from+' AND d.kind=$3 AND d.id=$4 FOR UPDATE OF d',[u.role,u.id,kind,id]);
        if(book&&u.role!=='admin'){
          const authors=await logbookAuthors(c,[{id,version:book.version,ownerId:book.owner_id,entries:book.data.entries??[]}]);
          if((book.data.entries??[]).some((entry:{id:string;createdBy?:string})=>(entry.createdBy??authors.get(id+':'+entry.id))!==u.id))
            throw new ForbiddenException('Catatan milik pengguna lain tidak dapat dihapus.');
        }
        if(book&&((book.data.legacyDeleted??[]).length||(book.data.entries??[]).some((entry:{legacyKey?:string})=>entry.legacyKey)))
          throw new ConflictException('Log Book dengan riwayat arsip tidak dapat dihapus. Hapus catatan satu per satu.');
      }
      const result=await c.query('DELETE FROM workspace_documents WHERE (kind,id) IN (SELECT d.kind,d.id'+from+" AND d.kind=$3 AND d.id=$4) AND ($5::int IS NULL OR version=$5) AND (kind IN ('mom','risk') OR (kind='assignment' AND $5::int IS NOT NULL) OR coalesce(data#>>'{fields,issued}','false')<>'true') RETURNING owner_id,project_id,data,version",[u.role,u.id,kind,id,version??null]);
      if(!result.rowCount&&version!==undefined)throw new ConflictException('Dokumen tidak tersedia atau versinya berubah. Muat ulang arsip.');
      if(!result.rowCount)throw new ConflictException('Dokumen tidak tersedia atau sudah terbit.');
      const old=result.rows[0];
      await recordRevision(c,kind,id,old.version+1,old.owner_id,old.project_id,u.id,'deleted',{});
      await c.query('UPDATE workspace_document_revisions SET content=NULL WHERE kind=$1 AND document_id=$2',[kind,id]);
      await audit(c,u,'workspace.'+kind+'.deleted',id);
      return {ok:true};
    });
  }
}
