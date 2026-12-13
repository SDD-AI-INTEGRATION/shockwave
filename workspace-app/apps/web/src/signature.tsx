import { ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { documentImage } from './document-logo';
import { NavIcon } from './nav-icon';
import { Button, ErrorBox } from './ui';

export function Signature({label,value,change,disabled}: {label:string;value:string;disabled:boolean;change:(value:string)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const drawing=useRef(false);
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const request=useRef(0);
  useEffect(()=>()=>{request.current++},[]);
  async function upload(file:File){
    const token=++request.current;
    setPending(true);setError('');
    try{
      const signature=await documentImage(file,440);
      if(token===request.current){change(signature);setError('')}
    }catch(error){if(token===request.current)setError(file.name+'. '+(error as Error).message)}
    finally{if(token===request.current)setPending(false)}
  }
  function draw(e:PointerEvent<HTMLCanvasElement>,start=false) {
    if (disabled || pending) return;
    const element=e.currentTarget, bounds=element.getBoundingClientRect(),ctx=element.getContext('2d')!;
    const x=(e.clientX-bounds.left)*element.width/bounds.width,y=(e.clientY-bounds.top)*element.height/bounds.height;
    if(start){
      element.setPointerCapture(e.pointerId);drawing.current=true;ctx.strokeStyle='#102052';ctx.lineWidth=3;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+.1,y);ctx.stroke();
    } else if (drawing.current) {
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }
  return <div className="signature-field" aria-busy={pending}><strong>{label}</strong>{value?<img src={value} alt={'Tanda tangan '+label}/>:<canvas width={440} height={130} ref={canvas} onPointerDown={e=>draw(e,true)} onPointerMove={e=>draw(e)} onPointerCancel={()=>{drawing.current=false}} onPointerUp={()=>{if(drawing.current){drawing.current=false;request.current++;change(canvas.current!.toDataURL('image/png'))}}}/>}<div className="heading-actions"><input ref={input} hidden aria-label={'File tanda tangan '+label} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled||pending} onChange={event=>{
    const file=event.currentTarget.files?.[0];event.currentTarget.value='';
    if(!disabled&&file)void upload(file);
  }}/><Button className="button" type="button" disabled={disabled} pending={pending?'Menyiapkan tanda tangan…':undefined} onClick={()=>input.current?.click()} aria-label={(value?'Ganti ':'Unggah ')+label}><ImagePlus size={15}/> {value?'Ganti':'Unggah'}</Button>
  {value&&<Button className="button danger-text" type="button" disabled={disabled||pending} aria-label={'Hapus tanda tangan '+label} onClick={()=>{request.current++;setError('');change('')}}><NavIcon name="trash"/> Hapus</Button>}</div>{error&&<ErrorBox message={error}/>}</div>;
}
