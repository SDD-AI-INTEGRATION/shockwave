import {BadRequestException,Body,ConflictException,Controller,Delete,ForbiddenException,Get,Inject,Param,Patch,Post,Put,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool,PoolClient} from 'pg';
import argon2 from 'argon2';
import {z} from 'zod';
import {currentUser,checkOrigin,validId} from './access.js';
import {audit,parse,transaction} from './db.js';
import {passwordSchema} from './security.js';

const menus={dashboard:'dashboard',projects:'projects',meetings:'meetings',assignment:'assignments',risk:'risks',operations:'operations',mom:'mom',bast:'bast','lesson-learned':'closure',assistant:'assistant'} as const;
const keys=Object.keys(menus) as [keyof typeof menus,...(keyof typeof menus)[]];
const menu=z.enum(keys),action=z.enum(['read','create','update','delete']);
const group=z.object({name:z.string().trim().min(1).max(80),edit:z.boolean(),menus:z.array(menu).max(keys.length).refine(ids=>new Set(ids).size===ids.length),permissions:z.partialRecord(menu,z.array(action)).optional()}).refine(({menus,permissions,edit})=>!permissions||(
  Object.keys(permissions).length===menus.length&&edit===Object.values(permissions).some(actions=>actions?.some(a=>a!=='read'))&&menus.every(id=>{
    const actions=permissions[id];
    return actions?.includes('read')&&new Set(actions).size===actions.length&&actions.every(a=>a==='read'||(id!=='dashboard'&&id!=='assistant'&&(id!=='operations'||a!=='delete')));
  })
));
const storedPermissions=(permissions:z.infer<typeof group>['permissions'])=>permissions?JSON.stringify(Object.fromEntries(keys.filter(key=>permissions[key]).map(key=>[menus[key],permissions[key]]))):null;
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
 private async lockAdminMutation(c:PoolClient,actorId:string){
   await c.query('SELECT pg_advisory_xact_lock(736492019)');
   if(!(await c.query("SELECT id FROM users WHERE id=$1 AND active AND role='admin' FOR UPDATE",[actorId])).rowCount)
     throw new ForbiddenException('Khusus administrator aktif.');
 }
 @Get() async list(@Req() req:Request){
   await this.admin(req);
   const [groups,people,units]=await Promise.all([
     this.db.query('SELECT id,name,menus,can_edit AS edit,permissions FROM access_groups ORDER BY name'),
     this.db.query("SELECT id,name,email,coalesce(master_unit_id::text,'') AS \"unitId\",coalesce(access_group_id::text,CASE WHEN role='admin' THEN $1 ELSE $2 END) AS \"groupId\" FROM users WHERE active ORDER BY name",[superId,standardId]),
     this.db.query(`SELECT id,'unit' AS kind,name,code,'' AS "shortName",'' AS "userId",'' AS "unitId",active FROM master_units ORDER BY name,id`),
   ]);
   return {groups:[{id:superId,name:'Super Admin',menus:keys,edit:true,builtin:true},{id:standardId,name:'Administrator PMO',menus:keys,edit:true,builtin:true},...groups.rows.map(g=>({...g,menus:keys.filter(k=>g.menus.includes(menus[k])||(!g.permissions&&k==='dashboard'&&g.menus.includes('projects'))),permissions:g.permissions?Object.fromEntries(keys.filter(k=>g.permissions[menus[k]]).map(k=>[k,g.permissions[menus[k]]])):undefined}))],people:people.rows,units:units.rows};
 }
 @Post('groups') async createGroup(@Req() req:Request,@Body() body:unknown){
   const u=await this.admin(req),g=parse(group,body);
   return transaction(this.db,async c=>{
     const saved=await c.query('INSERT INTO access_groups(name,menus,can_edit,can_approve,permissions) VALUES($1,$2,$3,false,$4::jsonb) ON CONFLICT DO NOTHING RETURNING id',[g.name,g.menus.map(k=>menus[k]),g.edit,storedPermissions(g.permissions)]);
     if(!saved.rowCount)throw new ConflictException('Nama grup sudah digunakan.');
     await audit(c,u,'group.created',saved.rows[0].id);return saved.rows[0];
   });
 }
 @Put('groups/:id') async editGroup(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
   const u=await this.admin(req),g=parse(group,body);validId(id);
   return transaction(this.db,async c=>{
     const saved=await c.query('UPDATE access_groups SET name=$2,menus=ARRAY(SELECT unnest(menus) EXCEPT SELECT unnest($5::text[])) || $3::text[],can_edit=$4,can_approve=can_approve AND $4,permissions=$6::jsonb,version=version+1 WHERE id=$1 RETURNING id',[id,g.name,g.menus.map(k=>menus[k]),g.edit,Object.values(menus),storedPermissions(g.permissions)]);
     if(!saved.rowCount)throw new BadRequestException('Grup tidak ditemukan.');
     await audit(c,u,'group.updated',id);return saved.rows[0];
   });
 }
 @Delete('groups/:id') async removeGroup(@Req() req:Request,@Param('id') id:string){
   const u=await this.admin(req);
   if(id===superId||id===standardId)throw new ForbiddenException('Grup bawaan tidak dapat dihapus.');
   validId(id);
   try{
     return await transaction(this.db,async c=>{
       await this.lockAdminMutation(c,u.id);
       if(!(await c.query('SELECT id FROM access_groups WHERE id=$1 FOR UPDATE',[id])).rowCount)
         throw new BadRequestException('Grup tidak ditemukan.');
       if((await c.query('SELECT 1 FROM users WHERE access_group_id=$1 LIMIT 1',[id])).rowCount)
         throw new ConflictException('Pindahkan anggota grup sebelum menghapusnya, termasuk akun nonaktif.');
       await c.query('DELETE FROM access_groups WHERE id=$1',[id]);
       await audit(c,u,'group.deleted',id);
       return {success:true};
     });
   }catch(e){
     if((e as {code?:string}).code==='23503')throw new ConflictException('Pindahkan anggota grup sebelum menghapusnya.');
     throw e;
   }
 }
 @Delete('users/:id') async removePerson(@Req() req:Request,@Param('id') id:string){
   const u=await this.admin(req);validId(id);
   if(id.toLowerCase()===u.id.toLowerCase())throw new ForbiddenException('Akun sendiri tidak dapat dihapus.');
   return transaction(this.db,async c=>{
     await this.lockAdminMutation(c,u.id);
     const target=(await c.query('SELECT role,active FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(!target||!target.active)throw new BadRequestException('Pengguna aktif tidak ditemukan.');
     if(target.role==='admin'&&!(await c.query("SELECT 1 FROM users WHERE role='admin' AND active AND id<>$1 LIMIT 1",[id])).rowCount)
       throw new ConflictException('Minimal satu administrator aktif harus dipertahankan.');
     // Logical deletion preserves project membership, document ownership and master references.
     await c.query('UPDATE users SET active=false WHERE id=$1',[id]);
     await c.query('DELETE FROM sessions WHERE user_id=$1',[id]);
     await audit(c,u,'user.deleted',id);
     return {success:true};
   });
 }
 @Post('users') async createPerson(@Req() req:Request,@Body() body:unknown){
   const u=await this.admin(req),p=parse(z.object({name:z.string().trim().min(1).max(100),email:z.email(),password:passwordSchema,groupId,unitId:z.union([z.uuid(),z.literal('')]).optional()}),body);
   const hash=await argon2.hash(p.password);
   return transaction(this.db,async c=>{
     await c.query('SELECT pg_advisory_xact_lock(736492031)');
     if(p.unitId&&!(await c.query('SELECT 1 FROM master_units WHERE id=$1 AND active',[p.unitId])).rowCount)
       throw new BadRequestException('Pilih Department yang aktif.');
     const saved=await c.query("INSERT INTO users(name,email,password_hash,role,access_group_id,master_unit_id) VALUES($1,lower($2),$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",[p.name,p.email,hash,p.groupId===superId?'admin':'pm',z.uuid().safeParse(p.groupId).success?p.groupId:null,p.unitId||null]);
     if(!saved.rowCount)throw new ConflictException('Email sudah digunakan.');
     await audit(c,u,'user.created',saved.rows[0].id);return saved.rows[0];
   });
 }
 @Patch('users/:id') async assign(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
   const u=await this.admin(req),p=parse(z.object({groupId}),body);validId(id);
   if(id.toLowerCase()===u.id.toLowerCase())throw new ForbiddenException('Grup akun aktif tidak dapat diubah.');
   return transaction(this.db,async c=>{
     await this.lockAdminMutation(c,u.id);
     const saved=await c.query("UPDATE users SET role=$2,access_group_id=$3 WHERE id=$1 AND active RETURNING id",[id,p.groupId===superId?'admin':'pm',z.uuid().safeParse(p.groupId).success?p.groupId:null]);
     if(!saved.rowCount)throw new BadRequestException('Pengguna tidak ditemukan.');
     await audit(c,u,'group.assigned',id);return saved.rows[0];
   });
 }
}
