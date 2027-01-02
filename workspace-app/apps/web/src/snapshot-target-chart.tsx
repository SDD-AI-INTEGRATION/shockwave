import {StackBar} from './restyle-charts';
import {Card,CardHeader,CardContent,CardFooter} from './restyle-components';
import type {CSSProperties} from 'react';
import {cumulativeTarget,months,type CorporateTarget} from '../../../packages/shared/corporate-target';
import {dashboardRupiah,dashboardWholeNumber} from '../../../packages/shared/money-display';

const decimalNumber=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
export function SnapshotTargetChart({target,cutoff,actual,fullScope,achievement,whole=false}:{target:CorporateTarget;cutoff:number;actual:bigint|null;fullScope:boolean;achievement:number|null;whole?:boolean}){
  const format=whole?dashboardWholeNumber:decimalNumber;
  const annual=BigInt(target.amount),period=BigInt(cumulativeTarget(target,cutoff));
  const share=Number(period*10000n/annual)/100;
  const gap=fullScope&&actual!==null?period-actual:null;
  const displayedShare=whole?Number(period)*100/Number(annual):share;
  const displayedAchievement=whole&&achievement!==null&&actual!==null&&period>0n?Number(actual)*100/Number(period):achievement;
  const quarters=target.weights.map((weight,index)=>({
    weight,label:months[index*3].slice(0,3)+'–'+months[index*3+2].slice(0,3),
    amount:BigInt(cumulativeTarget(target,(index+1)*3))-BigInt(cumulativeTarget(target,index*3)),
  }));
  return <Card padded={false} className="portfolio-panel portfolio-target-panel" aria-label={'Pembagian target '+target.year}>
    <CardHeader className="portfolio-target-heading"><h3>Pembagian target {target.year}</h3><div>Target tahunan <strong>{dashboardRupiah(annual,whole)}</strong></div></CardHeader><CardContent>
    <p>Cut-off {months[cutoff-1]} {target.year} · {format.format(displayedShare)}% dari target tahunan</p>
    <div className="portfolio-target" style={{'--target-position':share+'%'} as CSSProperties}>
      <div className="portfolio-target-track" role="group" aria-label="Bobot target kuartal">
        {quarters.map(({weight},index)=><span key={index} style={{flex:weight,display:weight===0?'none':undefined}} aria-label={'Q'+(index+1)+' · '+format.format(weight)+'%'}>{weight>=12?'Q'+(index+1)+' · '+format.format(weight)+'%':''}</span>)}
        <StackBar segments={quarters.map((item,index)=>({name:'Q'+(index+1),value:item.weight,color:'var(--restyle-quarter-'+(index+1)+')'}))}/>
      </div>
      <span className="portfolio-target-marker">{months[cutoff-1]} · {format.format(displayedShare)}%</span><i aria-hidden="true"/>
    </div>
    <ul className="portfolio-target-legend" aria-label="Nominal target per kuartal">
      {quarters.map(({label,weight,amount},index)=><li key={index}><i aria-hidden="true"/><span>{label} · {format.format(weight)}%</span><strong>{dashboardRupiah(amount,whole)}</strong></li>)}
    </ul>
    <dl className="detail-grid portfolio-target-results">
      <div><dt>Target periode</dt><dd>{dashboardRupiah(period,whole)}</dd></div>
      <div><dt>Selisih ke target periode</dt><dd>{dashboardRupiah(gap,whole)}</dd></div>
      <div><dt>Capaian target periode</dt><dd>{displayedAchievement===null?'—':format.format(displayedAchievement)+'%'}</dd></div>
    </dl></CardContent>
    <CardFooter><p>{target.monthly?'Mengikuti pembagian bulanan di Data master.':'Bobot setiap kuartal dibagi rata ke tiga bulan.'}{!fullScope?' Capaian dan selisih hanya tersedia untuk akun dengan cakupan korporat lengkap.':' Capaian dan selisih menggunakan seluruh portofolio, tidak mengikuti filter proyek.'}</p></CardFooter>
  </Card>;
}
