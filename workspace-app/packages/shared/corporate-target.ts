import { z } from 'zod';

export const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const year=z.number().int().min(2000).max(2099);
const weight=z.number().min(0).max(100).refine(value=>Math.abs(value*100-Math.round(value*100))<1e-8);
const fullAllocation=(values:number[])=>values.reduce((sum,value)=>sum+Math.round(value*100),0)===10000;
const monthlyAllocation=z.tuple([weight,weight,weight]).refine(fullAllocation);
export const corporateTargetSchema=z.object({
  year, amount:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  weights:z.tuple([weight,weight,weight,weight]).refine(fullAllocation),
  monthly:z.tuple([monthlyAllocation,monthlyAllocation,monthlyAllocation,monthlyAllocation]).optional(),
});
export const portfolioPeriodSchema=z.object({year,month:z.number().int().min(1).max(12)});
export type CorporateTarget=z.infer<typeof corporateTargetSchema>;
export type PortfolioPeriod=z.infer<typeof portfolioPeriodSchema>;
export type PortfolioTargetInfo={period:PortfolioPeriod;target:CorporateTarget|null};
export type VersionedCorporateTarget=CorporateTarget&{version:number};

// Round once to whole Rupiah; exact basis-point arithmetic even at the safe integer limit.
export function cumulativeTarget(target:CorporateTarget,month:number){
  let numerator=0n;
  for(let i=0;i<4;i++){
    const completed=Math.max(0,Math.min(3,Math.trunc(month)-i*3));
    const allocation=target.monthly?.[i];
    const portion=allocation?3*allocation.slice(0,completed).reduce((s,v)=>s+Math.round(v*100),0):completed*10000;
    numerator+=BigInt(target.amount)*BigInt(Math.round(target.weights[i]*100))*BigInt(portion);
  }
  return Number((numerator+150000000n)/300000000n);
}

// A warning heuristic, never an automatic correction or database mutation.
// 1000x realized revenue vs configured annual target strongly suggests a
// Rupiah/Rp-juta unit mismatch. Legitimate extreme overperformance is possible;
// authorized finance users must verify the persisted Rupiah amount.
export function targetAmountRequiresReview(actual:bigint|null,annual:bigint|null):boolean{
  return actual!==null&&annual!==null&&actual>0n&&annual>0n&&actual>annual*1000n;
}
