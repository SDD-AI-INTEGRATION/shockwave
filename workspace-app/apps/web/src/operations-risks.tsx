import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent} from './restyle-components';
import {useState} from 'react';
import {ChevronRight,Eye,TriangleAlert} from 'lucide-react';
import {LoadingArea,useLoadingList} from './loading-list';
import {normalizeRiskImpacts,riskLevel,riskTone,type Risk} from './risk-register';
import {Button,Dialog,Pill,dateLabel} from './ui';
import {riskLevels} from '../../../packages/shared/risk-register';

type Register={id:string;projectId:string;number:string|null;date:string|null;updated:string;issued:boolean;risks:Risk[]};
const filters=['Semua',...riskLevels.slice().reverse()];
const rank=(risk:Risk)=>riskLevels.indexOf(riskLevel(risk));
const impact=(risk:Risk)=>normalizeRiskImpacts(risk.impacts).join(', ')||'—';
const label=(doc:Register)=>[doc.issued?'Terbit':'Draf',doc.number,dateLabel(doc.date||doc.updated.slice(0,10))].filter(Boolean).join(' · ');

export function OperationsRisks({projectId,projectName}:{projectId:string;projectName:string}){
  const {items,loading,error,retry}=useLoadingList<Register>('/documents/risk/by-project/'+encodeURIComponent(projectId));
  const [selected,select]=useState('');
  const docs=items.filter(doc=>doc.projectId===projectId);
  const doc=docs.find(item=>item.id===selected)??docs[0];
  return <UiCard layout="existing" className="panel ops-risks" aria-label="Daftar risiko proyek">
    <UiCardHeader as="div" layout="existing" className="table-heading spaced">
      <h2><TriangleAlert size={18} aria-hidden="true"/> Daftar risiko <small className="muted"><Eye size={14} aria-hidden="true"/> Hanya baca</small></h2>
      {docs.length>1?<select data-slot="select" aria-label="Pilih daftar risiko" value={doc.id} onChange={event=>select(event.target.value)}>
        {docs.map(item=><option key={item.id} value={item.id}>{label(item)}</option>)}
      </select>:doc&&<span className="muted">{label(doc)}</span>}
    </UiCardHeader>
    <UiCardContent layout="existing">{loading||error?<LoadingArea message="Memuat daftar risiko…" error={error} retry={retry}/>:
      doc?<RiskList key={doc.id} doc={doc} projectName={projectName}/>:<p className="padded muted">Belum ada daftar risiko untuk proyek ini.</p>}</UiCardContent>
  </UiCard>;
}

function RiskList({doc,projectName}:{doc:Register;projectName:string}){
  const [filter,setFilter]=useState('Semua');
  const [all,setAll]=useState(false);
  const [detail,setDetail]=useState<Risk>();
  const rows=doc.risks.filter(row=>row.description.trim()).sort((a,b)=>rank(b)-rank(a));
  const filtered=filter==='Semua'?rows:rows.filter(row=>riskLevel(row)===filter);
  if(!rows.length)return <p className="padded muted">Belum ada risiko yang dicatat.</p>;
  return <>
    <div className="ops-filters" role="group" aria-label="Filter tingkat risiko">
      {filters.map(level=>{
        const count=level==='Semua'?rows.length:rows.filter(row=>riskLevel(row)===level).length;
        return <Button key={level} className="button" aria-pressed={filter===level} onClick={()=>{setFilter(level);setAll(false)}}>
          {level} ({count})
        </Button>;
      })}
    </div>
    <div className="ops-risk-row ops-risk-labels" aria-hidden="true"><span>Tingkat</span><span>Deskripsi risiko</span><span>Dampak</span><span>Respons risiko</span></div>
    {(all?filtered:filtered.slice(0,3)).map(row=><button key={row.id} type="button" className="ops-risk-row" onClick={()=>setDetail(row)}>
      <Pill tone={riskTone(riskLevel(row))} dot>{riskLevel(row)}</Pill>
      <strong>{row.description}</strong><span>{impact(row)}</span><span>{row.response||'—'}</span><ChevronRight size={16} aria-hidden="true"/>
    </button>)}
    {!filtered.length&&<p className="padded muted" role="status">Tidak ada risiko pada tingkat ini.</p>}
    {filtered.length>3&&<div className="ops-more"><Button className="button" aria-expanded={all} onClick={()=>setAll(!all)}>
      {all?'Ringkas risiko':'Lihat semua risiko ('+filtered.length+')'}
    </Button></div>}
    {detail&&<Dialog title="Detail risiko" className="ops-risk-dialog" headingDetails={<p className="muted">{projectName} · {label(doc)}</p>} restoreFocus close={()=>setDetail(undefined)}>
      <UiDialogContent className="fields">
        <Pill tone={riskTone(riskLevel(detail))} dot>{riskLevel(detail)}</Pill>
        <h3 className="pre-wrap">{detail.description}</h3>
        <dl className="detail-grid">
          <div><dt>Dampak</dt><dd>{impact(detail)}</dd></div>
          <div><dt>Keparahan</dt><dd>{detail.severity}</dd></div>
          <div><dt>Probabilitas</dt><dd>{detail.probability}</dd></div>
        </dl>
        <h3>Respons risiko</h3><p className="pre-wrap">{detail.response||'—'}</p>
      </UiDialogContent>
    </Dialog>}
  </>;
}
