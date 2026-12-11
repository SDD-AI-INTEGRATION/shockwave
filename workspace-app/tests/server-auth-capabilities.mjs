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
  const group={menus:['meetings','assignments','closure'],edit:true,approve:false};
  const scenarios=[
    {label:'editor without approval',user:{...identity,access_group:group},role:'MANAGER_PMO',approval:false},
    {label:'editor with approval',user:{...identity,access_group:{...group,approve:true}},role:'MANAGER_PMO',approval:true},
    {label:'group without approval flag cannot approve',user:{...identity,access_group:{...group,approve:undefined}},role:'MANAGER_PMO',approval:false},
    {label:'group without edit flag cannot approve',user:{...identity,access_group:{...group,edit:undefined,approve:true}},role:'MANAGER_PMO',approval:false},
    {label:'viewer cannot approve',user:{...identity,role:'viewer',access_group:{...group,approve:true}},role:'VIEWER',approval:false},
    {label:'read-only group cannot approve',user:{...identity,access_group:{...group,edit:false,approve:true}},role:'VIEWER',approval:false},
    {label:'administrator retains approval',user:{...identity,role:'admin',access_group:group},role:'SUPER_ADMIN',approval:true},
    {label:'legacy ungrouped editor retains approval',user:{...identity,access_group:null},role:'MANAGER_PMO',approval:true},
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
