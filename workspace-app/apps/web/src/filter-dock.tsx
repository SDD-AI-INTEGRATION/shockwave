import {Card as UiCard,CardContent as UiCardContent} from './restyle-components';
import {useState} from 'react';
import {X} from 'lucide-react';
import {Button} from './ui';
export type ActiveFilterChoice={key:string;label:string;remove:()=>void};
export function FilterDock({choices,reset,label,resetLabel}:{choices:ActiveFilterChoice[];reset:()=>void;label:string;resetLabel:string}){
  const [expanded,setExpanded]=useState(false);
  if(!choices.length)return null;
  return <UiCard as="aside" layout="existing" className="panel portfolio-filter-dock" aria-label={label}>
    <UiCardContent layout="existing"><div><strong>Filter aktif · {choices.length}</strong><Button className="button compact" onClick={()=>{setExpanded(false);reset()}}>{resetLabel}</Button></div>
    <div className="chips">{choices.slice(0,expanded?undefined:3).map(item=><button key={item.key} type="button" className="chip filter-selected" onClick={()=>{item.remove();if(choices.length<=4)setExpanded(false)}} aria-label={'Lepas '+item.label}>{item.label} <X size={12} aria-hidden="true"/></button>)}
      {choices.length>3&&<button type="button" className="chip" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'Ringkas':'+'+(choices.length-3)}</button>}
    </div></UiCardContent>
  </UiCard>;
}
