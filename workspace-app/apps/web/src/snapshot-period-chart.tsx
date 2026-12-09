import {months} from '../../../packages/shared/corporate-target';
import {rupiahJuta} from '../../../packages/shared/money-display';
import {sumKnown,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export type SnapshotPeriodChoice='cutoff'|'year'|'december';
function periodRange(choice:SnapshotPeriodChoice,cutoff:number):[number,number]{
  return choice==='cutoff'?[0,cutoff]:choice==='year'?[0,12]:[11,12];
}
export function snapshotPeriodLabel(choice:SnapshotPeriodChoice,cutoff:number){
  return choice==='cutoff'?'Sampai dengan '+months[cutoff-1]:choice==='year'?'Sampai dengan Desember':'Desember';
}
export function matchesSnapshotPeriod(row:SnapshotRow,choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return row.monthly_amounts.slice(start,end).some(value=>value!==null&&BigInt(value)!==0n);
}
export function SnapshotPeriodChart({scope,cutoff,active,choose}:{scope:SnapshotRow[];cutoff:number;active?:SnapshotPeriodChoice;choose:(choice:SnapshotPeriodChoice)=>void}){
  const choices:SnapshotPeriodChoice[]=['cutoff','year','december'];
  const amounts=choices.map(choice=>{
    const [start,end]=periodRange(choice,cutoff);
    return {choice,value:sumKnown(scope.flatMap(row=>row.monthly_amounts.slice(start,end)))};
  });
  const absolute=(value:bigint)=>value<0n?-value:value;
  const top=amounts.reduce((max,{value})=>value!==null&&absolute(value)>max?absolute(value):max,1n);
  return <section className="panel padded portfolio-period" aria-label="BA per periode">
    <h3>BA per periode</h3><p>Akumulasi nilai invoice tercatat per periode (Rp juta). Cutoff mengikuti snapshot.</p>
    {amounts.map(({choice,value})=>{
      const label=snapshotPeriodLabel(choice,cutoff),selected=active===choice;
      return <button key={choice} type="button" className="portfolio-choice" aria-label={'BA · '+label+(choice==='cutoff'?' · cutoff':'')} aria-pressed={selected} disabled={!selected&&!scope.some(row=>matchesSnapshotPeriod(row,choice,cutoff))} onClick={()=>choose(choice)}>
        <span>{label}{choice==='cutoff'?' (cutoff)':''}</span>
        <span className="portfolio-track" aria-hidden="true"><span style={{width:Number(absolute(value??0n)*10000n/top)/100+'%',background:value!==null&&value<0n?'var(--amber)':undefined}}/></span>
        <strong>{rupiahJuta(value)}</strong>
      </button>;
    })}
  </section>;
}
