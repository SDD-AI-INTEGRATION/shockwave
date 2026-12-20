import {ConflictException,Controller,ForbiddenException,Get,Inject,NotFoundException,Param,Post,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {checkOrigin,currentUser,validId} from './access.js';
import {audit,transaction} from './db.js';
import {lockWorkflowScope,touchWorkflowScope} from './project-workflow.js';
import {syncWorkflowMeetings} from './meeting-project-sync.js';

@Controller('api/v1/recycle-bin')
export class RecycleBinController {
  constructor(@Inject('DB') private readonly db:Pool){}
  private async admin(req:Request,write=false){
    if(write)checkOrigin(req);
    const user=await currentUser(this.db,req);
    if(user.role!=='admin')throw new ForbiddenException();
    return user;
  }
  @Get() async list(@Req() req:Request){
    await this.admin(req);
    const {rows}=await this.db.query(`
      SELECT 'project' AS kind,id,code||' · '||name AS name,archived_at AS deleted_at FROM projects WHERE archived_at IS NOT NULL
      UNION ALL SELECT 'document',id,name,deleted_at FROM documents WHERE deleted_at IS NOT NULL
      UNION ALL SELECT 'lesson',id,coalesce(record->>'title','Lesson Learned'),deleted_at FROM lesson_documents WHERE deleted_at IS NOT NULL
      ORDER BY deleted_at DESC LIMIT 1000`);
    return rows;
  }
  @Post(':kind/:id/restore') async restore(@Req() req:Request,@Param('kind') kind:string,@Param('id') id:string){
    const user=await this.admin(req,true);
    validId(id);
    if(!['project','document','lesson'].includes(kind))throw new NotFoundException();
    return transaction(this.db,async client=>{
      if(kind==='project'){
        await client.query('SELECT pg_advisory_xact_lock(736492031)');
        await lockWorkflowScope(client);
        const {rows:[row]}=await client.query('SELECT name FROM projects WHERE id=$1 AND archived_at IS NOT NULL FOR UPDATE',[id]);
        if(!row)throw new NotFoundException();
        if((await client.query('SELECT 1 FROM projects WHERE id<>$1 AND archived_at IS NULL AND lower(trim(name))=lower(trim($2))',[id,row.name])).rowCount)
          throw new ConflictException('Nama proyek sudah digunakan proyek aktif.');
        await client.query('UPDATE projects SET archived_at=NULL WHERE id=$1',[id]);
        await touchWorkflowScope(client,[id]);
        await syncWorkflowMeetings(client,user);
      }else{
        const table=kind==='document'?'documents':'lesson_documents';
        const result=await client.query(`UPDATE ${table} SET deleted_at=NULL WHERE id=$1 AND deleted_at IS NOT NULL RETURNING id`,[id]);
        if(!result.rowCount)throw new NotFoundException();
      }
      await audit(client,user,kind+'.restored',id);
      return {ok:true};
    });
  }
}
