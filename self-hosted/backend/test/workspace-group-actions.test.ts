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
