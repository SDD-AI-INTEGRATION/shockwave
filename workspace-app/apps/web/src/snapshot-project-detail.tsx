import {useEffect,useRef,type RefObject} from 'react';
import {ChevronDown} from 'lucide-react';
import {months} from '../../../packages/shared/corporate-target';
import {snapshotForecast,snapshotOperationalCategory,snapshotOwnerDepartment,snapshotPillarValue,sumKnown,type SnapshotHeader,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotDateLabel,snapshotProjectAge,snapshotAgeRisk} from '../../../packages/shared/snapshot-table';
import {SnapshotMoney} from './snapshot-money';
import {dashboardProjectLabels} from './snapshot-table';

// This context contains only the selected report already authorized by the API.
// UUID lookup, rather than workbook code/name, connects it to operational details.
export type SnapshotDetailContext={period:SnapshotHeader;rows:SnapshotRow[]};

export function SnapshotProjectDetail({row,period,linked,embedded=false,operationsDetail=false,dashboard=false,whole=false,identityRef,operationalNotes}:{row:SnapshotRow;period:SnapshotHeader;linked:boolean;embedded?:boolean;operationsDetail?:boolean;dashboard?:boolean;whole?:boolean;identityRef?:RefObject<HTMLHeadingElement>;operationalNotes?:{lastWeek?:string;currentWeek?:string;contract?:string}}){
  const compact=dashboard&&whole;
  const source=(index:number)=>String(row.source_values[index]??'').trim()||'—';
  const identity=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(!embedded&&!identityRef)identity.current?.focus({preventScroll:true})},[embedded,identityRef,period.id,row.source_row]);
  const contract=row.contract_amount===null?null:BigInt(row.contract_amount);
  const actual=row.actual_amount===null?null:BigInt(row.actual_amount);
  const remaining=contract!==null&&actual!==null?contract-actual:null;
  const balance=remaining===null?null:remaining>0n?remaining:0n;
  const forecast=snapshotForecast([row],period.month);
  const contextLabel=row.project_code+' · Snapshot '+months[period.month-1]+' '+period.year+' · revisi '+period.revision;
  const bareMoney=dashboard||operationsDetail;
  const information=(
    <section className="project-facts" aria-label={embedded?'Informasi workbook':'Informasi utama'}>
      <h3>{embedded?'Informasi workbook':'Informasi utama'}</h3>
      <dl className="detail-grid">{[
        ...(compact&&!embedded?[[dashboardProjectLabels.name,source(2)]]:[]),
        [compact?dashboardProjectLabels.customer:'Pelanggan',source(4)],['Project Manager',source(28)],[operationsDetail?'Department Project Manager':'Unit PM (master saat ini)',row.pm_unit?row.pm_unit.name+' ('+row.pm_unit.code+')':'—'],
        [compact?dashboardProjectLabels.division:'Divisi',source(5)],['Pilar',snapshotPillarValue(row.source_values[6])??source(6)],['Subpilar',source(7)],
        ['Periode awal',snapshotDateLabel(row.source_values[8],compact)],['Periode akhir',snapshotDateLabel(row.source_values[9],compact)],[compact?dashboardProjectLabels.owner:'Department pemegang proyek',snapshotOwnerDepartment(row)||'—'],
        ['Status proyek',snapshotOperationalCategory('status',row.source_values[24])],
      ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
  const financial=(
    <section className={'project-facts portfolio-drawer'+(compact?' project-detail-numeric':'')} aria-label={'Keuangan '+period.year}>
      <h3>Keuangan {period.year}</h3>{bareMoney&&<p className="muted">Skala 10⁶</p>}
      <dl className="detail-grid">
        <div><dt>Kontrak porsi {period.year}</dt><dd><SnapshotMoney value={contract} inline={operationsDetail} dashboard={bareMoney} whole={whole}/></dd></div>
        <div><dt>Realisasi periode</dt><dd><strong><SnapshotMoney value={actual} inline dashboard={bareMoney} whole={whole}/></strong></dd></div>
        <div><dt>BA yang dikejar</dt><dd><SnapshotMoney value={balance} inline={operationsDetail} dashboard={bareMoney} whole={whole}/></dd></div>
        <div><dt>Prognosa bulan setelah cutoff</dt><dd><SnapshotMoney value={forecast} inline={operationsDetail} dashboard={bareMoney} whole={whole}/></dd></div>
      </dl>
      {!operationsDetail&&<MonthlyInvoice key={period.id+':'+row.source_row} year={period.year} values={row.monthly_amounts} flat={operationsDetail} dashboard={bareMoney} whole={whole}/>}
    </section>
  );
  const billing=(
      <section className="project-facts" aria-label="Penagihan dan dokumen">
        <h3>Penagihan dan dokumen</h3>
        <dl className="detail-grid">{[
          [compact?dashboardProjectLabels.billing:'Status penagihan',snapshotOperationalCategory('billing',row.source_values[25])],
          ['Kelengkapan dokumen',snapshotOperationalCategory('docs',row.source_values[26])],
          ...(!operationsDetail?[['Usia Proyek',snapshotProjectAge(row)]]:[]),
          ['Risk',snapshotAgeRisk(row)],
        ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>
  );
  const notes=(
      <section className="project-facts" aria-label={embedded?'Keterangan workbook':'Informasi tambahan'}>
        <h3>{embedded?'Keterangan workbook':'Informasi tambahan'}</h3>
        <dl className="detail-grid">
          <div><dt>Sales</dt><dd>{source(27)}</dd></div>
          {row.source_values.length>32?<><div><dt>Keterangan Minggu Lalu (workbook)</dt><dd className="preserve-lines">{source(31)}</dd></div>
            <div><dt>Keterangan Saat Ini (workbook)</dt><dd className="preserve-lines">{source(32)}</dd></div>
            {row.source_values.length>33&&<div><dt>Catatan SPK / PKS (workbook)</dt><dd className="preserve-lines">{source(33)}</dd></div>}</>:
            <div><dt>Keterangan</dt><dd className="preserve-lines">{source(31)}</dd></div>}
        </dl>
      </section>
  );
  // Operational identity and notes already come from the master project.
  // Expose snapshot-only notes only when they differ; do not repeat master facts.
  const differingNotes=operationsDetail?[
    ...(row.source_values.length>32?[['Keterangan Minggu Lalu (snapshot)',source(31),operationalNotes?.lastWeek],['Keterangan Saat Ini (snapshot)',source(32),operationalNotes?.currentWeek],['Catatan SPK / PKS (snapshot)',source(33),operationalNotes?.contract]]:[['Keterangan (snapshot)',source(31),operationalNotes?.currentWeek]]),
  ].filter(([,value,master])=>value!=='-'&&value!==String(master??'').trim()):[];
  if(operationsDetail)return <div className="ops-workbook-detail">
    <p className="ops-workbook-context muted"><span className="project-id">{contextLabel}</span></p>
    {!linked&&<p className="muted" role="status">Baris laporan ini belum terhubung ke proyek operasional yang dapat dibuka.</p>}
    <div className="ops-workbook-grid">
      <div className="ops-workbook-facts">{billing}{differingNotes.length>0&&<section className="project-facts" aria-label="Catatan historis snapshot"><h3>Catatan historis snapshot</h3><dl className="detail-grid">{differingNotes.map(([label,value])=><div key={label}><dt>{label}</dt><dd className="preserve-lines">{value}</dd></div>)}</dl></section>}</div>
      <div className="ops-workbook-finance">{financial}
        <MonthlyInvoice key={period.id+':'+row.source_row} year={period.year} values={row.monthly_amounts} flat={operationsDetail} dashboard={bareMoney} whole={whole}/>
      </div>
    </div>
  </div>;
  return <>
    {embedded?<p className="project-facts muted"><span className="project-id">{contextLabel}</span></p>:
      <div className="project-identity"><div className="detail-tags"><span className="project-id">{contextLabel}</span></div><h2 ref={identityRef??identity} tabIndex={-1}>{source(2)}</h2></div>}
    {!linked&&<p className="muted project-facts" role="status">Baris laporan ini belum terhubung ke proyek operasional yang dapat dibuka.</p>}
    {information}{financial}{billing}{notes}
  </>;
}

export function MonthlyInvoice({year,values,initiallyOpen=true,dashboard=false,whole=false,flat=false}:{year:number;values:(string|null)[];initiallyOpen?:boolean;dashboard?:boolean;whole?:boolean;flat?:boolean}){
  const entries=months.map((label,index)=>({label,value:values[index]??null}));
  const withAmount=entries.filter(({value})=>value!==null&&BigInt(value)!==0n).length;
  const total=sumKnown(entries.map(({value})=>value));
  const invoiceTable=(
    <div className="monthly-invoice-content">
      <table aria-label={'Rincian invoice bulanan '+year}>
        <thead><tr><th scope="col">Bulan</th><th scope="col">Nominal invoice</th></tr></thead>
        <tbody>{entries.map(({label,value})=><tr key={label}>
          <th scope="row">{label}</th>
          <td className={value===null||BigInt(value)===0n?'muted':''}>{value===null?<><span aria-hidden="true">—</span><span className="visually-hidden">Belum tersedia</span></>:<SnapshotMoney value={value} inline={flat} dashboard={dashboard} whole={whole}/>}</td>
        </tr>)}</tbody>
      </table>
    </div>
  );
  if(flat)return <section className="monthly-invoice ops-monthly-invoice" aria-label={'Invoice bulanan '+year}>
    <div className="ops-monthly-heading"><span className="monthly-invoice-label"><strong>Invoice bulanan {year}</strong><small>{total!==null?withAmount+' bulan dengan nominal':'Data invoice belum tersedia'}</small></span>{total!==null&&<span className="monthly-invoice-total"><small>Total tercatat</small><strong><SnapshotMoney value={total} inline dashboard={dashboard} whole={whole}/></strong></span>}</div>
    {invoiceTable}
  </section>;
  return <details className="monthly-invoice" open={initiallyOpen}>
    <summary>
      <span className="monthly-invoice-label">
        <strong>Invoice bulanan {year}</strong>
        <small>{total!==null?withAmount+' bulan dengan nominal':'Data invoice belum tersedia'}</small>
      </span>
      {total!==null&&<span className="monthly-invoice-total"><small>Total tercatat</small><strong><SnapshotMoney value={total} inline dashboard={dashboard} whole={whole}/></strong></span>}
      <ChevronDown className="monthly-invoice-chevron" size={16} aria-hidden="true"/>
    </summary>
    {invoiceTable}
  </details>;
}
