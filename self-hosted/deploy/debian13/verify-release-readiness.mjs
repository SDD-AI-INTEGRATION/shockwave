// Executed inside the deployed frontend; also imported by the isolated CI tests.
export async function verifyReleaseReadiness({
  request=fetch, now=Date.now, pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  deadlineMs=300000, requestTimeoutMs=35000, retryMs=5000,
}={}){
  const deadline=now()+deadlineMs;
  let reason='No readiness response';
  while(now()<deadline){
    let body;
    try{
      const response=await request('http://127.0.0.1:3000/api/ready',{
        signal:AbortSignal.timeout(Math.max(1,Math.min(requestTimeoutMs,deadline-now()))),
        cache:'no-store',
      });
      if(response.ok){
        body=await response.json();
        reason='Database or scanner not ready';
      }else{
        reason='Readiness HTTP '+response.status;
      }
    }catch{
      reason='Readiness request or response failed';
    }
    if(body?.scanner==='disabled')throw Error('Release rejected: document scanner disabled.');
    if(body?.database==='ok'&&body?.scanner==='ready'&&['restricted','compatibility'].includes(body.role)){
      return {database:body.database,scanner:body.scanner,role:body.role};
    }
    const remaining=deadline-now();
    if(remaining>0)await pause(Math.min(retryMs,remaining));
  }
  throw Error('Release not ready: '+reason);
}

if(process.argv[1]==='-'){
  try{
    const result=await verifyReleaseReadiness();
    console.log('Release readiness: '+JSON.stringify(result));
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}
