import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
import {parse} from './db.js';

const raster=z.string().regex(/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i,'Lampiran harus berupa gambar.');
export const documentSignatures=z.record(z.string(),z.union([raster,z.literal('')]));
const options=z.object({
  layout:z.object({font:z.enum(['Arial','Georgia','Times New Roman']),size:z.number().int().min(9).max(16),
    margin:z.number().int().min(10).max(25),showLogo:z.boolean()}).optional(),
  photos:z.array(raster).max(10).optional(),
  signatures:documentSignatures.optional(),
  followups:z.array(z.object({id:z.string(),side:z.string(),note:z.string(),pic:z.string(),due:z.iso.date().or(z.literal(''))})).optional(),
});

export function prepareSitesMom(data:Record<string,unknown>,publish:boolean){
  parse(options,data);
  const fields=parse(z.record(z.string(),z.string()),data.fields);
  if(publish&&(!fields.purpose?.trim()||!z.iso.date().safeParse(fields.date).success))
    throw new BadRequestException('Isi tujuan rapat dan tanggal yang valid sebelum menerbitkan notulen.');
  delete fields.issued;
  if(publish){
    fields.issued='true';
    if(fields.numberMode!=='Manual'){
      const [year,month,day]=fields.date.split('-');
      fields.number='NTLN/'+day+month+year.slice(2)+'/'+(fields.division?.trim()||'PMO').toUpperCase()+'/'+year;
    }
  }
  return fields;
}
