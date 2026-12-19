import {Body,Controller,ForbiddenException,Get,Inject,Post,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {z} from 'zod';
import {checkOrigin,currentUser} from './access.js';
import {audit,parse} from './db.js';

@Controller('api/v1/audit-logs')
export class AuditController {
  constructor(@Inject('DB') private readonly db:Pool){}

  @Get() async list(@Req() req:Request){
    const user=await currentUser(this.db,req);
    if(user.role!=='admin')throw new ForbiddenException();
    const {rows}=await this.db.query(`SELECT a.id,u.name AS actor,a.action,a.resource_id AS subject,a.created_at AS time
      FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC,a.id DESC LIMIT 1000`);
    return rows;
  }

  @Post('export') async exported(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);
    const user=await currentUser(this.db,req);
    const {name}=parse(z.object({name:z.string().trim().min(1).max(160)}),body);
    await audit(this.db,user,'export.downloaded',name);
    return {ok:true};
  }
}
