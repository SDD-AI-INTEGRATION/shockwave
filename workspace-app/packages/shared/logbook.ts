import { z } from 'zod';

const projectIdSchema=z.union([z.string().regex(/^P[0-9]+$/),z.uuid()]);
const weekSchema=z.number().int().min(0).max(600);
const scopeSchema=z.object({projectId:projectIdSchema,week:weekSchema});

export const logbookLimit=200;
export const logFileLimit=3;
export const logFileBytes=2*1024*1024;
export const logWeekFileBytes=16*1024*1024;
export const logFileSchema=z.object({
  id:z.string().uuid(),
  name:z.string().min(1).max(180).refine(value=>!/[\/\\\u0000-\u001f]/.test(value)),
  data:z.string().min(4).max(Math.ceil(logFileBytes/3)*4).regex(/^[A-Za-z0-9+/]+={0,2}$/)
    .refine(value=>value.length%4===0&&base64Bytes(value)<=logFileBytes),
});
export const base64Bytes=(value:string)=>value.length*3/4-(value.endsWith('==')?2:value.endsWith('=')?1:0);
export type LogFile=z.infer<typeof logFileSchema>;
export const logbookEntrySchema=z.object({
  id:z.string().uuid(),
  date:z.string().date(),
  activity:z.string().trim().min(1).max(2000),
  legacyKey:z.string().min(1).max(1000).optional(),createdBy:z.string().uuid().optional(),
  owner:z.string().trim().max(120),
  result:z.string().trim().max(2000),
  type:z.enum(['Aktivitas','Issue']).optional(),
  wbsUid:z.string().trim().min(1).max(180).optional(),
  wbsCode:z.string().trim().max(80).optional(),
  wbsName:z.string().trim().max(500).optional(),
  category:z.string().trim().max(120).optional(),
  impact:z.string().trim().max(120).optional(),
  targetDate:z.union([z.string().date(),z.literal('')]).optional(),
  status:z.enum(['Open','Ongoing','Done']).optional(),
  followup:z.string().trim().max(2000).optional(),
  files:z.array(logFileSchema).max(logFileLimit).refine(files=>new Set(files.map(file=>file.id)).size===files.length).optional(),
});
export const logbookSchema=scopeSchema.extend({
  legacyDeleted:z.array(z.string().min(1).max(1000)).max(2000).refine(keys=>new Set(keys).size===keys.length).optional(),
  entries:z.array(logbookEntrySchema).max(logbookLimit)
    .refine(entries=>new Set(entries.map(entry=>entry.id)).size===entries.length)
    .refine(entries=>entries.reduce((n,entry)=>n+(entry.files??[]).reduce((sum,file)=>sum+base64Bytes(file.data),0),0)<=logWeekFileBytes),
});

export const logbookId=(projectId:string,week:number)=>'logbook-'+projectId+'-W'+week;
export function logbookScope(id:string) {
  const match=/^logbook-([\w-]+)-W(0|[1-9][0-9]*)$/.exec(id);
  if(!match)return;
  const result=scopeSchema.safeParse({projectId:match[1],week:Number(match[2])});
  if(result.success)return result.data;
}

export type LogbookEntry=z.infer<typeof logbookEntrySchema>;
export type Logbook=z.infer<typeof logbookSchema>;
export type SavedLogbook={id:string;version:number;ownerId?:string;updated:string;data:Logbook};
export const sortedLogbook=(rows:LogbookEntry[])=>rows.slice().sort((a,b)=>b.date.localeCompare(a.date));

export type LogbookDisplayEntry=LogbookEntry & {originWeek?:number;legacy?:boolean;authorId?:string;fileRefs?:Pick<LogFile,'id'|'name'>[]};
export type LogbookWbsOption={uid:string;code:string;name:string};
export function logbookWbsOptions(operations:Record<string,unknown>|undefined):LogbookWbsOption[]{
  const phases=operations?.phases;
  if(!Array.isArray(phases))return [];
  const all:LogbookWbsOption[]=[];
  phases.forEach((phase,i)=>{
    if(!Array.isArray(phase?.items))return;
    phase.items.forEach((item:Record<string,unknown>,j:number)=>{
      if(typeof item?.uid==='string'&&item.uid&&typeof item.name==='string')
        all.push({uid:item.uid,code:(i+1)+'.'+(j+1),name:item.name});
    });
  });
  // Ambiguous malformed WBS identifiers cannot be offered as a new relation.
  return all.filter(option=>all.filter(row=>row.uid===option.uid).length===1);
}
/**
 * Read-only text projection, not sanitized HTML. Tokenize legacy markup without
 * a DOM or any executable sink; literal and decoded angle brackets cannot
 * become markup. Original report HTML and image data remain untouched.
 */
export function legacyLogbookText(value:unknown):string{
  if(typeof value!=='string')return '';
  const named:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  const output:string[]=[];
  const blockNames=new Set(['p','div','br','li','ul','ol','h1','h2','h3','h4','h5','h6','tr']);
  let blockedTag='';
  const appendText=(text:string)=>{
    if(blockedTag)return;
    const decoded=text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(match,key:string)=>{
      if(key[0]!=='#')return named[key.toLowerCase()]??match;
      const n=key[1]?.toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
      return Number.isInteger(n)&&n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):match;
    });
    // Text comparisons remain legible, while malformed tags and entity-decoded
    // brackets are inert even if a future caller accidentally treats this as HTML.
    output.push(Array.from(decoded,char=>char==='<'?'‹':char==='>'?'›':char).join(''));
  };
  let cursor=0;
  while(cursor<value.length){
    if(value[cursor]!=='<'){
      const next=value.indexOf('<',cursor);
      const end=next<0?value.length:next;
      appendText(value.slice(cursor,end));cursor=end;continue;
    }
    if(value.startsWith('<!--',cursor)){
      const end=value.indexOf('-->',cursor+4);
      cursor=end<0?value.length:end+3;continue;
    }
    // Scan one lexical tag, respecting quoted attributes. Reject a nested
    // opening bracket outside quotes rather than joining partial tag names.
    let end=cursor+1,quote='';
    for(;end<value.length;end++){
      const ch=value[end];
      if(quote){if(ch===quote)quote='';continue}
      if(ch==='"'||ch==="'"){quote=ch;continue}
      if(ch==='>'||ch==='<')break;
    }
    if(end>=value.length||quote){
      appendText(value.slice(cursor));break;
    }
    if(value[end]!=='>' ){
      appendText(value.slice(cursor,end));cursor=end;continue;
    }
    const token=value.slice(cursor+1,end);
    const tag=/^(\/?)([a-z][a-z0-9:-]*)(?=[\s/]|$)/i.exec(token);
    if(!tag){appendText(value[cursor]);cursor++;continue}
    cursor=end+1;
    const name=tag[2].toLowerCase(),closing=tag[1]==='/';
    if(blockedTag){if(closing&&name===blockedTag)blockedTag='';continue}
    if(name==='script'||name==='style'){if(!closing)blockedTag=name;continue}
    if(name==='img'&&!closing)output.push('[Gambar tersimpan di arsip sumber]');
    else if(blockNames.has(name))output.push('\n');
  }
  return output.join('').replace(/\n{3,}/g,'\n\n').trim();
}
export function legacyIssueEntries(operations:Record<string,unknown>|undefined,week=600):LogbookDisplayEntry[]{
  const d=operations as {project?:{start?:string};report?:{kendala?:Record<string,unknown>[]}}|undefined;
  const wbs=logbookWbsOptions(operations);
  const start=Date.parse(d?.project?.start??'');
  const issues=d?.report?.kendala;
  if(!Array.isArray(issues))return [];
  const text=(v:unknown)=>typeof v==='string'?v:'';
  // A carried issue keeps the same source ID even if later weeks repeat it.
  // Earliest recorded origin determines the only week allowed to override it.
  const unique=new Map<string,{issue:Record<string,unknown>;originWeek:number}>();
  const missing:{issue:Record<string,unknown>;originWeek:number}[]=[];
  for(const issue of issues){
    const originWeek=Number(issue.wk??0);
    if(!Number.isInteger(originWeek)||originWeek<0||originWeek>600)continue;
    const sourceId=text(issue.id);
    if(!sourceId){missing.push({issue,originWeek});continue}
    const previous=unique.get(sourceId);
    if(!previous||originWeek<previous.originWeek)unique.set(sourceId,{issue,originWeek});
  }
  return [...unique.entries()].map(([sourceId,row])=>({...row,key:'issue:'+encodeURIComponent(sourceId)}))
    .concat(missing.map(row=>({...row,key:''}))).flatMap(({issue,originWeek,key},index)=>{
    if(originWeek>week)return [];
    const option=wbs.find(row=>row.uid===issue.uid);
    const targetDate=text(issue.target);
    const date=Number.isFinite(start)?new Date(start+originWeek*7*86400000).toISOString().slice(0,10):'';
    const status=issue.status==='Done'||issue.status==='Ongoing'?issue.status:'Open';
    return [{id:key?'legacy:'+key:'legacy-readonly:'+originWeek+':'+index,legacyKey:key||undefined,date,activity:legacyLogbookText(issue.uraian)||text(issue.id)||'Issue lama',
      owner:text(issue.pic),result:legacyLogbookText(issue.tindakan),type:'Issue' as const,status,category:text(issue.kat),impact:text(issue.dampak),targetDate,
      followup:legacyLogbookText(issue.tindakan),wbsUid:text(issue.uid)||undefined,wbsCode:option?.code,wbsName:option?.name,originWeek,legacy:true}];
  });
}
export function legacyNoteEntries(operations:Record<string,unknown>|undefined,week:number):LogbookDisplayEntry[]{
  const d=operations as {project?:{start?:string};report?:{weeks?:Record<string,{ket?:unknown;note?:Record<string,{done?:unknown;next?:unknown}>}>}}|undefined;
  const wbs=logbookWbsOptions(operations),start=Date.parse(d?.project?.start??'');
  const result:LogbookDisplayEntry[]=[];
  for(const [key,data] of Object.entries(d?.report?.weeks??{})){
    const originWeek=Number(key);
    if(!Number.isInteger(originWeek)||originWeek<0||originWeek>week||!data)continue;
    const date=Number.isFinite(start)?new Date(start+originWeek*7*86400000).toISOString().slice(0,10):'';
    const note=legacyLogbookText(data.ket);
    if(note)result.push({id:'legacy-note:'+key,legacyKey:'note:'+key+':summary',date,activity:'Catatan mingguan lama',owner:'',result:note,type:'Aktivitas',originWeek,legacy:true});
    for(const [uid,value] of Object.entries(data.note??{})){
      const done=legacyLogbookText(value?.done),next=legacyLogbookText(value?.next);
      if(!done&&!next)continue;
      const option=wbs.find(row=>row.uid===uid);
      result.push({id:'legacy-note:'+key+':'+uid,legacyKey:'note:'+key+':wbs:'+encodeURIComponent(uid),date,activity:'Catatan WBS lama',owner:'',result:[...new Set([done,next].filter(Boolean))].join('\n'),followup:next,wbsUid:uid,wbsCode:option?.code,wbsName:option?.name,type:'Aktivitas',originWeek,legacy:true});
    }
  }
  return result;
}
export function projectedLegacyEntries(operations:Record<string,unknown>|undefined,week=600){
  return [...legacyIssueEntries(operations,week),...legacyNoteEntries(operations,week)];
}
export type LogbookProjectRecord={week:number;version:number;ownerId?:string;entries:LogbookDisplayEntry[];legacyDeleted?:string[]};
export function mergeLegacyProjections(operations:Record<string,unknown>|undefined,records:LogbookProjectRecord[],week=600){
  const suppressed=new Set(records.flatMap(record=>[...(record.legacyDeleted??[]),...record.entries.map(entry=>entry.legacyKey).filter((key):key is string=>!!key)]));
  return projectedLegacyEntries(operations,week).filter(entry=>!entry.legacyKey||!suppressed.has(entry.legacyKey));
}
export function logbookWeekForDate(date:string,start:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{4}-\d{2}-\d{2}$/.test(start))return undefined;
  const offset=(Date.parse(date+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/604800000;
  const week=Math.max(0,Math.floor(offset));
  return Number.isFinite(offset)&&offset>=0&&week<=600?week:undefined;
}