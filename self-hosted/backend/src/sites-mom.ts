import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
import {parse} from './db.js';
import {manualNumber,validateNumberMode} from './document-numbering.js';

const raster=z.string().regex(/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i,'Lampiran harus berupa gambar.');
export const documentSignatures=z.record(z.string(),z.union([raster,z.literal('')]));
const options=z.object({
  layout:z.object({font:z.enum(['Arial','Georgia','Times New Roman']),size:z.number().int().min(9).max(16),
    margin:z.number().min(10).max(25.4),showLogo:z.boolean()}).optional(),
  photos:z.array(raster).max(10).optional(),
  signatures:documentSignatures.optional(),
  customerApprovals:z.array(z.strictObject({
    id:z.union([z.literal('legacy'),z.uuid()]),label:z.string().max(250),
    approver1:z.string().max(250),approver2:z.string().max(250),
  })).max(30).refine(entries=>new Set(entries.map(entry=>entry.id)).size===entries.length,'ID persetujuan pelanggan harus unik.').optional(),
  followups:z.array(z.object({id:z.string(),side:z.string(),note:z.string(),pic:z.string(),due:z.iso.date().or(z.literal(''))})).optional(),
});

export function prepareSitesMom(data:Record<string,unknown>,publish:boolean){
  parse(options,data);
  const fields=parse(z.record(z.string(),z.string()),data.fields);
  if(publish&&(!fields.purpose?.trim()||!z.iso.date().safeParse(fields.date).success))
    throw new BadRequestException('Isi tujuan rapat dan tanggal yang valid sebelum menerbitkan notulen.');
  validateNumberMode(fields);
  delete fields.issued;
  if(fields.numberMode==='Manual')fields.number=manualNumber(fields.number,publish);
  else delete fields.number;
  if(publish)fields.issued='true';
  return fields;
}
