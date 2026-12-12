import {months} from '../../../packages/shared/corporate-target';
import {dashboardRupiah} from '../../../packages/shared/money-display';
import {sumKnown,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export type SnapshotPeriodChoice='previous'|'cutoff'|'month';
function periodRange(choice:SnapshotPeriodChoice,cutoff:number):[number,number]{
  return choice==='previous'?[0,cutoff-1]:choice==='cutoff'?[0,cutoff]:[cutoff-1,cutoff];
}
export function snapshotPeriodLabel(choice:SnapshotPeriodChoice,cutoff:number){
  if(choice==='previous')return cutoff===1?'Belum ada periode sebelumnya':'Sampai dengan '+months[cutoff-2];
  return choice==='cutoff'?'Sampai dengan '+months[cutoff-1]:months[cutoff-1];
}
export function matchesSnapshotPeriod(row:SnapshotRow,choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return row.monthly_amounts.slice(start,end).some(value=>value!==null&&BigInt(value)!==0n);
}
export function snapshotPeriodAmount(scope:SnapshotRow[],choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return sumKnown(scope.flatMap(row=>row.monthly_amounts.slice(start,end)));
}
export function SnapshotPeriodChart({scope,cutoff,active,choose}:{scope:SnapshotRow[];cutoff:number;active?:SnapshotPeriodChoice;choose:(choice:SnapshotPeriodChoice)=>void}){
  const choices:SnapshotPeriodChoice[]=['previous','cutoff','month'];
  const amounts=choices.map(choice=>({choice,value:snapshotPeriodAmount(scope,choice,cutoff)}));
  const absolute=(value:bigint)=>value<0n?-value:value;
  const top=amounts.reduce((max,{value})=>value!==null&&absolute(value)>max?absolute(value):max,1n);
  return <section className="panel padded portfolio-period" aria-label="BA per periode">
    <h3>BA per periode</h3><p>Akumulasi invoice sebelum dan sampai periode laporan.</p>
    <div className="portfolio-period-rows">
      {amounts.map(({choice,value})=>{
        const available=choice!=='previous'||cutoff>1;
        const label=snapshotPeriodLabel(choice,cutoff),selected=available&&active===choice;
        return <button key={choice} type="button" className="portfolio-choice" aria-label={'BA · '+label} aria-pressed={selected} disabled={!available||(!selected&&!scope.some(row=>matchesSnapshotPeriod(row,choice,cutoff)))} onClick={()=>{if(available)choose(choice)}}>
          <span>{label}</span>
          <span className="portfolio-track" aria-hidden="true"><span style={{width:Number(absolute(value??0n))/Number(top)*100+'%',background:value!==null&&value<0n?'var(--amber)':undefined}}/></span>
          <strong>{dashboardRupiah(value)}</strong>
        </button>;
      })}
    </div>
  </section>;
}
