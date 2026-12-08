import { ChevronDown } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cumulativeTarget, initialWorkbookPeriod, months as monthNames, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import type { ProjectRow } from '../../../packages/shared/domain';
import { pillars } from '../../../packages/shared/domain';
import { collectionConclusion, previewFinance, projectInvoiceMonths, reportMonth, riskNames } from '../../../packages/shared/project-portfolio-finance';
import { sourceText, workbookAmount } from '../../../packages/shared/workbook-migration';
import { projectCustomer } from '../../../packages/shared/project-list';
import { Select } from './form-controls';
import { Meter, rupiah as money } from './ui';
import './project-portfolio.css';

export { collectionConclusion, previewFinance, projectInvoiceMonths };
const colors = ['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
const riskColors = ['#B74149','#B56512','#16806A','#697C94'];
const number = new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});
const targetNumber = new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
export const portfolioFields = {
  customer:'Pelanggan', division:'Divisi', sub:'Subpilar', billing:'Status penagihan', docs:'Kelengkapan dokumen',
  sales:'Sales', pm:'PM', owner:'Unit pemegang proyek', conclusion:'Conclusion',
};
export type PortfolioField = keyof typeof portfolioFields;
export type PortfolioFilters = Partial<Record<PortfolioField,string>>;
export type PortfolioDrill = {key:string;label:string;matches:(project:ProjectRow)=>boolean};

export function portfolioValue(project:ProjectRow,field:PortfolioField) {
  const entry = previewFinance(project);
  switch(field) {
    case 'customer':return projectCustomer(project);
    case 'sub':return project.sub;
    case 'sales':return project.detail.sales;
    case 'pm':return project.detail.pm;
    case 'conclusion':return collectionConclusion(project);
    default:return sourceText(project.migrationSource?.values[{division:5,billing:25,docs:26,owner:29}[field]])||entry?.[field]||'';
  }
}

function amount(value:number,formatter=number) {
  return 'Rp'+formatter.format(value/(Math.abs(value)>=1e9?1e9:1e6))+(Math.abs(value)>=1e9?' miliar':' juta');
}

export function portfolioDisplayValue(field:PortfolioField,value:string) {
  const code=value.trim().toUpperCase();
  if(field==='docs'&&code==='LKP')return 'Lengkap';
  if(field==='billing')return code==='Y'?'Ya':code==='N'?'Tidak':value;
  return value;
}

const filterGroups:{label:string;fields:PortfolioField[]}[] = [
  {label:'Informasi proyek',fields:['customer','division','sub']},
  {label:'Penagihan dan dokumen',fields:['billing','docs','conclusion']},
  {label:'Penanggung jawab',fields:['pm','sales','owner']},
];

export function PortfolioFiltersPanel({id,open,projects,filters,change}:{
  id:string;open:boolean;projects:ProjectRow[];filters:PortfolioFilters;change:(field:PortfolioField,value:string)=>void;
}) {
  return <div id={id} className="portfolio-filter-grid" hidden={!open}>
    {filterGroups.map(({label,fields})=><fieldset className="portfolio-filter-section" key={label}>
      <legend>{label}</legend>
      {fields.map(field=>{
        const values = [...new Set(projects.map(project=>portfolioValue(project,field)).filter(value=>value&&value!=='—'))];
        if(field==='billing')values.sort((a,b)=>b.localeCompare(a,'id'));
        else values.sort((a,b)=>a.localeCompare(b,'id'));
        return <label key={field}>{portfolioFields[field]}
          <Select value={filters[field]??''} data-filter-active={Boolean(filters[field])}
            onChange={event=>change(field,event.target.value)}>
            <option value="">Semua</option>
            {values.map(value=><option key={value} value={value}>{portfolioDisplayValue(field,value)}</option>)}
          </Select>
        </label>;
      })}
    </fieldset>)}
  </div>;
}

function ChartChoice({label,value,share,color,active,onClick}:{
  label:string;value:string;share?:number;color?:string;active:boolean;onClick:()=>void;
}) {
  return <button className="portfolio-choice" type="button" aria-pressed={active} onClick={onClick}>
    <span>{label}</span>{share!==undefined&&<span className="portfolio-track" aria-hidden="true"><span style={{width:Math.min(100,Math.max(0,share))+'%',background:color}}/></span>}
    <strong>{value}</strong>
  </button>;
}

export function ProjectPortfolio({projects,scope,results,activeFilters,hasPillarFilter,drill,choose,targetInfo}:{
  projects:ProjectRow[];scope:ProjectRow[];results:ProjectRow[];activeFilters:string[];hasPillarFilter:boolean;
  drill?:PortfolioDrill;choose:(choice:PortfolioDrill)=>void;targetInfo?:PortfolioTargetInfo;
}) {
  const hasWorkbook=projects.some(project=>project.migrationSource);
  const {year:targetYear,month}=targetInfo?.period??initialWorkbookPeriod;
  const reportMonthName=monthNames[(hasWorkbook?month:reportMonth+1)-1];
  const target=targetInfo?.target;
  const targetPeriod=target?cumulativeTarget(target,month):0;
  const targetShare=target?targetPeriod/target.amount*100:0;
  const quarters=target?.weights.map((weight,index)=>({
    weight, label:projectInvoiceMonths[index*3]+'–'+projectInvoiceMonths[index*3+2],amount:target.amount*weight/100,
  }))??[];
  const total = projects.flatMap(project=>project.migrationSource?previewFinance(project)??[]:[]);
  const scoped = scope.flatMap(project=>previewFinance(project)??[]);
  const summary = results.flatMap(project=>{
    const finance=previewFinance(project);
    return finance ? [{pillar:project.pillar,actual:finance.actual,contract:finance.contract}] : [];
  });
  const realized = total.reduce((sum,row)=>sum+row.actual,0);
  const selectedRealized = summary.reduce((sum,row)=>sum+row.actual,0);
  const showComposition = summary.length>0&&(!activeFilters.length||hasPillarFilter);
  const revenueByPillar = pillars.flatMap((pillar,index)=>{
    const rows=summary.filter(row=>row.pillar===pillar);
    if(hasPillarFilter&&!rows.length)return [];
    return [{pillar,color:colors[index],value:rows.length?rows.reduce((sum,row)=>sum+row.actual,0):null}];
  });
  const contract = summary.reduce((sum,row)=>sum+row.contract,0);
  const outstandingBA = summary.reduce((sum,row)=>sum+Math.max(0,row.contract-row.actual),0);
  const gross = scoped.reduce((sum,row)=>sum+Math.max(0,row.contract-row.actual),0);
  const months = projectInvoiceMonths.map((_,i)=>scoped.reduce((sum,row)=>sum+row.months[i],0));
  const chartTop = Math.max(...months,1);
  const periods = [
    {label:'Sampai dengan November',first:0,last:reportMonth},
    {label:'Sampai dengan Desember',first:0,last:11},
    {label:'Desember',first:11,last:11},
  ];
  const sumMonths = (first:number,last:number)=>months.slice(first,last+1).reduce((a,b)=>a+b,0);
  const periodTop = Math.max(1,...periods.map(period=>sumMonths(period.first,period.last)));
  function select(key:string,label:string,matches:PortfolioDrill['matches']) {
    return {active:drill?.key===key,onClick:()=>choose({key,label,matches})};
  }
  return <section className="project-portfolio" aria-labelledby="portfolio-heading">
    <div className="portfolio-heading"><h2 id="portfolio-heading">Ringkasan portofolio</h2><span>{results.length} dari {projects.length} proyek dalam cakupan</span></div>
    <div className="panel project-overview portfolio-summary">
      <header className="portfolio-summary-heading">
        <h3>Ringkasan {targetYear}</h3>
        {!activeFilters.length&&<span>Seluruh portofolio</span>}
      </header>
      <div className={'revenue-main'+(activeFilters.length&&!showComposition?' portfolio-revenue-centered':'')}>
        <div className="revenue-label">Realisasi s.d. {reportMonthName} {targetYear}</div>
        <div aria-live="polite">
          <div className="hero-number">{summary.length?money(selectedRealized):'—'}</div>
          {activeFilters.length>0&&<ul className="portfolio-active-filters" aria-label="Filter aktif">
            {activeFilters.map(label=><li key={label}>{label}</li>)}
          </ul>}
        </div>
        {showComposition&&<>
          {selectedRealized>0&&<div className="composition" aria-hidden="true">{revenueByPillar.map(({pillar,color,value})=>
            <span key={pillar} style={{width:(value??0)/selectedRealized*100+'%',background:color}}/>
          )}</div>}
          <div className="composition-labels" aria-label="Realisasi per pilar dalam cakupan">{revenueByPillar.map(({pillar,color,value})=>
            <div key={pillar}><i style={{background:color}} aria-hidden="true"/><span>{pillar}</span>
              <strong>{value===null?'—':money(value)}</strong>
            </div>
          )}</div>
        </>}
      </div>
      <div className="overview-stats">
        <div className="overview-stat">
          <span>Target korporat</span><strong>{target?amount(target.amount,targetNumber):'—'}</strong>
          <small>{target&&total.length?'Capaian tahunan '+number.format(realized/target.amount*100)+'%':'Target '+targetYear}</small>
        </div>
        <div className="overview-stat">
          <span>Capaian target periode</span>
          <strong className="blue-text">{targetPeriod>0&&total.length?number.format(realized/targetPeriod*100)+'%':'—'}</strong>
          <small>{target?amount(targetPeriod,targetNumber)+' s.d. '+monthNames[month-1]:'Target belum tersedia'}</small>
          {activeFilters.length>0&&<small>Seluruh portofolio</small>}
        </div>
        <div className="overview-stat">
          <span>Nilai kontrak untuk {targetYear}</span><strong>{summary.length?amount(contract,targetNumber):'—'}</strong>
        </div>
        <div className="overview-stat">
          <span>BA yang dikejar</span><strong>{summary.length?amount(outstandingBA,targetNumber):'—'}</strong>
          <small>Total sisa positif per proyek</small>
        </div>
      </div>
    </div>
    {target&&<article className="panel portfolio-panel">
      <div className="portfolio-target-heading">
        <h3>Pembagian target {targetYear}</h3>
        <div>Target tahunan <strong>{amount(target.amount,targetNumber)}</strong></div>
      </div>
      <p>Cut-off {monthNames[month-1]} {targetYear} · {number.format(targetShare)}% dari target tahunan</p>
      <div className="portfolio-target" style={{'--target-position':targetShare+'%'} as CSSProperties}>
        <div className="portfolio-target-track" role="group" aria-label="Bobot target kuartal">
          {quarters.map(({weight,label},i)=><span key={label} style={{flex:weight}}>Q{i+1} · {weight}%</span>)}
        </div>
        <span className="portfolio-target-marker">{monthNames[month-1]} · {number.format(targetShare)}%</span>
        <i aria-hidden="true"/>
      </div>
      <ul className="portfolio-target-legend" aria-label="Nominal target per kuartal">
        {quarters.map(({label,amount:quarterAmount})=><li key={label}>
          <i aria-hidden="true"/><span>{label}</span><strong>{amount(quarterAmount,targetNumber)}</strong>
        </li>)}
      </ul>
      <dl className="detail-grid portfolio-target-results">
        <div><dt>Target periode</dt><dd>{amount(targetPeriod,targetNumber)}</dd></div>
        <div><dt>Selisih ke target periode</dt><dd>{total.length?amount(targetPeriod-realized,targetNumber):'—'}</dd></div>
        <div><dt>Capaian target periode</dt><dd>{total.length&&targetPeriod>0?number.format(realized/targetPeriod*100)+'%':'—'}</dd></div>
      </dl>
      <p>{target.monthly?'Mengikuti pembagian bulanan di Data master.':'Bobot setiap kuartal dibagi rata ke tiga bulan.'}</p>
    </article>}
    <div className="portfolio-pair">
      <article className="panel portfolio-panel"><h3>Risiko penagihan</h3><p>BA positif · {amount(gross)}</p>
        {riskNames.map((risk,i)=>{
          const matches=(p:ProjectRow)=>{
            const row=previewFinance(p);
            return row!==undefined&&row.contract>row.actual&&collectionConclusion(p)===risk;
          };
          const value=scope.filter(matches).map(p=>previewFinance(p)!).reduce((sum,row)=>sum+row.contract-row.actual,0);
          return <ChartChoice key={risk} label={risk} value={amount(value)} share={gross?value/gross*100:0} color={riskColors[i]}
            {...select('risk-'+risk,'Risiko · '+risk,matches)}/>;
        })}
      </article>
      <article className="panel portfolio-panel"><h3>BA per periode</h3><p>Akumulasi nilai invoice per periode</p>
        {periods.map(({label,first,last})=>{
          const value=sumMonths(first,last);
          return <ChartChoice key={label} label={label} value={amount(value)} share={value/periodTop*100}
            {...select('period-'+label,label,p=>previewFinance(p)?.months.slice(first,last+1).some(value=>value!==0)??false)}/>;
        })}
      </article>
    </div>
    <article className="panel portfolio-panel"><h3>Invoice yang belum ditagihkan</h3><p>2026 · Dalam juta rupiah</p>
      <div className="portfolio-months">{months.map((value,i)=>{
        const option=select('month-'+i,'Invoice · '+monthNames[i],p=>Boolean(previewFinance(p)?.months[i]));
        return <button key={i} type="button" aria-label={monthNames[i]+' · '+amount(value)} aria-pressed={option.active} onClick={option.onClick}>
          <span className="portfolio-month-column"><span>{number.format(value/1e6)}</span><i style={{height:Math.max(2,value/chartTop*77)}}/></span>
          <span>{projectInvoiceMonths[i]}</span>
        </button>;
      })}</div>
    </article>
    <div className="portfolio-pair">
      <article className="panel portfolio-panel"><h3>Proyek unik per pilar dan subpilar</h3>
        {pillars.map((pillar,i)=>{
          const matches=(p:ProjectRow)=>p.pillar===pillar;
          const rows=scope.filter(matches);
          const subs=[...new Set(rows.map(p=>p.sub).filter(Boolean))];
          return <div key={pillar}>
            <ChartChoice label={pillar} value={String(rows.length)} share={scope.length?rows.length/scope.length*100:0} color={colors[i]}
              {...select('pillar-'+pillar,pillar,matches)}/>
            {subs.length>0&&<details className="portfolio-sub"><summary>Subpilar {pillar}</summary>{subs.map(sub=>
              <ChartChoice key={sub} label={sub} value={String(rows.filter(p=>p.sub===sub).length)}
                {...select('sub-'+pillar+'-'+sub,pillar+' · '+sub,p=>matches(p)&&p.sub===sub)}/>)}</details>}
          </div>;
        })}
      </article>
      <article className="panel portfolio-panel"><h3>Status operasional</h3>
        {([
          ['Status proyek',['Aktif','Selesai'],(p:ProjectRow)=>p.status],
          ['Status penagihan',['Y','N'],(p:ProjectRow)=>portfolioValue(p,'billing'),'billing'],
          ['Kelengkapan dokumen',['PKS','SPK','LKP'],(p:ProjectRow)=>portfolioValue(p,'docs'),'docs'],
        ] as const).map(([label,values,get,field])=><div className="portfolio-operational" key={label}><h4>{label}</h4>
          {values.map(value=>{
            const matches=(p:ProjectRow)=>get(p)===value;
            const display=field?portfolioDisplayValue(field,value):value;
            const option=select(label+value,label+' · '+display,matches);
            return <button key={value} type="button" className="chip" aria-pressed={option.active} onClick={option.onClick}>
              {display} · {scope.filter(matches).length}
            </button>;
          })}
        </div>)}
      </article>
    </div>
  </section>;
}

export function ProjectFinancePreview({project}: {project:ProjectRow}) {
  const source=project.migrationSource;
  const row=source?undefined:previewFinance(project);
  if(!source&&!row)return null;
  const year=source?.year??2026;
  const contract=source?workbookAmount(source,10):row?.contract??null;
  const actual=source?workbookAmount(source,11)??(project.actualAvailable?project.actual:null):row?.actual??null;
  const balance=contract!==null&&actual!==null?Math.max(0,contract-actual):null;
  const invoice=source?projectInvoiceMonths.map((_,i)=>workbookAmount(source,i+12)):row?.months??[];
  const hasForecast=!!source&&project.planAvailable;
  const showProgress=hasForecast&&actual!==null&&project.plan>0;
  const displayAmount=(value:number|null)=>value===null?'—':money(value);
  return <>
    <section className="project-facts portfolio-drawer">
      <h3>{source?'Keuangan '+year:'Keuangan periode'}</h3>
      {!source&&<p>Cut-off 30 November 2026</p>}
      <dl className="detail-grid">
        <div><dt>Kontrak porsi {year}</dt><dd>{displayAmount(contract)}</dd></div>
        <div><dt>Realisasi periode</dt><dd><strong>{displayAmount(actual)}</strong></dd></div>
        <div><dt>BA yang dikejar</dt><dd>{displayAmount(balance)}</dd></div>
        {source&&<div><dt>Prognosa tahunan</dt><dd>{hasForecast?money(project.plan):'—'}</dd></div>}
      </dl>
      {showProgress&&<Meter value={Math.round(actual/project.plan*100)}/>}
      <MonthlyInvoice key={project.id} year={year} values={invoice}/>
    </section>
    <section className="project-facts">
      <h3>Penagihan dan dokumen</h3>
      <dl className="detail-grid">{[
        ['Status penagihan',portfolioDisplayValue('billing',portfolioValue(project,'billing'))],
        ['Kelengkapan dokumen',portfolioDisplayValue('docs',portfolioValue(project,'docs'))],
        ['Conclusion',collectionConclusion(project)],
      ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>
    </section>
  </>;
}

function MonthlyInvoice({year,values}:{year:number;values:(number|null)[]}){
  const months=monthNames.map((label,index)=>({label,value:values[index]??null}));
  const withAmount=months.filter(({value})=>value!==null&&value!==0).length;
  const recorded=values.some(value=>value!==null);
  const total=values.reduce<number>((sum,value)=>sum+(value??0),0);

  return <details className="monthly-invoice" open>
    <summary>
      <span className="monthly-invoice-label">
        <strong>Invoice bulanan {year}</strong>
        <small>{recorded?withAmount+' bulan dengan nominal':'Data invoice belum tersedia'}</small>
      </span>
      {recorded&&<span className="monthly-invoice-total"><small>Total tercatat</small><strong>{money(total)}</strong></span>}
      <ChevronDown className="monthly-invoice-chevron" size={16} aria-hidden="true"/>
    </summary>
    <div className="monthly-invoice-content">
      <table aria-label={'Rincian invoice bulanan '+year}>
        <thead><tr><th scope="col">Bulan</th><th scope="col">Nominal invoice</th></tr></thead>
        <tbody>{months.map(({label,value})=><tr key={label}>
          <th scope="row">{label}</th>
          <td className={value?'':'muted'}>{value===null?<><span aria-hidden="true">—</span><span className="visually-hidden">Belum tersedia</span></>:money(value)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}
