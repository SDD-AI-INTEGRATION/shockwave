import {Controller,ForbiddenException,Get,Inject,Req} from '@nestjs/common';
import type {Pool} from 'pg';
import type {Request} from 'express';
import {currentUser} from './access.js';
import {mayUse} from './menu-access.js';

@Controller('api/v1/document-directory')
export class DocumentDirectoryController{
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get() async list(@Req() req:Request){
    const u=await currentUser(this.db,req);
    const pmAccess=mayUse(u.access_group,'assignments'),riskAccess=mayUse(u.access_group,'risks');
    if(!pmAccess&&!riskAccess)throw new ForbiddenException();
    const pm=pmAccess?(await this.db.query(`SELECT m.id,coalesce(a.name,m.name) AS name,coalesce(unit.name,'') AS unit,'Project Manager' AS title
      FROM master_entries m LEFT JOIN users a ON a.id=m.user_id
      LEFT JOIN master_units unit ON unit.id=coalesce(a.master_unit_id,m.unit_id)
      WHERE m.kind='pm' AND m.active ORDER BY name,m.id`)).rows:[];
    // Only administrators see all author identities. No email, account metadata or roles returned.
    const authors=riskAccess?(await this.db.query("SELECT id,name FROM users WHERE active AND ($1='admin' OR id=$2) ORDER BY name,id",[u.role,u.id])).rows:[];
    return [{pm,authors}];
  }
}
