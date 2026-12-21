import { z } from 'zod';

export const workspaceMenus=[
  ['dashboard','Dashboard'],['projects','Proyek'],['meetings','Rapat korporat'],['assignment','Penunjukan PM'],
  ['risk','Daftar risiko'],['operations','Operasional'],['mom','Notulen (MOM)'],
  ['bast','BAST'],['lesson-learned','Lesson Learned'],['assistant','Tanya asisten'],
] as const;
export type WorkspaceMenu=typeof workspaceMenus[number][0];
const menu=z.enum(['dashboard','projects','meetings','assignment','risk','operations','mom','bast','lesson-learned','assistant']);
export const administratorId='workspace-admin';
export const superAdminId='workspace-super-admin';
export const workspaceActions=[['create','Tambah'],['read','Lihat'],['update','Ubah'],['delete','Hapus']] as const;
export type WorkspaceAction=typeof workspaceActions[number][0];
const action=z.enum(['create','read','update','delete']);
export type WorkspacePermissions=Partial<Record<WorkspaceMenu,WorkspaceAction[]>>;
export const workspaceMenuActions=(menu:WorkspaceMenu)=>workspaceActions.filter(([action])=>
  action==='read'||(menu==='assistant'||menu==='dashboard'?false:
    menu==='operations'?action!=='delete':true));
export const groupSchema=z.object({
  name:z.string().trim().min(1).max(80),
  menus:z.array(menu).max(workspaceMenus.length).refine(values=>new Set(values).size===values.length),
  edit:z.boolean(),
  permissions:z.partialRecord(menu,z.array(action)).optional(),
}).refine(group=>!group.permissions||(
  Object.keys(group.permissions).length===group.menus.length&&
  group.menus.every(menu=>{
    const actions=group.permissions?.[menu]??[];
    return actions.includes('read')&&new Set(actions).size===actions.length&&
      actions.every(action=>workspaceMenuActions(menu).some(([supported])=>action===supported));
  })
));
export type WorkspaceGroup=z.infer<typeof groupSchema>&{id:string;builtin?:boolean;unitId?:string};

// The production directory API requires Department on every group mutation.
// Keeping it in the same payload prevents permission-only saves from failing
// validation or accidentally changing group ownership.
export function workspaceGroupWritePayload(input:Pick<WorkspaceGroup,'name'|'unitId'>&{permissions:WorkspacePermissions}){
  const unitId=input.unitId?.trim()??'';
  if(!z.uuid().safeParse(unitId).success)throw new Error('Department grup belum dipilih atau tidak valid.');
  const menus=workspaceMenus.map(([id])=>id).filter(id=>input.permissions[id]?.includes('read'));
  const permissions=Object.fromEntries(menus.map(id=>[id,input.permissions[id]??[]])) as WorkspacePermissions;
  const edit=menus.some(id=>permissions[id]?.some(action=>action!=='read'));
  return {name:input.name,unitId,menus,edit,permissions};
}

export type WorkspaceDataScope='assigned'|'department'|'all'|'pm_sales'|'assigned_pm_sales';
export type WorkspacePmoAuthority='none'|'staff'|'manager';
type HostedPolicy={approve:boolean;dataScope:WorkspaceDataScope;pmoAuthority:WorkspacePmoAuthority};
type PreviousRole={menus:readonly string[];edit:boolean;permissions?:Partial<Record<string,WorkspaceAction[]>>};

export function hostedWorkspaceGroupWritePayload(
  payload:ReturnType<typeof workspaceGroupWritePayload>, previous:PreviousRole|null|undefined, policy:HostedPolicy,
){
  const visibleMenus=new Set<string>(workspaceMenus.map(([id])=>id));
  const hiddenMenus=previous?.menus.filter(id=>!visibleMenus.has(id))??[];
  const menus=[...payload.menus,...hiddenMenus];
  const permissions:Partial<Record<string,WorkspaceAction[]>>={...payload.permissions};
  // These modules are managed outside the workspace matrix. Retain their grants.
  for(const id of hiddenMenus){
    const legacyActions:WorkspaceAction[]=previous?.edit&&id!=='portfolio'?['read','create','update','delete']:['read'];
    permissions[id]=previous?.permissions?.[id]??legacyActions;
  }
  return {...payload,...policy,menus,permissions,edit:menus.some(id=>permissions[id]?.some(action=>action!=='read'))};
}

export function groupPermissions(group:WorkspaceGroup):WorkspacePermissions {
  return group.permissions??Object.fromEntries(group.menus.map(menu=>[menu,
    workspaceMenuActions(menu).filter(([action])=>action==='read'||group.edit&&(!['lesson-learned','bast'].includes(menu)||action!=='delete'||group.builtin)).map(([action])=>action)]));
}
export function workspaceCan(user:{permissions?:WorkspacePermissions},menu:WorkspaceMenu,action:WorkspaceAction,legacy=false){
  return user.permissions ? Boolean(user.permissions[menu]?.includes(action)) : legacy;
}
export type WorkspacePerson={id:string;name:string;email:string;groupId:string;unitId?:string;builtin?:boolean;pendingActivation?:boolean};
export type MeetingModerator = {id:string;label:string;group:string};
export const administratorGroup:WorkspaceGroup={
  id:administratorId,name:'Administrator PMO',menus:workspaceMenus.map(([id])=>id),edit:true,builtin:true,
};
export const superAdminGroup:WorkspaceGroup={...administratorGroup,id:superAdminId,name:'Super Admin'};
export const previewSuperAdmin:WorkspacePerson={
  id:'preview-super-admin',name:'Super Admin Preview',email:'superadmin@shockwave.test',groupId:superAdminId,pendingActivation:true,
};
const groupId=z.union([z.literal(administratorId),z.literal(superAdminId),z.string().uuid()]);
export const newPersonSchema=z.object({
  name:z.string().trim().min(1).max(100),
  email:z.string().trim().toLowerCase().email().max(180),
  password:z.string().min(12).max(128),
  groupId,
});
export const assignGroupSchema=z.object({groupId});
export const activateSuperAdminSchema=z.object({password:z.string().min(12).max(128)});
export const normalizedProjectName=(name:string)=>name.trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');
