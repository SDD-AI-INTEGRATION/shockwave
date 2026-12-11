export const menuOptions = [
  ["projects", "Proyek dan Dashboard"], ["operations", "Operasional"],
  ["meetings", "Rapat Korporat"], ["assignments", "Penunjukan PM"],
  ["risks", "Daftar Risiko"], ["mom", "Notulen (MOM)"], ["bast", "Templat BAST"],
  ["documents", "Dokumen & OCR"], ["finance", "Keuangan & Termin"],
  ["changes", "Change Request"], ["closure", "Penutupan Proyek dan Lesson Learned"],
  ["actions", "Tindak Lanjut"], ["approvals", "Persetujuan"],
  ["portfolio", "Portfolio Health dan Kapasitas Resource"], ["assistant", "Asisten PMO"],
] as const;
export type Menu = (typeof menuOptions)[number][0];
export type GroupPermissions = { id: string; name: string; menus: Menu[]; edit: boolean; approve: boolean };
export const mayUse = (group: GroupPermissions | null | undefined, menu: Menu) =>
  !group || group.menus.includes(menu);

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
  const reading = method === "GET" || method === "HEAD" || path === "/api/assistant/ask";
  if (!reading && !group.edit) return false;
  if (!reading && !group.approve && (
    /^\/api\/meetings\/[^/]+\/finalize$/.test(path) ||
    /^\/api\/documents\/[^/]+\/verify$/.test(path) ||
    /^\/api\/approvals\/[^/]+\/decision$/.test(path) ||
    /^\/api\/projects\/[^/]+\/closure\/submit$/.test(path) ||
    (method === "DELETE" && /^\/api\/projects\/[^/]+$/.test(path))
  )) return false;
  if (path.startsWith("/api/v1/documents/")) {
    const menus:Record<string,Menu>={assignment:"assignments",risk:"risks",mom:"mom",operations:"operations",logbook:"operations",bast:"bast"};
    return !!kind && Object.hasOwn(menus,kind) && group.menus.includes(menus[kind]);
  }
  if (path === "/api/v1/document-directory") return reading && (group.menus.includes("assignments") || group.menus.includes("risks"));
  if (path === "/api/v1/workspace/corporate-targets" || path === "/api/v1/projects/portfolio-target") return reading && group.menus.includes("finance");
  if (path === "/api/v1/projects/portfolio-periods" || path === "/api/v1/projects/portfolio-snapshot") return reading && group.menus.includes("finance");
  if (path.startsWith("/api/v1/projects")) return group.menus.includes("projects");
  if (path === "/api/meetings/moderators") return group.menus.includes("meetings");
  if (reading && sharedRoutes.has(path)) return true;
  const [, , root, , section] = path.split("/");
  if (root === "projects") {
    if (!section) return group.menus.includes("projects");
    if (section === "modules") return !!kind && moduleMenus.has(kind) && group.menus.includes(kind as Menu);
    if (section === "logbook-file") return group.menus.includes("operations");
    return !!projectRoutes[section] && group.menus.includes(projectRoutes[section]);
  }
  return !!routes[root] && group.menus.includes(routes[root]);
}
