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
export function OperationalDashboardSummary({rows,totalInScope}:{rows:ProjectRow[];totalInScope:number}){
  const stats=operationalDashboardSummary(rows);
  return <>
    <header className="snapshot-report-heading">
      <div className="snapshot-report-title">
        <h2>Ringkasan portofolio</h2>
        <p role="status">{stats.total} dari {totalInScope} proyek dalam cakupan akses</p>
      </div>
    </header>
    <section className="panel project-overview snapshot-portfolio-summary scoped-operational-summary"
      aria-label="Ringkasan operasional dalam cakupan">
      <header className="snapshot-portfolio-summary-heading">
        <h3>Ringkasan operasional</h3><span>Data proyek yang dapat diakses · Tanpa informasi keuangan</span>
      </header>
      <div className="revenue-main">
        <div className="revenue-label">Total proyek dalam hasil filter</div>
        <div className="hero-number">{stats.total}</div>
        <div className="composition" aria-hidden="true">
          {stats.pillarCounts.filter(item=>item.count>0).map(item=><span key={item.name}
            style={{width:(stats.total?item.count/stats.total*100:0)+'%',background:colors[stats.pillarCounts.findIndex(p=>p.name===item.name)]}}/>)}
        </div>
        <div className="composition-labels" role="group" aria-label="Komposisi proyek berdasarkan pilar">
          {stats.pillarCounts.map((item,index)=><div key={item.name}>
            <i style={{background:colors[index]}} aria-hidden="true"/><span>{item.name}</span><strong>{item.count}</strong>
          </div>)}
        </div>
      </div>
      <div className="overview-stats">
        <div className="overview-stat"><span>Proyek aktif</span><strong>{stats.active}</strong><small>Dalam hasil filter</small></div>
        <div className="overview-stat"><span>Proyek selesai</span><strong>{stats.completed}</strong><small>Dalam hasil filter</small></div>
        <div className="overview-stat"><span>Proporsi selesai</span><strong className="blue-text">{stats.completedPct}%</strong><small>Berdasarkan status proyek</small></div>
        <div className="overview-stat"><span>Keterangan Saat Ini terisi</span><strong>{stats.updated}</strong><small>{stats.updatedPct}% dari hasil filter</small></div>
      </div>
    </section>
    <div className="snapshot-dashboard-charts scoped-operational-charts">
      <section className="panel padded" aria-label="Distribusi status proyek">
        <h3>Distribusi status proyek</h3>
        <p>Perbandingan proyek aktif dan selesai dalam cakupan akses.</p>
        <MetricBar label="Aktif" count={stats.active} total={stats.total} color="var(--green)"/>
        <MetricBar label="Selesai" count={stats.completed} total={stats.total} color="var(--blue)"/>
      </section>
      <section className="panel padded" aria-label="Proyek per pilar">
        <h3>Proyek per pilar</h3>
        <p>Komposisi proyek sesuai hasil filter saat ini.</p>
        {stats.pillarCounts.map((item,index)=><MetricBar key={item.name} label={item.name}
          count={item.count} total={stats.total} color={colors[index]}/>)}
      </section>
      <section className="panel padded" aria-label="Kelengkapan keterangan mingguan">
        <h3>Kelengkapan keterangan mingguan</h3>
        <p>Menghitung kolom Keterangan Saat Ini yang terisi, bukan penilaian kesehatan proyek.</p>
        <MetricBar label="Terisi" count={stats.updated} total={stats.total} color="var(--green)"/>
        <MetricBar label="Belum terisi" count={stats.notUpdated} total={stats.total} color="var(--amber)"/>
      </section>
    </div>
  </>;
}
