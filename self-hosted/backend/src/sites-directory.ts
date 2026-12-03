import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Inject,Param,Patch,Post,Put,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import argon2 from 'argon2';
import {z} from 'zod';
import {currentUser,checkOrigin,validId} from './access.js';
import {audit,parse,transaction} from './db.js';
import {passwordSchema} from './security.js';

const menus={projects:'projects',meetings:'meetings',assignment:'assignments',risk:'risks',operations:'operations',mom:'mom',bast:'bast','lesson-learned':'closure',assistant:'assistant'};
const keys=Object.keys(menus) as [keyof typeof menus,...(keyof typeof menus)[]];
const group=z.object({name:z.string().trim().min(1).max(80),edit:z.boolean(),menus:z.array(z.enum(keys)).min(1).max(keys.length)});
const superId='workspace-super-admin',standardId='workspace-admin';
const groupId=z.union([z.uuid(),z.literal(standardId),z.literal(superId)]);
@Controller('api/v1/workspace')
export class SitesDirectoryController {
 constructor(@Inject('DB') private readonly db:Pool){}
 private async admin(req:Request){
   if(req.method!=='GET')checkOrigin(req);
   const u=await currentUser(this.db,req);
   if(u.role!=='admin')throw new ForbiddenException();
   return u;
 }
 @Get() async list(@Req() req:Request){
   await this.admin(req);
   const groups=await this.db.query('SELECT id,name,menus,can_edit AS edit FROM access_groups ORDER BY name');
   const people=await this.db.query("SELECT id,name,email,coalesce(access_group_id::text,CASE WHEN role='admin' THEN $1 ELSE $2 END) AS \"groupId\" FROM users WHERE active ORDER BY name",[superId,standardId]);
   return {groups:[{id:superId,name:'Super Admin',menus:keys,edit:true,builtin:true},{id:standardId,name:'Administrator PMO',menus:keys,edit:true,builtin:true},...groups.rows.map(g=>({...g,menus:keys.filter(k=>g.menus.includes(menus[k]))}))],people:people.rows};
 }
 @Post('groups') async createGroup(@Req() req:Request,@Body() body:unknown){
   const u=await this.admin(req),g=parse(group,body);
   return transaction(this.db,async c=>{
     const saved=await c.query('INSERT INTO access_groups(name,menus,can_edit,can_approve) VALUES($1,$2,$3,false) ON CONFLICT DO NOTHING RETURNING id',[g.name,g.menus.map(k=>menus[k]),g.edit]);
     if(!saved.rowCount)throw new ConflictException('Nama grup sudah digunakan.');
     await audit(c,u,'group.created',saved.rows[0].id);return saved.rows[0];
   });
 }
 @Put('groups/:id') async editGroup(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
   const u=await this.admin(req),g=parse(group,body);validId(id);
   return transaction(this.db,async c=>{
     const saved=await c.query('UPDATE access_groups SET name=$2,menus=ARRAY(SELECT unnest(menus) EXCEPT SELECT unnest($5::text[])) || $3::text[],can_edit=$4,can_approve=can_approve AND $4,version=version+1 WHERE id=$1 RETURNING id',[id,g.name,g.menus.map(k=>menus[k]),g.edit,Object.values(menus)]);
     if(!saved.rowCount)throw new BadRequestException('Grup tidak ditemukan.');
     await audit(c,u,'group.updated',id);return saved.rows[0];
   });
 }
 @Post('users') async createPerson(@Req() req:Request,@Body() body:unknown){
   const u=await this.admin(req),p=parse(z.object({name:z.string().trim().min(1).max(100),email:z.email(),password:passwordSchema,groupId}),body);
   const hash=await argon2.hash(p.password);
   return transaction(this.db,async c=>{
     const saved=await c.query("INSERT INTO users(name,email,password_hash,role,access_group_id) VALUES($1,lower($2),$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",[p.name,p.email,hash,p.groupId===superId?'admin':'pm',z.uuid().safeParse(p.groupId).success?p.groupId:null]);
     if(!saved.rowCount)throw new ConflictException('Email sudah digunakan.');
     await audit(c,u,'user.created',saved.rows[0].id);return saved.rows[0];
   });
 }
 @Patch('users/:id') async assign(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
   const u=await this.admin(req),p=parse(z.object({groupId}),body);validId(id);
   if(id===u.id)throw new ForbiddenException('Grup akun aktif tidak dapat diubah.');
   return transaction(this.db,async c=>{
     const saved=await c.query("UPDATE users SET role=$2,access_group_id=$3 WHERE id=$1 AND active RETURNING id",[id,p.groupId===superId?'admin':'pm',z.uuid().safeParse(p.groupId).success?p.groupId:null]);
     if(!saved.rowCount)throw new BadRequestException('Pengguna tidak ditemukan.');
     await audit(c,u,'group.assigned',id);return saved.rows[0];
   });
 }
}
