import {Controller,Get,Put,Req,Body,Query,Inject,ForbiddenException,ConflictException,BadRequestException} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import type {Request} from 'express';
import {z} from 'zod';
import {currentUser,checkOrigin} from './access.js';
import {audit,parse,transaction} from './db.js';
import type {User} from './security.js';
import {mayAct,canReadStaffDashboardFinance} from './menu-access.js';

const year=z.number().int().min(2000).max(2099);
const weight=z.number().min(0).max(100).refine(v=>Math.abs(v*100-Math.round(v*100))<1e-8);
const full=(values:number[])=>values.reduce((s,v)=>s+Math.round(v*100),0)===10000;
const quarter=z.tuple([weight,weight,weight]).refine(full);
const target=z.object({year,amount:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),weights:z.tuple([weight,weight,weight,weight]).refine(full),monthly:z.tuple([quarter,quarter,quarter,quarter]).optional()}).strict();
const input=z.object({target,editing:z.boolean(),version:z.number().int().positive().optional()}).strict();
const period=z.object({year:z.string().regex(/^20\d\d$/).transform(Number),month:z.string().regex(/^(?:[1-9]|1[0-2])$/).transform(Number)}).strict();
type TargetRow={year:number;amount:string;weights:number[];monthly:number[]|null;version:number};
function dto(row:TargetRow){
  const monthly=row.monthly;
  return {year:row.year,amount:Number(row.amount),weights:row.weights.map(v=>v/100),...(monthly?{monthly:[0,3,6,9].map(i=>monthly.slice(i,i+3).map(v=>v/100))}:{}),version:row.version};
}
async function list(db:Pool|PoolClient){
  return (await db.query<TargetRow>('SELECT year,amount,weights,monthly,version FROM corporate_targets ORDER BY year DESC')).rows.map(dto);
}
function canRead(user:User){return user.role==='admin' || (user.access_group?.dataScope==='all' && mayAct(user.access_group,'finance','read'));}

@Controller('api/v1')
export class CorporateTargetController{
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get('workspace/corporate-targets') async list(@Req() req:Request){
    const u=await currentUser(this.db,req);
    if(!canRead(u))throw new ForbiddenException();
    return list(this.db);
  }
  @Put('workspace/corporate-targets') async save(@Req() req:Request,@Body() body:unknown){
    checkOrigin(req);
    const u=await currentUser(this.db,req);
    if(u.role!=='admin')throw new ForbiddenException();
    const p=parse(input,body),t=p.target;
    if(p.editing!==Boolean(p.version))throw new BadRequestException('Versi target diperlukan untuk perubahan.');
    const bp=(v:number)=>Math.round(v*100);
    const values=[t.year,t.amount,t.weights.map(bp),t.monthly?.flat().map(bp)??null,u.id];
    return transaction(this.db,async c=>{
      const saved=p.editing?
        await c.query('UPDATE corporate_targets SET amount=$2,weights=$3,monthly=$4,updated_by=$5,updated_at=now(),version=version+1 WHERE year=$1 AND version=$6 RETURNING year',[...values,p.version]):
        await c.query('INSERT INTO corporate_targets(year,amount,weights,monthly,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(year) DO NOTHING RETURNING year',values);
      if(!saved.rowCount)throw new ConflictException('Target sudah ada atau versinya berubah. Muat ulang sebelum menyimpan.');
      await audit(c,u,p.editing?'corporate_target.updated':'corporate_target.created',String(t.year));
      return list(c);
    });
  }
  @Get('projects/portfolio-target') async portfolio(@Req() req:Request,@Query() query:unknown){
    const u=await currentUser(this.db,req);
    if(!canRead(u) && !canReadStaffDashboardFinance(u.access_group))throw new ForbiddenException();
    const p=parse(period,query);
    const {rows:[row]}=await this.db.query<TargetRow>('SELECT year,amount,weights,monthly,version FROM corporate_targets WHERE year=$1',[p.year]);
    return {period:p,target:row?dto(row):null};
  }
}
