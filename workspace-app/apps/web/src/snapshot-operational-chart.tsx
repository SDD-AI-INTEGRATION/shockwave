import {snapshotOperationalCategory,snapshotTotal,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';
import {Pill} from './ui';

const groups=[
  {field:'status',title:'Status proyek',feature:'Aktif',colors:{Selesai:'var(--muted)',Aktif:'var(--green)'}},
  {field:'billing',title:'Status penagihan',feature:'Tidak',colors:{Ya:'var(--green)',Tidak:'var(--amber)'}},
  {field:'docs',title:'Kelengkapan dokumen',feature:'Lengkap',colors:{Lengkap:'var(--green)',PKS:'var(--accent)',SPK:'var(--blue)','Kode 0':'var(--muted)'}},
] as const;
type Field=typeof groups[number]['field'];
export type SnapshotStatusDrill={field:Field;category:string};
function categoryFor(row:SnapshotRow,field:Field){
  return snapshotOperationalCategory(field,row.source_values[field==='status'?24:field==='billing'?25:26]);
}
export const snapshotStatusLabel=(choice:SnapshotStatusDrill)=>groups.find(group=>group.field===choice.field)!.title+' · '+choice.category;
export const sameSnapshotStatus=(a:SnapshotStatusDrill|undefined,b:SnapshotStatusDrill)=>a!==undefined&&a.field===b.field&&a.category===b.category;
export const matchesSnapshotStatus=(row:SnapshotRow,choice:SnapshotStatusDrill)=>categoryFor(row,choice.field)===choice.category;
const percent=(count:number,total:number)=>total?count/total*100:0;
const decimalNumber=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});

export function SnapshotOperationalChart({scope,active,choose,isActiveReport=false,showContract=false}:{scope:SnapshotRow[];active?:SnapshotStatusDrill;choose:(choice:SnapshotStatusDrill)=>void;isActiveReport?:boolean;showContract?:boolean}){
  const total=scope.length;
  return <section className="panel padded portfolio-breakdown" aria-label="Status operasional">
    <h3>Status operasional</h3>
    {showContract&&<p>Jumlah proyek · Kontrak porsi. Panjang batang mengikuti proporsi jumlah proyek.</p>}
    <p>{isActiveReport?'Status proyek terhubung mengikuti data proyek saat ini. Penagihan dan dokumen mengikuti laporan terpilih.':'Status proyek, penagihan, dan dokumen mengikuti laporan pada periode yang dipilih.'}</p>
    <div className="portfolio-card-grid">
      {groups.map(({field,title,feature,colors})=>{
        const grouped=new Map<string,SnapshotRow[]>(Object.keys(colors).map(label=>[label,[]]));
        for(const row of scope){
          const label=categoryFor(row,field),entries=grouped.get(label)??[];
          entries.push(row);grouped.set(label,entries);
        }
        if(active?.field===field&&!grouped.has(active.category))grouped.set(active.category,[]);
        const categories=[...grouped].map(([label,rows])=>({label,count:rows.length,
          contract:showContract?dashboardRupiah(snapshotTotal(rows,'contract_amount'),true):null}));
        const featured=categories.find(category=>category.label===feature);
        const featuredCount=featured?.count??0;
        const color=(label:string)=>Object.hasOwn(colors,label)?(colors as Record<string,string>)[label]:'var(--muted)';
        return <article key={field} className="panel portfolio-panel portfolio-operational">
          <h4>{title}</h4>
          <div className="portfolio-operational-kpi"><strong>{featured?.contract??decimalNumber.format(percent(featuredCount,total))+'%'}</strong><span>{showContract?'Kontrak porsi · ':''}{feature} · {featuredCount} dari {total} proyek</span></div>
          {total>0&&<div className="portfolio-operational-bar" aria-hidden="true">{categories.filter(({count})=>count>0).map(({label,count})=><i key={label} style={{width:percent(count,total)+'%',background:color(label)}}/>)}</div>}
          {categories.map(({label,count,contract})=>{
            const choice={field,category:label},selected=sameSnapshotStatus(active,choice);
            return <button key={label} type="button" className="portfolio-choice" aria-label={snapshotStatusLabel(choice)} aria-description={contract===null?undefined:dashboardWholeNumber.format(count)+' proyek. Kontrak porsi '+contract} aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose(choice)}>
              {field==='status'&&(label==='Aktif'||label==='Selesai')?<Pill dot tone={label==='Aktif'?'green':'neutral'}>{label}</Pill>:<><i className="portfolio-status-dot" style={{background:color(label)}} aria-hidden="true"/><span>{label}</span></>}
              <strong>{dashboardWholeNumber.format(count)} · {contract??decimalNumber.format(percent(count,total))+'%'}</strong>
            </button>;
          })}
        </article>;
      })}
    </div>
  </section>;
}
