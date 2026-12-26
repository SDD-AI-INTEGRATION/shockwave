import {useEffect,useMemo,useState} from 'react';
import {defaultDocumentLogo,maxDocumentLogoLength} from '../../../packages/shared/document-branding';

// Only known raster bytes may be decoded. Neither arbitrary paths nor caller-provided
// MIME strings ever become network/image URLs.
type RasterMime='image/png'|'image/jpeg'|'image/webp';
type Raster={bytes:Uint8Array<ArrayBuffer>;mime:RasterMime};
const positiveDimensions=(w:number,h:number)=>Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=4096&&h<=4096&&w*h<=16_777_216;
const text=(bytes:Uint8Array,start:number,length:number)=>String.fromCharCode(...bytes.subarray(start,start+length));

function rasterDimensions(bytes:Uint8Array,mime:RasterMime):[number,number]|undefined{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(mime==='image/png'){
    if(bytes.length<45||![137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value)||
      view.getUint32(8)!==13||text(bytes,12,4)!=='IHDR'||view.getUint32(bytes.length-12)!==0||
      text(bytes,bytes.length-8,4)!=='IEND')return;
    return [view.getUint32(16),view.getUint32(20)];
  }
  if(mime==='image/webp'){
    if(bytes.length<30||text(bytes,0,4)!=='RIFF'||text(bytes,8,4)!=='WEBP'||view.getUint32(4,true)+8!==bytes.length)return;
    const chunk=text(bytes,12,4);
    if(view.getUint32(16,true)+20>bytes.length)return;
    if(chunk==='VP8X'&&view.getUint32(16,true)===10)return [1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)];
    if(chunk==='VP8L'&&bytes[20]===0x2f)return [1+((bytes[21]|bytes[22]<<8)&0x3fff),1+((bytes[22]>>6|bytes[23]<<2|bytes[24]<<10)&0x3fff)];
    if(chunk==='VP8 '&&bytes[23]===0x9d&&bytes[24]===0x01&&bytes[25]===0x2a)return [view.getUint16(26,true)&0x3fff,view.getUint16(28,true)&0x3fff];
    return;
  }
  if(bytes.length<10||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[bytes.length-2]!==0xff||bytes[bytes.length-1]!==0xd9)return;
  for(let offset=2;offset+4<=bytes.length;){
    if(bytes[offset++]!==0xff)return;
    while(offset<bytes.length&&bytes[offset]===0xff)offset++;
    const marker=bytes[offset++];
    if(marker===0xda||marker===0xd9||offset+2>bytes.length)return;
    const length=view.getUint16(offset);
    if(length<2||offset+length>bytes.length)return;
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8)
      return [view.getUint16(offset+5),view.getUint16(offset+3)];
    offset+=length;
  }
}

function validatedRaster(bytes:Uint8Array<ArrayBuffer>,mime:RasterMime):Raster|undefined{
  const dimensions=rasterDimensions(bytes,mime);
  if(!dimensions||!positiveDimensions(...dimensions))return;
  return {bytes,mime};
}

export function decodeDocumentLogo(value:unknown):Raster|undefined{
  if(typeof value!=='string'||value.length>maxDocumentLogoLength)return;
  const match=/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match||match[2].length%4!==0)return;
  try{
    const binary=atob(match[2]);
    // Reject ambiguous/noncanonical padding or trailing data.
    if(btoa(binary)!==match[2])return;
    const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));
    const mime:RasterMime=match[1]==='png'?'image/png':match[1]==='webp'?'image/webp':'image/jpeg';
    return validatedRaster(bytes,mime);
  }catch{return;}
}

type LogoPng={url:string;bytes:Uint8Array<ArrayBuffer>;width:number;height:number};

async function rasterPng(raster:Raster,maxWidth:number,maxHeight:number):Promise<LogoPng|undefined>{
  let bitmap:ImageBitmap|undefined;
  try{
    bitmap=await createImageBitmap(new Blob([raster.bytes],{type:raster.mime}));
    if(!positiveDimensions(bitmap.width,bitmap.height))return;
    const scale=Math.min(1,maxWidth/bitmap.width,maxHeight/bitmap.height);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d');
    if(!context)return;
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    // Browser-generated PNG is not a caller-provided URL. No Blob URL lifetime
    // is needed, including while a preview page is cloned for export.
    const url=canvas.toDataURL('image/png');
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)return;
    return {url,bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height};
  }catch{return;}
  finally{bitmap?.close();}
}

// Export helpers must not fetch an untrusted string either. The sole allowed
// static logo path is a literal, with redirects disabled.
export async function documentLogoPng(value:unknown,maxWidth=700,maxHeight=700):Promise<LogoPng|undefined>{
  if(value===defaultDocumentLogo){
    const response=await fetch('/brand/sdd.png',{credentials:'same-origin',redirect:'error'});
    if(!response.ok)throw new Error('Logo bawaan dokumen gagal dimuat.');
    const bytes=new Uint8Array(await response.arrayBuffer());
    const raster=validatedRaster(bytes,'image/png');
    if(!raster)throw new Error('Logo bawaan dokumen tidak valid.');
    return rasterPng(raster,maxWidth,maxHeight);
  }
  const raster=decodeDocumentLogo(value);
  return raster?rasterPng(raster,maxWidth,maxHeight):undefined;
}

export function SafeDocumentLogo({logo,className,alt}:{logo:unknown;className?:string;alt:string}){
  const raster=useMemo(()=>decodeDocumentLogo(logo),[logo]);
  const [ready,setReady]=useState<{raster:Raster;url:string|null}>();
  useEffect(()=>{
    if(!raster)return;
    let active=true;
    void rasterPng(raster,700,700).then(result=>{if(active)setReady({raster,url:result?.url??null})});
    return ()=>{active=false};
  },[raster]);
  if(logo===defaultDocumentLogo)return <img src="/brand/sdd.png" className={className} alt={alt}/>;
  if(!raster)return null;
  if(ready?.raster!==raster)return <span hidden data-safe-logo-pending="" aria-hidden="true"/>;
  return ready.url?<img src={ready.url} className={className} alt={alt}/>:null;
}

// The valid image is asynchronously decoded/re-encoded, so exports must wait
// before cloning the paper or walking its blocks. Invalid data resolves absent.
export async function awaitDocumentLogos(paper:HTMLElement){
  if(!paper.querySelector('[data-safe-logo-pending]'))return;
  await new Promise<void>((resolve,reject)=>{
    const observer=new MutationObserver(check);
    const timeout=setTimeout(()=>{observer.disconnect();reject(new Error('Tunggu logo dokumen selesai dimuat.'));},5000);
    function check(){
      if(!paper.querySelector('[data-safe-logo-pending]')){
        clearTimeout(timeout);observer.disconnect();resolve();
      }
    }
    observer.observe(paper,{subtree:true,childList:true,attributes:true,attributeFilter:['data-safe-logo-pending']});
    check();
  });
}
