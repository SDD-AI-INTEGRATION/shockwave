import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {BadRequestException,ForbiddenException,UnauthorizedException} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {allowedOrigins} from '../src/network.js';
import {SitesProjectsController} from '../src/sites-projects.js';

const projectId=randomUUID();
const administrator={id:randomUUID(),name:'Parameter QA',email:'parameter@qa.test',role:'admin',access_group:null};
const body={name:'Valid project edit',customer:'Customer',pm:null,sales:'',pillar:'IT Infrastructure',
  status:'Aktif',start:null,end:null,value:null,resource:null,billing:'',notes:''};
function request(id:unknown):Request{
  return {headers:{origin:allowedOrigins()[0]},cookies:{sw_session:'parameter-test-session'},method:'PATCH',
    path:'/api/v1/projects/'+projectId,route:{path:'/api/v1/projects/:id'},params:{id}} as unknown as Request;
}
function fixture(role='admin'){
  let connections=0,released=false;
  const statements:{sql:string;values?:unknown[]}[]=[];
  const db={
    async query(sql:string){
      assert.match(sql,/FROM sessions s JOIN users u/);
      return {rowCount:1,rows:[{...administrator,role}]};
    },
    async connect(){
      connections++;
      return {
        async query(sql:string,values?:unknown[]){
          statements.push({sql,values});
          // This existing ACL returns no accessible project. No mutation is allowed.
          assert.ok(/^(BEGIN|ROLLBACK)$/.test(sql)||sql.includes('pg_advisory_xact_lock')||sql.includes('SELECT p.*,u.name AS manager_name'));
          return {rowCount:0,rows:[]};
        },
        release(){released=true},
      };
    },
  };
  return {controller:new SitesProjectsController(db as unknown as Pool),statements,
    connections:()=>connections,released:()=>released};
}

test('project edit rejects non-string or malformed IDs before any write transaction',async()=>{
  let coercions=0;
  const invalid:unknown[]=[[projectId],[projectId,randomUUID()],[],{id:projectId},
    {toString(){coercions++;return projectId}},null,undefined,42,true,'','not-a-uuid',projectId+','+projectId];
  const {controller,connections,statements}=fixture();
  for(const id of invalid)await assert.rejects(controller.edit(request(id),id,body),error=>
    error instanceof BadRequestException && error.getStatus()===400 && error.message==='ID tidak valid.');
  assert.equal(coercions,0,'Objects must not be coerced into project identifiers.');
  assert.equal(connections(),0);assert.deepEqual(statements,[]);
});

test('a scalar UUID still goes through the original project ACL and rolls back a denied edit',async()=>{
  const {controller,connections,statements,released}=fixture();
  await assert.rejects(controller.edit(request(projectId),projectId,body),error=>
    error instanceof ForbiddenException && error.getStatus()===403);
  assert.equal(connections(),1);assert.equal(released(),true);
  const projectLookup=statements.find(statement=>statement.sql.includes('SELECT p.*,u.name AS manager_name'));
  assert.deepEqual(projectLookup?.values,[projectId,'admin',administrator.id]);
  assert.equal(statements.at(-1)?.sql,'ROLLBACK');
  assert.ok(statements.every(statement=>!/^\s*(INSERT|UPDATE|DELETE)\b/.test(statement.sql)));
});

test('parameter validation preserves authentication and read-only checks',async()=>{
  const id=[projectId];
  const unauthenticated=request(id);unauthenticated.cookies={};
  const anonymous=fixture();
  await assert.rejects(anonymous.controller.edit(unauthenticated,id,body),error=>
    error instanceof UnauthorizedException && error.getStatus()===401);
  assert.equal(anonymous.connections(),0);
  const viewer=fixture('viewer');
  await assert.rejects(viewer.controller.edit(request(id),id,body),error=>
    error instanceof ForbiddenException && error.getStatus()===403);
  assert.equal(viewer.connections(),0);
});

test('project import rejects invalid collection shapes before any write transaction',async()=>{
  const {controller,connections,statements}=fixture();
  const req=()=>({...request(undefined),method:'POST',path:'/api/v1/projects/import',
    route:{path:'/api/v1/projects/import'}} as Request);
  for(const value of [JSON.stringify([body]),body,{0:body,length:1},null,undefined,42,true]){
    await assert.rejects(controller.bulk(req(),value),error=>
      error instanceof BadRequestException && error.getStatus()===400 &&
      error.message==='Data impor harus berupa daftar proyek.');
  }
  // The explicit array boundary retains per-row validation and the 1000-row limit.
  for(const rows of [[],[{...body,name:['invalid']}],Array.from({length:1001},()=>body)]){
    await assert.rejects(controller.bulk(req(),rows),error=>
      error instanceof BadRequestException && error.getStatus()===400);
  }
  assert.equal(connections(),0);assert.deepEqual(statements,[]);
});
