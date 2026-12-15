import { workspaceMenus } from '../../../packages/shared/workspace-admin';
import type { WorkspaceMenu } from '../../../packages/shared/workspace-admin';

const menuKeys: Record<WorkspaceMenu,string> = {
  dashboard:'dashboard', projects:'projects', meetings:'meetings', operations:'operations', assignment:'assignments',
  risk:'risks', mom:'mom', bast:'bast', 'lesson-learned':'closure', assistant:'assistant',
};

type ServerUser = {
  id:string;name:string;email:string;role:string;must_change_password:boolean;
  access_group?: {id?:string;name?:string;dataScope?:string;menus:string[];edit:boolean;approve?:boolean;permissions?:{projects?:string[];closure?:string[];bast?:string[];mom?:string[];risks?:string[];assignments?:string[];operations?:string[];meetings?:string[]}|null}|null;
};

function sessionUser(user:ServerUser) {
  const admin=user.role==='admin';
  const accessUnassigned=!admin&&!user.access_group;
  const group=user.access_group??(accessUnassigned?{id:'',name:'Belum ada grup akses',dataScope:'assigned',menus:[],edit:false,approve:false,permissions:null}:null);
  const pmoAdmin=user.role==='pm'&&group?.id==='5eb6e5ba-d2f4-45b9-95b5-cb7666e61247';
  const lessonWrite=admin||user.role!=='viewer'&&(!group||group.edit&&group.menus.includes('closure'));
  const lessonAction=(action:'create'|'update')=>lessonWrite&&(admin||!group?.permissions||group.permissions.closure?.includes(action)===true);
  const bastAction=(action:'create'|'update'|'delete')=>admin||user.role!=='viewer'&&(!group||
    group.edit&&group.menus.includes('bast')&&(!group.permissions||group.permissions.bast?.includes(action)===true));
  const documentPermissions=(menu:'projects'|'mom'|'risks'|'assignments'|'operations'|'meetings')=>{
    const allowed=(action:'create'|'update'|'delete')=>admin||user.role!=='viewer'&&(!group||
      group.edit&&group.menus.includes(menu)&&(!group.permissions||group.permissions[menu]?.includes(action)===true));
    return {create:allowed('create'),update:allowed('update'),delete:allowed('delete')};
  };
  return {
    id:user.id,name:user.name,email:user.email,nik:'',demo:false,
    locked:false,disabled:false,mustChangePassword:user.must_change_password,
    role:admin?'SUPER_ADMIN':pmoAdmin?'ADMIN_PMO':user.role==='viewer'||group?.edit===false?'VIEWER':'MANAGER_PMO',
    accessGroupName:admin?undefined:group?.name,
    projectPermissions:documentPermissions('projects'),
    lessonPermissions:{create:lessonAction('create')&&(!group||group.menus.includes('projects')),update:lessonAction('update'),
      delete:admin||lessonWrite&&group?.permissions?.closure?.includes('delete')===true},
    bastPermissions:{create:bastAction('create'),update:bastAction('update'),delete:bastAction('delete')},
    momPermissions:documentPermissions('mom'),
    riskPermissions:documentPermissions('risks'),
    assignmentPermissions:documentPermissions('assignments'),
    operationsPermissions:documentPermissions('operations'),
    meetingPermissions:documentPermissions('meetings'),
    approvalAccess:admin||user.role!=='viewer'&&(!group||group.edit===true&&group.approve===true),
    workspaceAdmin:admin, pmoAdmin, accessUnassigned, canAssignStaff:admin||user.role==='pm'&&group?.name?.trim().toLowerCase()==='manager pmo'&&group.dataScope==='all'&&group.edit&&documentPermissions('projects').update, financeAccess:admin||group?.menus.includes('finance')===true, menus:workspaceMenus.map(([id])=>id).filter(id=>!group||group.menus.includes(menuKeys[id])||(id==='dashboard'&&!group.permissions&&group.menus.includes('projects'))),
  };
}

// Use same-origin requests so the Nest server owns session cookies and WebAuthn challenges.
export async function serverAuth(path:string,method:string,body:unknown):Promise<Response> {
  const input=body as Record<string,unknown>|undefined;
  let target=path;
  if(path==='/auth/me') {
    const [session,methods]=await Promise.all([fetch('/api/auth/me'),fetch('/api/auth/methods')]);
    if(!methods.ok)return methods;
    if(!session.ok&&session.status!==401)return session;
    const {google,passkey}=await methods.json();
    const user=session.ok?sessionUser((await session.json()).user):null;
    return Response.json({user,demoEnabled:false,resetAvailable:false,googleAvailable:google,passkeyAvailable:passkey});
  }
  if(path==='/auth/mfa/setup')return Response.json({message:'Pengaturan MFA belum tersedia.'},{status:403});
  if(path==='/auth/login')body={email:input?.id,password:input?.password};
  if(path==='/auth/password'){method='POST';body={current_password:input?.old,password:input?.password};}
  if(path==='/auth/security')target='/auth/sessions';
  if(path==='/auth/passkeys/register/options')body={password:input?.password,label:'Passkey Shockwave'};
  const result=await fetch('/api'+target,{
    method,headers:body===undefined?undefined:{'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  if(!result.ok)return result;
  if(path==='/auth/login'||path==='/auth/passkeys/login/verify')return Response.json({user:sessionUser((await result.json()).user)});
  if(path==='/auth/security'){
    const {sessions}=await result.json();
    return Response.json({mfa:false,sessions:sessions.map((s:{id:string;created_at:string;current:boolean})=>
      ({id:s.id,current:s.current,created:Date.parse(s.created_at),seen:Date.parse(s.created_at)}))});
  }
  if(path==='/auth/passkeys'&&method==='GET'){
    const {keys}=await result.json();
    return Response.json(keys.map((k:{id:string;label:string;created_at:string})=>({id:k.id,label:k.label,createdAt:k.created_at})));
  }
  return result;
}
