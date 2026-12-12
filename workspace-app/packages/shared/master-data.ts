import { z } from 'zod';
import type { ProjectCatalog } from './project-entry';

export const masterKinds = ['pm', 'sales', 'customer', 'unit'] as const;
export type MasterKind = typeof masterKinds[number];
export const masterNames: Record<MasterKind, string> = {pm:'Project Manager', sales:'Sales', customer:'Customer', unit:'Department'};
export const projectMasterKinds = {pmId:'pm', salesId:'sales', customerId:'customer'} as const;
export const unitIdSchema = z.string().max(120);
export const masterWriteSchema = z.object({
  kind:z.enum(masterKinds),
  id:z.string().max(2000).optional(),
  name:z.string().trim().max(500),
  code:z.string().trim().max(40),
  shortName:z.string().trim().max(100),
  userId:z.string().max(120),
  unitId:unitIdSchema,
});
export const masterIdentitySchema = z.object({
  kind:z.enum(masterKinds),
  id:z.string().min(1).max(2000),
});
export const masterStatusSchema = masterIdentitySchema.extend({active:z.boolean()});
export type MasterEntry = Omit<z.infer<typeof masterWriteSchema>, 'id'> & {id:string; active:boolean};
export type MasterPerson = {id:string; name:string; email:string; unitId:string};
export type MasterDirectory = {entries:MasterEntry[]; people:MasterPerson[]};

export function entriesFromProjects(catalog:ProjectCatalog):MasterEntry[] {
  return Object.entries(projectMasterKinds).flatMap(([field,kind])=>catalog[field as keyof typeof projectMasterKinds].map(({id,label})=>({
    kind,id,name:label,active:true,code:'',shortName:'',userId:'',unitId:'',
  })));
}
