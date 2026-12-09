import { formatRupiahMillionsCompact, formatRupiahMillions, rupiahPerMillion } from '../../../packages/shared/money';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cumulativeTarget, initialWorkbookPeriod, months as monthNames, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import type { ProjectRow } from '../../../packages/shared/domain';
import { pillars } from '../../../packages/shared/domain';
import { collectionConclusion, previewFinance, projectInvoiceAmount, projectInvoiceMonths, reportMonth, riskNames } from '../../../packages/shared/project-portfolio-finance';
import { sourceText, workbookAmount } from '../../../packages/shared/workbook-migration';
import { projectCustomer } from '../../../packages/shared/project-list';
import { SearchableChecks } from './searchable-checks';
import { normalizedProjectName } from '../../../packages/shared/workspace-admin';
import { Meter, Pill } from './ui';
import './project-portfolio.css';

export { collectionConclusion, previewFinance, projectInvoiceAmount, projectInvoiceMonths };
const colors = ['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
const riskColors = ['#B74149','#B56512','#16806A','#697C94'];
const riskDescriptions = [
  'Invoice tertua berumur lebih dari 6 bulan atau status penagihan Tidak.',
  'Invoice tertua berumur 4–6 bulan.',
  'Invoice tertua berumur 0–3 bulan.',
  'Proyek selesai, atau belum ada invoice bernominal hingga bulan laporan dan status penagihan bukan Tidak.',
  'Conclusion lain yang tercatat pada proyek.',
];
const number = new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});
const percentOf = (value:number,total:number)=>total>0?number.format(value/total*100)+'%':'—';
export const portfolioFields = {
  customer:'Pelanggan', division:'Divisi', sub:'Subpilar', billing:'Status penagihan', docs:'Kelengkapan dokumen',
  sales:'Sales', pm:'Project Manager', owner:'Unit pemegang proyek', conclusion:'Conclusion',
};
export type PortfolioField = keyof typeof portfolioFields;
export type PortfolioFilters = Partial<Record<PortfolioField,string[]>>;
export type PortfolioDrill = {key:string;label:string;matches:(project:ProjectRow)=>boolean};

export function portfolioValue(project:ProjectRow,field:PortfolioField) {
  const entry = previewFinance(project);
  switch(field) {
    case 'customer':return projectCustomer(project);
    case 'sub':return project.sub;
    case 'sales':return project.detail.sales;
    case 'pm':return project.detail.pm;
    case 'conclusion':return collectionConclusion(project);
    case 'owner':return portfolioOwnerLabel(sourceText(project.migrationSource?.values[29])||entry?.owner||'');
    default:return sourceText(project.migrationSource?.values[{division:5,billing:25,docs:26}[field]])||entry?.[field]||'';
  }
}

export function portfolioOwnerLabel(value:string){
  const label=value.trim();
  return /^(pmo|opr|sls)$/i.test(label)?label.toUpperCase():label;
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
  {label:'Unit dan penanggung jawab',fields:['owner','pm','sales']},
];

export function portfolioFilterValues(projects:ProjectRow[],field:PortfolioField,divisions:string[]=[],owners:string[]=[]){
  const divisionKeys=new Set((owners.length?['PMO']:divisions).map(normalizedProjectName));
  const candidates=field==='pm'&&divisionKeys.size?projects.filter(project=>
    !!project.pmUnit&&[project.pmUnit.name,project.pmUnit.code].some(value=>divisionKeys.has(normalizedProjectName(value)))):projects;
  return [...new Set(candidates.map(project=>portfolioValue(project,field)).filter(value=>value&&value!=='—'))]
    .sort((a,b)=>field==='billing'?b.localeCompare(a,'id'):a.localeCompare(b,'id'));
}

export function PortfolioFiltersPanel({id,open,projects,filters,change}:{
  id:string;open:boolean;projects:ProjectRow[];filters:PortfolioFilters;change:(field:PortfolioField,value:string[])=>void;
}) {
  return <div id={id} className="portfolio-filter-grid" hidden={!open}>
    {filterGroups.map(({label,fields})=><fieldset className="portfolio-filter-section" key={label}>
      <legend>{label}</legend>
      {fields.filter(field=>field!=='sales'||!filters.owner?.length).map(field=>{
        const options=portfolioFilterValues(projects,field,filters.division,filters.owner)
          .map(value=>({value,label:portfolioDisplayValue(field,value)}));
        return <SearchableChecks key={field} label={portfolioFields[field]} options={options}
          selected={filters[field]??[]} change={value=>change(field,value)}/>;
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

type ChartSelect = (key:string,label:string,matches:PortfolioDrill['matches'])=>{active:boolean;onClick:()=>void};

function InvoiceChart({months,balance,year,select}:{months:(number|null)[];balance:number;year:number;select:ChartSelect}) {
  const values = months.map(value=>value??0);
  const minimum = Math.min(0,...values);
  const maximum = Math.max(0,...values);
  const range = (maximum-minimum || rupiahPerMillion)/4;
  const magnitude = 10**Math.floor(Math.log10(range));
  const step = ([1,2,2.5,5,10].find(factor=>factor*magnitude>=range)??10)*magnitude;
  const first = Math.floor(minimum/step);
  const last = Math.ceil((maximum || (minimum===0?step:0))/step);
  const position = (value:number)=>(value/step-first)/(last-first)*100;
  const zero = position(0);
  const ticks = Array.from({length:last-first+1},(_,i)=>(first+i)*step);
  const axisValue = (value:number)=>{
    const millions = value/rupiahPerMillion;
    if(Math.abs(millions)>=1000)return number.format(millions/1000)+' rb';
    return millions!==0&&Math.abs(millions)<0.1?new Intl.NumberFormat('id-ID',{maximumSignificantDigits:2}).format(millions):number.format(millions);
  };
  return <article className="panel portfolio-panel portfolio-invoice">
    <h3>Invoice yang belum ditagihkan</h3>
    <div className="portfolio-invoice-meta">
      <p>Persentase terhadap selisih kontrak porsi {year} dan realisasi.</p>
      <span>{year} · Rp juta</span>
    </div>
    <div className="portfolio-months">
      {[0,3,6,9].map(start=><div className="portfolio-month-group" key={start}>
        <div className="portfolio-month-axis" aria-hidden="true">{ticks.map(tick=>
          <span key={tick} style={{bottom:position(tick)+'%'}}>{axisValue(tick)}</span>)}</div>
        <div className="portfolio-month-plot">
          <div className="portfolio-month-guides" aria-hidden="true">{ticks.map(tick=>
            <i key={tick} data-zero={tick===0} style={{bottom:position(tick)+'%'}}/>)}</div>
          {months.slice(start,start+3).map((value,offset)=>{
            const index=start+offset;
            const amount=value===null?'—':formatRupiahMillionsCompact(value);
            const share=value===null?'—':percentOf(value,balance);
            const point=position(value??0);
            const option=select('month-'+index,'Invoice · '+monthNames[index],project=>
              (projectInvoiceAmount(project,index)??0)!==0);
            return <button key={index} type="button" aria-label={monthNames[index]+' · '+(value===null?'Nominal belum tersedia':formatRupiahMillions(value))+' · '+share}
              aria-pressed={option.active} onClick={option.onClick}>
              <span className="portfolio-month-column" aria-hidden="true">
                <span className="portfolio-month-annotation" style={{bottom:Math.max(zero,point)+'%'}}><strong>{amount}</strong><small>{share}</small></span>
                {value!==null&&value!==0&&<i data-negative={value<0} style={{bottom:Math.min(zero,point)+'%',height:Math.abs(point-zero)+'%'}}/>}
              </span>
              <span>{projectInvoiceMonths[index]}</span>
            </button>;
          })}
        </div>
      </div>)}
    </div>
  </article>;
}

const missingCategory = 'Belum tersedia';
const operationalGroups = [
  {title:'Status proyek',feature:'Aktif',colors:{Selesai:'var(--muted)',Aktif:'var(--green)'},
    read:(project:ProjectRow)=>project.status||missingCategory},
  {title:'Status penagihan',feature:'Tidak',colors:{Ya:'var(--green)',Tidak:'var(--amber)'},
    read:(project:ProjectRow)=>{
      const value=portfolioValue(project,'billing').trim();
      if(!value||/^[—–-]$/.test(value))return missingCategory;
      return /^ya$/i.test(value)?'Ya':/^tidak$/i.test(value)?'Tidak':portfolioDisplayValue('billing',value);
    }},
  {title:'Kelengkapan dokumen',feature:'Lengkap',colors:{Lengkap:'var(--green)',PKS:'var(--accent)',SPK:'var(--blue)','Kode 0':'var(--muted)'},
    read:(project:ProjectRow)=>{
      const value=portfolioValue(project,'docs').trim();
      if(!value||/^[—–-]$/.test(value))return missingCategory;
      if(value==='0')return 'Kode 0';
      return /^(?:pks|spk)$/i.test(value)?value.toUpperCase():/^lengkap$/i.test(value)?'Lengkap':portfolioDisplayValue('docs',value);
    }},
];

function PortfolioBreakdowns({scope,select}:{scope:ProjectRow[];select:ChartSelect}) {
  const total=scope.length;
  return <>
    <section className="panel portfolio-panel portfolio-breakdown">
      <h3>Proyek per pilar dan subpilar</h3>
      <p>Porsi pilar dari seluruh cakupan. Porsi subpilar dari pilar induknya.</p>
      <div className="portfolio-card-grid">
        {pillars.map((pillar,index)=>{
          const matches=(project:ProjectRow)=>project.pillar===pillar;
          const rows=scope.filter(matches);
          const subcategory=(project:ProjectRow)=>project.sub.trim()||missingCategory;
          const counts=new Map<string,number>();
          for(const row of rows){
            const sub=subcategory(row);
            counts.set(sub,(counts.get(sub)??0)+1);
          }
          return <article key={pillar} className="panel portfolio-panel portfolio-pillar-card" style={{'--breakdown-color':colors[index]} as CSSProperties}>
            <h4><ChartChoice label={pillar} value={rows.length+' · '+percentOf(rows.length,total)}
              share={total?rows.length/total*100:0} {...select('pillar-'+pillar,pillar,matches)}/></h4>
            {rows.length>0&&<div className="portfolio-sub">
              {[...counts].sort(([labelA,countA],[labelB,countB])=>countB-countA||labelA.localeCompare(labelB,'id')).map(([sub,count])=>
                <ChartChoice key={sub} label={sub} value={count+' · '+percentOf(count,rows.length)} share={count/rows.length*100}
                  {...select('sub-'+pillar+'-'+sub,pillar+' · '+sub,project=>matches(project)&&subcategory(project)===sub)}/>)}
            </div>}
          </article>;
        })}
      </div>
    </section>
    <section className="panel portfolio-panel portfolio-breakdown">
      <h3>Status operasional</h3>
      <div className="portfolio-card-grid">
        {operationalGroups.map(({title,feature,colors,read})=>{
          const counts=new Map(Object.keys(colors).map(label=>[label,0]));
          for(const project of scope){
            const label=read(project);
            counts.set(label,(counts.get(label)??0)+1);
          }
          const featured=counts.get(feature)??0;
          const color=(label:string)=>Object.hasOwn(colors,label)?(colors as Record<string,string>)[label]:'var(--muted)';
          return <article key={title} className="panel portfolio-panel portfolio-operational">
            <h4>{title}</h4>
            <div className="portfolio-operational-kpi">
              <strong>{percentOf(featured,total)}</strong>
              <span>{feature} · {featured} dari {total} proyek</span>
            </div>
            {total>0&&<div className="portfolio-operational-bar" aria-hidden="true">{[...counts].filter(([,count])=>count>0).map(([label,count])=>
              <i key={label} style={{width:count/total*100+'%',background:color(label)}}/>)}</div>}
            {[...counts].map(([label,count])=>{
              const option=select(title+'-'+label,title+' · '+label,project=>read(project)===label);
              return <button key={label} type="button" className="portfolio-choice" aria-pressed={option.active} onClick={option.onClick}>
                {label==='Aktif'||label==='Selesai'
                  ? <Pill dot tone={label==='Aktif'?'green':'neutral'}>{label}</Pill>
                  : <><i className="portfolio-status-dot" style={{background:color(label)}} aria-hidden="true"/><span>{label}</span></>}
                <strong>{count} · {percentOf(count,total)}</strong>
              </button>;
            })}
          </article>;
        })}
      </div>
    </section>
  </>;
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
  const months = projectInvoiceMonths.map((_,i)=>scoped.reduce((sum,row)=>sum+row.months[i],0));
  const invoiceMonths = projectInvoiceMonths.map((_,index)=>{
    let sum=0;
    let recorded=false;
    for(const project of scope){
      const value=projectInvoiceAmount(project,index);
      if(value===null)continue;
      recorded=true;
      sum+=value;
    }
    return recorded?sum:null;
  });
  const invoiceBalance=scoped.reduce((sum,row)=>sum+row.contract-row.actual,0);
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
    <div className="portfolio-heading"><h2 id="portfolio-heading">Ringkasan portofolio</h2><span>{scope.length} dari {projects.length} proyek dalam cakupan</span></div>
    <div className="panel project-overview portfolio-summary">
      <header className="portfolio-summary-heading">
        <h3>Ringkasan {targetYear}</h3>
        <span>{!activeFilters.length&&'Seluruh portofolio · '}Nominal dalam Rp juta</span>
      </header>
      <div className={'revenue-main'+(activeFilters.length&&!showComposition?' portfolio-revenue-centered':'')}>
        <div className="revenue-label">Realisasi s.d. {reportMonthName} {targetYear}</div>
        <div aria-live="polite">
          <div className="hero-number">{summary.length?formatRupiahMillionsCompact(selectedRealized):'—'}</div>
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
              <strong>{value===null?'—':formatRupiahMillionsCompact(value)}</strong>
            </div>
          )}</div>
        </>}
      </div>
      <div className="overview-stats">
        <div className="overview-stat">
          <span>Target korporat</span><strong>{target?formatRupiahMillionsCompact(target.amount):'—'}</strong>
          <small>{target&&total.length?'Capaian tahunan '+number.format(realized/target.amount*100)+'%':'Target '+targetYear}</small>
        </div>
        <div className="overview-stat">
          <span>Capaian target periode</span>
          <strong className="blue-text">{targetPeriod>0&&total.length?number.format(realized/targetPeriod*100)+'%':'—'}</strong>
          <small>{target?formatRupiahMillionsCompact(targetPeriod)+' s.d. '+monthNames[month-1]:'Target belum tersedia'}</small>
          {activeFilters.length>0&&<small>Seluruh portofolio</small>}
        </div>
        <div className="overview-stat">
          <span>Nilai kontrak untuk {targetYear}</span><strong>{summary.length?formatRupiahMillionsCompact(contract):'—'}</strong>
        </div>
        <div className="overview-stat">
          <span>BA yang dikejar</span><strong>{summary.length?formatRupiahMillionsCompact(outstandingBA):'—'}</strong>
          <small>Total sisa positif per proyek</small>
        </div>
      </div>
    </div>
    {target&&<article className="panel portfolio-panel">
      <div className="portfolio-target-heading">
        <h3>Pembagian target {targetYear}</h3>
        <div>Target tahunan (Rp juta) <strong>{formatRupiahMillionsCompact(target.amount)}</strong></div>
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
          <i aria-hidden="true"/><span>{label}</span><strong>{formatRupiahMillionsCompact(quarterAmount)}</strong>
        </li>)}
      </ul>
      <dl className="detail-grid portfolio-target-results">
        <div><dt>Target periode</dt><dd>{formatRupiahMillionsCompact(targetPeriod)}</dd></div>
        <div><dt>Selisih ke target periode</dt><dd>{total.length?formatRupiahMillionsCompact(targetPeriod-realized):'—'}</dd></div>
        <div><dt>Capaian target periode</dt><dd>{total.length&&targetPeriod>0?number.format(realized/targetPeriod*100)+'%':'—'}</dd></div>
      </dl>
      <p>{target.monthly?'Mengikuti pembagian bulanan di Data master.':'Bobot setiap kuartal dibagi rata ke tiga bulan.'}</p>
    </article>}
    <CollectionRiskChart scope={scope} drill={drill} choose={choose}/>
      <article className="panel portfolio-panel"><h3>BA per periode</h3><p>Akumulasi nilai invoice per periode (Rp juta)</p>
        {periods.map(({label,first,last})=>{
          const value=sumMonths(first,last);
          return <ChartChoice key={label} label={label} value={formatRupiahMillionsCompact(value)} share={value/periodTop*100}
            {...select('period-'+label,label,p=>previewFinance(p)?.months.slice(first,last+1).some(value=>value!==0)??false)}/>;
        })}
      </article>
    <InvoiceChart months={invoiceMonths} balance={invoiceBalance} year={targetYear} select={select}/>
    <PortfolioBreakdowns scope={scope} select={select}/>
  </section>;
}

function CollectionRiskChart({scope,drill,choose}:{
  scope:ProjectRow[];drill?:PortfolioDrill;choose:(choice:PortfolioDrill)=>void;
}){
  const categories=[...riskNames,'Lainnya'].map((label,index)=>({
    label,color:riskColors[index]??'#7751a8',description:riskDescriptions[index],value:0,count:0,
  }));
  function categoryFor(project:ProjectRow){
    const status=collectionConclusion(project);
    return categories.find(category=>category.label===status)??categories[categories.length-1];
  }
  let gross=0;
  let incomplete=0;
  for(const project of scope){
    const finance=previewFinance(project);
    if(!finance){incomplete++;continue;}
    const balance=finance.contract-finance.actual;
    if(balance<=0)continue;
    const category=categoryFor(project);
    category.count++;
    category.value+=balance;
    gross+=balance;
  }
  const active=categories.find(category=>drill?.key==='risk-'+category.label);
  const highlighted=active??categories[0];
  let offset=0;
  const segments=categories.filter(category=>category.value>0).map(category=>{
    const length=category.value/gross*100;
    const segment={...category,length,offset};
    offset+=length;
    return segment;
  });
  const share=(value:number)=>number.format(gross?value/gross*100:0)+'%';

  return <article className="panel portfolio-panel collection-risk">
    <h3><TriangleAlert size={17} aria-hidden="true"/> Risiko penagihan menurut Conclusion</h3>
    <p>Porsi BA positif menurut status Conclusion (Rp juta). Pilih status untuk melihat proyek.</p>
    <div className="collection-risk-layout">
      <div className="collection-risk-ring">
        <svg viewBox="0 0 180 180" aria-hidden="true" focusable="false">
          <circle cx="90" cy="90" r="72" fill="none" stroke="var(--line)" strokeWidth="18"/>
          {segments.map(({label,color,length,offset})=><circle key={label} cx="90" cy="90" r="72" pathLength="100"
            fill="none" stroke={color} strokeWidth="18" transform="rotate(-90 90 90)"
            strokeDasharray={length+' '+Math.max(0,100-length)} strokeDashoffset={-offset}/>)}
        </svg>
        <div className="collection-risk-ring-label">
          <strong>{gross?share(highlighted.value):'—'}</strong>
          <span>{gross?'Porsi '+highlighted.label:'Belum ada BA positif'}</span>
        </div>
      </div>
      <div className="collection-risk-cards">
        {categories.filter((category,index)=>index<riskNames.length||category.value>0).map(category=>
          <button key={category.label} type="button" className="collection-risk-card" aria-pressed={active===category}
            disabled={!category.count&&active!==category} onClick={()=>choose({key:'risk-'+category.label,
              label:'Risiko · '+category.label,matches:project=>{
                const finance=previewFinance(project);
                return !!finance&&finance.contract>finance.actual&&categoryFor(project).label===category.label;
              }})}>
            <strong><i style={{background:category.color}} aria-hidden="true"/>{category.label}</strong>
            <span className="muted">{category.description}</span>
            <span className="collection-risk-metric"><b>{formatRupiahMillionsCompact(category.value)}</b>
              <span className="muted"> · {share(category.value)} · {category.count} proyek</span>
            </span>
          </button>)}
      </div>
    </div>
    <p className="collection-risk-footnote">BA positif adalah selisih kontrak dan realisasi yang lebih dari nol per proyek.
      {incomplete>0&&' '+incomplete+' proyek belum memiliki pasangan nilai lengkap.'}
    </p>
  </article>;
}

export function ProjectFinancePreview({project}: {project:ProjectRow}) {
  const source=project.migrationSource;
  const row=source?undefined:previewFinance(project);
  if(!source&&!row)return null;
  const year=source?.year??2026;
  const contract=source?workbookAmount(source,10):row?.contract??null;
  const actual=source?workbookAmount(source,11)??(project.actualAvailable?project.actual:null):row?.actual??null;
  const balance=contract!==null&&actual!==null?Math.max(0,contract-actual):null;
  const invoice=projectInvoiceMonths.map((_,index)=>projectInvoiceAmount(project,index));
  const hasForecast=!!source&&project.planAvailable;
  const showProgress=hasForecast&&actual!==null&&project.plan>0;
  const displayAmount=(value:number|null)=>value===null?'—':formatRupiahMillionsCompact(value);
  return <>
    <section className="project-facts portfolio-drawer">
      <h3>{source?'Keuangan '+year:'Keuangan periode'} (Rp juta)</h3>
      {!source&&<p>Cut-off 30 November 2026</p>}
      <dl className="detail-grid">
        <div><dt>Kontrak porsi {year}</dt><dd>{displayAmount(contract)}</dd></div>
        <div><dt>Realisasi periode</dt><dd><strong>{displayAmount(actual)}</strong></dd></div>
        <div><dt>BA yang dikejar</dt><dd>{displayAmount(balance)}</dd></div>
        {source&&<div><dt>Prognosa tahunan</dt><dd>{hasForecast?formatRupiahMillionsCompact(project.plan):'—'}</dd></div>}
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
      {recorded&&<span className="monthly-invoice-total"><small>Total tercatat (Rp juta)</small><strong>{formatRupiahMillionsCompact(total)}</strong></span>}
      <ChevronDown className="monthly-invoice-chevron" size={16} aria-hidden="true"/>
    </summary>
    <div className="monthly-invoice-content">
      <table aria-label={'Rincian invoice bulanan '+year}>
        <thead><tr><th scope="col">Bulan</th><th scope="col">Nominal invoice (Rp juta)</th></tr></thead>
        <tbody>{months.map(({label,value})=><tr key={label}>
          <th scope="row">{label}</th>
          <td className={value?'':'muted'}>{value===null?<><span aria-hidden="true">—</span><span className="visually-hidden">Belum tersedia</span></>:formatRupiahMillionsCompact(value)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}
