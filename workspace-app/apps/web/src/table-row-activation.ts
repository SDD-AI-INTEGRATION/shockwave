// C374a: opt-in row activation, independent of the legacy DataTable onRow API.
const interactiveSelector='button,a,input,select,textarea,label,summary,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="menuitem"],[tabindex]';
type RowEvent={target:EventTarget|null;currentTarget:HTMLElement};
type KeyEvent=RowEvent&{key:string;repeat:boolean;preventDefault:()=>void};
export function rowActivation(onActivate?:()=>void){
  if(!onActivate)return {};
  return {
    tabIndex:0,
    onClick(event:RowEvent){
      const {target,currentTarget:row}=event;
      if(!(target instanceof Element)||!row.contains(target))return;
      const control=target.closest(interactiveSelector);
      if(!control||control===row||!row.contains(control))onActivate();
    },
    onKeyDown(event:KeyEvent){
      if(event.target!==event.currentTarget||(event.key!=='Enter'&&event.key!==' '))return;
      event.preventDefault();
      if(!event.repeat)onActivate();
    },
  };
}
