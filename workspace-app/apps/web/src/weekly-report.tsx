import {DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import {SafeDocumentLogo} from './safe-document-logo';
import { paperLayout } from './document-layout';
import './weekly-report-paper.css';
import { defaultLayout, type DocumentLayout } from '../../../packages/shared/document-layout';
import { logbookImage } from '../../../packages/shared/document-workflow';
import { useDocumentLogo } from './document-branding';
import { Fragment, useRef, useState, type RefObject } from 'react';
import type {WeeklyNotes} from '../../../packages/shared/domain';
import { type LogbookDisplayEntry } from '../../../packages/shared/logbook';
import { Button, dateLabel, Dialog, ErrorBox } from './ui';
import { DocumentPreview } from './document-workspace';
import { DocumentExport, buildDocumentPdf } from './document-export';
const buildWeeklyScreenPreview=(element:HTMLElement,name:string)=>buildDocumentPdf(element,name,'weekly-lesson-preview');

type GanttRow={id:string;code:string;name:string;weight:number;plan:(number|null)[];actual:(number|null)[]};
type GanttPhase={id:string;code:string;name:string;rows:GanttRow[]};
export type Metrics = {
  gantt?:GanttPhase[];reportedWeeks?:boolean[];unavailableReason?:string;
  dates:string[];plan:number[];actual:number[];week:number;weekDate?:string;notes?:string;noteImages?:string[];
  issues?:{id:string;description:string;status:string;owner:string}[];
  activities?:{code?:string;name:string;weight:number;plan:number;actual:number;previous?:number|null;workNote?:string}[];
};
const percent=(value:number|undefined)=>value===undefined?'—':value.toFixed(1)+'%';
function scheduleIndex(plan:number|undefined,actual:number|undefined){
  if(plan===undefined||plan<=0||actual===undefined)return undefined;
  const ratio=actual/plan;
  return Number.isFinite(ratio)?ratio:undefined;
}
const index=(plan:number|undefined,actual:number|undefined)=>scheduleIndex(plan,actual)?.toFixed(3)??'—';
const scheduleIndexLabel='Schedule Index';
function lines(metrics:Metrics){
  return metrics.dates.slice(0,metrics.week+1).map((date,week)=>[
    'W'+week, date, percent(metrics.plan[week]),percent(metrics.actual[week]),index(metrics.plan[week],metrics.actual[week]),
  ]);
}

function WeeklyPreviewCurve({metrics}: {metrics:Metrics}){
  const width=542, height=105, top=34;
  const spi=Array.from({length:metrics.dates.length},(_,week)=>{
    const ratio=scheduleIndex(metrics.plan[week],metrics.actual[week]);
    return ratio===undefined?undefined:ratio*100;
  });
  const max=Math.max(100,...metrics.plan,...metrics.actual,...spi.map(value=>value??0));
  const y=(value:number)=>top+height-height*value/max;
  const series=[{name:'Rencana',values:metrics.plan,color:'#2656df'},{name:'Aktual',values:metrics.actual,color:'#138e82'}];
  const count=Math.max(metrics.plan.length,metrics.actual.length);
  const perChart=Math.max(1,count);
  const segments=[0];
  return <figure className="weekly-preview-chart">
    {segments.map(from=>{
      const to=Math.min(count,from+perChart);
      const x=(offset:number)=>24+width*offset/Math.max(1,to-from-1);
      return <svg key={from} viewBox="0 0 590 169" role="img" aria-label={`Kurva S minggu ${from} sampai ${to-1}`}>
        <path d={`M24 ${top}V${top+height}H566`} stroke="#dce3ef" fill="none"/>
        {Array.from({length:to-from},(_,i)=><text key={i} x={x(i)} y={top+height+24} textAnchor="middle" fontSize="8" fill="#596987">W{from+i}</text>)}
        {series.map(({name,values,color})=>{
          const data=values.slice(from,to);
          return <g key={name}>
            <polyline fill="none" stroke={color} strokeWidth="2" points={data.map((value,i)=>x(i)+','+y(value)).join(' ')}/>
            {data.map((value,i)=><g key={i}><circle cx={x(i)} cy={y(value)} r="2.6" fill={color}/><text x={x(i)} y={y(value)+(name==='Aktual'?11:-6)} textAnchor="middle" fontSize="8" fill={color}>{value.toFixed(1)}%</text></g>)}
          </g>;
        })}
        <g fill="#a36516">
          <path fill="none" stroke="#a36516" strokeWidth="2" strokeDasharray="5 3" d={spi.slice(from,to).map((value,i)=>
            value===undefined?'':(i>0&&spi[from+i-1]!==undefined?'L':'M')+x(i)+' '+y(value)).join(' ')}/>
          {spi.slice(from,to).map((value,i)=>{
            if(value===undefined)return null;
            const week=from+i;
            const pointY=y(value);
            const abovePoint=pointY-8;
            const otherLabels=[y(metrics.plan[week])-6,y(metrics.actual[week])+11];
            const labelY=Math.min(abovePoint,...otherLabels.filter(label=>Math.abs(label-abovePoint)<11).map(label=>label-11));
            return <g key={week} className="weekly-schedule-index-point">
              <circle cx={x(i)} cy={pointY} r="2.6">
                <title>{scheduleIndexLabel+' W'+week+' · '+index(metrics.plan[week],metrics.actual[week])}</title>
              </circle>
              <text x={x(i)} y={labelY} textAnchor="middle" fontSize="10" fontWeight="700">{Number(value.toFixed(1))}%</text>
            </g>;
          })}
        </g>
      </svg>;
    })}
    <figcaption><span>Rencana</span>{' · '}<span>Aktual</span>{' · '}<span>{scheduleIndexLabel}</span></figcaption>
  </figure>;
}

function activityProgress(rows:GanttRow[],type:'plan'|'actual',weeks:number,weight:number){
  const last=rows.map(()=>0);
  return Array.from({length:weeks},(_,week)=>{
    let reported=false;
    let total=0;
    rows.forEach((row,index)=>{
      const value=row[type][week];
      if(value!=null){reported=true;last[index]=value}
      total+=row.weight*last[index];
    });
    return reported&&weight>0?total/weight:null;
  });
}

function shortGanttDate(date:string){
  const match=/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(date.trim());
  if(match){
    const names=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const alias:Record<string,string>={mei:'may',agu:'aug',okt:'oct',des:'dec'};
    const key=match[2].toLowerCase(), month=names.indexOf(alias[key]??key)+1;
    if(month>0)return String(Number(match[1])).padStart(2,'0')+'/'+String(month).padStart(2,'0')+'/'+match[3].slice(-2);
  }
  const iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(iso)return iso[3]+'/'+iso[2]+'/'+iso[1].slice(-2);
  return date.replace(/\b(\d{2})(\d{2})$/,'$2');
}

export function WeeklyGantt({metrics,compact=false}:{metrics:Metrics;compact?:boolean}){
  const {gantt,dates,week,plan,actual,reportedWeeks}=metrics;
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
  if(!gantt?.length)return null;
  const blockSize=Math.max(1,compact?Math.min(16,dates.length):dates.length);
  const blocks=Array.from({length:Math.ceil(dates.length/blockSize)},(_,block)=>
    dates.slice(block*blockSize,(block+1)*blockSize).map((date,index)=>({date,index:block*blockSize+index})));
  const format=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
  const label=(value:number)=>format.format(value);
  const latest=reportedWeeks?.[week]?actual[week]:undefined;
  const gap=latest===undefined?null:latest-(plan[week]??0);

  const activities=gantt.map(phase=>{
    const weight=phase.rows.reduce((sum,row)=>sum+row.weight,0);
    const plan=activityProgress(phase.rows,'plan',dates.length,weight);
    const actual=activityProgress(phase.rows,'actual',dates.length,weight);
    return {...phase,weight,plan,actual,firstComplete:actual.indexOf(100)};
  });
  return <section className={'weekly-gantt '+(compact?'paper-section gantt-compact':'panel padded')}>
    <h3>Gantt Chart Proyek</h3>
    <p>Progres kumulatif per aktivitas. Angka menunjukkan persentase. Sel aktual kosong berarti belum ada laporan untuk minggu tersebut.</p>
    <div className="gantt-legend"><span className="gantt-plan">Plan</span><span className="gantt-actual">Aktual</span></div>
    {blocks.map(columns=><div className="gantt-block" key={columns[0].index} data-document-page-break={compact&&columns[0].index>0?true:undefined}>
      <div className="gantt-scroll" tabIndex={compact?undefined:0} role="region" aria-label="Linimasa Plan dan Aktual">
        <table className="gantt-table">
          <thead><tr><th scope="col">WBS</th><th scope="col">Aktivitas</th><th scope="col">Bobot</th><th scope="col">Progres</th>
            {columns.map(({date,index})=><th scope="col" key={index} className={index===week?'gantt-current':undefined}>
              <span className="gantt-week-label">W{index}</span><small className="gantt-week-date" title={date}>{shortGanttDate(date)}</small>
            </th>)}
          </tr></thead>
          <tbody>{activities.map(phase=>{
            const open=expanded.has(phase.id);
            return <Fragment key={phase.id}>
            {(['plan','actual'] as const).map((type,line)=><tr className="gantt-phase" key={type}>
              {line===0?<><th scope="row">{phase.code}</th><td>{phase.name}
                {!compact&&phase.rows.length>0&&<button type="button" className="table-link gantt-detail" aria-expanded={open}
                  aria-label={(open?'Tutup detail ':'Buka detail ')+phase.name} onClick={()=>setExpanded(previous=>{
                    const next=new Set(previous);
                    if(next.has(phase.id))next.delete(phase.id);else next.add(phase.id);
                    return next;
                  })}>{open?'Tutup detail':'Detail'}</button>}</td><td>{label(phase.weight)}</td></>:<><td/><td/><td/></>}
              <td>{type==='plan'?'Plan':'Aktual'}</td>
              {columns.map(({index})=>{
                const value=phase[type][index];
                const carry=type==='actual'&&value===100&&phase.firstComplete>=0&&index>phase.firstComplete;
                return <td key={index} className={index===week?'gantt-current':undefined}>
                  {value!==null&&<span className={carry?'gantt-completed':value===0?'gantt-zero':type==='plan'?'gantt-plan':'gantt-actual'}>{label(value)}</span>}
                </td>;
              })}
            </tr>)}
            {open&&phase.rows.map(row=>{
              const firstComplete=row.actual.indexOf(100);
              return <Fragment key={row.id}>
              {(['plan','actual'] as const).map((type,line)=><tr key={type}>
                {line===0?<><th scope="row">{row.code}</th><td className="gantt-activity">{row.name}</td><td>{label(row.weight)}</td></>:<><td/><td/><td/></>}
                <td>{type==='plan'?'Plan':'Aktual'}</td>
                {columns.map(({index})=>{
                  const progress=row[type][index];
                  const carry=type==='actual'&&progress===100&&firstComplete>=0&&index>firstComplete;
                  return <td key={index} className={index===week?'gantt-current':undefined}>
                    {progress!=null&&<span className={carry?'gantt-completed':progress===0?'gantt-zero':type==='plan'?'gantt-plan':'gantt-actual'} data-progress={progress>=100?'complete':progress>66?'high':progress>33?'medium':'low'}>{label(progress)}</span>}
                  </td>;
                })}
              </tr>)}
            </Fragment>})}
          </Fragment>})}</tbody>
          <tfoot><tr className="gantt-cumulative-row"><th colSpan={4} scope="row">Progres kumulatif berbobot</th>
            {columns.map(({index})=><td key={index} className={index===week?'gantt-current':undefined}>
              <div className="gantt-bars"><span className="gantt-plan" title={'Plan '+label(plan[index]??0)} style={{height:(plan[index]??0)+'%'}}/>
                {reportedWeeks?.[index]&&<span className="gantt-actual" title={'Aktual '+label(actual[index]??0)} style={{height:(actual[index]??0)+'%'}}/>}</div>
              <strong className="gantt-total-week">W{index}</strong><small className="gantt-total-values"><span title="Rencana" aria-label={'Rencana '+label(plan[index]??0)}>{label(plan[index]??0)}</span><span title="Aktual" aria-label={'Aktual '+(reportedWeeks?.[index]?label(actual[index]??0):'belum tersedia')}>{reportedWeeks?.[index]?label(actual[index]??0):'-'}</span></small>
            </td>)}
          </tr></tfoot>
        </table>
      </div>
    </div>)}
    <p><strong>Progres kumulatif berbobot W{week}</strong> · Plan {label(plan[week]??0)} · Aktual {latest===undefined?'—':label(latest)}
      {gap!==null&&' · Selisih '+format.format(gap)+' poin persentase'}</p>
  </section>;
}

export function WeeklyReportDocument({project,metrics,paper,entries=[],source,logo,layout,projectNotes}: {project:string;metrics:Metrics;paper:RefObject<HTMLElement>;entries?:LogbookDisplayEntry[];source?:string;logo?:string;layout?:DocumentLayout;projectNotes?:WeeklyNotes}){
  const operationsLogo=useDocumentLogo('operations');
  const fixedLayout:DocumentLayout={...defaultLayout,font:'Arial',size:10,margin:10,showLogo:layout?.showLogo??true};
  const {week,dates,plan,actual}=metrics;
  const tasks=(metrics.gantt??[]).flatMap(phase=>phase.rows.map(row=>({
    id:row.id,name:row.name,weight:row.weight,planned:row.plan[week]??0,done:row.actual[week]??0,
    next:row.plan[week+1]??row.plan[week]??0,
  })));
  const work=tasks.length?tasks:(metrics.activities??[]).map((row,index)=>({
    id:String(index),name:row.name,weight:row.weight,planned:row.plan,done:row.actual,next:row.plan,
  }));
  const workTable=(rows:typeof work,empty:string)=><>{rows.length?<table className="weekly-work-table"><colgroup><col style={{width:"55%"}}/><col style={{width:"15%"}}/><col style={{width:"15%"}}/><col style={{width:"15%"}}/></colgroup><thead><tr><th>Aktivitas</th><th>Bobot</th><th>Rencana</th><th>Aktual</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}><td>{row.name}</td><td>{percent(row.weight)}</td><td>{percent(row.planned)}</td><td>{percent(row.done)}</td></tr>)}</tbody></table>:<p>{empty}</p>}</>;
  const header=(title:string)=><header className="document-letterhead weekly-report-header">
      {fixedLayout.showLogo&&<SafeDocumentLogo logo={logo??operationsLogo} className="paper-logo" alt="Logo dokumen"/>}
      <h2>{title}</h2><p className="document-number">W{week} · {dates[week]||'-'}</p>
    </header>;
  const sectionTitle=(title:string)=><h3 className="weekly-section-heading">{title}</h3>;
  return <article ref={paper} className="paper document-paper weekly-paper weekly-landscape weekly-standard-paper" {...paperLayout(fixedLayout,true)}>
    <section className="weekly-report-page">{header('LAPORAN MINGGUAN')}
      {sectionTitle('Detail Proyek')}
      <table className="weekly-report-identities"><colgroup><col style={{width:"25%"}}/><col style={{width:"75%"}}/></colgroup><tbody>
        <tr><th scope="row">Nama Proyek</th><td>{project}</td></tr>
        <tr><th scope="row">Minggu Laporan</th><td>W{week} · {dates[week]||'-'}</td></tr>
        {source&&<tr><th scope="row">Sumber</th><td>{source}</td></tr>}
      </tbody></table>
    {metrics.unavailableReason?<p className="source-note">{metrics.unavailableReason}</p>:<><dl className="weekly-report-kpi">
      <div><dt>Rencana</dt><dd>{percent(plan[week])}</dd></div>
      <div><dt>Aktual</dt><dd>{percent(actual[week])}</dd></div>
      <div><dt>{scheduleIndexLabel}</dt><dd>{index(plan[week],actual[week])}</dd></div>
    </dl>
    <section className="paper-section">{sectionTitle('Riwayat Kemajuan')}<table className="weekly-history-table"><thead><tr>{['Minggu','Periode','Rencana','Aktual',scheduleIndexLabel].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{lines(metrics).map(row=><tr key={row[0]}>{row.map((value,i)=><td key={i}>{value}</td>)}</tr>)}</tbody></table></section></>}</section>
    {!metrics.unavailableReason&&<><section className="weekly-report-page weekly-chart-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Kurva S')}<WeeklyPreviewCurve metrics={metrics}/></section>
    {Boolean(metrics.activities?.length)&&<section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Progres Aktivitas')}<table className="weekly-activity-table"><colgroup>{[6,25,9,12,13,12,23].map((width,i)=><col key={i} style={{width:width+"%"}}/>)}</colgroup><thead><tr><th>No.</th><th>Aktivitas</th><th>Bobot</th><th>Rencana Kerja</th><th>Aktual Minggu Lalu</th><th>Persentase Selesai</th><th>Catatan Pekerjaan</th></tr></thead><tbody>{metrics.activities?.map((row,i)=><tr key={row.code??i}><td>{row.code??i+1}</td><td>{row.name}</td><td>{percent(row.weight)}</td><td>{percent(row.plan)}</td><td>{row.previous==null?'-':percent(row.previous)}</td><td>{percent(row.actual)}</td><td className="pre-wrap">{row.workNote||'-'}</td></tr>)}</tbody></table></section>}
    <section className="weekly-report-page weekly-chart-page" data-document-page-break>{header('LAPORAN MINGGUAN')}<WeeklyGantt metrics={metrics} compact/></section>
    <section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Pekerjaan Selesai')}{workTable(work.filter(row=>row.done>=100),'Belum ada pekerjaan yang selesai.')}</section>
    <section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Pekerjaan Belum Selesai')}{workTable(work.filter(row=>row.done<100),'Tidak ada pekerjaan yang belum selesai.')}</section>
    <section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Rencana Pekerjaan Minggu Berikutnya')}{workTable(work.filter(row=>row.next>row.planned&&row.done<100),'Belum ada pekerjaan yang direncanakan untuk minggu berikutnya.')}</section></>}
    {projectNotes&&<section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Keterangan Detail Proyek')}<p>Informasi terkini dari Detail Proyek.</p>
      <table className="weekly-report-identities"><colgroup><col style={{width:'25%'}}/><col style={{width:'75%'}}/></colgroup><tbody><tr><th scope="row">Keterangan Minggu Lalu</th><td className="pre-wrap">{projectNotes.lastWeek||'-'}</td></tr><tr><th scope="row">Keterangan Minggu Ini</th><td className="pre-wrap">{projectNotes.currentWeek||'-'}</td></tr></tbody></table>
    </section>}
    <section className="weekly-report-page" data-document-page-break>{header('LAPORAN MINGGUAN')}{sectionTitle('Log Book')}
      {entries.length>0?<>
      <table className="weekly-logbook-table" style={{tableLayout:"fixed",width:"100%",overflowWrap:"anywhere"}}><colgroup>{[13,24,18,30,15].map((width,i)=><col key={i} style={{width:width+"%"}}/>)}</colgroup><thead><tr><th>Tanggal</th><th>Aktivitas</th><th>WBS Terkait</th><th>Catatan</th><th>Lampiran File</th></tr></thead>
        <tbody>{entries.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(entry=><tr key={(entry.originWeek??week)+":"+entry.id}><td>{entry.date?dateLabel(entry.date):"-"}{entry.originWeek!==undefined&&entry.originWeek!==week&&<><br/>W{entry.originWeek}</>}</td><td>{entry.activity}{entry.legacy&&<><br/>Arsip lama</>}</td><td>{[entry.wbsCode,entry.wbsName].filter(Boolean).join(' - ')||entry.wbsUid||'-'}</td><td className="pre-wrap">{[...new Set([entry.result,entry.followup].filter(Boolean))].join('\n')||'-'}</td><td>{(entry.files??entry.fileRefs??[]).length?(entry.files??entry.fileRefs??[]).map(file=>{
          const src = (('data' in file) && typeof file.data === 'string') ? logbookImage(file.data) : undefined;
          return <div className="weekly-log-attachment" key={file.id}>
            {src&&<img className="weekly-report-photo" src={src} alt={file.name}/>}
            <span>{file.name}</span>
          </div>;
        }):'—'}</td></tr>)}</tbody></table>
      </>:<p>Belum ada catatan Log Book.</p>}</section>
  </article>;
}

export function WeeklyReportPreview({project,metrics,name,entries,close,layout,changeLayout,projectNotes}: {project:string;metrics:Metrics;name:string;entries:LogbookDisplayEntry[];close:()=>void;layout?:DocumentLayout;changeLayout:(layout:DocumentLayout)=>void;projectNotes?:WeeklyNotes}){
  const [error,setError]=useState('');
  const paper=useRef<HTMLElement>(null);
  return <Dialog title="Pratinjau laporan mingguan" className="landscape-preview-dialog" close={close}>
    <UiDialogContent className="">
      {error&&<ErrorBox message={error}/>}
      <DocumentPreview landscape paper={paper} pdfBuilder={buildWeeklyScreenPreview} toolbar={<label className="check"><input data-slot="checkbox" type="checkbox" checked={layout?.showLogo??false} onChange={e=>changeLayout({...defaultLayout,...layout,showLogo:e.target.checked})}/> Tampilkan Logo</label>} actions={<DocumentExport paper={paper} name={name} onError={setError}/>}><WeeklyReportDocument layout={layout} project={project} metrics={metrics} paper={paper} entries={entries} projectNotes={projectNotes}/></DocumentPreview>
    </UiDialogContent>
    <UiDialogFooter className=""><Button className="button" onClick={close}>Tutup</Button></UiDialogFooter>
  </Dialog>;
}
