import { workspaceMenus } from '../../../packages/shared/workspace-admin';
import type { WorkspaceMenu } from '../../../packages/shared/workspace-admin';

const menuKeys: Record<WorkspaceMenu,string> = {
  dashboard:'dashboard', projects:'projects', meetings:'meetings', operations:'operations', assignment:'assignments',
  risk:'risks', mom:'mom', bast:'bast', 'lesson-learned':'closure', assistant:'assistant',
};

type ServerUser = {
  id:string;name:string;email:string;role:string;must_change_password:boolean;department_name?:string|null;
  access_group?: {id?:string;name?:string;dataScope?:string;pmoAuthority?:'none'|'staff'|'manager';pmoDepartment?:boolean;menus:string[];edit:boolean;approve?:boolean;permissions?:Partial<Record<string,string[]>>|null}|null;
};

function sessionUser(user:ServerUser) {
  const admin=user.role==='admin';
  const accessUnassigned=!admin&&!user.access_group;
  const group=user.access_group;
  const pmoAdmin=user.role==='pm'&&group?.id==='5eb6e5ba-d2f4-45b9-95b5-cb7666e61247';
  const managerPmo=user.role==='pm'&&group?.pmoAuthority==='manager'&&group.dataScope==='all'&&group.pmoDepartment===true;
  const staffPmo=!admin&&group?.pmoAuthority==='staff';
  const allow=(menu:string,action:'read'|'create'|'update'|'delete')=>admin||Boolean(
    group?.menus.includes(menu)&&group.permissions?.[menu]?.includes('read')&&
    (action==='read'||user.role!=='viewer'&&group.edit&&group.permissions?.[menu]?.includes(action)));
  const documentPermissions=(menu:string)=>({create:allow(menu,'create'),update:allow(menu,'update'),delete:allow(menu,'delete')});
  const projectPermissions=documentPermissions('projects');
  if(staffPmo)projectPermissions.create=false;
  const globalTargetAccess=admin||Boolean(group?.dataScope==='all'&&allow('finance','read'));
  const dashboardFinanceAccess=staffPmo&&group?.pmoDepartment===true&&['assigned','assigned_pm_sales','pm_sales'].includes(group.dataScope??'')&&allow('dashboard','read');
  return {
    id:user.id,name:user.name,email:user.email,nik:'',demo:false,departmentName:user.department_name??undefined,
    locked:false,disabled:false,mustChangePassword:user.must_change_password,
    role:admin?'SUPER_ADMIN':pmoAdmin?'ADMIN_PMO':user.role==='viewer'||!group?.edit?'VIEWER':'MANAGER_PMO',
    accessGroupName:admin?undefined:group?.name??'Belum ada grup akses',
    projectPermissions,
    lessonPermissions:documentPermissions('closure'),
    bastPermissions:documentPermissions('bast'),momPermissions:documentPermissions('mom'),
    riskPermissions:documentPermissions('risks'),assignmentPermissions:documentPermissions('assignments'),
    operationsPermissions:documentPermissions('operations'),meetingPermissions:documentPermissions('meetings'),
    approvalAccess:admin||user.role!=='viewer'&&group?.edit===true&&group.approve===true,
    staffPmo,
    assignedWorkbookAccess:staffPmo&&group?.pmoDepartment===true&&allow('operations','read')&&
      ['assigned','assigned_pm_sales','pm_sales'].includes(group.dataScope??''),
    workspaceAdmin:admin,pmoAdmin,accessUnassigned,canAssignStaff:admin||managerPmo&&projectPermissions.update,
    canManageProjectDepartment:admin||(pmoAdmin||managerPmo)&&projectPermissions.update,
    canSetProjectDepartment:admin||(pmoAdmin||managerPmo)&&projectPermissions.create,
    financeAccess:allow('finance','read'),globalTargetAccess, dashboardFinanceAccess, dashboardTargetAccess:globalTargetAccess||dashboardFinanceAccess,financePermissions:documentPermissions('finance'),
    menus:workspaceMenus.map(([id])=>id).filter(id=>allow(menuKeys[id],'read')),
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
  if(path==='/auth/passkeys/register/options')body={password:input?.password,label:input?.label??'Passkey Shockwave'};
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
