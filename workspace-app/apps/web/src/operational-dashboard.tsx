import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import {useState} from 'react';
import {ChevronDown,Layers} from 'lucide-react';
import type {ProjectRow} from '../../../packages/shared/domain';
import {operationalDashboardSummary} from '../../../packages/shared/operational-dashboard';
import './operational-dashboard.css';

const colors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];

function MetricBar({label,count,total,color}:{label:string;count:number;total:number;color:string}){
  return <div className="scoped-operational-bar-row">
    <div className="scoped-operational-bar-heading"><span>{label}</span><strong>{count} proyek</strong></div>
    <div className="scoped-operational-track" role="img"
      aria-label={label+': '+count+' dari '+total+' proyek'}>
      <span style={{width:(total?count/total*100:0)+'%',background:color}}/>
    </div>
  </div>;
}

/** Layout parallels the finance dashboard; contents never require finance.read. */
export function OperationalDashboardSummary({rows,totalInScope,showHero=true}:{rows:ProjectRow[];totalInScope:number;showHero?:boolean}){
  const stats=operationalDashboardSummary(rows);
  const [showPillars,setShowPillars]=useState(false);
  const pct=(count:number)=>stats.total?Math.round(count*100/stats.total)+'%':'0%';
  return <>
    {showHero&&<header className="admin-dashboard-hero"><div className="admin-dashboard-hero-copy"><h1>Project Management</h1><p>Pantau perkembangan proyek dalam cakupan akses Anda.</p></div><div className="admin-dashboard-hero-art" aria-hidden="true"><div><i/><i/><i/><i/><i/></div></div></header>}
    <p className="visually-hidden" role="status">{stats.total} dari {totalInScope} proyek dalam cakupan akses</p>
    <UiCard layout="existing" className="panel padded admin-dashboard-metrics scoped-operational-summary"
      aria-label="Ringkasan operasional dalam cakupan">
      <UiCardHeader as="h3" layout="existing">Ringkasan operasional</UiCardHeader>
      <UiCardContent layout="existing"><dl>
        <div><dt>Total proyek dalam hasil filter</dt><dd>{stats.total}</dd></div>
        <div><dt>Proyek aktif</dt><dd>{stats.active}</dd></div>
        <div><dt>Proyek selesai</dt><dd>{stats.completed}</dd></div>
        <div><dt>Proporsi selesai</dt><dd>{stats.completedPct}%</dd></div>
      </dl>
      <p className="muted">Data proyek yang diizinkan RBAC · Tanpa nominal keuangan</p></UiCardContent>
    </UiCard>
    <div className="admin-dashboard-chart-pair scoped-operational-charts">
      <UiCard layout="existing" className="panel padded" aria-label="Komposisi proyek per pilar">
        <UiCardHeader as="h3" layout="existing">Jumlah proyek per pilar</UiCardHeader>
        <UiCardContent layout="existing"><div className="scoped-operational-donut-layout">
          <div className="scoped-operational-donut" role="img" aria-label={'Total '+stats.total+' proyek, '+stats.pillarCounts.map(p=>p.name+' '+p.count).join(', ')}
            style={{background:stats.total?`conic-gradient(${stats.pillarCounts.reduce((acc,p,index)=>{const before=stats.pillarCounts.slice(0,index).reduce((total,item)=>total+item.count,0);const stop=(before+p.count)*100/stats.total;acc.push(`var(--pillar-${index===0?'infrastructure':index===1?'service':'software'}) ${before*100/stats.total}% ${stop}%`);return acc},[] as string[]).join(', ')})`:'var(--soft)'}}>
            <strong>{stats.total}</strong>
          </div>
          <div className="scoped-operational-donut-legend">
            {stats.pillarCounts.map((item,index)=><div key={item.name}><i style={{background:colors[index]}}/><span>{item.name}</span><strong>{item.count} · {pct(item.count)}</strong></div>)}
          </div>
        </div></UiCardContent>
      </UiCard>
      <UiCard layout="existing" className="panel padded" aria-label="Distribusi status proyek">
        <UiCardHeader as="h3" layout="existing">Distribusi status proyek</UiCardHeader>
        <UiCardContent layout="existing"><p>Perbandingan proyek aktif dan selesai dalam cakupan akses.</p>
        <MetricBar label="Aktif" count={stats.active} total={stats.total} color="var(--green)"/>
        <MetricBar label="Selesai" count={stats.completed} total={stats.total} color="var(--blue)"/></UiCardContent>
      </UiCard>
      <UiCard layout="existing" className="panel padded" aria-label="Distribusi proyek per pilar">
        <UiCardHeader as="h3" layout="existing"><Layers size={16} aria-hidden="true"/> Rincian pilar</UiCardHeader>
        <UiCardContent layout="existing"><button className="admin-dashboard-pillar-toggle" type="button" aria-expanded={showPillars} onClick={()=>setShowPillars(value=>!value)}><ChevronDown size={16}/> {showPillars?"Sembunyikan rincian":"Tampilkan rincian"}</button>
        <p>Komposisi proyek sesuai hasil filter saat ini.</p>
        {showPillars&&stats.pillarCounts.map((item,index)=><MetricBar key={item.name} label={item.name}
          count={item.count} total={stats.total} color={colors[index]}/>)}</UiCardContent>
      </UiCard>
      <UiCard layout="existing" className="panel padded" aria-label="Kelengkapan keterangan mingguan">
        <UiCardHeader as="h3" layout="existing">Kelengkapan keterangan mingguan</UiCardHeader>
        <UiCardContent layout="existing"><p>Menghitung kolom Keterangan Saat Ini yang terisi, bukan penilaian kesehatan proyek.</p>
        <MetricBar label="Terisi" count={stats.updated} total={stats.total} color="var(--green)"/>
        <MetricBar label="Belum terisi" count={stats.notUpdated} total={stats.total} color="var(--amber)"/></UiCardContent>
      </UiCard>
    </div>
  </>;
}
