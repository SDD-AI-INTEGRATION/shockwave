const romans=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
export type DocumentPerson={id:string;name:string;unit?:string;title?:string;department?:string};
export type DocumentSigner=DocumentPerson & {department:string};
export type DocumentDirectory={pm:DocumentPerson[];authors:DocumentPerson[];signers?:DocumentSigner[];riskProjectId?:string;riskProjectAuthor?:DocumentSigner|null};
export function assignedManager(person:DocumentPerson|undefined, fallback=''){
  return {pmId:person?.id??'',pm:person?.name??fallback,pmTitle:person?.title??(fallback?'Project Manager':''),pmUnit:person?.unit??''};
}
export function riskDocumentNumber(date:string,existing:readonly (string|undefined)[]){
  const parsed=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return '';
  const year=date.slice(0,4);
  const last=existing.reduce((max,value)=>{
    const match=/^(\d+)\/PR\/PMO-SDD\/[IVX]+\/(\d{4})$/.exec(value??'');
    return match&&match[2]===year?Math.max(max,Number(match[1])):max;
  },0);
  return String(last+1).padStart(3,'0')+'/PR/PMO-SDD/'+romans[parsed.getUTCMonth()]+'/'+year;
}
export const participantGroups=[
  {key:'attendeesInternal',label:'Internal'},
  {key:'attendeesCustomer',label:'Pelanggan'},
  {key:'attendees',label:'Belum dikelompokkan'},
] as const;
export type ParticipantKey=typeof participantGroups[number]['key'];
export const participantNames=(value='')=>value.split(/[\r\n;]+/).map(name=>name.trim()).filter(Boolean);

export function operationWeights(data:unknown){
  const phases=(data as {phases?:{items?:{w?:unknown}[]}[]}|null)?.phases;
  let count=0, invalid=0, total=0;
  if(Array.isArray(phases))for(const phase of phases){
    if(!Array.isArray(phase?.items)){invalid++;continue}
    for(const item of phase.items){
      count++;
      const raw=typeof item?.w==='number'||typeof item?.w==='string'?String(item.w).trim().replace(',','.'):'';
      const number=Number(raw);
      if(!/^\d+(\.\d+)?$/.test(raw)||!Number.isFinite(number)||number>100)invalid++;
      else total+=number;
    }
  }
  const rounded=Math.round(total*100)/100;
  return {total:rounded,balanced:count>0&&invalid===0&&rounded===100};
}

export const rasterData=(src:string)=>/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(src);
export function logbookImage(data:string){
  let head='';
  try{head=atob(data.slice(0,16))}catch{return ''}
  const mime=data.startsWith('iVBORw0KGgo')?'png':data.startsWith('/9j/')?'jpeg':data.startsWith('R0lGOD')?'gif':
    head.startsWith('RIFF')&&head.slice(8,12)==='WEBP'?'webp':'';
  const src='data:image/'+mime+';base64,'+data;
  return mime&&rasterData(src)?src:'';
}
