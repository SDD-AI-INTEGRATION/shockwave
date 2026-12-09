import {rupiahJuta} from '../../../packages/shared/money-display';
import {months} from '../../../packages/shared/corporate-target';
import {sumKnown,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';

export function matchesSnapshotInvoice(row:SnapshotRow,index:number){
  const value=row.monthly_amounts[index]??null;
  return value!==null&&BigInt(value)!==0n;
}
const number=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
export function SnapshotInvoiceChart({scope,year,active,choose}:{scope:SnapshotRow[];year:number;active?:number;choose:(index:number)=>void}){
  const amounts=months.map((_,index)=>sumKnown(scope.map(row=>row.monthly_amounts[index]??null)));
  const balance=scope.length&&scope.every(row=>row.contract_amount!==null&&row.actual_amount!==null)?
    scope.reduce((total,row)=>total+BigInt(row.contract_amount!)-BigInt(row.actual_amount!),0n):null;
  // Number is used only for plot geometry; displayed currency and percentages use integer Rupiah.
  const values=amounts.map(value=>Number(value??0n));
  const minimum=Math.min(0,...values),maximum=Math.max(0,...values);
  const range=(maximum-minimum||1_000_000)/4;
  const magnitude=10**Math.floor(Math.log10(range));
  const step=([1,2,2.5,5,10].find(factor=>factor*magnitude>=range)??10)*magnitude;
  const first=Math.floor(minimum/step),last=Math.ceil((maximum||(minimum===0?step:0))/step);
  const position=(value:number)=>(value/step-first)/(last-first)*100;
  const zero=position(0),ticks=Array.from({length:last-first+1},(_,i)=>(first+i)*step);
  const share=(value:bigint|null)=>value===null||balance===null||balance<=0n?'—':number.format(Number(value*10000n/balance)/100)+'%';
  const axisValue=(value:number)=>Math.abs(value)>=1_000_000_000?number.format(value/1_000_000_000)+' rb':number.format(value/1_000_000);
  return <section className="panel padded portfolio-invoice" aria-label="Invoice bulanan workbook">
    <h3>Invoice bulanan workbook</h3>
    <div className="portfolio-invoice-meta">
      <p>Persentase terhadap selisih kontrak porsi {year} dan realisasi. Nilai mengikuti workbook; bukan verifikasi status penagihan.</p><span>{year} · Rp juta</span>
    </div>
    <div className="portfolio-months">
      {[0,3,6,9].map(start=><div className="portfolio-month-group" key={start}>
        <div className="portfolio-month-axis" aria-hidden="true">{ticks.map(tick=><span key={tick} style={{bottom:position(tick)+'%'}}>{axisValue(tick)}</span>)}</div>
        <div className="portfolio-month-plot">
          <div className="portfolio-month-guides" aria-hidden="true">{ticks.map(tick=><i key={tick} data-zero={tick===0} style={{bottom:position(tick)+'%'}}/>)}</div>
          {amounts.slice(start,start+3).map((value,offset)=>{
            const index=start+offset,point=position(Number(value??0n)),percent=share(value);
            const selectable=scope.some(row=>matchesSnapshotInvoice(row,index));
            return <button key={index} type="button" aria-label={months[index]+' · '+(value===null?'Nominal belum tersedia':rupiahJuta(value))+' · '+percent}
              aria-pressed={active===index} disabled={!selectable&&active!==index} onClick={()=>choose(index)}>
              <span className="portfolio-month-column" aria-hidden="true">
                <span className="portfolio-month-annotation" style={{bottom:Math.max(zero,point)+'%'}}><strong>{rupiahJuta(value)}</strong><small>{percent}</small></span>
                {value!==null&&value!==0n&&<i data-negative={value<0n} style={{bottom:Math.min(zero,point)+'%',height:Math.abs(point-zero)+'%'}}/>}
              </span>
              <span>{months[index].slice(0,3)}</span>
            </button>;
          })}
        </div>
      </div>)}
    </div>
    {(balance===null||balance<=0n)&&<p className="muted">Persentase tidak tersedia: selisih kontrak dan realisasi tidak lengkap atau tidak positif.</p>}
    <p className="muted">Pilih bulan untuk melihat baris dengan nominal tercatat bukan nol. Persentase menggunakan selisih bersih, bukan total BA positif.</p>
  </section>;
}
