import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const bundle=await build({
  entryPoints:[fileURLToPath(new URL('../apps/web/src/server-auth.ts',import.meta.url))],
  bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',
});
const {serverAuth}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('Phase 5: signed-in approval capability follows server permissions without removing draft editing',async t=>{
  const identity={id:'approval-fixture',name:'Approval fixture',email:'approval@example.test',role:'pm',must_change_password:false};
  const group={menus:['meetings','assignments','closure'],edit:true,approve:false,permissions:{meetings:['read','update'],assignments:['read','update'],closure:['read','update']}};
  const scenarios=[
    {label:'editor without approval',user:{...identity,access_group:group},role:'MANAGER_PMO',approval:false},
    {label:'editor with approval',user:{...identity,access_group:{...group,approve:true}},role:'MANAGER_PMO',approval:true},
    {label:'group without approval flag cannot approve',user:{...identity,access_group:{...group,approve:undefined}},role:'MANAGER_PMO',approval:false},
    {label:'group without edit flag cannot approve',user:{...identity,access_group:{...group,edit:undefined,approve:true}},role:'VIEWER',approval:false},
    {label:'viewer cannot approve',user:{...identity,role:'viewer',access_group:{...group,approve:true}},role:'VIEWER',approval:false},
    {label:'read-only group cannot approve',user:{...identity,access_group:{...group,edit:false,approve:true}},role:'VIEWER',approval:false},
    {label:'administrator retains approval',user:{...identity,role:'admin',access_group:group},role:'SUPER_ADMIN',approval:true},
    {label:'ungrouped editor is denied business capabilities',user:{...identity,access_group:null},role:'VIEWER',approval:false},
  ];
  for(const scenario of scenarios){
    await t.test(scenario.label,async()=>{
      const originalFetch=globalThis.fetch;
      globalThis.fetch=async path=>{
        if(path==='/api/auth/methods')return Response.json({google:false,passkey:true});
        assert.ok(['/api/auth/me','/api/auth/login','/api/auth/passkeys/login/verify'].includes(path));
        return Response.json({user:scenario.user});
      };
      try{
        for(const [path,method,input] of [
          ['/auth/me','GET',undefined],
          ['/auth/login','POST',{id:identity.email,password:'synthetic-test-only'}],
          ['/auth/passkeys/login/verify','POST',{id:'synthetic-passkey'}],
        ]){
          const response=await serverAuth(path,method,input);
          assert.equal(response.status,200);
          const {user}=await response.json();
          assert.equal(user.role,scenario.role,path+' preserves edit/read-only identity');
          assert.equal(user.approvalAccess,scenario.approval,path+' carries explicit approval permissions');
          if(scenario.user.access_group&&scenario.user.role!=='admin')
            assert.deepEqual(user.menus,['meetings','assignment','lesson-learned']);
        }
      }finally{globalThis.fetch=originalFetch;}
    });
  }
});

test('group identity and project CRUD remain independent of the compatibility role',async t=>{
  const identity={id:'group-fixture',name:'Group fixture',email:'group@example.test',role:'pm',must_change_password:false};
  const scenarios=[
    {name:'Staff PMO',menus:['dashboard','mom'],permissions:{dashboard:['read'],mom:['read','create']},edit:true,approve:false,expected:{create:false,update:false,delete:false}},
    {name:'Manager PMO',menus:['dashboard','projects'],permissions:{dashboard:['read'],projects:['read','create','update','delete']},edit:true,approve:true,expected:{create:true,update:true,delete:true}},
    {name:'Read-only projects',menus:['projects','mom'],permissions:{projects:['read'],mom:['read','update']},edit:true,approve:false,expected:{create:false,update:false,delete:false}},
    {name:'Create-only projects',menus:['projects'],permissions:{projects:['read','create']},edit:true,approve:false,expected:{create:true,update:false,delete:false}},
    {name:'Update-only projects',menus:['projects'],permissions:{projects:['read','update']},edit:true,approve:false,expected:{create:false,update:true,delete:false}},
    {name:'Manager MPP',menus:[],permissions:{},edit:false,approve:false,expected:{create:false,update:false,delete:false}},
  ];
  for(const scenario of scenarios)await t.test(scenario.name,async()=>{
    const originalFetch=globalThis.fetch;
    const {expected,...group}=scenario;
    globalThis.fetch=async path=>path==='/api/auth/methods'?Response.json({google:false,passkey:true}):Response.json({user:{...identity,access_group:group}});
    try{
      for(const [path,method] of [['/auth/me','GET'],['/auth/login','POST'],['/auth/passkeys/login/verify','POST']]){
        const response=await serverAuth(path,method,undefined);
        const {user}=await response.json();
        assert.equal(user.accessGroupName,group.name);
        // Staff PMO may have edit capabilities, but its actual group identity
        // must remain Staff PMO even when compatibility role says MANAGER_PMO.
        if(group.name==='Staff PMO'){
          assert.equal(user.staffPmo,false,'legacy fixture without authority is not staff by name alone');
          assert.equal(user.accessGroupName,'Staff PMO');
        }
        assert.equal(user.role,group.edit?'MANAGER_PMO':'VIEWER');
        assert.equal(user.approvalAccess,group.approve);
        assert.deepEqual(user.menus,group.menus);
        assert.deepEqual(user.projectPermissions,expected);
      }
    }finally{globalThis.fetch=originalFetch;}
  });
});

test('explicit Administrator PMO is not Super Admin and cannot approve',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async path=>path==='/api/auth/methods'?Response.json({google:false,passkey:false}):Response.json({user:{id:'pmo',name:'PMO',email:'pmo@example.test',role:'pm',must_change_password:false,access_group:{id:'5eb6e5ba-d2f4-45b9-95b5-cb7666e61247',name:'Administrator PMO',menus:['projects','finance'],edit:true,approve:false,permissions:{projects:['read','create','update'],finance:['read']}}}});
 try{const response=await serverAuth('/auth/me','GET');const {user}=await response.json();assert.equal(user.role,'ADMIN_PMO');assert.equal(user.pmoAdmin,true);assert.equal(user.workspaceAdmin,false);assert.equal(user.approvalAccess,false);assert.equal(user.financeAccess,true);}finally{globalThis.fetch=originalFetch;}
});

test('frontend honors explicit read and stable delegation authority',async()=>{
 const originalFetch=globalThis.fetch;
 const identity={id:'fixture',name:'Fixture',email:'fixture@example.test',role:'pm',must_change_password:false};
 const group={id:'manager',name:'Renamed group',pmoAuthority:'manager',pmoDepartment:true,dataScope:'all',menus:['projects','finance','mom'],edit:true,approve:true,permissions:{projects:['read','update'],finance:['read'],mom:['update']}};
 try{
  globalThis.fetch=async path=>path==='/api/auth/methods'?Response.json({google:false,passkey:false}):Response.json({user:{...identity,access_group:group}});
  const {user}=await (await serverAuth('/auth/me','GET')).json();
  assert.equal(user.canAssignStaff,true);assert.equal(user.canManageProjectDepartment,true);assert.equal(user.canSetProjectDepartment,false);
  assert.equal(user.financeAccess,true);assert.equal(user.financePermissions.update,false);assert.deepEqual(user.menus,['projects']);assert.equal(user.momPermissions.update,false);
  group.pmoAuthority='none';group.name='Manager PMO';
  const renamed=(await (await serverAuth('/auth/me','GET')).json()).user;
  assert.equal(renamed.canAssignStaff,false);assert.equal(renamed.canManageProjectDepartment,false);
 }finally{globalThis.fetch=originalFetch;}
});

test('passkey capability and user-selected device labels are forwarded without weakening auth',async()=>{
  const originalFetch=globalThis.fetch;
  const requests=[];
  globalThis.fetch=async(path,options={})=>{
    requests.push({path,options});
    if(path==='/api/auth/methods')return Response.json({google:false,passkey:true});
    if(path==='/api/auth/me')return Response.json({message:'Not signed in'},{status:401});
    if(path==='/api/auth/passkeys/register/options')return Response.json({challenge:'synthetic-only'});
    if(path==='/api/auth/passkeys')return Response.json({keys:[
      {id:'test-credential',label:'Laptop kantor - Windows Hello',created_at:'2026-12-19T00:00:00.000Z'},
    ]});
    throw Error('Unexpected call: '+path);
  };
  try{
    const methods=await (await serverAuth('/auth/me','GET')).json();
    assert.equal(methods.user,null);
    assert.equal(methods.passkeyAvailable,true);
    const response=await serverAuth('/auth/passkeys/register/options','POST',{
      password:'test-password',label:'Laptop kantor - Windows Hello',
    });
    assert.equal(response.status,200);
    const registration=requests.find(x=>x.path==='/api/auth/passkeys/register/options');
    assert.deepEqual(JSON.parse(registration.options.body),{
      password:'test-password',label:'Laptop kantor - Windows Hello',
    });
    const keys=await (await serverAuth('/auth/passkeys','GET')).json();
    assert.deepEqual(keys,[{id:'test-credential',label:'Laptop kantor - Windows Hello',createdAt:'2026-12-19T00:00:00.000Z'}]);
  }finally{globalThis.fetch=originalFetch}
});

test('passkey availability remains false when not advertised by the backend',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async path=>path==='/api/auth/methods'
    ?Response.json({google:false,passkey:false})
    :Response.json({message:'Not signed in'},{status:401});
  try{
    const methods=await (await serverAuth('/auth/me','GET')).json();
    assert.equal(methods.passkeyAvailable,false);
  }finally{globalThis.fetch=originalFetch}
});


test('Dashboard corporate target requires admin or finance read with all project scope',async t=>{
  const identity={id:'target-fixture',name:'Target fixture',email:'target@example.test',role:'pm',must_change_password:false};
  const group={menus:['dashboard','finance'],permissions:{dashboard:['read'],finance:['read']},dataScope:'all',edit:false};
  const cases=[
    {name:'administrator',role:'admin',group:null,access:true},
    {name:'all scope finance',role:'pm',group,access:true},
    {name:'assigned finance',role:'pm',group:{...group,dataScope:'pm_sales'},access:false},
    {name:'unknown scope finance',role:'pm',group:{...group,dataScope:undefined},access:false},
    {name:'dashboard without finance',role:'pm',group:{...group,menus:['dashboard']},access:false},
    {name:'finance menu without read',role:'pm',group:{...group,permissions:{dashboard:['read'],finance:['update']}},access:false},
  ];
  for(const item of cases)await t.test(item.name,async()=>{
    const originalFetch=globalThis.fetch;
    globalThis.fetch=async path=>path==='/api/auth/methods'?Response.json({google:false,passkey:false}):Response.json({user:{...identity,role:item.role,access_group:item.group}});
    try{
      const {user}=await (await serverAuth('/auth/me','GET')).json();
      assert.equal(user.globalTargetAccess,item.access);
    }finally{globalThis.fetch=originalFetch;}
  });
});


test('Staff PMO dashboard sees scoped money and read-only target without generic finance',async t=>{
  const identity={id:'staff-fixture',name:'Staff fixture',email:'staff@example.test',role:'pm',must_change_password:false};
  const group={menus:['dashboard'],permissions:{dashboard:['read']},dataScope:'assigned_pm_sales',edit:false,pmoAuthority:'staff',pmoDepartment:true};
  const cases=[
    {name:'staff assigned PM or Sales',group,access:true},
    {name:'staff PM or Sales',group:{...group,dataScope:'pm_sales'},access:true},
    {name:'staff assigned',group:{...group,dataScope:'assigned'},access:true},
    {name:'all scope without finance',group:{...group,dataScope:'all'},access:false},
    {name:'not PMO department',group:{...group,pmoDepartment:false},access:false},
    {name:'not staff authority',group:{...group,pmoAuthority:'none'},access:false},
    {name:'dashboard read denied',group:{...group,permissions:{dashboard:['update']}},access:false},
  ];
  for(const item of cases)await t.test(item.name,async()=>{
    const originalFetch=globalThis.fetch;
    globalThis.fetch=async path=>path==='/api/auth/methods'?Response.json({google:false,passkey:false}):Response.json({user:{...identity,access_group:item.group}});
    try{
      const {user}=await (await serverAuth('/auth/me','GET')).json();
      assert.equal(user.dashboardFinanceAccess,item.access);
      assert.equal(user.dashboardTargetAccess,item.access);
      assert.equal(user.globalTargetAccess,false);
      assert.equal(user.financeAccess,false);
    }finally{globalThis.fetch=originalFetch;}
  });
});
