import {months} from '../../../packages/shared/corporate-target';
import {dashboardRupiah} from '../../../packages/shared/money-display';
import {sumKnown,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export type SnapshotPeriodChoice='month'|'year';
const jakartaCalendar=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',year:'numeric',month:'numeric'});
export function snapshotCalendarPeriod(now=new Date()){
  const parts=jakartaCalendar.formatToParts(now);
  return {year:Number(parts.find(part=>part.type==='year')?.value),month:Number(parts.find(part=>part.type==='month')?.value)};
}
function periodRange(choice:SnapshotPeriodChoice,month:number):[number,number]{
  return choice==='year'?[0,12]:[month-1,month];
}
export function snapshotPeriodLabel(choice:SnapshotPeriodChoice,year:number,month:number){
  return choice==='year'?'Sampai dengan Desember '+year:'Bulan ini ('+months[month-1]+')';
}
export function matchesSnapshotPeriod(row:SnapshotRow,choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return row.monthly_amounts.slice(start,end).some(value=>value!==null&&BigInt(value)!==0n);
}
export function snapshotPeriodAmount(scope:SnapshotRow[],choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return sumKnown(scope.flatMap(row=>row.monthly_amounts.slice(start,end)));
}
export function SnapshotPeriodChart({scope,year,month,hasYear,active,choose}:{scope:SnapshotRow[];year:number;month:number;hasYear:boolean;active?:SnapshotPeriodChoice;choose:(choice:SnapshotPeriodChoice)=>void}){
  const choices:SnapshotPeriodChoice[]=['month','year'];
  const amounts=choices.map(choice=>({choice,value:snapshotPeriodAmount(scope,choice,month)}));
  const absolute=(value:bigint)=>value<0n?-value:value;
  const top=amounts.reduce((max,{value})=>value!==null&&absolute(value)>max?absolute(value):max,1n);
  return <section className="panel padded portfolio-period" aria-label="BA per periode">
    <h3>BA per periode</h3><p>{hasYear?'Invoice bulan ini dan total Januari–Desember '+year+'.':'Data invoice '+year+' belum tersedia pada laporan ini.'}</p>
    <div className="portfolio-period-rows">
      {amounts.map(({choice,value})=>{
        const label=snapshotPeriodLabel(choice,year,month),selected=hasYear&&active===choice;
        return <button key={choice} type="button" className="portfolio-choice" aria-label={'BA · '+label} aria-pressed={selected}
          disabled={!hasYear||!selected&&!scope.some(row=>matchesSnapshotPeriod(row,choice,month))} onClick={()=>choose(choice)}>
          <span>{label}</span>
          <span className="portfolio-track" aria-hidden="true"><span style={{width:Number(absolute(value??0n))/Number(top)*100+'%',background:value!==null&&value<0n?'var(--amber)':undefined}}/></span>
          <strong>{dashboardRupiah(value)}</strong>
        </button>;
      })}
    </div>
  </section>;
}
