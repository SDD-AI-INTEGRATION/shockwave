import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groupAllows,mayAct,type GroupPermissions} from '../src/menu-access.js';

test('per-menu CRUD cannot grant writes in a separate read-only menu',()=>{
  const group:GroupPermissions={id:'qa',name:'QA',menus:['projects','meetings','bast','finance'],edit:true,approve:true,
    permissions:{projects:['read','create'],meetings:['read'],bast:['read','update']}};
  assert.equal(groupAllows(group,'/api/v1/projects','POST'),true);
  assert.equal(groupAllows(group,'/api/v1/projects/:id','PATCH'),false);
  assert.equal(groupAllows(group,'/api/meetings','GET'),true);
  assert.equal(groupAllows(group,'/api/meetings/:id/finalize','POST'),false);
  assert.equal(groupAllows(group,'/api/v1/documents/:kind/:id','PUT','bast'),true);
  assert.equal(mayAct(group,'bast','create'),false);
  assert.equal(mayAct(group,'bast','update'),true);
  assert.equal(groupAllows(group,'/api/v1/documents/:kind/:id','DELETE','bast'),false);
  assert.equal(groupAllows(group,'/api/meetings','POST'),false);
  assert.equal(groupAllows({...group,permissions:null},'/api/meetings','POST'),true);
});

test('existing Staff PMO and Manager PMO permissions stay distinct',()=>{
  const staff:GroupPermissions={id:'staff',name:'Staff PMO',menus:['dashboard','meetings','risks','operations','mom','bast','closure','documents','approvals','changes','actions'],edit:true,approve:false,permissions:{dashboard:['read'],meetings:['read','create','update','delete'],risks:['read','create','update','delete'],operations:['read','create','update'],mom:['read','create','update','delete'],bast:['read','create','update'],closure:['read','create','update']}};
  const manager:GroupPermissions={...staff,id:'manager',name:'Manager PMO',menus:[...staff.menus,'projects','assignments','finance','portfolio','assistant'],approve:true,permissions:{...staff.permissions,projects:['read','create','update','delete'],assignments:['read','create','update','delete'],assistant:['read']}};
  assert.equal(groupAllows(staff,'/api/v1/projects','POST'),false);
  assert.equal(groupAllows(manager,'/api/v1/projects','POST'),true);
  assert.equal(groupAllows(staff,'/api/meetings/:id/finalize','POST'),false);
  assert.equal(groupAllows(manager,'/api/meetings/:id/finalize','POST'),true);
  assert.equal(groupAllows(staff,'/api/v1/documents/:kind/:id','DELETE','bast'),false);
  assert.equal(groupAllows(manager,'/api/v1/documents/:kind/:id','DELETE','bast'),false);
  assert.equal(groupAllows(staff,'/api/v1/projects/portfolio-target','GET'),false);
  assert.equal(groupAllows(manager,'/api/v1/projects/portfolio-target','GET'),true);
  assert.equal(groupAllows(manager,'/api/v1/workspace/groups','POST'),false);
});
