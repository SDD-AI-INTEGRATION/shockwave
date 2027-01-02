import {PlotBar} from './restyle-charts';
import {Card,CardHeader,CardContent,CardFooter} from './restyle-components';
import {months} from '../../../packages/shared/corporate-target';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';
import {sumKnown,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export type SnapshotPeriodChoice='month'|'year'|'later'|'remaining';
const jakartaCalendar=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',year:'numeric',month:'numeric'});
export function snapshotCalendarPeriod(now=new Date()){
  const parts=jakartaCalendar.formatToParts(now);
  return {year:Number(parts.find(part=>part.type==='year')?.value),month:Number(parts.find(part=>part.type==='month')?.value)};
}
function periodRange(choice:SnapshotPeriodChoice,month:number):[number,number]{
  switch(choice){
    case 'year':return [0,12];
    case 'later':return [month,12];
    case 'remaining':return [month-1,12];
    case 'month':return [month-1,month];
  }
}
export function snapshotPeriodLabel(choice:SnapshotPeriodChoice,year:number,month:number){
  switch(choice){
    case 'year':return 'Sampai dengan Desember '+year;
    case 'later':return (month===11?'Desember':months[month]+'–Desember')+' '+year;
    case 'remaining':return 'Total '+months[month-1]+'–Desember '+year;
    case 'month':return 'Bulan ini ('+months[month-1]+')';
  }
}
export function matchesSnapshotPeriod(row:SnapshotRow,choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return row.monthly_amounts.slice(start,end).some(value=>value!==null&&BigInt(value)!==0n);
}
export function snapshotPeriodAmount(scope:SnapshotRow[],choice:SnapshotPeriodChoice,cutoff:number){
  const [start,end]=periodRange(choice,cutoff);
  return sumKnown(scope.flatMap(row=>row.monthly_amounts.slice(start,end)));
}
export function SnapshotPeriodChart({scope,year,month,hasYear,active,choose,contract}:{scope:SnapshotRow[];year:number;month:number;hasYear:boolean;active?:SnapshotPeriodChoice;choose:(choice:SnapshotPeriodChoice)=>void;contract?:bigint|null}){
  const detailed=contract!==undefined;
  const choices:SnapshotPeriodChoice[]=detailed?['year']:['month','year'];
  if(detailed&&hasYear){
    choices.push('month');
    if(month<12)choices.push('later');
    if(month>1&&month<12)choices.push('remaining');
  }
  const amounts=choices.map(choice=>({choice,value:snapshotPeriodAmount(scope,choice,month)}));
  const absolute=(value:bigint)=>value<0n?-value:value;
  const top=amounts.reduce((max,{value})=>value!==null&&absolute(value)>max?absolute(value):max,1n);
  const title=detailed?'Potensi revenue bulan ini hingga akhir tahun':'BA per periode';
  return <Card className="portfolio-period" aria-label={title}>
    <CardHeader><h3>{title}</h3></CardHeader><CardContent><p>{detailed?'Nilai BA dibandingkan dengan total kontrak porsi '+year+'. Pilih periode untuk melihat proyek.':hasYear?'Invoice bulan ini dan total Januari–Desember '+year+'.':'Data invoice '+year+' belum tersedia pada laporan ini.'}</p>
    <div className="portfolio-period-rows">
      {amounts.map(({choice,value})=>{
        const label=detailed&&choice==='year'?'Januari–Desember '+year:snapshotPeriodLabel(choice,year,month);
        const available=hasYear||detailed&&choice==='year';
        const selected=available&&active===choice;
        const share=contract&&contract>0n&&value!==null?Number(value)*100/Number(contract):null;
        return <button key={choice} type="button" className="portfolio-choice" aria-label={'BA · '+label} aria-pressed={selected}
          disabled={!available||!selected&&!scope.some(row=>matchesSnapshotPeriod(row,choice,month))} onClick={()=>choose(choice)}>
          <span>{label}</span>
          <span className="portfolio-track" aria-hidden="true"><PlotBar value={Number(absolute(value??0n))/Number(top)*100} color={value!==null&&value<0n?'var(--amber)':'var(--accent)'} horizontal/></span>
          <strong>{dashboardRupiah(value,detailed)}{share!==null&&' · '+dashboardWholeNumber.format(share)+'%'}</strong>
        </button>;
      })}
    </div>
  </CardContent></Card>;
}
