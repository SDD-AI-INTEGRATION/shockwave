import type {CSSProperties} from 'react';
import {pillars,resolvePillar,type Pillar} from '../../../packages/shared/domain';
import type {SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

const colors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
const unknownPillar='Pilar belum terpetakan';
const unknownSub='Belum tersedia';
export type SnapshotPillarDrill={pillar:Pillar|null;sub?:string|null};
const pillarFor=(row:SnapshotRow)=>resolvePillar(String(row.source_values[6]??''))?.label??null;
const subFor=(row:SnapshotRow)=>String(row.source_values[7]??'').trim()||null;
export const snapshotPillarLabel=(choice:SnapshotPillarDrill)=>(choice.pillar??unknownPillar)+(choice.sub===undefined?'':' · '+(choice.sub??unknownSub));
export const sameSnapshotPillar=(a:SnapshotPillarDrill|undefined,b:SnapshotPillarDrill)=>a!==undefined&&a.pillar===b.pillar&&a.sub===b.sub;
export function matchesSnapshotPillar(row:SnapshotRow,choice:SnapshotPillarDrill){
  return pillarFor(row)===choice.pillar&&(choice.sub===undefined||subFor(row)===choice.sub);
}
const percent=(count:number,total:number)=>total?count/total*100:0;
const format=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});
function PillarChoice({choice,label,count,total,active,choose}:{choice:SnapshotPillarDrill;label:string;count:number;total:number;active?:SnapshotPillarDrill;choose:(choice:SnapshotPillarDrill)=>void}){
  const selected=sameSnapshotPillar(active,choice),share=percent(count,total);
  return <button className="portfolio-choice" type="button" aria-label={snapshotPillarLabel(choice)} aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose(choice)}>
    <span>{label}</span><span className="portfolio-track" aria-hidden="true"><span style={{width:share+'%'}}/></span><strong>{count} · {format.format(share)}%</strong>
  </button>;
}
export function SnapshotPillarChart({scope,active,choose}:{scope:SnapshotRow[];active?:SnapshotPillarDrill;choose:(choice:SnapshotPillarDrill)=>void}){
  const groups:Array<Pillar|null>=[...pillars];
  if(scope.some(row=>pillarFor(row)===null)||active?.pillar===null)groups.push(null);
  return <section className="panel padded portfolio-breakdown" aria-label="Proyek per pilar dan subpilar">
    <h3>Proyek per pilar dan subpilar</h3>
    <p>Porsi pilar dari seluruh cakupan. Porsi subpilar dari pilar induknya.</p>
    <div className="portfolio-card-grid">
      {groups.map((pillar,index)=>{
        const choice={pillar},rows=scope.filter(row=>matchesSnapshotPillar(row,choice));
        const counts=new Map<string|null,number>();
        for(const row of rows){const sub=subFor(row);counts.set(sub,(counts.get(sub)??0)+1)}
        // Keep an active choice removable even when a separate filter excludes its rows.
        if(active?.pillar===pillar&&active.sub!==undefined&&!counts.has(active.sub))counts.set(active.sub,0);
        return <article key={pillar??'unclassified'} className="panel portfolio-panel portfolio-pillar-card" style={{'--breakdown-color':colors[index]??'var(--muted)'} as CSSProperties}>
          <h4><PillarChoice choice={choice} label={pillar??unknownPillar} count={rows.length} total={scope.length} active={active} choose={choose}/></h4>
          {counts.size>0&&<div className="portfolio-sub">
            {[...counts].sort(([a,ca],[b,cb])=>cb-ca||(a??unknownSub).localeCompare(b??unknownSub,'id')).map(([sub,count])=>
              <PillarChoice key={JSON.stringify(sub)} choice={{pillar,sub}} label={sub??unknownSub} count={count} total={rows.length} active={active} choose={choose}/>)}
          </div>}
        </article>;
      })}
    </div>
  </section>;
}
