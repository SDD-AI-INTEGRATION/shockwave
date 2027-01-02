import {ConflictException} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {z} from 'zod';

const signedAmount=z.string().regex(/^-?\d{1,15}$/).nullable();
const label=z.string().trim().max(500);
export const portfolioEdit=z.object({
  snapshotId:z.uuid(),version:z.number().int().min(0).max(2_147_483_646),
  alias:label,division:label,reportStatus:z.enum(['Open','Close']).optional(),billingStatus:label,documentStatus:label,conclusion:label.optional(),risk:z.enum(["BAU","Perlu Atensi"]).optional(),
  contract:z.string().regex(/^\d{1,15}$/).nullable(),actual:signedAmount,
  months:z.array(signedAmount).length(12),
}).strict();
type Edit=z.infer<typeof portfolioEdit>;
type Fields=Omit<Edit,'snapshotId'|'version'>;
type Cell=string|number|boolean|null;

export function applyPortfolioEdit<T extends {source_values:Cell[];contract_amount:string|null;actual_amount:string|null;monthly_amounts:(string|null)[]}>(row:T,fields:Fields|null|undefined):T{
  if(!fields)return row;
  const values=[...row.source_values];
  const cell=(amount:string|null)=>amount===null?null:Number(amount)/1_000_000;
  values[3]=fields.alias||null;
  values[5]=fields.division||null;
  values[10]=cell(fields.contract);
  values[11]=cell(fields.actual);
  fields.months.forEach((amount,index)=>{values[12+index]=cell(amount)});
  if(fields.reportStatus!==undefined)values[24]=fields.reportStatus;
  values[25]=fields.billingStatus||null;
  values[26]=fields.documentStatus||null;
  // Preserve the historical source conclusion for legacy payloads; age is
  // calculated from project dates/status and Risk is independent.
  if(fields.conclusion!==undefined)values[30]=fields.conclusion||null;
  if(fields.risk!==undefined){
    if(values.length===32){values[32]=values[31];values[31]=null;}
    while(values.length<35)values.push(null);
    values[34]=fields.risk;
  }
  return {...row,source_values:values,contract_amount:fields.contract,actual_amount:fields.actual,monthly_amounts:fields.months};
}

export async function savePortfolioEdit(c:PoolClient,projectId:string,edit:Edit){
  const {snapshotId,version,...fields}=edit;
  const active=await c.query('SELECT snapshot_id FROM portfolio_active_publication WHERE singleton FOR SHARE');
  if(active.rows[0]?.snapshot_id!==snapshotId)throw new ConflictException('Laporan aktif sudah berubah. Buka ulang detail proyek.');
  if(fields.reportStatus!==undefined&&!(await c.query('SELECT 1 FROM portfolio_snapshot_rows WHERE snapshot_id=$1 AND project_id=$2 LIMIT 1',[snapshotId,projectId])).rowCount)throw new ConflictException('Stat Proy hanya dapat diubah untuk proyek yang tercakup dalam laporan aktif.');
  const data=[snapshotId,projectId,JSON.stringify(fields),version];
  const result=version===0
    ?await c.query('INSERT INTO project_portfolio_edits(snapshot_id,project_id,fields) SELECT $1,$2,$3 WHERE $4::int=0 ON CONFLICT DO NOTHING',data)
    :await c.query('UPDATE project_portfolio_edits SET fields=fields||$3::jsonb,version=version+1 WHERE snapshot_id=$1 AND project_id=$2 AND version=$4',data);
  if(!result.rowCount)throw new ConflictException('Data invoice sudah diubah. Buka ulang detail untuk memuat perubahan terbaru.');
}
