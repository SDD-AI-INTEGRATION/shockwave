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
export const initialWorkbookPeriod:PortfolioPeriod={year:2026,month:12};
// Synthetic preview target; production values must be configured by authorized users.
export const initialCorporateTarget:CorporateTarget={year:2026,amount:100_000_000_000,weights:[25,25,25,25]};

export function cumulativeTarget(target:CorporateTarget,month:number){
  return target.weights.reduce((sum,weight,index)=>{
    const completed=Math.max(0,Math.min(3,month-index*3));
    const allocation=target.monthly?.[index];
    const portion=allocation?allocation.slice(0,completed).reduce((total,value)=>total+value,0)/100:completed/3;
    return sum+target.amount*weight/100*portion;
  },0);
}
