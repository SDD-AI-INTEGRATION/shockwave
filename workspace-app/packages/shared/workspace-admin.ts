import { z } from 'zod';

export const workspaceMenus=[
  ['dashboard','Dashboard'],['projects','Proyek'],['meetings','Rapat korporat'],['assignment','Penunjukan PM'],
  ['risk','Daftar risiko'],['operations','Operasional'],['mom','Notulen (MOM)'],
  ['bast','BAST'],['lesson-learned','Lesson Learned'],['assistant','Tanya asisten'],
] as const;
export type WorkspaceMenu=typeof workspaceMenus[number][0];
export const workspaceRbacMenus=[...workspaceMenus,['documents','Dokumen & OCR'],['finance','Keuangan & Termin'],['changes','Change Request'],['actions','Tindak Lanjut'],['approvals','Persetujuan'],['portfolio','Portfolio Health']] as const;
export type WorkspaceRbacMenu=typeof workspaceRbacMenus[number][0];
export const dataScopes=['assigned','department','all'] as const;
const menu=z.enum(workspaceRbacMenus.map(([id])=>id));
export const administratorId='workspace-admin';
export const superAdminId='workspace-super-admin';
export const workspaceActions=[['create','Tambah'],['read','Lihat'],['update','Ubah'],['delete','Hapus']] as const;
export type WorkspaceAction=typeof workspaceActions[number][0];
const action=z.enum(['create','read','update','delete']);
export type WorkspacePermissions=Partial<Record<WorkspaceRbacMenu,WorkspaceAction[]>>;
export const workspaceMenuActions=(menu:WorkspaceRbacMenu)=>workspaceActions.filter(([action])=>
  action==='read'||(menu==='assistant'||menu==='dashboard'||menu==='portfolio'?false:
    menu==='operations'?action!=='delete':true));
export const groupSchema=z.object({
  name:z.string().trim().min(1).max(80),
  menus:z.array(menu).max(workspaceRbacMenus.length).refine(values=>new Set(values).size===values.length),
  edit:z.boolean(),
  approve:z.boolean().optional(),
  dataScope:z.enum(dataScopes).optional(),
  permissions:z.partialRecord(menu,z.array(action)).optional(),
}).refine(group=>!group.permissions||(
  Object.keys(group.permissions).length===group.menus.length&&
  group.menus.every(menu=>{
    const actions=group.permissions?.[menu]??[];
    return actions.includes('read')&&new Set(actions).size===actions.length&&
      actions.every(action=>workspaceMenuActions(menu).some(([supported])=>action===supported));
  })
));
export type WorkspaceGroup=z.infer<typeof groupSchema>&{id:string;builtin?:boolean;pmoAuthority?:'none'|'staff'|'manager'};
export function groupPermissions(group:WorkspaceGroup):WorkspacePermissions {
  return group.permissions??Object.fromEntries(group.menus.map(menu=>[menu,
    workspaceMenuActions(menu).filter(([action])=>action==='read'||group.edit&&(!['lesson-learned','bast'].includes(menu)||action!=='delete'||group.builtin)).map(([action])=>action)]));
}
export function workspaceCan(user:{permissions?:WorkspacePermissions},menu:WorkspaceRbacMenu,action:WorkspaceAction,legacy=false){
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
