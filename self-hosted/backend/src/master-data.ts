import {BadRequestException,Body,ConflictException,Controller,Delete,ForbiddenException,Get,Inject,NotFoundException,Patch,Post,Put,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {checkOrigin,currentUser} from './access.js';
import {isPmoAdministrator} from './menu-access.js';
import {audit,parse,transaction} from './db.js';

const kind=z.enum(['pm','sales','customer','unit']);
const optionalId=z.union([z.literal(''),z.uuid()]);
const identity=z.object({kind,id:z.uuid()}).strict();
const status=identity.extend({active:z.boolean()});
const write=z.object({kind,id:z.uuid().optional(),name:z.string().trim().max(500),code:z.string().trim().max(40),
  shortName:z.string().trim().max(100),userId:optionalId,unitId:optionalId}).strict();
const userUnit=z.object({userId:z.uuid(),unitId:optionalId}).strict();
type Kind=z.infer<typeof kind>;
type Entry={id:string;kind:Kind;name:string;code:string;shortName:string;userId:string;unitId:string;active:boolean};
type Person={id:string;name:string;email:string;unitId:string};
const normal=(value:string)=>value.trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');

async function directory(db:Pool|PoolClient){
  const units=await db.query<Entry>(`SELECT id,'unit' AS kind,name,code,'' AS "shortName",'' AS "userId",'' AS "unitId",active FROM master_units ORDER BY name,id`);
  const entries=await db.query<Entry>(`SELECT m.id,m.kind,coalesce(u.name,m.name) AS name,m.code,m.short_name AS "shortName",
    coalesce(m.user_id::text,'') AS "userId",coalesce(m.unit_id::text,'') AS "unitId",m.active
    FROM master_entries m LEFT JOIN users u ON u.id=m.user_id ORDER BY m.kind,m.name,m.id`);
  const people=await db.query<Person>(`SELECT id,name,email,coalesce(master_unit_id::text,'') AS "unitId" FROM users WHERE active ORDER BY name,id`);
  return {entries:[...units.rows,...entries.rows],people:people.rows};
}

@Controller('api/v1/workspace')
export class MasterDataController{
  constructor(@Inject('DB') private readonly db:Pool){}
  private async admin(req:Request,allowPmo=false){
    if(req.method!=='GET')checkOrigin(req);
    const user=await currentUser(this.db,req);
    if(user.role!=='admin'&&!(allowPmo&&isPmoAdministrator(user)))throw new ForbiddenException();
    return user;
  }
  @Get('master') async list(@Req() req:Request){
    await this.admin(req,true);
    return directory(this.db);
  }
  private async change(req:Request,body:unknown,method:'POST'|'PUT'|'PATCH'|'DELETE'){
    const user=await this.admin(req,true);
    if(isPmoAdministrator(user)&&(!body||typeof body!=='object'||!('kind' in body)||body.kind!=='customer'))throw new ForbiddenException('Administrator PMO hanya mengelola master Customer.');
    return transaction(this.db,async c=>{
      // Serialize master writes, including unit assignments and uniqueness checks.
      await c.query('SELECT pg_advisory_xact_lock(736492031)');
      const d=await directory(c);
      if(method==='PATCH'||method==='DELETE'){
        const p=method==='PATCH'?parse(status,body):parse(identity,body);
        const row=d.entries.find(e=>e.kind===p.kind&&e.id===p.id);
        if(!row)throw new NotFoundException('Data master tidak ditemukan.');
        const table=row.kind==='unit'?'master_units':'master_entries';
        if(method==='PATCH'){
          const active=parse(status,body).active;
          await c.query('UPDATE '+table+' SET active=$2 WHERE id=$1',[row.id,active]);
          await audit(c,user,'master.status',row.id);
        }else{
          if(row.kind==='unit'){
            if((await c.query('SELECT 1 FROM users WHERE master_unit_id=$1 UNION ALL SELECT 1 FROM master_entries WHERE unit_id=$1 UNION ALL SELECT 1 FROM projects WHERE owner_department_id=$1 UNION ALL SELECT 1 FROM access_groups WHERE master_unit_id=$1 LIMIT 1',[row.id])).rowCount)
              throw new ConflictException('Department masih digunakan.');
          }else{
            // Preserve existing project snapshots; archived projects also count.
            // Explicit references (including archived projects) are protected by foreign keys.
            const legacy=await c.query('SELECT customer,sales_contact,manager_id FROM projects');
            const inUse=legacy.rows.some(project=>row.kind==='customer'?normal(project.customer)===normal(row.name):
              row.kind==='sales'?normal(project.sales_contact)===normal(row.name):row.userId!==''&&project.manager_id===row.userId);
            if(inUse)throw new ConflictException('Data masih digunakan di proyek. Nonaktifkan sebagai gantinya.');
            if(row.kind==='pm'&&(await c.query("SELECT 1 FROM workspace_documents WHERE kind='assignment' AND data->'fields'->>'pmId'=$1 LIMIT 1",[row.id])).rowCount)
              throw new ConflictException('Data masih digunakan di dokumen.');
          }
          try{await c.query('DELETE FROM '+table+' WHERE id=$1',[row.id]);}
          catch(e){if((e as {code?:string}).code==='23503')throw new ConflictException('Data masih digunakan.');throw e;}
          await audit(c,user,'master.deleted',row.id);
        }
        return directory(c);
      }
      const p=parse(write,body);
      const previous=d.entries.find(e=>e.kind===p.kind&&e.id===p.id);
      if(method==='PUT'&&!previous)throw new NotFoundException('Data master tidak ditemukan.');
      if(method==='POST'&&p.id)throw new BadRequestException('ID dibuat oleh server.');
      const coded=p.kind==='customer'||p.kind==='unit';
      if(coded&&(p.userId||p.unitId)||!coded&&(p.code||p.shortName)||p.kind==='unit'&&p.shortName)
        throw new BadRequestException('Kolom tidak sesuai jenis master.');
      const account=p.userId?d.people.find(e=>e.id===p.userId):undefined;
      if(p.userId&&!account)throw new BadRequestException('Pilih akun aktif.');
      if(p.unitId&&account)throw new BadRequestException('Unit akun dikelola melalui pengguna.');
      if(p.unitId&&p.unitId!==previous?.unitId&&!d.entries.some(e=>e.kind==='unit'&&e.id===p.unitId&&e.active))
        throw new BadRequestException('Pilih Unit yang aktif.');
      const name=account?.name??p.name;
      if(!name||coded&&!p.code)throw new BadRequestException('Isi nama dan kode jika diperlukan.');
      const others=d.entries.filter(e=>e.kind===p.kind&&e.id!==previous?.id);
      if(others.some(e=>p.code&&normal(e.code)===normal(p.code)||account&&e.userId===account.id||
        (!account||!e.userId)&&normal(e.name)===normal(name)))throw new ConflictException('Data master sudah terdaftar.');
      let id:string;
      try{
        if(p.kind==='unit'){
          const saved=previous?await c.query('UPDATE master_units SET name=$2,code=$3 WHERE id=$1 RETURNING id',[previous.id,name,p.code]):
            await c.query('INSERT INTO master_units(name,code) VALUES($1,$2) RETURNING id',[name,p.code]);
          id=saved.rows[0].id;
        }else{
          const values=[name,p.code,p.shortName,account?.id??null,p.unitId||null];
          const saved=previous?await c.query('UPDATE master_entries SET name=$2,code=$3,short_name=$4,user_id=$5,unit_id=$6 WHERE id=$1 RETURNING id',[previous.id,...values]):
            await c.query('INSERT INTO master_entries(kind,name,code,short_name,user_id,unit_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[p.kind,...values]);
          id=saved.rows[0].id;
        }
      }catch(e){const code=(e as {code?:string}).code;if(code==='23505')throw new ConflictException('Data master sudah terdaftar.');if(code==='23503')throw new ConflictException('Referensi tidak tersedia.');throw e;}
      await audit(c,user,previous?'master.updated':'master.created',id);
      return directory(c);
    });
  }
  @Post('master') create(@Req() req:Request,@Body() body:unknown){return this.change(req,body,'POST')}
  @Put('master') update(@Req() req:Request,@Body() body:unknown){return this.change(req,body,'PUT')}
  @Patch('master') setStatus(@Req() req:Request,@Body() body:unknown){return this.change(req,body,'PATCH')}
  @Delete('master') remove(@Req() req:Request,@Body() body:unknown){return this.change(req,body,'DELETE')}
  @Patch('user-unit') async assignUnit(@Req() req:Request,@Body() body:unknown){
    const user=await this.admin(req),p=parse(userUnit,body);
    return transaction(this.db,async c=>{
      await c.query('SELECT pg_advisory_xact_lock(736492031)');
      const existing=await c.query('SELECT master_unit_id FROM users WHERE id=$1 AND active FOR UPDATE',[p.userId]);
      if(!existing.rowCount)throw new NotFoundException('Pengguna tidak ditemukan.');
      if(p.unitId&&existing.rows[0].master_unit_id!==p.unitId&&!(await c.query('SELECT 1 FROM master_units WHERE id=$1 AND active',[p.unitId])).rowCount)
        throw new BadRequestException('Pilih Unit yang aktif.');
      if((await c.query('SELECT 1 FROM users u JOIN access_groups g ON g.id=u.access_group_id WHERE u.id=$1 AND g.master_unit_id IS NOT NULL AND g.master_unit_id IS DISTINCT FROM $2::uuid',[p.userId,p.unitId||null])).rowCount)
        throw new ConflictException('Ubah role akses pengguna agar sesuai dengan Department baru.');
      await c.query('UPDATE users SET master_unit_id=$2 WHERE id=$1',[p.userId,p.unitId||null]);
      await audit(c,user,'master.user_unit',p.userId);
      return {ok:true};
    });
  }
}
