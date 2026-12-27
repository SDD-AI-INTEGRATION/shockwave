import {SafeDocumentLogo} from './safe-document-logo';
import { paperLayout } from './document-layout';
import { LayoutControls } from './layout-controls';
import { defaultLayout, type DocumentLayout } from '../../../packages/shared/document-layout';
import { logbookImage, rasterData } from '../../../packages/shared/document-workflow';
import { useDocumentLogo } from './document-branding';
import { Fragment, useRef, useState, type RefObject } from 'react';
import { sortedLogbook, type LogbookEntry } from '../../../packages/shared/logbook';
import { Button, dateLabel, Dialog, ErrorBox } from './ui';
import { DocumentPreview } from './document-workspace';
import { DocumentExport } from './document-export';

type GanttRow={id:string;code:string;name:string;weight:number;plan:(number|null)[];actual:(number|null)[]};
type GanttPhase={id:string;code:string;name:string;rows:GanttRow[]};
export type Metrics = {
  gantt?:GanttPhase[];reportedWeeks?:boolean[];
  dates:string[];plan:number[];actual:number[];week:number;weekDate?:string;notes?:string;noteImages?:string[];
  issues?:{id:string;description:string;status:string;owner:string}[];
  activities?:{name:string;weight:number;plan:number;actual:number}[];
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

export function WeeklyGantt({metrics,compact=false}:{metrics:Metrics;compact?:boolean}){
  const {gantt,dates,week,plan,actual,reportedWeeks}=metrics;
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
  if(!gantt?.length)return null;
  const blockSize=Math.max(1,dates.length);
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
    {blocks.map(columns=><div className="gantt-block" key={columns[0].index}>
      <div className="gantt-scroll" tabIndex={compact?undefined:0} role="region" aria-label="Linimasa Plan dan Aktual">
        <table className="gantt-table">
          <thead><tr><th scope="col">WBS</th><th scope="col">Aktivitas</th><th scope="col">Bobot</th><th scope="col">Progres</th>
            {columns.map(({date,index})=><th scope="col" key={index} className={index===week?'gantt-current':undefined}>
              <span className="gantt-week-label">W{index}</span><small>{date}</small>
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
              <strong>W{index}</strong><small>{label(plan[index]??0)} / {reportedWeeks?.[index]?label(actual[index]??0):'—'}</small>
            </td>)}
          </tr></tfoot>
        </table>
      </div>
    </div>)}
    <p><strong>Progres kumulatif berbobot W{week}</strong> · Plan {label(plan[week]??0)} · Aktual {latest===undefined?'—':label(latest)}
      {gap!==null&&' · Selisih '+format.format(gap)+' poin persentase'}</p>
  </section>;
}

export function WeeklyReportDocument({project,metrics,paper,entries=[],source,logo,layout}: {project:string;metrics:Metrics;paper:RefObject<HTMLElement>;entries?:LogbookEntry[];source?:string;logo?:string;layout?:DocumentLayout}){
  const operationsLogo=useDocumentLogo('operations');
  const {week,dates,plan,actual}=metrics;
  const noteImages=(metrics.noteImages??[]).filter(rasterData);
  const tasks=(metrics.gantt??[]).flatMap(phase=>phase.rows.map(row=>({
    id:row.id,name:row.name,weight:row.weight,planned:row.plan[week]??0,done:row.actual[week]??0,
    next:row.plan[week+1]??row.plan[week]??0,
  })));
  const work=tasks.length?tasks:(metrics.activities??[]).map((row,index)=>({
    id:String(index),name:row.name,weight:row.weight,planned:row.plan,done:row.actual,next:row.plan,
  }));
  const workTable=(rows:typeof work,empty:string)=><>{rows.length?<table><thead><tr><th>Aktivitas</th><th>Bobot</th><th>Rencana</th><th>Aktual</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}><td>{row.name}</td><td>{percent(row.weight)}</td><td>{percent(row.planned)}</td><td>{percent(row.done)}</td></tr>)}</tbody></table>:<p>{empty}</p>}</>;
  return <article ref={paper} className="paper weekly-paper weekly-landscape" {...paperLayout(layout??defaultLayout,true)}>
    <section className="weekly-report-page" data-document-fit-page><header className="document-letterhead">
      {layout?.showLogo!==false&&<SafeDocumentLogo logo={logo??operationsLogo} className="paper-logo" alt="Logo dokumen"/>}
      <h2>Detail Proyek</h2>
      <p><strong>{project}</strong></p>
      <p>Minggu {week} · {dates[week]||'—'}</p>
      {source&&<p>{source}</p>}
    </header>
    <dl className="weekly-report-kpi">
      <div><dt>Rencana</dt><dd>{percent(plan[week])}</dd></div>
      <div><dt>Aktual</dt><dd>{percent(actual[week])}</dd></div>
      <div><dt>{scheduleIndexLabel}</dt><dd>{index(plan[week],actual[week])}</dd></div>
    </dl>
    <section className="paper-section"><h3>Riwayat kemajuan</h3><table><thead><tr>{['Minggu','Periode','Rencana','Aktual',scheduleIndexLabel].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{lines(metrics).map(row=><tr key={row[0]}>{row.map((value,i)=><td key={i}>{value}</td>)}</tr>)}</tbody></table></section></section>
    <section className="weekly-report-page weekly-chart-page" data-document-page-break data-document-fit-page><h2>Kurva S</h2><WeeklyPreviewCurve metrics={metrics}/></section>
    <section className="weekly-report-page weekly-chart-page" data-document-page-break data-document-fit-page><h2>Gantt Chart Proyek</h2><WeeklyGantt metrics={metrics} compact/></section>
    <section className="weekly-report-page" data-document-page-break data-document-fit-page><h2>Work Completed</h2>{workTable(work.filter(row=>row.done>=100),'Belum ada pekerjaan yang selesai.')}</section>
    <section className="weekly-report-page" data-document-page-break data-document-fit-page><h2>Work Not Done Yet</h2>{workTable(work.filter(row=>row.done<100),'Tidak ada pekerjaan yang belum selesai.')}</section>
    <section className="weekly-report-page" data-document-page-break data-document-fit-page><h2>Work Planned Next Week</h2>{workTable(work.filter(row=>row.next>row.planned&&row.done<100),'Belum ada pekerjaan yang direncanakan untuk minggu berikutnya.')}</section>
    <section className="weekly-report-page" data-document-page-break data-document-fit-page><h2>Issue List</h2>
      {metrics.issues?.length?<table><thead><tr><th>ID</th><th>Kendala</th><th>Status</th><th>PIC</th></tr></thead><tbody>{metrics.issues.map(issue=><tr key={issue.id}><td>{issue.id}</td><td>{issue.description}</td><td>{issue.status}</td><td>{issue.owner||'—'}</td></tr>)}</tbody></table>:<p>Belum ada kendala tercatat.</p>}</section>
    <section className="weekly-report-page" data-document-page-break data-document-fit-page><h2>Notes</h2>
      {metrics.notes?<p className="pre-wrap">{metrics.notes}</p>:!noteImages.length&&<p>Belum ada catatan mingguan.</p>}
      {noteImages.map((src,i)=><img className="weekly-report-photo" key={i} src={src} alt={'Gambar catatan '+(i+1)}/>)}</section>
    <section className="weekly-report-page" data-document-page-break><h2>Log Book</h2>
      {entries.length>0?<>
      <table><thead><tr><th>Tanggal</th><th>Aktivitas</th><th>PIC</th><th>Hasil / catatan</th><th>Lampiran</th></tr></thead>
        <tbody>{sortedLogbook(entries).map(entry=><tr key={entry.id}><td>{dateLabel(entry.date)}</td><td>{entry.activity}</td><td>{entry.owner||'—'}</td><td>{entry.result||'—'}</td><td>{entry.files?.length?entry.files.map(file=>{
          const src=logbookImage(file.data);
          return <div className="weekly-log-attachment" key={file.id}>
            {src&&<img className="weekly-report-photo" src={src} alt={file.name}/>}
            <span>{file.name}</span>
          </div>;
        }):'—'}</td></tr>)}</tbody>
      </table>
      </>:<p>Belum ada catatan Log Book.</p>}</section>
  </article>;
}

export function WeeklyReportPreview({project,metrics,name,entries,close,layout,changeLayout}: {project:string;metrics:Metrics;name:string;entries:LogbookEntry[];close:()=>void;layout?:DocumentLayout;changeLayout:(layout:DocumentLayout)=>void}){
  const [error,setError]=useState('');
  const paper=useRef<HTMLElement>(null);
  return <Dialog title="Pratinjau laporan mingguan" className="landscape-preview-dialog" close={close}>
    <div className="dialog-content">
      {error&&<ErrorBox message={error}/>}
      <DocumentPreview landscape paper={paper} toolbar={<LayoutControls layout={layout} change={changeLayout}/>} actions={<DocumentExport paper={paper} name={name} onError={setError}/>}><WeeklyReportDocument layout={layout} project={project} metrics={metrics} paper={paper} entries={entries}/></DocumentPreview>
    </div>
    <div className="dialog-actions"><Button className="button" onClick={close}>Tutup</Button></div>
  </Dialog>;
}
