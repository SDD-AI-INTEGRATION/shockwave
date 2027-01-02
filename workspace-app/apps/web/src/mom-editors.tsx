import {Button as UiButton} from './ui';
import { NavIcon } from './nav-icon';
import { Button } from './ui';
import { Select, TextInput, Textarea } from './form-controls';
import { useId, useRef, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';

import { participantGroups, participantNames, type ParticipantKey } from '../../../packages/shared/document-workflow';

export function AttendeeFields({fields,change,onDraftChange}: {fields:Record<string,string>;change:(fields:Record<string,string>)=>void;onDraftChange:(dirty:boolean)=>void}){
  const [input,setInput]=useState('');
  const [group,setGroup]=useState<ParticipantKey>('attendeesInternal');
  const [edit,setEdit]=useState<{group:ParticipantKey;index:number}|null>(null);
  const entry=useRef<HTMLInputElement>(null);
  const list=(key:ParticipantKey)=>participantNames(fields[key]);
  const count=participantGroups.reduce((total,{key})=>total+list(key).length,0);
  function updateInput(value:string){
    setInput(value);
    onDraftChange(value.trim()!==(edit?list(edit.group)[edit.index]??'':'')||Boolean(edit&&edit.group!==group));
  }
  function resetInput(){setInput('');setEdit(null);if(group==='attendees')setGroup('attendeesInternal');onDraftChange(false)}
  function commit(text:string) {
    const added=participantNames(text);
    if(!added.length)return;
    const patch:Record<string,string[]>={};
    if(edit){
      patch[edit.group]=list(edit.group);
      patch[edit.group].splice(edit.index,1,...(edit.group===group?added:[]));
    }
    if(!edit||edit.group!==group)patch[group]=[...list(group),...added];
    change(Object.fromEntries(Object.entries(patch).map(([key,rows])=>[key,[...new Map(rows.map(name=>[name.toLocaleLowerCase('id'),name])).values()].join('\n')])));
    resetInput();entry.current?.focus();
  }
  return <div className="fields span-full mom-attendees">
    <div className="split"><h3>Daftar peserta</h3><span className="muted">{count} peserta</span></div>
    <div className="field-grid">
      <label className="field"><span>{edit?'Ubah nama peserta':'Nama peserta'}</span>
        <TextInput ref={entry} value={input} placeholder="Karyawan Contoh 01" onChange={event=>updateInput(event.target.value)}
          onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();commit(input)}if(event.key==='Escape')resetInput()}}
          onPaste={event=>{const text=event.clipboardData.getData('text');if(/[\r\n;]/.test(text)){event.preventDefault();commit(text)}}}/>
      </label>
      <label className="field"><span>Pihak peserta</span>
        <Select searchable searchLabel="Pihak peserta" value={group} onChange={event=>{
          const next=event.target.value as ParticipantKey;
          setGroup(next);onDraftChange(Boolean(edit?edit.group!==next||input.trim()!==list(edit.group)[edit.index]:input.trim()));
        }}>
          {participantGroups.filter(({key})=>key!=='attendees'||group==='attendees').map(({key,label})=><option key={key} value={key}>{label}</option>)}
        </Select>
      </label>
    </div>
    <div className="heading-actions">
      <Button className="button primary" type="button" disabled={!input.trim()} onClick={()=>commit(input)}><Plus size={15}/> {edit?'Simpan':'Tambah'}</Button>
      {edit&&<UiButton className="icon-button" type="button" aria-label="Batal mengubah peserta" onClick={resetInput}><X size={17}/></UiButton>}
    </div>
    <small className="muted">Pilih pihak peserta, lalu tekan Enter untuk menambahkan. Nama lama tetap ada dan bisa dikelompokkan lewat tombol Ubah.</small>
    {participantGroups.map(({key,label})=>{
      const names=list(key);
      return names.length>0&&<div key={key}>
        <strong>{label}</strong>
        <ul className="mom-attendee-chips" aria-label={label}>{names.map((name,i)=><li className={edit?.group===key&&edit.index===i?'selected':''} key={name+i}>
          <span>{name}</span>
          <UiButton className="icon-button" type="button" onClick={()=>{setEdit({group:key,index:i});setGroup(key);setInput(name);onDraftChange(false);entry.current?.focus()}} aria-label={'Ubah '+name}><Pencil size={13}/></UiButton>
          <UiButton className="icon-button danger-text" type="button" onClick={()=>{change({[key]:names.filter((_,index)=>index!==i).join('\n')});if(edit)resetInput()}} aria-label={'Hapus '+name}><NavIcon name="trash"/></UiButton>
        </li>)}</ul>
      </div>;
    })}
  </div>;
}

type BlockType='heading'|'subheading'|'list'|'ordered'|'paragraph';
type OutcomeBlock={type:BlockType;lines:string[]};
const syntax=/^(#{1,2}|>|-|\d+\.)[ \t]+/;

export function readOutcome(value:string):OutcomeBlock[]{
  const blocks:OutcomeBlock[]=[];
  let separated=false;
  for(const line of value.split(/\r?\n/)){
    const text=line.trimStart();
    const match=syntax.exec(text);
    const content=text.slice(match?.[0].length??0).trimEnd();
    if(!content){separated=true;continue}
    const marker=match?.[1];
    const type=marker==='#'?'heading':marker==='##'||marker==='>'?'subheading':marker==='-'?'list':marker?'ordered':'paragraph';
    const last=blocks.at(-1);
    if(!separated&&last?.type===type&&['list','ordered','paragraph'].includes(type))last.lines.push(content);
    else blocks.push({type,lines:[content]});
    separated=false;
  }
  return blocks;
}

// Previous rich editor stored line markers rather than HTML. Some older
// imported records may contain HTML; parse that only in an inert template and
// read text, never insert markup or load resources. Nothing is rewritten
// unless the user actually edits this field.
const legacyHtml=/<(?:div|p|h[1-6]|ul|ol|li|br|strong|b|em|i)\b[^>]*>/i;

function legacyHtmlText(value:string){
  const template=document.createElement('template');
  template.innerHTML=value;
  function text(node:Node):string{
    if(node.nodeType===Node.TEXT_NODE)return node.textContent??'';
    if(!(node instanceof Element)||node.matches('script,style,iframe,object,svg,img,link,template,noscript'))return '';
    if(node.tagName==='BR')return '\n';
    if(node.matches('ul,ol')){
      return Array.from(node.children).filter(item=>item.tagName==='LI').map((item,index)=>
        (node.tagName==='OL'?(index+1)+'. ':'• ')+Array.from(item.childNodes,text).join('').trim()+'\n').join('');
    }
    const content=Array.from(node.childNodes,text).join('');
    return node.matches('p,div,h1,h2,h3,h4,h5,h6,section,article,li,blockquote')?content+'\n':content;
  }
  return Array.from(template.content.childNodes,text).join('').trimEnd();
}

export function plainOutcome(value:string,plain=false){
  if(plain)return value;
  if(legacyHtml.test(value))return legacyHtmlText(value);
  // Remove only the rich text heading/list syntax, retaining textual labels,
  // blank lines, and the numbering itself. Untouched values remain original.
  return value.split(/\r?\n/).map(line=>line.replace(/^(\s*)(?:#{1,2}|>)[ \t]+/,'$1')
    .replace(/^(\s*)-[ \t]+/,'$1• ')).join('\n');
}

export function OutcomeField({label,value,plain=false,change,readOnly=false}:{
  label:string;value:string;plain?:boolean;change:(value:string)=>void;readOnly?:boolean;
}){
  const id=useId();
  return <div className="field span-full mom-outcome-editor">
    <label htmlFor={id}>{label}</label>
    <Textarea id={id} value={plainOutcome(value,plain)} grow={label==='Hasil Rapat Saat Ini'?'paragraph':'note'}
      readOnly={readOnly} placeholder="Tulis hasil dan keputusan rapat." onChange={event=>change(event.target.value)}/>
  </div>;
}
export function Outcome({value,plain=false}: {value:string;plain?:boolean}){
  if(plain||legacyHtml.test(value))return <p className="pre-wrap">{plainOutcome(value,plain)}</p>;
  return <>{readOutcome(value).map(({type,lines},i)=>{
    if(type==='heading')return <h5 key={i}>{lines[0]}</h5>;
    if(type==='subheading')return <h6 key={i}>{lines[0]}</h6>;
    if(type==='list'||type==='ordered'){
      const List=type==='ordered'?'ol':'ul';
      return <List key={i}>{lines.map((line,index)=><li key={index}>{line}</li>)}</List>;
    }
    return <p className="pre-wrap" key={i}>{lines.join('\n')}</p>;
  })}</>;
}
