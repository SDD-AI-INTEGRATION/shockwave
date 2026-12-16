export type AssistantTurn={role:'user'|'assistant';content:string};
export type AssistantStreamDone={mode?:string;model?:string;sources?:string[];usage?:{input_tokens?:number;output_tokens?:number;total_tokens?:number};elapsed_ms?:number;coverage?:{selected:number;accessible:number};fallback_reason?:string};
export async function streamAssistant(
  question:string,history:AssistantTurn[],
  onDelta:(delta:string)=>void,onDone:(done:AssistantStreamDone)=>void,
  onWarning?:(message:string)=>void,
  onReplace?:(text:string)=>void,
):Promise<void> {
  const response=await fetch('/api/assistant/stream',{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Shockwave-Request':'1'},
    credentials:'same-origin',
    body:JSON.stringify({question,history:history.slice(-8)}),
  });
  if(!response.ok){
    if(response.status===401)window.dispatchEvent(new Event('shockwave-session-expired'));
    throw new Error(response.status===403?'Akses Tanya Asisten tidak diizinkan.':`Tanya Asisten gagal (HTTP ${response.status}).`);
  }
  if(!response.body)throw new Error('Streaming tidak tersedia pada koneksi ini.');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let pending='';
  let ended=false;
  const handle=(line:string)=>{
    if(!line.trim())return;
    const event=JSON.parse(line) as {type:string;text?:string}&AssistantStreamDone;
    if(event.type==='delta'&&event.text)onDelta(event.text);
    else if(event.type==='warning')onWarning?.(event.text||'Jawaban memerlukan peninjauan.');
    else if(event.type==='replace')onReplace?.(event.text||'Jawaban diblokir oleh kebijakan keamanan.');
    else if(event.type==='done'){ended=true;onDone(event);}
  };
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      pending+=decoder.decode(value,{stream:true});
      let cut:number;
      while((cut=pending.indexOf('\n'))!==-1){
        const line=pending.slice(0,cut);
        pending=pending.slice(cut+1);
        handle(line);
      }
      if(pending.length>100000)throw new Error('Respons terlalu besar.');
    }
    pending+=decoder.decode();
    if(pending.trim())handle(pending);
    if(!ended)throw new Error('Stream terputus sebelum selesai.');
  }finally{reader.releaseLock();}
}
