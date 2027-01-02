import {DialogContent as UiDialogContent} from './restyle-components';
import { useState } from 'react';
import { FileText } from 'lucide-react';
import type { ProjectRow } from '../../../packages/shared/domain';
import { LoadingArea, useLoadingList } from './loading-list';
import { matchesSettingsSearch, SettingsSearch } from './settings-search';
import { dateLabel, Dialog, Empty } from './ui';

type Plan={id:string;updated:string;data:Record<string,unknown>};
type Logbook={projectId:string;week:number;updated:string;entries:number};
export type OperationsArchiveLocation={projectId:string;week?:number};
type ArchiveItem=OperationsArchiveLocation & {updated:string;entries?:number};
type PlanContents={
  phases?:{items?:{actual?:Record<string,unknown>}[]}[];
  report?:{weeks?:Record<string,{note?:object;target?:object;manual?:unknown[];ket?:string}>;
    kendala?:{wk?:number|string}[]};
};

function recordedWeeks(data:Record<string,unknown>){
  const {phases,report}=data as PlanContents;
  const weeks=new Set<number>();
  const add=(key:string|number)=>{if(/^(0|[1-9]\d{0,2})$/.test(String(key)))weeks.add(Number(key))};
  for(const phase of Array.isArray(phases)?phases:[]){
    for(const row of Array.isArray(phase?.items)?phase.items:[]){
      for(const [key,value] of Object.entries(row?.actual??{}))if(value!=null&&value!=='')add(key);
    }
  }
  for(const [key,value] of Object.entries(report?.weeks??{})){
    if(value&&(Object.keys(value.note??{}).length||Object.keys(value.target??{}).length||
      value.manual?.length||typeof value.ket==='string'&&value.ket.trim()))add(key);
  }
  for(const issue of Array.isArray(report?.kendala)?report.kendala:[])if(issue)add(issue.wk??0);
  return weeks;
}

export function OperationsArchive({plans,projects,close,open}:{plans:Plan[];projects:ProjectRow[];
  close:()=>void;open:(item:OperationsArchiveLocation)=>void}){
  const [query,setQuery]=useState('');
  const {items:logbooks,loading,error,retry}=useLoadingList<Logbook>('/documents/logbook/archive-index');
  const visibleProjects=new Map(projects.map(project=>[project.id,project]));
  const planItems=plans.filter(plan=>visibleProjects.has(plan.id));
  const reports=new Map<string,ArchiveItem>();
  for(const plan of planItems){
    for(const week of recordedWeeks(plan.data))reports.set(plan.id+'/'+week,{projectId:plan.id,week,updated:plan.updated});
  }
  for(const log of logbooks){
    if(!visibleProjects.has(log.projectId)||!Number.isInteger(log.week)||log.week<0||log.entries===0)continue;
    const key=log.projectId+'/'+log.week;
    const previous=reports.get(key);
    reports.set(key,{projectId:log.projectId,week:log.week,updated:previous&&previous.updated>log.updated?previous.updated:log.updated,
      entries:log.entries});
  }
  const archive:ArchiveItem[]=[...planItems.map(plan=>({projectId:plan.id,updated:plan.updated})),...reports.values()];
  archive.sort((left,right)=>right.updated.localeCompare(left.updated)||(right.week??-1)-(left.week??-1));
  const label=(item:ArchiveItem)=>item.week===undefined?'Rencana kerja':'Laporan mingguan W'+item.week;
  const results=archive.filter(item=>{
    const project=visibleProjects.get(item.projectId);
    return matchesSettingsSearch(query,project?.code,project?.detail.name,project?.detail.customer,project?.detail.pm,
      label(item),item.week!==undefined?'Minggu '+item.week:undefined,item.updated.slice(0,10),dateLabel(item.updated,'short'));
  });
  return <Dialog title="Arsip operasional" restoreFocus close={close}>
    <UiDialogContent className="fields">
      <SettingsSearch label="Cari arsip operasional" placeholder="Cari proyek, nomor minggu, atau tanggal simpan"
        value={query} change={setQuery} count={results.length} total={archive.length}/>
      {(loading||error)&&<LoadingArea message="Memuat arsip logbook…" error={error} retry={retry}/>}
      {results.map(item=>{
        const project=visibleProjects.get(item.projectId);
        return <div key={item.projectId+'/'+(item.week??'plan')} className="history-row">
          <button type="button" className="table-link" onClick={()=>open(item)}>
            <FileText size={16}/> {project?.detail.name} · {label(item)}
            <small className="block muted">{[project?.code,dateLabel(item.updated,'short'),item.entries&&item.entries+' catatan logbook'].filter(Boolean).join(' · ')}</small>
          </button>
        </div>;
      })}
      {!loading&&!error&&!results.length&&<Empty>{query.trim()?'Arsip tidak ditemukan.':'Belum ada arsip Operasional.'}</Empty>}
    </UiDialogContent>
  </Dialog>;
}
