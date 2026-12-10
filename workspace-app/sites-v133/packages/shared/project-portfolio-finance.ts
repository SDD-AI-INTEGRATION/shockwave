import type { ProjectRow } from './domain';
import { projectDataMoneyUnit, sourceText, workbookAmount } from './workbook-migration';

export const projectInvoiceMonths = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
export const reportMonth = 10;
export const riskNames = ['Merah','Kuning','Hijau','BAU'];
const millions = (n:number)=>n*projectDataMoneyUnit;
const monthly = (...entries:[number,number][])=>projectInvoiceMonths.map((_,i)=>millions(entries.find(([month])=>month===i)?.[1]??0));
const demoData:Record<string,{contract:number;actual:number;division:string;owner:string;billing:string;docs:string;months:number[]}> = {
  P001:{contract:280,actual:240,division:'Solusi Digital',owner:'Delivery',billing:'Y',docs:'PKS',months:monthly([9,10],[10,20],[11,10])},
  P002:{contract:200,actual:160,division:'Infrastruktur',owner:'Delivery',billing:'Y',docs:'SPK',months:monthly([5,10],[10,30])},
  P003:{contract:210,actual:160,division:'Layanan Terkelola',owner:'Operasional',billing:'N',docs:'PKS',months:monthly([3,20],[11,30])},
  P004:{contract:180,actual:125,division:'Infrastruktur',owner:'Delivery',billing:'Y',docs:'LKP',months:monthly([7,15],[10,20],[11,20])},
  P005:{contract:220,actual:170,division:'Layanan Terkelola',owner:'Operasional',billing:'Y',docs:'PKS',months:monthly([8,25],[10,25])},
  P006:{contract:170,actual:150,division:'Infrastruktur',owner:'Operasional',billing:'Y',docs:'PKS',months:monthly([1,20])},
  P007:{contract:230,actual:190,division:'Solusi Digital',owner:'Delivery',billing:'Y',docs:'PKS',months:monthly([0,5],[10,20],[11,15])},
  P008:{contract:170,actual:145,division:'Layanan Terkelola',owner:'Operasional',billing:'N',docs:'SPK',months:monthly([9,10],[11,15])},
  P009:{contract:80,actual:100,division:'Solusi Digital',owner:'Delivery',billing:'Y',docs:'LKP',months:monthly()},
};

export function previewFinance(project:ProjectRow) {
  const source=project.migrationSource;
  if(source){
    const contract=workbookAmount(source,10);
    const actual=workbookAmount(source,11);
    if(contract===null||actual===null)return undefined;
    return {contract,actual,division:sourceText(source.values[5]),owner:sourceText(source.values[29]),
      billing:sourceText(source.values[25]),docs:sourceText(source.values[26]),months:projectInvoiceMonths.map((_,i)=>workbookAmount(source,i+12)??0)};
  }
  const entry = demoData[project.id];
  if (!entry || project.entrySource) return undefined;
  return {...entry,contract:millions(entry.contract),actual:millions(entry.actual)};
}

export function projectInvoiceAmount(project:ProjectRow,index:number) {
  return project.migrationSource
    ? workbookAmount(project.migrationSource,index+12)
    : previewFinance(project)?.months[index]??null;
}

export function collectionConclusion(project:ProjectRow) {
  if(project.migrationSource){
    const value=sourceText(project.migrationSource.values[30]).trim();
    if(!value||/^(?:tanpa conclusion|tidak ada conclusion|bau|business as usual|[—–-])$/i.test(value))return riskNames[3];
    return riskNames.find(risk=>risk.toLowerCase()===value.toLowerCase())??value;
  }
  const entry = previewFinance(project);
  if (!entry) return '—';
  if (project.status==='Selesai') return riskNames[3];
  if (entry.billing==='N') return riskNames[0];
  const oldest = entry.months.findIndex((value,index)=>index<=reportMonth && value!==0);
  if (oldest<0) return riskNames[3];
  const age=reportMonth-oldest;
  return age>6 ? riskNames[0] : age>=4 ? riskNames[1] : riskNames[2];
}
