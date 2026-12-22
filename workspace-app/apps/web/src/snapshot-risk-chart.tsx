import {TriangleAlert} from 'lucide-react';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';
import {snapshotConclusion,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export const snapshotRiskCategories=[
  {label:'Merah',color:'#B74149',description:'Invoice > 6 Bulan'},
  {label:'Kuning',color:'#B56512',description:'Invoice 4–6 Bulan'},
  {label:'Hijau',color:'#16806A',description:'Invoice 0–3 Bulan'},
  {label:'BAU',color:'#697C94',description:'Business As Usual'},
  {label:'Lainnya',color:'#7751a8',description:'Conclusion lain yang tercatat pada proyek.'},
] as const;
export const snapshotConclusionRule='Acuan penilaian menetapkan Penagihan N sebagai Merah dan status Close sebagai BAU.';
export type SnapshotRiskCategory=typeof snapshotRiskCategories[number]['label'];
function categoryFor(row:SnapshotRow):SnapshotRiskCategory{
  const conclusion=snapshotConclusion(row.source_values[30]);
  return snapshotRiskCategories.find(category=>category.label===conclusion)?.label??'Lainnya';
}
function positiveBalance(row:SnapshotRow){
  if(row.contract_amount===null||row.actual_amount===null)return null;
  const balance=BigInt(row.contract_amount)-BigInt(row.actual_amount);
  return balance>0n?balance:0n;
}
export function matchesSnapshotRisk(row:SnapshotRow,category:SnapshotRiskCategory){
  return (positiveBalance(row)??0n)>0n&&categoryFor(row)===category;
}
export function SnapshotRiskChart({scope,active,choose,whole=false}:{scope:SnapshotRow[];active?:SnapshotRiskCategory;choose:(category:SnapshotRiskCategory)=>void;whole?:boolean}){
  const stats=snapshotRiskCategories.map(category=>({...category,value:0n,count:0}));
  let gross=0n,incomplete=0;
  for(const row of scope){
    const balance=positiveBalance(row);
    if (balance === null) { incomplete++; continue; }
    if(balance===0n)continue;
    const category=stats.find(item=>item.label===categoryFor(row))!;
    category.value+=balance;category.count++;gross+=balance;
  }
  const ratio=(value:bigint)=>gross>0n?Number(value*1000000n/gross)/10000:0;
  const share=(value:bigint)=>(whole?dashboardWholeNumber.format(gross>0n?Number(value)*100/Number(gross):0):ratio(value).toLocaleString('id-ID',{maximumFractionDigits:1}))+'%';
  const highlighted=stats.find(category=>category.label===active)??stats[0];
  let offset=0;
  const segments=stats.filter(category=>category.value>0n).map(category=>{
    const length=ratio(category.value);
    const segment={...category,length,offset};
    offset+=length;return segment;
  });
  return <section className="panel padded collection-risk" aria-label="Risiko penagihan menurut Conclusion">
    <h3><TriangleAlert size={17} aria-hidden="true"/> Risiko penagihan menurut Conclusion</h3>
    <p>Porsi BA positif menurut status Conclusion. Pilih status untuk melihat proyek.</p>
    <div className="collection-risk-layout">
      <div className="collection-risk-ring">
        <svg viewBox="0 0 180 180" aria-hidden="true" focusable="false">
          <circle cx="90" cy="90" r="72" fill="none" stroke="var(--line)" strokeWidth="18"/>
          {segments.map(({label,color,length,offset})=><circle key={label} cx="90" cy="90" r="72" pathLength="100" fill="none" stroke={color} strokeWidth="18" transform="rotate(-90 90 90)" strokeDasharray={length+' '+Math.max(0,100-length)} strokeDashoffset={-offset}/>)}
        </svg>
        <div className="collection-risk-ring-label"><strong>{gross>0n?share(highlighted.value):'—'}</strong><span>{gross>0n?'Porsi '+highlighted.label:'Belum ada BA positif'}</span></div>
      </div>
      <div className="collection-risk-cards">
        {stats.filter(category=>category.label!=='Lainnya'||category.count>0||category.label===active).map(category=>
          <button key={category.label} type="button" className="collection-risk-card" aria-label={'Risiko '+category.label} aria-pressed={active===category.label} disabled={!category.count&&active!==category.label} onClick={()=>choose(category.label)}>
            <strong><i style={{background:category.color}} aria-hidden="true"/>{category.label}</strong>
            <span className="muted">{category.description}</span>
            <span className="collection-risk-metric"><b>{dashboardRupiah(category.value,whole)}</b><span className="muted"> · {share(category.value)} · {category.count} proyek</span></span>
          </button>)}
      </div>
    </div>
    <p className="collection-risk-footnote">BA positif adalah selisih kontrak dan realisasi yang lebih dari nol per proyek. {snapshotConclusionRule} Conclusion mengikuti data workbook.
      {incomplete>0&&' '+incomplete+' proyek belum memiliki pasangan nilai lengkap.'}
    </p>
  </section>;
}
