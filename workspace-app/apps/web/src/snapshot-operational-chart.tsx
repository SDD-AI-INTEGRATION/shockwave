import {Card,CardHeader,CardContent} from './restyle-components';
import {StackBar} from './restyle-charts';
import {snapshotOperationalCategory,snapshotTotal,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';

import {BriefcaseBusiness,ReceiptText,Files} from 'lucide-react';

const groups=[
  {field:'status',title:'Status proyek',feature:'Aktif',colors:{Selesai:'color-mix(in srgb,var(--focus) 35%,var(--panel))',Aktif:'var(--focus)'}},
  {field:'billing',title:'Status penagihan',feature:'Tidak',colors:{Ya:'var(--focus)',Tidak:'color-mix(in srgb,var(--focus) 35%,var(--panel))'}},
  {field:'docs',title:'Kelengkapan dokumen',feature:'Lengkap',colors:{Lengkap:'var(--focus)',PKS:'color-mix(in srgb,var(--focus) 72%,var(--panel))',SPK:'color-mix(in srgb,var(--focus) 45%,var(--panel))','Kode 0':'color-mix(in srgb,var(--focus) 20%,var(--panel))'}},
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

export function SnapshotOperationalChart({scope,active,choose,financeAccess=true,showContract=false}:{scope:SnapshotRow[];active?:SnapshotStatusDrill;choose:(choice:SnapshotStatusDrill)=>void;isActiveReport?:boolean;financeAccess?:boolean;showContract?:boolean}){
  const total=scope.length;
  return <section className="portfolio-breakdown portfolio-operational-group" aria-label="Status operasional">
    <div className="portfolio-card-grid">
      {groups.filter(group=>financeAccess||group.field!=='billing').map(({field,title,feature,colors})=>{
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
        return <Card as="article" layout="existing" key={field} className="panel portfolio-panel portfolio-operational">
          <CardHeader as="h4" layout="existing">{field==='status'?<BriefcaseBusiness size={17}/>:field==='billing'?<ReceiptText size={17}/>:<Files size={17}/>} {title}</CardHeader>
          <CardContent layout="existing"><div className="portfolio-operational-kpi"><strong>{featured?.contract??decimalNumber.format(percent(featuredCount,total))+'%'}</strong><span>{showContract?'Kontrak porsi · ':''}{feature} · {featuredCount} dari {total} proyek</span></div>
          {total>0&&<div className="portfolio-operational-bar" aria-hidden="true"><StackBar segments={categories.map(item=>({name:item.label,value:item.count,color:color(item.label)}))}/></div>}
          {categories.map(({label,count,contract})=>{
            const choice={field,category:label},selected=sameSnapshotStatus(active,choice);
            return <button key={label} type="button" className="portfolio-choice" aria-label={snapshotStatusLabel(choice)} aria-description={contract===null?undefined:dashboardWholeNumber.format(count)+' proyek. Kontrak porsi '+contract} aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose(choice)}>
              <i className="portfolio-status-dot" style={{background:color(label)}} aria-hidden="true"/><span>{label}</span>
              <strong>{dashboardWholeNumber.format(count)} · {contract??decimalNumber.format(percent(count,total))+'%'}</strong>
            </button>;
          })}</CardContent>
        </Card>;
      })}
    </div>
  </section>;
}
