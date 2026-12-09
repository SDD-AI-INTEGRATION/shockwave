import type {SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {Pill} from './ui';

const missing='Belum tersedia';
const groups=[
  {field:'status',title:'Status proyek',feature:'Aktif',colors:{Selesai:'var(--muted)',Aktif:'var(--green)'}},
  {field:'billing',title:'Status penagihan',feature:'Tidak',colors:{Ya:'var(--green)',Tidak:'var(--amber)'}},
  {field:'docs',title:'Kelengkapan dokumen',feature:'Lengkap',colors:{Lengkap:'var(--green)',PKS:'var(--accent)',SPK:'var(--blue)','Kode 0':'var(--muted)'}},
] as const;
type Field=typeof groups[number]['field'];
export type SnapshotStatusDrill={field:Field;category:string};
function categoryFor(row:SnapshotRow,field:Field){
  const index=field==='status'?24:field==='billing'?25:26;
  const raw=String(row.source_values[index]??'').trim();
  if(!raw||/^[—–-]$/.test(raw))return missing;
  const code=raw.toUpperCase();
  if(field==='status')return code==='AKTIF'?'Aktif':code==='SELESAI'?'Selesai':raw;
  if(field==='billing')return code==='Y'||code==='YA'?'Ya':code==='N'||code==='TIDAK'?'Tidak':raw;
  if(code==='LKP'||code==='LENGKAP')return 'Lengkap';
  if(code==='PKS'||code==='SPK')return code;
  return code==='0'?'Kode 0':raw;
}
export const snapshotStatusLabel=(choice:SnapshotStatusDrill)=>groups.find(group=>group.field===choice.field)!.title+' · '+choice.category;
export const sameSnapshotStatus=(a:SnapshotStatusDrill|undefined,b:SnapshotStatusDrill)=>a!==undefined&&a.field===b.field&&a.category===b.category;
export const matchesSnapshotStatus=(row:SnapshotRow,choice:SnapshotStatusDrill)=>categoryFor(row,choice.field)===choice.category;
const percent=(count:number,total:number)=>total?count/total*100:0;
const format=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});

export function SnapshotOperationalChart({scope,active,choose}:{scope:SnapshotRow[];active?:SnapshotStatusDrill;choose:(choice:SnapshotStatusDrill)=>void}){
  const total=scope.length;
  return <section className="panel padded portfolio-breakdown" aria-label="Status operasional">
    <h3>Status operasional</h3>
    <p>Status berdasarkan data workbook pada periode snapshot terpilih, bukan status operasional real-time.</p>
    <div className="portfolio-card-grid">
      {groups.map(({field,title,feature,colors})=>{
        const counts=new Map<string,number>(Object.keys(colors).map(label=>[label,0]));
        for(const row of scope){const label=categoryFor(row,field);counts.set(label,(counts.get(label)??0)+1)}
        if(active?.field===field&&!counts.has(active.category))counts.set(active.category,0);
        const featured=counts.get(feature)??0;
        const color=(label:string)=>Object.hasOwn(colors,label)?(colors as Record<string,string>)[label]:'var(--muted)';
        return <article key={field} className="panel portfolio-panel portfolio-operational">
          <h4>{title}</h4>
          <div className="portfolio-operational-kpi"><strong>{format.format(percent(featured,total))}%</strong><span>{feature} · {featured} dari {total} proyek</span></div>
          {total>0&&<div className="portfolio-operational-bar" aria-hidden="true">{[...counts].filter(([,count])=>count>0).map(([label,count])=><i key={label} style={{width:percent(count,total)+'%',background:color(label)}}/>)}</div>}
          {[...counts].map(([label,count])=>{
            const choice={field,category:label},selected=sameSnapshotStatus(active,choice);
            return <button key={label} type="button" className="portfolio-choice" aria-label={snapshotStatusLabel(choice)} aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose(choice)}>
              {field==='status'&&(label==='Aktif'||label==='Selesai')?<Pill dot tone={label==='Aktif'?'green':'neutral'}>{label}</Pill>:<><i className="portfolio-status-dot" style={{background:color(label)}} aria-hidden="true"/><span>{label}</span></>}
              <strong>{count} · {format.format(percent(count,total))}%</strong>
            </button>;
          })}
        </article>;
      })}
    </div>
  </section>;
}
