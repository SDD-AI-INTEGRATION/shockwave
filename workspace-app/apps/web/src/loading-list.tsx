import {Skeleton} from './restyle-components';
import { useEffect, useState } from 'react';
import { Button, api, ErrorBox, PendingStatus } from './ui';

export function useLoadingList<T>(path:string|undefined,onLoad?:(items:T[])=>void){
  const [items,setItems]=useState<T[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [attempt,setAttempt]=useState(0);

  function retry(){
    setError('');setLoading(true);setAttempt(value=>value+1);
  }

  useEffect(()=>{
    if(!path)return;
    let current=true;
    api<T[]>(path).then(data=>{
      if(!current)return;
      setItems(data);onLoad?.(data);
    }).catch(failure=>{
      if(current)setError((failure as Error).message);
    }).finally(()=>{
      if(current)setLoading(false);
    });
    return ()=>{current=false};
  },[path,onLoad,attempt]);

  return {items,setItems,error,loading,retry};
}

export function usePagedLoadingList<T>(path:string|undefined,pageSize=100){
  const [items,setItems]=useState<T[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [attempt,setAttempt]=useState(0);

  function retry(){
    setError('');setLoading(true);setAttempt(value=>value+1);
  }

  useEffect(()=>{
    if(!path)return;
    let current=true;
    void (async()=>{
      try{
        const loaded:T[]=[];
        for(let offset=0;;offset+=pageSize){
          const separator=path.includes('?')?'&':'?';
          const page=await api<T[]>(path+separator+'limit='+pageSize+'&offset='+offset);
          loaded.push(...page);
          if(page.length<pageSize)break;
        }
        if(current)setItems(loaded);
      }catch(failure){if(current)setError((failure as Error).message)}
      finally{if(current)setLoading(false)}
    })();
    return ()=>{current=false};
  },[path,pageSize,attempt]);

  return {items,setItems,error,loading,retry};
}

export function LoadingArea({message,error,retry}:{message:string;error?:string;retry:()=>void}){
  return <div className="fields">
    {error?<><ErrorBox message={error}/><div><Button type="button" className="button" onClick={retry}>Coba lagi</Button></div></>:<>
      <PendingStatus message={message}/>
      <Skeleton/>
    </>}
  </div>;
}
