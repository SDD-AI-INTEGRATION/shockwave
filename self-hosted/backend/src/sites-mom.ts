import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
import {parse} from './db.js';
import {manualNumber,validateNumberMode} from './document-numbering.js';

const imageBytesLimit=5*1024*1024;
const imageDimensionLimit=4096;
const imagePixelLimit=16_000_000;
export const embeddedImagesLimit=10*1024*1024;
const rasterPattern=/^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function jpegDimensions(bytes:Buffer){
  if(bytes.length<4||bytes[0]!==0xff||bytes[1]!==0xd8)throw new Error('Isi gambar tidak sesuai dengan tipe JPEG.');
  let offset=2;
  while(offset<bytes.length){
    while(offset<bytes.length&&bytes[offset]===0xff)offset++;
    const marker=bytes[offset++];
    if(marker===undefined||marker===0xd9||marker===0xda)break;
    if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
    if(offset+2>bytes.length)break;
    const length=bytes.readUInt16BE(offset);offset+=2;
    if(length<2||offset+length-2>bytes.length)break;
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){
      if(length<7)break;
      return {height:bytes.readUInt16BE(offset+1),width:bytes.readUInt16BE(offset+3)};
    }
    offset+=length-2;
  }
  throw new Error('Dimensi JPEG tidak dapat dibaca.');
}

function rasterDimensions(type:string,bytes:Buffer){
  if(type==='png'){
    if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR')
      throw new Error('Isi gambar tidak sesuai dengan tipe PNG.');
    return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
  }
  if(type==='gif'){
    if(bytes.length<10||!['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6)))throw new Error('Isi gambar tidak sesuai dengan tipe GIF.');
    return {width:bytes.readUInt16LE(6),height:bytes.readUInt16LE(8)};
  }
  if(type==='jpeg')return jpegDimensions(bytes);
  if(bytes.length<20||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||bytes.readUInt32LE(4)+8!==bytes.length)
    throw new Error('Isi gambar tidak sesuai dengan tipe WebP.');
  const chunk=bytes.toString('ascii',12,16);
  if(chunk==='VP8X'&&bytes.length>=30)return {width:bytes.readUIntLE(24,3)+1,height:bytes.readUIntLE(27,3)+1};
  if(chunk==='VP8L'&&bytes.length>=25&&bytes[20]===0x2f)return {
    width:1+bytes[21]+((bytes[22]&0x3f)<<8),
    height:1+(bytes[22]>>6)+(bytes[23]<<2)+((bytes[24]&0x0f)<<10),
  };
  if(chunk==='VP8 '&&bytes.length>=30&&bytes[23]===0x9d&&bytes[24]===0x01&&bytes[25]===0x2a)return {
    width:bytes.readUInt16LE(26)&0x3fff,height:bytes.readUInt16LE(28)&0x3fff,
  };
  throw new Error('Dimensi WebP tidak dapat dibaca.');
}

export function embeddedRasterBytes(value:string){
  const matched=rasterPattern.exec(value);
  if(!matched)throw new Error('Lampiran harus berupa gambar PNG, JPEG, GIF, atau WebP.');
  const bytes=Buffer.from(matched[2],'base64');
  if(!bytes.length||bytes.toString('base64')!==matched[2])throw new Error('Encoding base64 gambar tidak kanonis.');
  if(bytes.length>imageBytesLimit)throw new Error('Ukuran gambar maksimal 5 MB.');
  const {width,height}=rasterDimensions(matched[1],bytes);
  if(!width||!height||width>imageDimensionLimit||height>imageDimensionLimit||width*height>imagePixelLimit)
    throw new Error('Dimensi gambar terlalu besar.');
  return bytes.length;
}

const raster=z.string().superRefine((value,ctx)=>{
  try{embeddedRasterBytes(value)}catch(error){ctx.addIssue({code:'custom',message:(error as Error).message})}
});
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

export function workspaceDocumentImageValues(kind:string,data:Record<string,unknown>){
  if(!['mom','risk','assignment'].includes(kind))return [];
  const values:string[]=[];
  if(kind==='mom'&&Array.isArray(data.photos))for(const value of data.photos)if(typeof value==='string')values.push(value);
  if(data.signatures&&typeof data.signatures==='object'&&!Array.isArray(data.signatures))
    for(const value of Object.values(data.signatures))if(typeof value==='string'&&value)values.push(value);
  return values;
}

export function workspaceDocumentImages(kind:string,data:Record<string,unknown>){
  const values=workspaceDocumentImageValues(kind,data);
  const bytes=values.reduce((total,value)=>total+embeddedRasterBytes(value),0);
  if(bytes>embeddedImagesLimit)throw new BadRequestException('Total ukuran gambar dalam dokumen maksimal 10 MB.');
  return {bytes,values};
}
