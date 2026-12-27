export const menuOptions = [
  ["dashboard", "Dashboard"], ["projects", "Proyek"], ["operations", "Operasional"],
  ["meetings", "Rapat Korporat"], ["assignments", "Penunjukan PM"],
  ["risks", "Daftar Risiko"], ["mom", "Notulen Rapat"], ["bast", "Templat BAST"],
  ["documents", "Dokumen & OCR"], ["finance", "Keuangan & Termin"],
  ["changes", "Change Request"], ["closure", "Penutupan Proyek dan Lesson Learned"],
  ["actions", "Tindak Lanjut"], ["approvals", "Persetujuan"],
  ["portfolio", "Portfolio Health dan Kapasitas Resource"], ["assistant", "Asisten PMO"],
] as const;
export type Menu = (typeof menuOptions)[number][0];
export type AccessMenu = Menu;
export type AccessAction = 'read' | 'create' | 'update' | 'delete';
export const pmoAdministratorGroupId='5eb6e5ba-d2f4-45b9-95b5-cb7666e61247';
export const dataScopes=['assigned','department','all','pm_sales','assigned_pm_sales'] as const;
export type DataScope=typeof dataScopes[number];
export type GroupPermissions = { id: string; name: string; menus: AccessMenu[]; edit: boolean; approve: boolean; dataScope?: DataScope; pmoDepartment?: boolean; pmoAuthority?: 'none'|'staff'|'manager'; permissions?: Partial<Record<AccessMenu,AccessAction[]>> | null };
export const mayUse = (group: GroupPermissions | null | undefined, menu: AccessMenu) =>
  !group || group.menus.includes(menu)&&group.permissions?.[menu]?.includes('read')===true;
export const mayAct = (group:GroupPermissions|null|undefined, menu:AccessMenu, action:AccessAction) =>
  mayUse(group,menu)&&(!group||action==='read'||group.edit)&&(!group||group.permissions?.[menu]?.includes(action)===true);
export const isPmoAdministrator=(user:{role:string;access_group?:GroupPermissions|null})=>user.role==='pm'&&user.access_group?.id===pmoAdministratorGroupId;
export const canImportProjects=(user:{role:string;access_group?:GroupPermissions|null})=>user.role==='admin'||isPmoAdministrator(user);
// Manager PMO is a delegated membership administrator, not a system admin.
export const isManagerPmo=(user:{role:string;access_group?:GroupPermissions|null})=>user.role==='pm'&&user.access_group?.pmoAuthority==='manager';
export const isStaffPmo=(user:{role:string;access_group?:GroupPermissions|null})=>user.role!=='admin'&&user.access_group?.pmoAuthority==='staff';
// Only individual scopes can use the Operations exception. projectAccess checks the specific UUID.
export const canReadAssignedWorkbook=(group:GroupPermissions|null|undefined)=>
  group?.pmoAuthority==='staff'&&group.pmoDepartment===true&&
  (group.dataScope==='assigned'||group.dataScope==='assigned_pm_sales'||group.dataScope==='pm_sales')&&
  mayAct(group,'operations','read');
// Editing an individually authorized workbook never grants general finance or corporate-target access.
export const canEditAssignedWorkbook=(group:GroupPermissions|null|undefined)=>canReadAssignedWorkbook(group)&&mayAct(group,'operations','update');
// Staff PMO may read the financial values of individually scoped Dashboard projects only.
export const canReadStaffDashboardFinance=(group:GroupPermissions|null|undefined)=>
  group?.pmoAuthority==='staff' && group.pmoDepartment===true &&
  (group.dataScope==='assigned'||group.dataScope==='assigned_pm_sales'||group.dataScope==='pm_sales') &&
  mayAct(group,'dashboard','read');
export const mayManagePmoMembers=(user:{role:string;access_group?:GroupPermissions|null})=>isManagerPmo(user)&&user.access_group?.edit===true&&mayAct(user.access_group,'projects','update');
export const workspaceDocumentMenus:Record<string,Menu>={assignment:'assignments',risk:'risks',mom:'mom',operations:'operations',logbook:'operations',bast:'bast'};

const sharedRoutes = new Set(["/api/projects", "/api/project-workflow-scope", "/api/activity", "/api/notifications"]);
const moduleMenus = new Set<string>(["operations", "risks", "assignments", "mom", "bast"]);
const projectRoutes: Record<string, Menu> = {
  baselines: "operations", closure: "closure", "change-requests": "changes",
  documents: "documents", finance: "finance", contract: "finance", milestones: "finance",
  members: "projects", "member-options": "projects", metadata: "projects", progress: "projects",
};
const routes: Record<string, Menu> = {
  meetings: "meetings", documents: "documents", milestones: "finance",
  "change-requests": "changes", lessons: "closure", knowledge: "closure", "action-items": "actions",
  approvals: "approvals", portfolio: "portfolio", resources: "portfolio", assistant: "assistant",
};

export function groupAllows(group: GroupPermissions, route: string, method: string, kind?: string) {
  const path = route.toLowerCase().replace(/\/+$/, "");
  if (path.startsWith("/api/auth/") || path === "/api/notifications" || path.startsWith("/api/notifications/"))
    return true;
  const reading = method === "GET" || method === "HEAD" || ["/api/assistant/ask","/api/assistant/stream","/api/assistant/feedback","/api/assistant/metrics"].includes(path);
  const modifying = /\/finalize$|\/executive-memo$|\/weekly-notes\/rollover$|\/decision$|\/cancel$|\/verify$|\/submit$/.test(path);
  const action:AccessAction=reading?'read':method==='DELETE'?'delete':method==='POST'&&!modifying?'create':'update';
  const allow=(menu:AccessMenu)=>mayAct(group,menu,action);
  if (!reading && !group.edit) return false;
  if (/^\/api\/lessons\/[^/]+$/.test(path) && method==='PUT')
    return mayAct(group,'closure','create') || mayAct(group,'closure','update');
  if (!reading && !group.approve && (
    /^\/api\/meetings\/[^/]+\/finalize$/.test(path) ||
    /^\/api\/documents\/[^/]+\/verify$/.test(path) ||
    /^\/api\/approvals\/[^/]+\/decision$/.test(path) ||
    /^\/api\/projects\/[^/]+\/closure\/submit$/.test(path) ||
    (method === "DELETE" && /^\/api\/projects\/[^/]+$/.test(path))
  )) return false;
  if(group.id===pmoAdministratorGroupId){
    if(path==='/api/v1/workspace/master')return reading||group.edit;
    if(path==='/api/v1/projects/import'||path==='/api/projects/import'||path==='/api/v1/projects/portfolio-snapshot/import'||path==='/api/v1/projects/portfolio-publication-preview'||path==='/api/v1/projects/portfolio-snapshot'&&!reading)
      return method==='POST'&&mayAct(group,'projects','create');
  }
  // Membership mutations update access to an existing project, not create/delete the project itself.
  if(/^\/api\/projects\/[^/]+\/(members(?:\/[^/]+)?|member-options)$/.test(path))return mayAct(group,'projects',reading?'read':'update');
  if (path.startsWith("/api/v1/documents/")) {
    if(!kind||!Object.hasOwn(workspaceDocumentMenus,kind))return false;
    const menu=workspaceDocumentMenus[kind];
    // Operations Hapus is limited to individual Log Book entries; it must not delete the WBS/plan document.
    if(method==='DELETE'&&kind==='operations')return false;
    // The save controller checks create vs. update after locking the record.
    return method==='PUT'?mayAct(group,menu,'create')||mayAct(group,menu,'update')||(kind==='logbook'&&mayAct(group,menu,'delete')):allow(menu);
  }
  if (path === "/api/v1/document-directory") return reading && (mayAct(group,'assignments','read') || mayAct(group,'risks','read'));
  if (path === "/api/v1/workspace/corporate-targets") return reading && group.dataScope==='all' && mayAct(group,'finance','read');
  if (/^\/api\/v1\/projects\/[^/]+\/operations-edit-detail$/.test(path))return reading&&canEditAssignedWorkbook(group);
  if (path === "/api/v1/projects/portfolio-target") return reading && ((group.dataScope==='all' && mayAct(group,'finance','read')) || canReadStaffDashboardFinance(group));
  if (path === "/api/v1/projects/portfolio-periods" || path === "/api/v1/projects/portfolio-snapshot") return reading && (mayAct(group,'finance','read') || mayAct(group,'dashboard','read'));
  if (/^\/api\/v1\/projects\/[^/]+\/portfolio-detail$/.test(path))
    return reading && (canReadAssignedWorkbook(group) || (mayAct(group,'finance','read') && (allow('projects') || allow('dashboard'))));
  if (path==='/api/v1/projects/catalog'&&reading) return allow('projects')||mayAct(group,'operations','update');
  if (/^\/api\/v1\/projects\/[^/]+$/.test(path)&&method==='PATCH') return allow('projects')||mayAct(group,'operations','update');
  if (path.startsWith("/api/v1/projects")) return allow('projects');
  if (path === "/api/meetings/moderators") return reading&&mayAct(group,'meetings','read');
  if (reading && sharedRoutes.has(path)) return true;
  const [, , root, , section] = path.split("/");
  if (root === "projects") {
    if (!section) return allow('projects');
    if (section === "modules") return !!kind && moduleMenus.has(kind) && (method==='PUT'
      ?mayAct(group,kind as Menu,'create')||mayAct(group,kind as Menu,'update'):allow(kind as Menu));
    if (section === "logbook-file") return allow('operations');
    return !!projectRoutes[section] && allow(projectRoutes[section]);
  }
  return !!routes[root] && allow(routes[root]);
}
