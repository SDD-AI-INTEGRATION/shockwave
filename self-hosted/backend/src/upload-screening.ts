import {BadRequestException} from '@nestjs/common';
import type {Request} from 'express';
import {clamd,scanEnabled} from './clamav.js';

export function uploadName(req:Request){
  let name:string;
  try{name=decodeURIComponent(String(req.headers['x-file-name']||''));}
  catch{throw new BadRequestException('Nama file tidak valid.');}
  if(!name||name.length>200||/[\x00-\x1f\\/]/.test(name))throw new BadRequestException('Nama file tidak valid.');
  return name;
}
export async function readBoundedUpload(req:Request,max:number,message:string){
  if(Number(req.headers['content-length'])>max)throw new BadRequestException(message);
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req){
    const bytes=Buffer.from(chunk);size+=bytes.length;
    if(size>max)throw new BadRequestException(message);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks,size);
}
export async function scanUpload(bytes:Buffer):Promise<'clean'|'infected'|'disabled'>{
  return scanEnabled()?clamd('INSTREAM',bytes):'disabled';
}
