import {dashboardRupiah,rupiahJuta} from '../../../packages/shared/money-display';
import {snapshotFullRupiah,snapshotSmallNegative,type SnapshotAmount} from '../../../packages/shared/snapshot-table';

export function SnapshotMoney({value,inline=false,dashboard=false}:{value:SnapshotAmount;inline?:boolean;dashboard?:boolean}){
  if(snapshotSmallNegative(value)){
    const fullAmount=snapshotFullRupiah(value);
    const original='Nilai asli '+(dashboard?fullAmount.replace('Rp ',''):fullAmount)+' sebelum pembulatan.';
    const rounded=dashboard?'≈ 0':'≈ Rp 0';
    if(inline)return <span className="portfolio-money-inline" title={original}>
      <span aria-hidden="true">{rounded} ⓘ</span><span className="visually-hidden">{original}</span>
    </span>;
    return <details className="portfolio-money-note" onClick={event=>event.stopPropagation()}>
      <summary aria-label={original}>{rounded} <span aria-hidden="true">ⓘ</span></summary>
      <small>{original}</small>
    </details>;
  }
  return <>{dashboard?dashboardRupiah(value??null):rupiahJuta(value??null)}</>;
}
