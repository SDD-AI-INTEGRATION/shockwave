import {rupiahJuta} from '../../../packages/shared/money-display';
import {snapshotFullRupiah,snapshotSmallNegative,type SnapshotAmount} from '../../../packages/shared/snapshot-table';

export function SnapshotMoney({value,inline=false}:{value:SnapshotAmount;inline?:boolean}){
  if(snapshotSmallNegative(value)){
    const original='Nilai asli '+snapshotFullRupiah(value)+' sebelum pembulatan ke juta rupiah.';
    if(inline)return <span className="portfolio-money-inline" title={original}>
      <span aria-hidden="true">≈ Rp 0 ⓘ</span><span className="visually-hidden">{original}</span>
    </span>;
    return <details className="portfolio-money-note" onClick={event=>event.stopPropagation()}>
      <summary aria-label={'Nilai asli '+snapshotFullRupiah(value)}>≈ Rp 0 <span aria-hidden="true">ⓘ</span></summary>
      <small>{original}</small>
    </details>;
  }
  return <>{rupiahJuta(value??null)}</>;
}
