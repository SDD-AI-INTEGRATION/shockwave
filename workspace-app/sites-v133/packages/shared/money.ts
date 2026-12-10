export * from '../../../packages/shared/money.ts';
import { formatRupiah } from '../../../packages/shared/money.ts';

export const rupiahPerMillion=1_000_000;

export function formatRupiahMillionsCompact(amount:number){
  return formatRupiah(amount/rupiahPerMillion);
}

export function formatRupiahMillions(amount:number){
  return formatRupiahMillionsCompact(amount)+' juta';
}
