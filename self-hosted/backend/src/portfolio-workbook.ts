import {BadRequestException} from '@nestjs/common';
import {unzipSync,strFromU8} from 'fflate';

export const workbookMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const workbookMax=5*1024*1024;
// Keep the 5 MiB file ceiling, bounded ZIP expansion and upload screening.
// 1 MiB metadata fits the existing 2 MiB global JSON preview limit.
export const workbookMetadataMax=1024*1024;
export const workbookRowMax=1000;
const invalid=()=>new BadRequestException('Workbook XLSX tidak valid atau melebihi batas isi yang diizinkan.');

// Reuse the bounded ZIP preflight used by the existing Log Book workbook
// importer. Inspect structure without expanding arbitrary workbook entries.
export function checkWorkbookContainer(bytes:Buffer){
  if(bytes.length<22||bytes.length>workbookMax||bytes.readUInt32LE(0)!==0x04034b50)throw invalid();
  try{
    let expanded=0,parts=0;
    const names=new Set<string>();
    unzipSync(bytes,{filter:part=>{
      const name=part.name;
      if(++parts>1000||(expanded+=part.originalSize)>40*1024*1024||
        !name||name.startsWith('/')||/[\\\x00-\x1f]/.test(name)||
        name.split('/').some(p=>p==='..'||p==='.')||names.has(name)||
        /(?:^|\/)(?:vbaProject\.bin|activeX|embeddings)(?:\/|$)/i.test(name))
        throw invalid();
      names.add(name);
      // Only decompress the small manifest, after the caller's scan.
      if(name==='[Content_Types].xml'&&part.originalSize>512*1024)throw invalid();
      return false;
    }});
    if(!names.has('[Content_Types].xml')||!names.has('xl/workbook.xml')||
      ![...names].some(name=>/^xl\/worksheets\/[^/]+\.xml$/.test(name)))throw invalid();
    const partsByName=unzipSync(bytes,{filter:part=>part.name==='[Content_Types].xml'});
    const manifest=strFromU8(partsByName['[Content_Types].xml']);
    if(!manifest.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml')||
      /macroEnabled|vbaProject|activeX/i.test(manifest))throw invalid();
  }catch{throw invalid();}
}

// The wire format is a four-byte big-endian metadata length, UTF-8 JSON
// followed by the unmodified workbook. Bound both parts independently.
export function splitWorkbookUpload(packet:Buffer,max:number){
  if(packet.length<5)throw invalid();
  const length=packet.readUInt32BE(0);
  if(!length||length>workbookMetadataMax||4+length>=packet.length)throw invalid();
  const bytes=packet.subarray(4+length);
  if(bytes.length>max)throw invalid();
  let metadata:unknown;
  try{metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(packet.subarray(4,4+length)));}
  catch{throw new BadRequestException('Metadata snapshot tidak valid.');}
  return {bytes,metadata};
}
