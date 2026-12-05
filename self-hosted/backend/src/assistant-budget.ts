import {HttpException} from '@nestjs/common';
import type {Pool} from 'pg';
import {positiveSetting} from './limits.js';
import {transaction} from './db.js';

export async function reserveAI(db:Pool,userId:string,tokens:number) {
  return transaction(db,async c=>{
    const {rows:[{day}]}=await c.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date::text AS day");
    // Global first gives concurrent users the same lock order.
    for(const [scope,prefix,requests,budget] of [
      ['global','GLOBAL',5000,20000000],[userId,'USER',150,1000000],
    ] as const){
      await c.query('INSERT INTO assistant_daily_usage(day,scope) VALUES($1,$2) ON CONFLICT DO NOTHING',[day,scope]);
      const result=await c.query(`UPDATE assistant_daily_usage SET requests=requests+1,tokens=tokens+$3
        WHERE day=$1 AND scope=$2 AND requests<$4 AND tokens+$3<=$5 RETURNING scope`,
        [day,scope,tokens,positiveSetting('AI_'+prefix+'_REQUESTS_PER_DAY',requests),positiveSetting('AI_'+prefix+'_TOKENS_PER_DAY',budget)]);
      if(!result.rowCount)throw new HttpException('Kuota harian Asisten AI sudah tercapai. Coba kembali besok.',429);
    }
    await c.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'assistant.tokens.reserved',$2)",[userId,String(tokens)]);
    return day as string;
  });
}
export async function settleAI(db:Pool,userId:string,day:string,reserved:number,actual:number){
  if(!Number.isSafeInteger(actual)||actual<0)return;
  await transaction(db,async c=>{
    for(const scope of ['global',userId])
      await c.query('UPDATE assistant_daily_usage SET tokens=tokens+$3 WHERE day=$1 AND scope=$2',[day,scope,actual-reserved]);
    await c.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'assistant.tokens.used',$2)",[userId,String(actual)]);
  });
}
