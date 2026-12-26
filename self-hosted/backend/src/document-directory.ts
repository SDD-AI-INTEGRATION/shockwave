import {Controller,ForbiddenException,Get,Inject,Query,Req} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import type {Request} from 'express';
import {currentUser,projectAccess,type AccessibleProject} from './access.js';
import {assertWorkflowProject} from './project-workflow.js';
import {mayUse,mayAct} from './menu-access.js';

export const documentSignersQuery=`SELECT u.id,u.name,coalesce(g.name,'') AS title,coalesce(unit.name,'') AS department
  FROM users u LEFT JOIN access_groups g ON g.id=u.access_group_id LEFT JOIN master_units unit ON unit.id=u.master_unit_id
  WHERE u.active`;

// The authoritative PM identity is scoped to an already-authorized project.
// Master PM identity takes precedence over the authorization owner.
export async function riskProjectAuthor(db:Pool|PoolClient,project:AccessibleProject){
  if(project.master_pm_id){
    const {rows:[person]}=await db.query(documentSignersQuery+" AND u.id=(SELECT user_id FROM master_entries WHERE id=$1 AND kind='pm' AND active)",[project.master_pm_id]);
    return person??null;
  }
  if(project.pm_unassigned)return null;
  const {rows:[person]}=await db.query(documentSignersQuery+' AND u.id=$1',[project.manager_id]);
  return person??null;
}

@Controller('api/v1/document-directory')
export class DocumentDirectoryController{
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get() async list(@Req() req:Request,@Query('riskProjectId') riskProjectId?:string){
    const u=await currentUser(this.db,req);
    const pmAccess=mayUse(u.access_group,'assignments'),riskAccess=mayUse(u.access_group,'risks');
    if(!pmAccess&&!riskAccess)throw new ForbiddenException();
    const pm=pmAccess?(await this.db.query(`SELECT m.id,coalesce(a.name,m.name) AS name,coalesce(unit.name,'') AS unit,'Project Manager' AS title
      FROM master_entries m LEFT JOIN users a ON a.id=m.user_id
      LEFT JOIN master_units unit ON unit.id=coalesce(a.master_unit_id,m.unit_id)
      WHERE m.kind='pm' AND m.active ORDER BY name,m.id`)).rows:[];
    const authors=(await this.db.query(documentSignersQuery+" AND ($1='admin' OR u.id=$2) ORDER BY u.name,u.id",[u.role,u.id])).rows;
    const signers=pmAccess?(await this.db.query(documentSignersQuery+" AND ($1='admin' OR u.id=$2) ORDER BY u.name,u.id",[u.role,u.id])).rows:[];
    if(riskProjectId!==undefined){
      if(!mayAct(u.access_group,'risks','read'))throw new ForbiddenException();
      const project=await projectAccess(this.db,u,riskProjectId);
      await assertWorkflowProject(this.db,u,project.id);
      const riskAuthor=await riskProjectAuthor(this.db,project);
      return [{pm,authors,signers,riskProjectId:project.id,riskProjectAuthor:riskAuthor}];
    }
    return [{pm,authors,signers}];
  }
}
