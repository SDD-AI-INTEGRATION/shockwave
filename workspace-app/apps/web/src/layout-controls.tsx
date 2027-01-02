import { defaultLayout, type DocumentLayout } from '../../../packages/shared/document-layout';
import { FormField, Select } from './form-controls';

export function LayoutControls({layout=defaultLayout,change}:{layout?:DocumentLayout;change:(value:DocumentLayout)=>void}){
  return <details className="document-layout-controls" data-no-export>
    <summary>Format pratinjau</summary>
    <div className="field-grid">
      <FormField label="Jenis font"><Select value={layout.font} onChange={e=>change({...layout,font:e.target.value as DocumentLayout['font']})}>
        {['Arial','Georgia','Times New Roman'].map(font=><option key={font}>{font}</option>)}
      </Select></FormField>
      <FormField label="Ukuran font"><Select value={layout.size} onChange={e=>change({...layout,size:Number(e.target.value)})}>
        {[9,10,11,12,13,14,15,16].map(size=><option key={size} value={size}>{size} pt</option>)}
      </Select></FormField>
      <FormField label="Margin"><Select value={layout.margin} onChange={e=>change({...layout,margin:Number(e.target.value)})}>
        {[10,15,20,25.4].map(margin=><option key={margin} value={margin}>{margin===25.4?'1 inci':margin+' mm'}</option>)}
      </Select></FormField>
      <label className="check"><input data-slot="checkbox" type="checkbox" checked={layout.showLogo} onChange={e=>change({...layout,showLogo:e.target.checked})}/> Tampilkan logo</label>
    </div>
  </details>;
}
