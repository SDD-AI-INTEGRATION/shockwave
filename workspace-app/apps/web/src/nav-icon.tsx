import {LayoutDashboard,CalendarDays,FileUser,TriangleAlert,Workflow,NotebookPen,FileCheck2,BookOpen,ShieldCheck,FolderOpen,Settings,LogOut,Menu,Search,Trash2,Upload,Printer,Pencil,FilePlus2,Monitor,LockKeyhole,CircleHelp,type LucideIcon} from 'lucide-react';
const iconMap:Record<string,LucideIcon>={dashboard:LayoutDashboard,meetings:CalendarDays,assignment:FileUser,risk:TriangleAlert,operations:Workflow,mom:NotebookPen,bast:FileCheck2,'lesson-learned':BookOpen,admin:ShieldCheck,projects:FolderOpen,account:Settings,settings:Settings,signout:LogOut,menu:Menu,search:Search,trash:Trash2,upload:Upload,print:Printer,edit:Pencil,sample:FilePlus2,sessions:Monitor,security:LockKeyhole};
export function NavIcon({name}:{name:string}){
  const Icon=iconMap[name]??CircleHelp;
  return <Icon className={'nav-icon'+(name==='trash'?' trash-icon':'')} size={18} strokeWidth={1.75} aria-hidden="true"/>;
}
