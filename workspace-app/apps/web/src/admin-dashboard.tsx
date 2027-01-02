import {Donut} from './restyle-charts';
import {Card,CardHeader,CardContent,CardFooter} from './restyle-components';
import {ChevronDown,Layers,TriangleAlert,Target,BriefcaseBusiness,ChartNoAxesCombined,Wallet,Server,Headset,Code2} from 'lucide-react';
import {useState,type ReactNode} from 'react';
import {pillars,type Pillar} from '../../../packages/shared/domain';
import {dashboardRupiah,dashboardWholeNumber as amount} from '../../../packages/shared/money-display';
import {snapshotFilters,snapshotPillarValue,snapshotTotal,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {matchesSnapshotPillar,sameSnapshotPillar,snapshotPillarLabel,type SnapshotPillarDrill} from './snapshot-pillar-chart';

const money=(value:bigint|null)=>dashboardRupiah(value,true);
const pillarColors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)','var(--muted)'];
import {snapshotAgeRisk} from '../../../packages/shared/snapshot-table';
type ProjectRisk=ReturnType<typeof snapshotAgeRisk>;
type PillarMetric='projects'|'contract'|'potential-projects'|'potential-revenue';
export type AdminDashboardDrill={kind:'project-risk';value:ProjectRisk}|{kind:'potential-projects'}|{kind:'pillar-metric';metric:PillarMetric;value:SnapshotPillarDrill};

function hasPotentialRevenue(row:SnapshotRow){
  return row.contract_amount!==null&&row.actual_amount!==null&&BigInt(row.contract_amount)>BigInt(row.actual_amount);
}
function potentialCount(rows:SnapshotRow[]){
  return rows.some(row=>row.contract_amount!==null&&row.actual_amount!==null)?rows.filter(hasPotentialRevenue).length:null;
}
export function matchesAdminDashboardDrill(row:SnapshotRow,drill:AdminDashboardDrill){
  if(drill.kind==='project-risk')return snapshotAgeRisk(row)===drill.value;
  if(drill.kind==='potential-projects')return hasPotentialRevenue(row);
  if(!matchesSnapshotPillar(row,drill.value))return false;
  switch(drill.metric){
    case 'projects':return true;
    case 'contract':return row.contract_amount!==null;
    case 'potential-projects':return hasPotentialRevenue(row);
    case 'potential-revenue':return row.contract_amount!==null||row.actual_amount!==null;
  }
}
const metricTitle={projects:'Jumlah proyek','contract':'Kontrak porsi','potential-projects':'Jumlah proyek yang memiliki potensi revenue','potential-revenue':'Potensi revenue belum terealisasi'};
export function adminDashboardDrillLabel(drill:AdminDashboardDrill){
  if(drill.kind==='project-risk')return 'Risk · '+drill.value;
  if(drill.kind==='potential-projects')return metricTitle['potential-projects'];
  return metricTitle[drill.metric]+' · '+snapshotPillarLabel(drill.value);
}
export function sameAdminDashboardDrill(a:AdminDashboardDrill|undefined,b:AdminDashboardDrill){
  if(a?.kind==='pillar-metric'&&b.kind==='pillar-metric')return a.metric===b.metric&&sameSnapshotPillar(a.value,b.value);
  if(a?.kind==='project-risk'&&b.kind==='project-risk')return a.value===b.value;
  return a?.kind==='potential-projects'&&b.kind==='potential-projects';
}

export function AdminDashboardHero(){
  return <header className="admin-dashboard-hero sw:flex sw:items-center sw:gap-2"><h1>Project Management</h1></header>;
}

const displayCount=(value:number|null)=>value===null?'—':amount.format(value);
export function AdminDashboardSummary({scope,financial,year,annual,scoped=false,active,choose}:{scope:SnapshotRow[];financial:SnapshotRow[];year:number;annual:bigint|null;scoped?:boolean;active?:AdminDashboardDrill;choose:(drill:AdminDashboardDrill)=>void}){
  const contract=snapshotTotal(financial,'contract_amount'),actual=snapshotTotal(financial,'actual_amount');
  const net=contract!==null&&actual!==null?contract-actual:null;
  const share=net!==null&&contract&&contract>0n?amount.format(Number(net)*100/Number(contract))+'% dari total kontrak':'Total kontrak dikurangi total realisasi';
  const count=potentialCount(financial);
  const selected=active?.kind==='potential-projects';
  return <>
    <Card className="admin-dashboard-metrics" aria-label={'Ringkasan '+year}>
      <CardHeader><h3>Ringkasan {year}</h3></CardHeader>
      <CardContent><dl>{[
        ['Target '+year+(scoped?' (korporat)':''),money(annual)],['Kontrak porsi '+year+(scoped?' (cakupan akses)':''),money(contract)],
        ['Realisasi '+year+(scoped?' (cakupan akses)':''),money(actual)],['Total proyek',displayCount(scope.length)],
      ].map(([label,value],index)=>{const Icon=[Target,Wallet,ChartNoAxesCombined,BriefcaseBusiness][index];return <div key={label}><dt><Icon size={15} aria-hidden="true"/> {label}</dt><dd>{value}</dd></div>})}</dl></CardContent>
    </Card>
    <Card className="admin-dashboard-metrics admin-dashboard-potential" aria-label="Potensi revenue">
      <div><CardHeader><h3>Potensi revenue yang belum terealisasi</h3></CardHeader><CardContent><strong>{money(net)}</strong></CardContent><CardFooter><small>{share}</small></CardFooter></div>
      <div><CardHeader><h3>Jumlah proyek yang memiliki potensi revenue</h3></CardHeader><CardContent><button type="button" className="admin-dashboard-value" aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose({kind:'potential-projects'})}>{displayCount(count)}</button></CardContent><CardFooter><small>Kontrak lebih besar dari realisasi</small></CardFooter></div>
    </Card>
  </>;
}

type Slice={label:string;value:bigint|null;color:string;drill:AdminDashboardDrill;clickable:boolean};
function DashboardDistribution({title,slices,currency=false,active,choose}:{title:string;slices:Slice[];currency?:boolean;active?:AdminDashboardDrill;choose:(drill:AdminDashboardDrill)=>void}){
  const total=slices.reduce((sum,item)=>sum+(item.value??0n),0n);
  const canPlot=total>0n&&slices.every(item=>(item.value??0n)>=0n);
  const format=(value:bigint|null)=>currency?money(value):displayCount(value===null?null:Number(value));
  const plot=canPlot?slices.map(item=>({name:item.label,value:Number(item.value??0n),color:item.color,display:format(item.value),onSelect:item.clickable||sameAdminDashboardDrill(active,item.drill)?()=>choose(item.drill):undefined})):[];
  return <Card className="admin-dashboard-distribution" aria-label={title}>
    <CardHeader><h3>{title}</h3></CardHeader>
    <CardContent className="admin-dashboard-distribution-body">
      <div className="admin-dashboard-ring" aria-hidden="true" ><Donut slices={plot} interactive/>
        <span>{slices.some(item=>item.value!==null)?format(total):'-'}</span>
      </div>
      <div className="admin-dashboard-legend">
        {slices.map(({label,value,color,drill,clickable})=>{
          const selected=sameAdminDashboardDrill(active,drill);
          const share=canPlot&&value!==null?amount.format(Number(value)*100/Number(total))+'%':null;
          return <button type="button" key={label} className="portfolio-choice" aria-pressed={selected} disabled={!clickable&&!selected} onClick={()=>choose(drill)}>
            <i style={{background:color}} aria-hidden="true"/><span>{label}</span><strong>{format(value)}{share&&<small>{share}</small>}</strong>
          </button>;
        })}
      </div>
    </CardContent>
  </Card>;
}

export function AdminProjectRisk({scope,year,financeAccess=true,active,choose}:{scope:SnapshotRow[];year:number;financeAccess?:boolean;active?:AdminDashboardDrill;choose:(drill:AdminDashboardDrill)=>void}){
  const risks=[{value:'Perlu Atensi',color:'#ff91bd'},{value:'BAU',color:'#ffffff'}] as const;
  const categories=risks.map(({value,color})=>{const drill={kind:'project-risk',value} as const;const rows=scope.filter(row=>matchesAdminDashboardDrill(row,drill));return {value,color,drill,count:rows.length,contract:financeAccess?snapshotTotal(rows,'contract_amount'):null};});
  let offset=0;
  return <Card className="admin-dashboard-pillar-detail" aria-label="Risk">
    <CardHeader><h3><TriangleAlert size={17} aria-hidden="true"/> Risk</h3></CardHeader><CardContent>
    <div className="dashboard-risk-layout"><div className="dashboard-risk-donut"><Donut slices={categories.map(item=>({name:item.value,value:item.count,color:item.color,display:displayCount(item.count)+' proyek'}))} inner="63.125%" outer="91.875%"/><svg className="dashboard-risk-pie" viewBox="0 0 160 160" role="group" aria-label="Risk berdasarkan jumlah proyek">
      <circle cx="80" cy="80" r="62" fill="none" stroke="transparent" strokeWidth="25"/>
      {categories.filter(({count})=>count>0).map(({value,color,drill,count})=>{const length=count*100/scope.length;const start=offset;offset+=length;return <circle key={value} role="button" tabIndex={0} aria-label={'Diagram Risk '+value+' · '+count+' proyek'} aria-pressed={sameAdminDashboardDrill(active,drill)} className="dashboard-risk-sector" cx="80" cy="80" r="62" pathLength="100" fill="none" stroke="transparent" strokeWidth="23" transform="rotate(-90 80 80)" strokeDasharray={length+' '+Math.max(0,100-length)} strokeDashoffset={-start} onClick={()=>choose(drill)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(drill)}}}/>})}
    </svg><div className="dashboard-risk-center"><strong>{displayCount(scope.length)}</strong><small>Total proyek</small></div></div>
    <div className="collection-risk-cards dashboard-risk-legend-cards">{categories.map(({value,color,drill,count,contract})=>
      <button key={value} type="button" className="collection-risk-card" aria-label={'Risk '+value+' — '+count+' proyek'} aria-pressed={sameAdminDashboardDrill(active,drill)} disabled={!count&&!sameAdminDashboardDrill(active,drill)} onClick={()=>choose(drill)}>
        <strong><i className="risk-swatch" style={{background:color}}/>{value}</strong><span>{displayCount(count)} proyek</span>{financeAccess&&<b>{money(contract)}</b>}
      </button>)}</div></div>
    <div className="admin-dashboard-detail-scroll"><table><thead><tr><th>Risk</th><th>Jumlah proyek</th><th>Kontrak porsi {year}</th></tr></thead>
      <tbody>{categories.map(({value,color,count,contract})=><tr key={value}><th scope="row"><i className="risk-swatch" style={{background:color}}/>{value}</th><td>{displayCount(count)}</td><td>{money(contract)}</td></tr>)}</tbody>
      <tfoot><tr><th scope="row">Total</th><td>{displayCount(scope.length)}</td><td>{money(financeAccess?snapshotTotal(scope,'contract_amount'):null)}</td></tr></tfoot>
    </table></div></CardContent>
  </Card>;
}

export function AdminPillarCharts({scope,year,active,choose,children}:{scope:SnapshotRow[];year:number;active?:AdminDashboardDrill;choose:(drill:AdminDashboardDrill)=>void;children:ReactNode}){
  const [expanded,setExpanded]=useState<Array<Pillar|null>>([]);
  const financial=scope.filter(row=>!isNativeDashboardRow(row));
  const netAvailable=snapshotTotal(financial,'contract_amount')!==null&&snapshotTotal(financial,'actual_amount')!==null;
  const getMetrics=(rows:SnapshotRow[])=>{
    const contract=snapshotTotal(rows,'contract_amount'),actual=snapshotTotal(rows,'actual_amount');
    const net=netAvailable&&(contract!==null||actual!==null)?(contract??0n)-(actual??0n):null;
    return {contract,net,count:potentialCount(rows)};
  };
  const groups:Array<Pillar|null>=[...pillars];
  if(scope.some(row=>snapshotPillarValue(row.source_values[snapshotFilters.pillar])===null))groups.push(null);
  const data=groups.map((pillar,index)=>{
    const choice={pillar};
    const rows=scope.filter(row=>matchesSnapshotPillar(row,choice));
    const reportRows=rows.filter(row=>!isNativeDashboardRow(row));
    return {choice,rows,reportRows,label:snapshotPillarLabel(choice),color:pillarColors[index],...getMetrics(reportRows)};
  });
  const total=getMetrics(financial);
  function chart(metric:PillarMetric,title:string,currency:boolean){
    return <DashboardDistribution title={title} currency={currency} active={active} choose={choose} slices={data.map(item=>{
      const drill={kind:'pillar-metric',metric,value:item.choice} as const;
      const value={projects:BigInt(item.rows.length),contract:item.contract,'potential-projects':item.count===null?null:BigInt(item.count),'potential-revenue':item.net}[metric];
      return {label:item.label,color:item.color,value,drill,clickable:item.rows.some(row=>matchesAdminDashboardDrill(row,drill))};
    })}/>;
  }
  function metricCell(choice:SnapshotPillarDrill,metric:'potential-projects'|'potential-revenue',value:string,clickable:boolean,countShare?:number){
    const drill={kind:'pillar-metric',metric,value:choice} as const;
    const selected=sameAdminDashboardDrill(active,drill);
    return <td className="pillar-metric-cell"><button type="button" className="admin-dashboard-value" aria-label={adminDashboardDrillLabel(drill)+' · '+value} aria-pressed={selected} disabled={!clickable&&!selected} onClick={()=>choose(drill)}>{value}</button>{countShare!==undefined&&<span className="pillar-metric-track" aria-hidden="true"><span style={{width:countShare+'%'}}/></span>}</td>;
  }
  return <>
    <div className="admin-dashboard-chart-pair">
      {chart('projects','Jumlah proyek per pilar',false)}
      {chart('contract','Kontrak porsi '+year+' per pilar',true)}
    </div>
    {children}
    <div className="admin-dashboard-chart-pair">
      {chart('potential-projects','Jumlah proyek per pilar yang memiliki potensi revenue',false)}
      {chart('potential-revenue','Potensi revenue belum terealisasi per pilar',true)}
    </div>
    <Card className="admin-dashboard-pillar-detail pillar-detail-visual" aria-label="Rincian pilar dan subpilar">
      <CardHeader><h3><Layers size={17} aria-hidden="true"/> Rincian pilar dan subpilar</h3></CardHeader><CardContent>
      <div className="admin-dashboard-detail-scroll"><table>
        <thead><tr><th scope="col">Pilar / Subpilar</th><th scope="col">Proyek dengan potensi revenue</th><th scope="col">Potensi revenue</th></tr></thead>
        {data.map(({choice,label,reportRows,count,net},index)=>{
          const subgroups=new Map<string|null,SnapshotRow[]>();
          for(const row of reportRows){
            const sub=String(row.source_values[snapshotFilters.subpillar]??'').trim()||null;
            const entries=subgroups.get(sub)??[];
            entries.push(row);subgroups.set(sub,entries);
          }
          const open=expanded.includes(choice.pillar);
          const toggle=()=>setExpanded(previous=>open?previous.filter(value=>value!==choice.pillar):[...previous,choice.pillar]);
          return <tbody key={label} className="pillar-detail-group" data-pillar-palette={index%3}>
            <tr><th scope="row">{subgroups.size?<button type="button" className="admin-dashboard-pillar-toggle" aria-expanded={open} onClick={toggle}><ChevronDown size={16} aria-hidden="true"/>{(() => { const Icon=[Server,Headset,Code2,Layers][index]??Layers;return <Icon size={16} aria-hidden="true"/>;})()}{label}</button>:label}</th>
              {metricCell(choice,'potential-projects',displayCount(count),Boolean(count),count!==null&&total.count?Math.max(0,Math.min(100,count/total.count*100)):0)}{metricCell(choice,'potential-revenue',money(net),net!==null)}</tr>
            {open&&[...subgroups].sort(([a],[b])=>(a??'').localeCompare(b??'','id')).map(([sub,rows])=>{
              const subChoice={...choice,sub};
              const metrics=getMetrics(rows);
              return <tr key={JSON.stringify(sub)} className="admin-dashboard-subpillar"><th scope="row">{sub??'Belum tersedia'}</th>
                {metricCell(subChoice,'potential-projects',displayCount(metrics.count),Boolean(metrics.count),metrics.count!==null&&total.count?Math.max(0,Math.min(100,metrics.count/total.count*100)):0)}{metricCell(subChoice,'potential-revenue',money(metrics.net),metrics.net!==null)}</tr>;
            })}
          </tbody>;
        })}
        <tfoot><tr><th scope="row">Total</th><td>{displayCount(total.count)}</td><td>{money(total.net)}</td></tr></tfoot>
      </table></div></CardContent>
    </Card>
  </>;
}
