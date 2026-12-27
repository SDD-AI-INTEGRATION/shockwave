import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groupAllows,mayAct,canReadStaffDashboardFinance,type GroupPermissions} from '../src/menu-access.js';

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
  assert.equal(groupAllows({...group,permissions:null},'/api/meetings','POST'),false);
});

test('Staff PMO can edit project details without project administration rights',()=>{
  const staff:GroupPermissions={id:'staff',name:'Staff PMO',menus:['dashboard','projects','meetings','risks','operations','mom','bast','closure','documents','approvals','changes','actions'],edit:true,approve:false,permissions:{dashboard:['read'],projects:['read','update'],meetings:['read','create','update','delete'],risks:['read','create','update','delete'],operations:['read','create','update'],mom:['read','create','update','delete'],bast:['read','create','update'],closure:['read','create','update']}};
  const manager:GroupPermissions={...staff,id:'manager',name:'Manager PMO',menus:[...staff.menus,'projects','assignments','finance','portfolio','assistant'],approve:true,permissions:{...staff.permissions,projects:['read','create','update','delete'],assignments:['read','create','update','delete'],assistant:['read'],finance:['read','create','update','delete']}};
  assert.equal(groupAllows(staff,'/api/v1/projects','GET'),true);
  assert.equal(groupAllows(staff,'/api/v1/projects/:id','PATCH'),true);
  assert.equal(groupAllows(staff,'/api/v1/projects','POST'),false);
  assert.equal(groupAllows(manager,'/api/v1/projects','POST'),true);
  assert.equal(groupAllows(staff,'/api/meetings/:id/finalize','POST'),false);
  assert.equal(groupAllows(manager,'/api/meetings/:id/finalize','POST'),true);
  assert.equal(groupAllows(staff,'/api/v1/documents/:kind/:id','DELETE','bast'),false);
  assert.equal(groupAllows(manager,'/api/v1/documents/:kind/:id','DELETE','bast'),false);
  assert.equal(groupAllows(staff,'/api/v1/projects/portfolio-target','GET'),false);
  assert.equal(groupAllows(manager,'/api/v1/projects/portfolio-target','GET'),false);
  assert.equal(groupAllows({...manager,dataScope:'all'},'/api/v1/projects/portfolio-target','GET'),true);
  for(const path of ['portfolio-snapshot','portfolio-periods']){
    assert.equal(groupAllows(staff,'/api/v1/projects/'+path,'GET'),true);
    assert.equal(groupAllows(staff,'/api/v1/projects/'+path,'POST'),false);
  }
  assert.equal(groupAllows(manager,'/api/v1/workspace/groups','POST'),false);
});

test('explicit legacy-module CRUD cannot be bypassed by global edit',()=>{
  const group:GroupPermissions={id:'qa',name:'QA',menus:['documents','approvals','changes'],edit:true,approve:true,permissions:{documents:['read'],approvals:['read','update'],changes:['read']}};
  assert.equal(groupAllows(group,'/api/documents','POST'),false);
  assert.equal(groupAllows(group,'/api/approvals/:id/decision','POST'),true);
  assert.equal(groupAllows(group,'/api/approvals','POST'),false);
  assert.equal(groupAllows(group,'/api/change-requests','POST'),false);
});
test('PMO administrator can import but cannot administer users or archive',()=>{
  const group:GroupPermissions={id:'5eb6e5ba-d2f4-45b9-95b5-cb7666e61247',name:'Administrator PMO',menus:['projects','finance'],edit:true,approve:false,permissions:{projects:['read','create','update'],finance:['read']}};
  assert.equal(groupAllows(group,'/api/v1/projects/portfolio-snapshot/import','POST'),true);
  assert.equal(groupAllows(group,'/api/v1/workspace/master','POST'),true);
  assert.equal(groupAllows(group,'/api/v1/workspace/groups','POST'),false);
  assert.equal(groupAllows(group,'/api/admin/archives','GET'),false);
  assert.equal(groupAllows(group,'/api/projects/:id','DELETE'),false);
});

test('explicit CRUD fails closed for omitted keys and honors global edit restriction',()=>{
  const group:GroupPermissions={id:'qa',name:'QA',menus:['finance','projects','documents'],edit:true,approve:false,permissions:{finance:['read'],projects:['read','update']}};
  assert.equal(groupAllows(group,'/api/projects/:id/contract','PUT'),false);
  assert.equal(groupAllows(group,'/api/documents','POST'),false);
  assert.equal(groupAllows(group,'/api/documents/:id','GET'),false);
  assert.equal(groupAllows(group,'/api/projects/:id/members/:userId','DELETE'),true);
  assert.equal(mayAct({...group,edit:false},'projects','update'),false);
});

test('Staff PMO can read an individual workbook through Operations without global finance access',()=>{
  const staff:GroupPermissions={id:'staff',name:'Staff PMO',menus:['operations'],edit:true,approve:false,
    pmoAuthority:'staff',pmoDepartment:true,dataScope:'assigned_pm_sales',permissions:{operations:['read','update']}};
  const detail='/api/v1/projects/:id/portfolio-detail';
  for(const dataScope of ['assigned','pm_sales','assigned_pm_sales'] as const)
    assert.equal(groupAllows({...staff,dataScope},detail,'GET'),true);
  for(const dataScope of ['all','department',undefined] as const)
    assert.equal(groupAllows({...staff,dataScope},detail,'GET'),false);
  assert.equal(groupAllows({...staff,pmoDepartment:false},detail,'GET'),false);
  assert.equal(groupAllows({...staff,pmoAuthority:'none'},detail,'GET'),false);
  assert.equal(groupAllows({...staff,permissions:{}},detail,'GET'),false);
  for(const method of ['PUT','POST','DELETE','PATCH'])assert.equal(groupAllows(staff,detail,method),false);
  for(const path of ['portfolio-snapshot','portfolio-periods','portfolio-target'])
    assert.equal(groupAllows(staff,'/api/v1/projects/'+path,'GET'),false);
  assert.equal(groupAllows(staff,'/api/v1/workspace/corporate-targets','GET'),false);
  assert.equal(groupAllows(staff,'/api/projects/:id/finance','GET'),false);
});

test('Staff PMO dashboard finance and target only apply to individual authenticated PMO scopes',()=>{
  const staff:GroupPermissions={id:'staff',name:'Staff PMO',menus:['dashboard'],edit:false,approve:false,pmoAuthority:'staff',pmoDepartment:true,dataScope:'assigned_pm_sales',permissions:{dashboard:['read']}};
  for(const dataScope of ['assigned','pm_sales','assigned_pm_sales'] as const)assert.equal(canReadStaffDashboardFinance({...staff,dataScope}),true);
  for(const group of [{...staff,dataScope:'all' as const},{...staff,dataScope:'department' as const},{...staff,pmoAuthority:'none' as const},{...staff,pmoDepartment:false},{...staff,permissions:{}},{...staff,menus:[]}])assert.equal(canReadStaffDashboardFinance(group),false);
  assert.equal(groupAllows(staff,'/api/v1/projects/portfolio-target','GET'),true);
  assert.equal(groupAllows(staff,'/api/v1/workspace/corporate-targets','GET'),false);
  assert.equal(groupAllows(staff,'/api/projects/:id/finance','GET'),false);
  assert.equal(groupAllows(staff,'/api/v1/projects/portfolio-snapshot','POST'),false);
  assert.equal(groupAllows(staff,'/api/v1/projects/portfolio-target','PUT'),false);
});

test('Operations grants scoped detail editing and independent Log Book deletion, not project creation',()=>{
  const ops:GroupPermissions={id:'custom',name:'Custom role',menus:['operations'],edit:true,approve:false,dataScope:'assigned',permissions:{operations:['read','update','delete']}};
  assert.equal(groupAllows(ops,'/api/v1/projects/catalog','GET'),true);
  assert.equal(groupAllows(ops,'/api/v1/projects/:id','PATCH'),true);
  assert.equal(groupAllows(ops,'/api/v1/projects','POST'),false);
  assert.equal(groupAllows(ops,'/api/v1/projects/:id','DELETE'),false);
  const deleteOnly:GroupPermissions={...ops,permissions:{operations:['read','delete']}};
  assert.equal(groupAllows(deleteOnly,'/api/v1/projects/:id','PATCH'),false);
  assert.equal(groupAllows(deleteOnly,'/api/v1/documents/logbook/book','PUT','logbook'),true);
  assert.equal(groupAllows(deleteOnly,'/api/v1/documents/operations/project','PUT','operations'),false);
  assert.equal(groupAllows(deleteOnly,'/api/v1/documents/operations/project','DELETE','operations'),false);
});
