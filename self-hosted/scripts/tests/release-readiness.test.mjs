import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyReleaseReadiness} from '../../deploy/debian13/verify-release-readiness.mjs';

function fixture(responses){
  let elapsed=0,calls=0;
  const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
  return {
    options:{
      now:()=>elapsed,pause:async ms=>{elapsed+=ms},deadlineMs:30,retryMs:10,
      request:async(url)=>{
        assert.equal(url,'http://127.0.0.1:3000/api/ready');
        const result=responses[Math.min(calls++,responses.length-1)];
        if(result instanceof Error)throw result;
        return response(result.body,result.status);
      },
    },
    calls:()=>calls,
  };
}
const ready={database:'ok',scanner:'ready',role:'restricted'};
test('release readiness requires the ready scanner and database',async()=>{
  const f=fixture([{status:503},{body:ready}]);
  assert.deepEqual(await verifyReleaseReadiness(f.options),ready);
  assert.equal(f.calls(),2);
});
test('explicitly disabled scanner fails without further attempts',async()=>{
  const f=fixture([{body:{...ready,scanner:'disabled'}},{body:ready}]);
  await assert.rejects(verifyReleaseReadiness(f.options),/scanner disabled/);
  assert.equal(f.calls(),1);
});
test('a health-only or malformed readiness response never succeeds',async()=>{
  const f=fixture([{body:{status:'ok'}},{body:null}]);
  await assert.rejects(verifyReleaseReadiness(f.options),/Release not ready/);
  assert.equal(f.calls(),3);
});
test('scanner outage and rejected database role fail closed',async()=>{
  const f=fixture([new Error('offline'),{status:503},{body:{...ready,role:'invalid'}}]);
  await assert.rejects(verifyReleaseReadiness(f.options),/Release not ready/);
});
test('documented compatibility database role remains supported',async()=>{
  const f=fixture([{body:{...ready,role:'compatibility'}}]);
  assert.deepEqual(await verifyReleaseReadiness(f.options),{...ready,role:'compatibility'});
});
