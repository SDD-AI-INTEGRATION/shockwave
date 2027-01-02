import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import { NavIcon } from './nav-icon';
import { riskLevels } from '../../../packages/shared/risk-register';
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Checkbox, FormField, Select, Textarea } from './form-controls';
import { Button, Empty, Pill } from './ui';
import { DocumentEditorFooter } from './document-workspace';

export type Risk = {id:string;description:string;impacts:string[];severity:string;probability:string;response:string};
type RiskFilter = Pick<Risk,'severity'|'probability'>;
const levels:readonly string[]=riskLevels;
const impactOptions=['Lingkup','Waktu','Biaya'];

export const emptyRisk=():Risk=>({id:'',description:'',impacts:[],severity:'Sedang',probability:'Sedang',response:''});

export function normalizeRiskImpacts(impacts:string[]) {
  let hasCost=false;
  return impacts.flatMap(value=>{
    if(value!=='Budget'&&value!=='Biaya')return [value];
    if(hasCost)return [];
    hasCost=true;
    return ['Biaya'];
  });
}

export function riskChanged(original:Risk,current:Risk){
  return original.description!==current.description||original.response!==current.response||
    original.severity!==current.severity||original.probability!==current.probability||
    JSON.stringify([...original.impacts].sort())!==JSON.stringify([...current.impacts].sort());
}

const score=(severity:string,probability:string)=>levels.indexOf(severity)+levels.indexOf(probability);
export const riskLevel=({severity,probability}:RiskFilter)=>{
  const value=score(severity,probability);
  return value===4?'Tinggi':value>=2?'Sedang':'Rendah';
};
export const riskTone=(level:string)=>level==='Tinggi'?'red':level==='Sedang'?'amber':'green';

const riskCount=(risks:Risk[],severity:string,probability:string)=>
  risks.filter(risk=>risk.severity===severity&&risk.probability===probability).length;

export function RiskMapDocument({risks}:{risks:Risk[]}){
  return <section className="risk-paper-map">
    <h3>Peta risiko</h3>
    <p>Keparahan per baris · probabilitas per kolom</p>
    <table>
      <thead><tr><th scope="col">Keparahan / Probabilitas</th>{levels.map(level=><th key={level} scope="col">{level}</th>)}</tr></thead>
      <tbody>{[...levels].reverse().map(severity=><tr key={severity}><th scope="row">{severity}</th>
        {levels.map(probability=>{
          const tone=riskTone(riskLevel({severity,probability}));
          return <td key={probability} className={'risk-map-print-'+tone}><span className={'pill-'+tone}>{riskCount(risks,severity,probability)}</span></td>;
        })}
      </tr>)}</tbody>
    </table>
  </section>;
}

type RiskMapProps={risks:Risk[];filter:RiskFilter|null;changeFilter:(filter:RiskFilter|null)=>void;highlight:(id:string)=>void;openRisk:(risk:Risk)=>void;embedded?:boolean};
export function RiskMap({risks,filter,changeFilter,highlight,openRisk,embedded=false}:RiskMapProps){
  const entries=new Map<string,{risk:Risk;number:number}[]>();
  risks.forEach((risk,index)=>{
    const key=risk.severity+'/'+risk.probability;
    const cell=entries.get(key)??[];
    cell.push({risk,number:index+1});
    entries.set(key,cell);
  });
  return <UiCard layout="existing" className={embedded?'risk-map-embedded':'panel padded'} aria-labelledby="risk-map-title">
      <UiCardHeader as="div" layout="existing" className="split risk-table-heading">
        <h2 id="risk-map-title">Peta risiko</h2>
        <small className="muted">Pilih sel untuk memfilter atau nomor untuk membuka risiko.</small>
      </UiCardHeader>
      <UiCardContent layout="existing"><div className="risk-map"><span className="risk-map-column-label muted">Probabilitas</span>
        <span className="muted">Keparahan</span>{levels.map(level=><strong key={level}>{level}</strong>)}
        {[...levels].reverse().map(severity=><div className="risk-map-row" key={severity}><strong>{severity}</strong>
          {levels.map(probability=>{
            const cell=entries.get(severity+'/'+probability)??[];
            const selected=filter?.severity===severity&&filter.probability===probability;
            const toggleFilter=()=>changeFilter(selected?null:{severity,probability});
            return <div role="group" className={'risk-cell risk-'+score(severity,probability)} key={probability}
              data-selected={selected||undefined} aria-label={'Keparahan '+severity+', probabilitas '+probability}
              onClick={event=>{if(!(event.target as HTMLElement).closest('button,.risk-markers'))toggleFilter()}}>
              <button className="risk-cell-filter" type="button" aria-pressed={selected}
                aria-label={`Filter keparahan ${severity}, probabilitas ${probability} · ${cell.length} risiko`}
                onClick={toggleFilter}>{cell.length}</button>
              {cell.length?<div className="risk-markers">{cell.map(({risk,number})=>{
                const label='Risiko '+number+' · '+(risk.description.trim()||'Risiko baru');
                return <button type="button" className="risk-marker" key={risk.id} title={label} aria-label={'Buka '+label}
                  onPointerEnter={()=>highlight(risk.id)} onPointerLeave={event=>{if(document.activeElement!==event.currentTarget)highlight('')}}
                  onFocus={()=>highlight(risk.id)} onBlur={()=>highlight('')} onClick={()=>openRisk(risk)}>{number}</button>;
              })}</div>:null}
            </div>;
          })}
        </div>)}
      </div></UiCardContent>
    </UiCard>;
}

export function riskRowsChanged(saved:Risk[], working:Risk[]){
  return saved.length!==working.length||working.some((row,index)=>row.id!==saved[index].id||riskChanged(saved[index],row));
}

export function matchesRiskFilter(row:Risk, filter:RiskFilter|null){
  return !filter||row.severity===filter.severity&&row.probability===filter.probability;
}

export function isRiskVisible(row:Risk, original:Risk|undefined, filter:RiskFilter|null, dirty:boolean){
  return matchesRiskFilter(row,filter)||dirty&&(!original||matchesRiskFilter(original,filter)&&riskChanged(original,row));
}

function riskIssue(row:Risk){
  if(!row.description.trim())return 'Isi identifikasi risiko.';
  if(!levels.includes(row.severity)||!levels.includes(row.probability))return 'Pilih keparahan dan probabilitas yang sah.';
  return '';
}

export function RiskRegister({risks,saved,canEdit,filter,changeFilter,update,remove,apply,cancel,busy,conflict,dirty,logo,footer,afterRows,map,saveState,highlighted,jump}:{
  risks:Risk[];saved:Risk[];canEdit:boolean;filter:RiskFilter|null;changeFilter:(value:RiskFilter|null)=>void;
  update:(update:(rows:Risk[])=>Risk[])=>void;remove:(risk:Risk)=>void;
  apply:()=>void;cancel:()=>void;busy:boolean;conflict:boolean;dirty:boolean;logo?:ReactNode;footer?:ReactNode;afterRows?:ReactNode;map?:ReactNode;saveState:string;
  highlighted:string;jump:{id:string}|null;
}){
  const drag=useRef<{id:string;y:number;target:string}>();
  const [target,setTarget]=useState('');
  const [validate,setValidate]=useState(false);
  const [added,setAdded]=useState('');
  const [announcement,setAnnouncement]=useState('');
  const group=useId();
  const list=useRef<HTMLDivElement>(null);
  const [expandedRisk,setExpandedRisk]=useState('');
  const [highlightedJump,setHighlightedJump]=useState('');
  const canReorder=canEdit&&!filter&&!busy;
  useEffect(()=>{
    if(!added)return;
    list.current?.querySelector<HTMLTextAreaElement>('[data-risk-id="'+added+'"] textarea')?.focus();
  },[added]);
  useEffect(()=>{if(!dirty){setValidate(false);setAdded('')}},[dirty]);
  useEffect(()=>{
    if(!jump)return;
    const row=list.current?.querySelector<HTMLElement>('[data-risk-id="'+CSS.escape(jump.id)+'"]');
    if(!row)return;
    setExpandedRisk(jump.id);
    setHighlightedJump(jump.id);
    const frame=requestAnimationFrame(()=>{
      const toggle=row.querySelector<HTMLButtonElement>('.record-toggle');
      toggle?.focus({preventScroll:true});
      toggle?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    const timer=window.setTimeout(()=>setHighlightedJump(''),1600);
    return ()=>{
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  },[jump]);

  function add(){
    const id=crypto.randomUUID();
    if(filter)changeFilter(null);
    update(rows=>[...rows,{...emptyRisk(),id}]);
    setExpandedRisk(id);
    setAdded(id);
  }
  function change(id:string,patch:Partial<Risk>){
    update(rows=>rows.map(row=>row.id===id?{...row,...patch}:row));
  }
  function move(id:string,next:number){
    if(!canReorder||next<0||next>=risks.length)return;
    update(rows=>{
      const index=rows.findIndex(row=>row.id===id);
      if(index<0||index===next)return rows;
      const ordered=[...rows];
      const [row]=ordered.splice(index,1);
      ordered.splice(next,0,row);
      return ordered;
    });
    setAnnouncement('Risiko dipindah ke urutan '+(next+1)+' dari '+risks.length+'.');
  }
  function endDrag(event:PointerEvent<HTMLSpanElement>, commit:boolean){
    const entry=drag.current;
    drag.current=undefined;
    setTarget('');
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    if(commit&&entry?.target)move(entry.id,risks.findIndex(row=>row.id===entry.target));
  }

  function submit(){
    const invalid=risks.find(row=>riskIssue(row));
    if(!invalid){apply();return}
    if(filter)changeFilter(null);
    setValidate(true);
    setExpandedRisk(invalid.id);
    requestAnimationFrame(()=>{
      const row=list.current?.querySelector('[data-risk-id="'+CSS.escape(invalid.id)+'"]');
      row?.querySelector<HTMLElement>(invalid.description.trim()?'select':'textarea')?.focus();
    });
  }

  const baseline=new Map(saved.map(row=>[row.id,row]));
  const visible=risks.map((risk,index)=>({risk,index}))
    .filter(({risk})=>isRiskVisible(risk,baseline.get(risk.id),filter,dirty));
  const hasExtraRows=Boolean(filter&&visible.some(({risk})=>!matchesRiskFilter(risk,filter)));
  return <><UiCard layout="existing" className="panel padded risk-map-register-card" aria-labelledby="risk-register-title">
    <UiCardContent layout="existing">{map}
    <div className="split risk-table-heading">
      <div><h2 id="risk-register-title" tabIndex={-1}>Risiko terdaftar</h2>
        <p className="muted">{filter?visible.length+' dari '+risks.length+' risiko ditampilkan':risks.length+' risiko'}</p></div>
      {canEdit&&<Button type="button" className="button" disabled={busy} onClick={event=>{if(event.detail<=1)add()}}>
        <Plus size={16} aria-hidden="true"/> Tambah risiko
      </Button>}
    </div>
    <span className="visually-hidden" role="status">{announcement}</span>
    {filter&&<div className="risk-filter-status">
      <div role="status">
        <strong>Keparahan {filter.severity} · Probabilitas {filter.probability}</strong>
        <p className="muted">{hasExtraRows?'Risiko yang baru ditambah atau sedang diedit tetap terlihat. ':''}Reset filter untuk mengubah urutan.</p>
      </div>
      <Button type="button" className="button" onClick={()=>changeFilter(null)}>Reset filter</Button>
    </div>}
    {!visible.length?<Empty>{filter?'Tidak ada risiko pada kombinasi ini.':'Belum ada risiko terdaftar.'}</Empty>:
      <div ref={list} className="risk-record-list">
        {visible.map(({risk,index})=>{
          const level=riskLevel(risk);
          const issue=validate?riskIssue(risk):'';
          const errorId=issue?group+'-error-'+index:undefined;
          const id=group+'-risk-'+index;
          const expanded=expandedRisk===risk.id;
          const impacts=normalizeRiskImpacts(risk.impacts);
          const original=baseline.get(risk.id);
          const changed=dirty&&(!original||riskChanged(original,risk)||saved[index]?.id!==risk.id);
          return <section key={risk.id} data-risk-id={risk.id} className="record-group"
            data-expanded={expanded||undefined} data-drop-target={target===risk.id||undefined} data-map-highlight={highlighted===risk.id||highlightedJump===risk.id||undefined}>
            <div className="risk-record-heading">
              {canReorder&&<span className="risk-drag-handle" title="Seret untuk mengurutkan risiko" aria-hidden="true"
                onPointerDown={event=>{
                  if(!canReorder||event.button!==0||!event.isPrimary)return;
                  drag.current={id:risk.id,y:event.clientY,target:''};
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={event=>{
                  const entry=drag.current;
                  if(!entry||!canReorder||Math.abs(event.clientY-entry.y)<5)return;
                  const row=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-risk-id]');
                  const id=row&&list.current?.contains(row)&&row.dataset.riskId!==entry.id?row.dataset.riskId??'':'';
                  entry.target=id;
                  setTarget(id);
                }}
                onPointerUp={event=>endDrag(event,true)} onPointerCancel={event=>endDrag(event,false)}
                onLostPointerCapture={()=>{drag.current=undefined;setTarget('')}}><GripVertical size={16}/></span>}
              <Button type="button" className="record-toggle risk-disclosure risk-record-toggle" aria-expanded={expanded} aria-controls={id}
                onClick={()=>setExpandedRisk(expanded?'':risk.id)}>
                <ChevronDown className="risk-disclosure-icon" size={16} aria-hidden="true"/>
                <span className="risk-record-number">{String(index+1).padStart(2,'0')}</span>
                <span className="risk-record-summary">
                  <strong title={risk.description}>{risk.description.trim()||'Risiko baru'}</strong>
                  <small className="muted">{impacts.join(', ')||'Dampak belum dipilih'}{changed&&' · Belum diterapkan'}</small>
                </span>
                <Pill tone={riskTone(level)}><span className="visually-hidden">Tingkat risiko </span>{level}</Pill>
              </Button>
            </div>
            <div id={id} className="record-details risk-record-fields" hidden={!expanded}>
              <FormField className="span-full" label="Identifikasi risiko" required={canEdit}><Textarea grow="note" rows={1} aria-label={'Identifikasi risiko '+(index+1)}
                required={canEdit} readOnly={!canEdit} disabled={busy} aria-invalid={Boolean(issue&&!risk.description.trim())}
                aria-describedby={errorId} value={risk.description} placeholder="Keterlambatan pengiriman perangkat" onChange={event=>change(risk.id,{description:event.target.value})}/></FormField>
              {issue&&<small id={errorId} className="field-error span-full" role="alert">{issue}</small>}
              <h3 className="span-full risk-section-title">Penilaian</h3>
              <fieldset className="clean-fieldset span-full risk-record-impacts" disabled={busy||!canEdit}><legend>Aspek dampak</legend>
                {impactOptions.map(value=><Checkbox key={value} checked={impacts.includes(value)}
                  onChange={event=>change(risk.id,{impacts:event.target.checked?[...impacts,value]:impacts.filter(item=>item!==value)})}>{value}</Checkbox>)}
                {impacts.filter(value=>!impactOptions.includes(value)).map(value=><span key={value} className="muted">{value}</span>)}
              </fieldset>
              <FormField label="Keparahan" required={canEdit}><Select searchable required={canEdit} aria-label={'Keparahan risiko '+(index+1)} aria-describedby={errorId} disabled={busy||!canEdit}
                value={risk.severity} onChange={event=>change(risk.id,{severity:event.target.value})}>{levels.map(option=><option key={option}>{option}</option>)}</Select></FormField>
              <FormField label="Probabilitas" required={canEdit}><Select searchable required={canEdit} aria-label={'Probabilitas risiko '+(index+1)} aria-describedby={errorId} disabled={busy||!canEdit}
                value={risk.probability} onChange={event=>change(risk.id,{probability:event.target.value})}>{levels.map(option=><option key={option}>{option}</option>)}</Select></FormField>
              <div className="span-full risk-score">
                <span>Tingkat risiko terhitung</span><Pill tone={riskTone(level)}>{level}</Pill>
              </div>
              <FormField className="span-full risk-section-title" label="Tindak lanjut"><Textarea grow="note" rows={2} aria-label={'Tindak lanjut risiko '+(index+1)}
                placeholder="Konfirmasi perubahan dengan pemilik proyek"
                value={risk.response} disabled={busy} readOnly={!canEdit} onChange={event=>change(risk.id,{response:event.target.value})}/></FormField>
              {canEdit&&<div className="span-full split risk-record-actions">
                <div className="risk-actions" role="group" aria-label="Ubah urutan risiko">
                  <small className="muted">Urutan</small>
                  <Button type="button" className="icon-button" disabled={!canReorder||index===0} aria-label={'Naikkan urutan risiko '+(index+1)} onClick={()=>move(risk.id,index-1)}><ArrowUp size={14}/></Button>
                  <Button type="button" className="icon-button" disabled={!canReorder||index===risks.length-1} aria-label={'Turunkan urutan risiko '+(index+1)} onClick={()=>move(risk.id,index+1)}><ArrowDown size={14}/></Button>
                </div>
                <Button type="button" className="button danger-text" disabled={busy} onClick={()=>remove(risk)}><NavIcon name="trash"/> Hapus risiko</Button>
              </div>}
            </div>
          </section>;
        })}
      </div>}
    {logo}</UiCardContent>
  </UiCard>
    {afterRows}
    {canEdit&&dirty?<DocumentEditorFooter status={<span role="status">{busy||saveState==='Gagal menyimpan'?saveState:'Perubahan belum diterapkan'}</span>}>
      <Button type="button" className="button" disabled={busy} onClick={cancel}>Batalkan perubahan</Button>
      <Button type="button" className="button primary" disabled={busy||conflict} onClick={submit}>{busy?'Menyimpan…':'Terapkan perubahan'}</Button>
    </DocumentEditorFooter>:footer}
  </>;
}
