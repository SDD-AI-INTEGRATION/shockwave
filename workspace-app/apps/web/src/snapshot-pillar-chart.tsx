import {PlotBar} from './restyle-charts';
import {Card,CardHeader,CardContent,CardFooter} from './restyle-components';
import type {CSSProperties} from 'react';
import {pillars,type Pillar} from '../../../packages/shared/domain';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';
import {snapshotPillarValue,snapshotTotal,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

const colors=['var(--pillar-infrastructure)','var(--pillar-service)','var(--pillar-software)'];
const unknownPillar='Pilar belum terpetakan';
const unknownSub='Belum tersedia';
export type SnapshotPillarDrill={pillar:Pillar|null;sub?:string|null};
const pillarFor=(row:SnapshotRow)=>snapshotPillarValue(row.source_values[6]);
const subFor=(row:SnapshotRow)=>String(row.source_values[7]??'').trim()||null;
export const snapshotPillarLabel=(choice:SnapshotPillarDrill)=>(choice.pillar??unknownPillar)+(choice.sub===undefined?'':' · '+(choice.sub??unknownSub));
export const sameSnapshotPillar=(a:SnapshotPillarDrill|undefined,b:SnapshotPillarDrill)=>a!==undefined&&a.pillar===b.pillar&&a.sub===b.sub;
export function matchesSnapshotPillar(row:SnapshotRow,choice:SnapshotPillarDrill){
  return pillarFor(row)===choice.pillar&&(choice.sub===undefined||subFor(row)===choice.sub);
}
const percent=(count:number,total:number)=>total?count/total*100:0;
const format=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});
function PillarChoice({choice,label,rows,total,active,choose,showContract}:{choice:SnapshotPillarDrill;label:string;rows:SnapshotRow[];total:number;active?:SnapshotPillarDrill;choose:(choice:SnapshotPillarDrill)=>void;showContract:boolean}){
  const count=rows.length;
  const selected=sameSnapshotPillar(active,choice),share=percent(count,total);
  const contract=showContract?dashboardRupiah(snapshotTotal(rows,'contract_amount'),true):null;
  return <button className="portfolio-choice" type="button" aria-label={snapshotPillarLabel(choice)} aria-description={contract===null?undefined:dashboardWholeNumber.format(count)+' proyek. Kontrak porsi '+contract} aria-pressed={selected} disabled={!count&&!selected} onClick={()=>choose(choice)}>
    <span>{label}</span><span className="portfolio-track" aria-hidden="true"><PlotBar value={share} color="var(--breakdown-color)" horizontal/></span><strong>{dashboardWholeNumber.format(count)} · {contract??format.format(share)+'%'}</strong>
  </button>;
}
export function SnapshotPillarChart({scope,active,choose,showContract=false}:{scope:SnapshotRow[];active?:SnapshotPillarDrill;choose:(choice:SnapshotPillarDrill)=>void;showContract?:boolean}){
  const groups:Array<Pillar|null>=[...pillars];
  if(scope.some(row=>pillarFor(row)===null)||active?.pillar===null)groups.push(null);
  return <Card className="portfolio-breakdown" aria-label="Proyek per pilar dan subpilar">
    <CardHeader><h3>Proyek per pilar dan subpilar</h3></CardHeader><CardContent>
    <p>{showContract?'Jumlah proyek · Kontrak porsi. Panjang batang mengikuti proporsi jumlah proyek.':'Porsi pilar dari seluruh cakupan. Porsi subpilar dari pilar induknya.'}</p>
    <div className="portfolio-card-grid">
      {groups.map((pillar,index)=>{
        const choice={pillar},rows=scope.filter(row=>matchesSnapshotPillar(row,choice));
        const subgroups=new Map<string|null,SnapshotRow[]>();
        for(const row of rows){
          const sub=subFor(row),entries=subgroups.get(sub)??[];
          entries.push(row);subgroups.set(sub,entries);
        }
        // Keep an active choice removable even when a separate filter excludes its rows.
        if(active?.pillar===pillar&&active.sub!==undefined&&!subgroups.has(active.sub))subgroups.set(active.sub,[]);
        return <Card as="article" layout="existing" key={pillar??'unclassified'} className="panel portfolio-panel portfolio-pillar-card" style={{'--breakdown-color':colors[index]??'var(--muted)'} as CSSProperties}>
          <CardHeader as="h4" layout="existing"><PillarChoice choice={choice} label={pillar??unknownPillar} rows={rows} total={scope.length} active={active} choose={choose} showContract={showContract}/></CardHeader>
          <CardContent layout="existing">{subgroups.size>0&&<div className="portfolio-sub">
            {[...subgroups].sort(([a,ca],[b,cb])=>cb.length-ca.length||(a??unknownSub).localeCompare(b??unknownSub,'id')).map(([sub,entries])=>
              <PillarChoice key={JSON.stringify(sub)} choice={{pillar,sub}} label={sub??unknownSub} rows={entries} total={rows.length} active={active} choose={choose} showContract={showContract}/>)}
          </div>}</CardContent>
        </Card>;
      })}
    </div>
  </CardContent></Card>;
}
