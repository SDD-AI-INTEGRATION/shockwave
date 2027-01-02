import { Eye, EyeOff, LockKeyhole, Search, X } from 'lucide-react';
import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type CSSProperties, type ReactNode, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { FloatingPopover } from './floating-popover';
import {inputStyles,cn} from './restyle-components';

export const TextInput=forwardRef<HTMLInputElement,ComponentPropsWithoutRef<'input'>>(
  function TextInput(props,ref){return <input {...props} data-ui="input" data-slot="input" className={cn(inputStyles,props.className)} ref={ref}/>},
);

export function Checkbox({children,...props}:Omit<ComponentPropsWithoutRef<'input'>,'type'|'children'>&{children:ReactNode}){
  return <label data-slot="checkbox-label" className="design-checkbox"><input {...props} data-slot="checkbox" type="checkbox"/>{children}</label>;
}

type PasswordFieldProps=Omit<ComponentPropsWithoutRef<'input'>,'type'>&{label:string;hint?:string;labelAction?:ReactNode;lucideEye?:boolean};

export function PasswordField({label,hint,id,required,disabled,labelAction,lucideEye,'aria-describedby':describedBy,...props}:PasswordFieldProps){
  const generatedId=useId();
  const fieldId=id??generatedId;
  const hintId=hint?fieldId+'-hint':undefined;
  const [visible,setVisible]=useState(false);
  const action=(visible?'Sembunyikan ':'Tampilkan ')+label.toLocaleLowerCase('id');
  return <div className="field">
    {labelAction?<div className="password-label-row"><label htmlFor={fieldId}><FieldLabel label={label} required={required}/></label>{labelAction}</div>:<label htmlFor={fieldId}><FieldLabel label={label} required={required}/></label>}
    <div className="password-input">
      <LockKeyhole className="password-lock" size={17} aria-hidden="true"/>
      <TextInput {...props} id={fieldId} type={visible&&!disabled?'text':'password'} required={required} disabled={disabled}
        aria-describedby={[describedBy,hintId].filter(Boolean).join(' ')||undefined}/>
      <button type="button" className="password-toggle" aria-controls={fieldId} aria-label={action} title={action}
        disabled={disabled} onClick={()=>setVisible(value=>!value)}>
        {lucideEye?(visible?<Eye size={16} aria-hidden="true"/>:<EyeOff size={16} aria-hidden="true"/>):<span className={visible?'password-eye is-visible':'password-eye'} aria-hidden="true"/>}
      </button>
    </div>
    {hint&&<small id={hintId} className="muted">{hint}</small>}
  </div>;
}

type TextareaProps=ComponentPropsWithoutRef<'textarea'>&{grow?:'note'|'paragraph'};
export const Textarea=forwardRef<HTMLTextAreaElement,TextareaProps>(
  function Textarea({grow,rows,value,defaultValue,onInput,...props},ref){
    const field=useRef<HTMLTextAreaElement>(null);
    const minimum=rows??(grow==='paragraph'?6:3);
    useImperativeHandle(ref,()=>field.current!,[]);
    function resize(){
      const element=field.current;
      if(!grow||!element||!element.clientWidth||CSS.supports('field-sizing','content'))return;
      const scroll=element.scrollTop;
      element.style.height='auto';
      const borders=element.offsetHeight-element.clientHeight;
      element.style.height=element.scrollHeight+borders+'px';
      element.scrollTop=scroll;
    }
    useLayoutEffect(resize,[value,defaultValue,grow]);
    useLayoutEffect(()=>{
      if(!grow||!field.current||CSS.supports('field-sizing','content'))return;
      let width=0;
      const observer=new ResizeObserver(([entry])=>{
        if(entry.contentRect.width===width)return;
        width=entry.contentRect.width;
        resize();
      });
      observer.observe(field.current);
      return ()=>observer.disconnect();
    },[grow]);
    return <textarea {...props} data-ui="textarea" data-slot="textarea" className={cn(inputStyles,props.className)} ref={field} value={value} defaultValue={defaultValue}
      rows={grow?minimum:rows} data-grow={grow} style={grow?{...props.style,'--textarea-lines':minimum} as CSSProperties:props.style}
      onInput={event=>{onInput?.(event);resize()}}/>;
  },
);

export function SelectClear({label,onClear}:{label:string;onClear:()=>void}){
  return <button type="button" className="icon-button select-clear" aria-label={label} title={label} onClick={onClear}>
    <X size={16} aria-hidden="true"/>
  </button>;
}

type SelectProps=ComponentPropsWithoutRef<'select'>&{placeholder?:string;clearLabel?:string;searchable?:boolean;searchLabel?:string};
type SelectChoice={index:number;value:string;label:string;group:string;disabled:boolean};
function selectChoices(field:HTMLSelectElement):SelectChoice[]{
  return Array.from(field.options).flatMap((option,index)=>{
    if(option.hidden)return [];
    const group=option.parentElement instanceof HTMLOptGroupElement?option.parentElement:undefined;
    return [{index,value:option.value,label:option.label,group:group?.label??'',disabled:option.disabled||Boolean(group?.disabled)}];
  });
}
export function Select({placeholder,clearLabel,searchable=false,searchLabel,value,defaultValue,onChange,children,onPointerDown,onClick,onKeyDown,...props}:SelectProps){
  const [uncontrolled,setUncontrolled]=useState(defaultValue??'');
  const select=useRef<HTMLSelectElement>(null);
  const listId=useId();
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(-1);
  const [choices,setChoices]=useState<SelectChoice[]>([]);
  const [selection,setSelection]=useState(-1);
  const [label,setLabel]=useState(searchLabel??String(props['aria-label']??props.name??'pilihan'));
  const empty=(value??uncontrolled)==='';
  const term=query.trim().normalize('NFKC').toLocaleLowerCase('id');
  const visible=choices.filter(option=>!term||[option.label,option.group,option.value].join(' ').normalize('NFKC').toLocaleLowerCase('id').includes(term));
  function close(){setOpen(false);setQuery('');setActive(-1)}
  function show(){
    const field=select.current;
    if(!field||field.matches(':disabled')||props.multiple||Number(props.size??1)>1)return;
    const options=selectChoices(field);
    setChoices(options);setSelection(field.selectedIndex);setQuery('');
    setLabel(searchLabel??String(props['aria-label']??props.name??'pilihan'));
    setActive(options.findIndex(option=>option.index===field.selectedIndex&&!option.disabled));
    setOpen(true);
  }
  useLayoutEffect(()=>{
    if(!open)return;
    const field=select.current;
    if(!field||field.matches(':disabled')){close();return}
    const next=selectChoices(field);
    setChoices(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
    setSelection(field.selectedIndex);
  },[open,children,props.disabled,value]);
  function choose(option:SelectChoice){
    const field=select.current;
    if(!field||field.matches(':disabled')){close();return}
    const current=field.options[option.index];
    if(!current || current.value!==option.value || current.disabled || current.hidden || (current.parentElement instanceof HTMLOptGroupElement && current.parentElement.disabled))return;
    if(field.selectedIndex!==option.index){
      field.selectedIndex=option.index;
      // Use the real native select and bubbling change event. Existing form
      // validation, FormData, dependent state and native selectOption remain intact.
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    close();field.focus({preventScroll:true});
  }
  function move(event:KeyboardEvent<HTMLInputElement>){
    if(event.key==='Enter'){
      event.preventDefault();event.stopPropagation();
      const option=visible[active]&&!visible[active].disabled?visible[active]:visible.find(item=>!item.disabled);
      if(option)choose(option);
      return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();
    const direction=event.key==='ArrowUp'||event.key==='End'?-1:1;
    let next=event.key==='Home'?-1:event.key==='End'?visible.length:active;
    if(next<0&&direction<0)next=visible.length;
    for(let i=next+direction;i>=0&&i<visible.length;i+=direction){
      if(!visible[i].disabled){setActive(i);document.getElementById(listId+'-'+i)?.scrollIntoView({block:'nearest'});break;}
    }
  }
  const hasSearch=searchable&&!props.multiple&&Number(props.size??1)<=1;
  const native=<select ref={select} {...props} data-slot="select" className={cn(inputStyles,props.className)} value={value} defaultValue={value===undefined?(placeholder?defaultValue??'':defaultValue):undefined}
    aria-expanded={hasSearch?open:props['aria-expanded']} aria-controls={hasSearch&&open?listId:props['aria-controls']}
    onPointerDown={event=>{onPointerDown?.(event);if(!hasSearch||event.defaultPrevented||event.button!==0||event.currentTarget.matches(':disabled'))return;event.preventDefault();event.currentTarget.focus({preventScroll:true});if(open)close();else show()}}
    onClick={event=>{onClick?.(event);if(hasSearch&&!event.defaultPrevented){event.preventDefault();if(event.detail===0&&!open)show()}}}
    onKeyDown={event=>{onKeyDown?.(event);if(hasSearch&&!event.defaultPrevented&&['ArrowDown','ArrowUp','Enter',' '].includes(event.key)&&!event.currentTarget.matches(':disabled')){event.preventDefault();event.stopPropagation();show()}}}
    onChange={event=>{if(value===undefined)setUncontrolled(event.currentTarget.value);onChange?.(event)}}>
    {placeholder&&<option value="" disabled hidden>{placeholder}</option>}
    {children}
  </select>;
  const popup=hasSearch&&open&&select.current&&!select.current.matches(':disabled')?createPortal(
    <FloatingPopover anchor={select} onDismiss={close} className="search-select-menu form-select-menu">
      <div data-slot="search" className="search-box"><Search size={15} aria-hidden="true"/>
        <input data-slot="input" type="search" data-popover-focus="" role="combobox" aria-label={'Cari '+label.toLocaleLowerCase('id')}
          aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={visible[active]&&!visible[active].disabled?listId+'-'+active:undefined}
          placeholder={'Cari '+label.toLocaleLowerCase('id')} value={query}
          onChange={event=>{setQuery(event.target.value);setActive(-1)}} onKeyDown={move}/>
      </div>
      <ul data-slot="select-content" id={listId} role="listbox" aria-label={label}>
        {visible.map((option,index)=><li key={option.index} id={listId+'-'+index} role="option" data-slot="select-item"
          aria-selected={option.index===selection} aria-disabled={option.disabled||undefined}
          className={index===active?'highlighted':undefined}
          onPointerDown={event=>event.preventDefault()} onClick={event=>{event.preventDefault();event.stopPropagation();if(!option.disabled)choose(option)}}>
          {option.label}{option.group&&<small className="search-option-group">{option.group}</small>}
        </li>)}
      </ul>
      {!visible.length&&<p className="muted" role="status">Tidak ada hasil.</p>}
    </FloatingPopover>,select.current.closest('dialog')??document.body):null;
  if(!placeholder)return <>{native}{popup}</>;
  return <span className="select-example">
    {empty&&<span className="select-example-text" aria-hidden="true">{placeholder}</span>}
    {native}
    {clearLabel&&!empty&&!props.disabled&&!props.required&&String(props['aria-required'])!=='true'&&
      <SelectClear label={clearLabel} onClear={()=>{
        const field=select.current;
        if(!field||field.matches(':disabled'))return;
        field.value='';
        field.dispatchEvent(new Event('change',{bubbles:true}));
        field.focus();
      }}/>}
    {popup}
  </span>;
}


export function FieldLabel({label,required=false}:{label:string;required?:boolean}){
  return <span>{label}{required&&<span className="required-mark" aria-hidden="true">{'\u00a0*'}</span>}</span>;
}
export function FormField({label,required,children,...props}:ComponentPropsWithoutRef<'label'>&{
  label:string;required?:boolean;children:ReactNode;
}){
  return <label {...props} data-slot="field"><FieldLabel label={label} required={required}/>{children}</label>;
}
