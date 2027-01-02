import {useMemo} from 'react';
import type {BastDraft,BastFields,BastKind} from './bast-templates';
import {bastHtmlTemplates,emptyBastHtmlData,sourceFieldsBase,sourceRecordRows,valueForSourceField,
  type SourceField} from './bast-html-source';
import './bast-html-form.css';

type Props={kind:BastKind;draft:BastDraft;disabled:boolean;onChange:(draft:BastDraft)=>void};
const commonShownElsewhere=new Set([
  'work','date','city','location','cOrg','cName','cRole','pOrg','pName','pRole',
  'mOrg','mName','mRole','attachment'
]);
const escapeRow=(value:string)=>value.replaceAll('|','/').replaceAll('\n',' ');

export function BastHtmlFields({kind,draft,disabled,onChange}:Props){
  const spec=bastHtmlTemplates[kind];
  const html=draft.htmlData??emptyBastHtmlData();
  const groups=useMemo(()=>spec?.groups.map(group=>({
    ...group,
    fields:group.fields.filter(field=>{
      if(commonShownElsewhere.has(field.key))return false;
      if(['pekerjaan','bast1','bast2','parsial','manualBook'].includes(kind)&&
        ['start','end','spk','spkDate','pks','pksDate'].includes(field.key))return false;
      if(['bast1','parsial','progress100','laporan100'].includes(kind)&&
        ['contractValue','finalContractValue','spml','spmlDate','deadline'].includes(field.key))return false;
      if(kind==='bast1'&&field.key==='maintenanceDays')return false;
      if(kind==='ceklis'&&field.key==='signatureDate')return false;
      if(['monitoring','monitoringTkdn','verifikasi','capaianTkdn'].includes(kind)&&
        ['commitment','progress','interim','final'].includes(field.key))return false;
      if(['onboarding','sla','pekerjaan','sit','uat','golive','monitoring','monitoringTkdn','verifikasi','capaianTkdn']
        .includes(kind)&&field.key==='period')return false;
      return true;
    }),
  })).filter(group=>group.fields.length)??[],[spec]);
  if(!spec)return null;

  function changeField(field:SourceField,value:string){
    const base=sourceFieldsBase[field.key];
    if(base){onChange({...draft,fields:{...draft.fields,[base]:value},htmlData:{...html}});return;}
    onChange({...draft,htmlData:{...html,fields:{...html.fields,[field.key]:value}}});
  }
  function setRows(name:string,rows:Record<string,string>[]){
    const next=rows.slice(0,350).map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value.slice(0,3000)])));
    onChange({...draft,htmlData:{...html,rows:{...html.rows,[name]:next}}});
  }
  function fieldInput(field:SourceField,value:string,change:(value:string)=>void,id:string){
    const args={id,value,disabled,required:field.required,'aria-label':field.label};
    if(field.control==='textarea'||field.control==='images')
      return <textarea data-slot="textarea" {...args} rows={field.control==='images'?2:3} maxLength={3000}
        placeholder={field.control==='images'?'Catatan atau referensi bukti gambar (PNG/JPG)':' '}
        onChange={e=>change(e.target.value)}/>;
    if(field.control==='select')return <select data-slot="select" {...args} onChange={e=>change(e.target.value)}>
      <option value="">Pilih...</option>
      {(field.options??[]).map(option=><option key={option} value={option}>{option}</option>)}
    </select>;
    return <input data-slot="input" {...args} type={field.control==='date'?'date':field.control==='number'?'number':'text'}
      inputMode={field.control==='percent'?'decimal':undefined}
      min={field.control==='number'||field.control==='percent'?0:undefined}
      max={field.control==='percent'?100:undefined}
      maxLength={field.control==='number'?undefined:3000}
      onChange={e=>change(e.target.value)}/>;
  }
  return <section className="bast-html-source-fields no-print" aria-label="Field khusus sesuai template HTML">
    <div className="bast-html-source-heading">
      <h3>Isian khusus — {spec.title}</h3>
      <p>Field di bawah mengikuti struktur <strong>{spec.source}</strong> pada HTML yang diberikan.
        Field umum dan proyek tetap menggunakan form serta kontrol RBAC Shockwave.</p>
    </div>
    {groups.map(group=><fieldset key={group.title} disabled={disabled} className="bast-html-source-group">
      <legend>{group.title}</legend>
      <div className="bast-html-source-grid">
        {group.fields.map(field=>{
          const id='bast-source-'+kind+'-'+field.key;
          return <label key={id} htmlFor={id} className={field.control==='textarea'?'wide':''}>
            <span>{field.label}{field.required&&<span aria-hidden="true"> *</span>}</span>
            {fieldInput(field,valueForSourceField(field,draft.fields,html),
              value=>changeField(field,value),id)}
          </label>;
        })}
      </div>
    </fieldset>)}
    {spec.rows.map(rowspec=>{
      const rows=sourceRecordRows(kind,rowspec.key,html);
      return <fieldset key={rowspec.key} disabled={disabled} className="bast-html-source-group">
        <legend>{rowspec.title}</legend>
        <div className="bast-html-source-rows">
          {rows.map((row,index)=><section key={rowspec.key+'-'+index} className="bast-html-source-row">
            <div className="bast-html-source-row-title"><strong>Baris {index+1}</strong>
              <button type="button" disabled={disabled||rows.length<=rowspec.min}
                onClick={()=>setRows(rowspec.key,rows.filter((_,i)=>i!==index))}>Hapus</button>
            </div>
            <div className="bast-html-source-grid">
              {rowspec.columns.map(field=>{
                const id='bast-source-row-'+kind+'-'+rowspec.key+'-'+index+'-'+field.key;
                return <label key={id} htmlFor={id} className={field.control==='textarea'||field.control==='images'?'wide':''}>
                  <span>{field.label}{field.required&&<span aria-hidden="true"> *</span>}</span>
                  {fieldInput(field,row[field.key]??field.defaultValue??'',value=>
                    setRows(rowspec.key,rows.map((entry,i)=>i===index?{...entry,[field.key]:value}:entry)),id)}
                </label>;
              })}
            </div>
          </section>)}
        </div>
        <button type="button" disabled={disabled||rows.length>=350} onClick={()=>
          setRows(rowspec.key,[...rows,Object.fromEntries(rowspec.columns.map(field=>[field.key,field.defaultValue??'']))])}>
          Tambah baris {rowspec.title}
        </button>
      </fieldset>;
    })}
    <p className="bast-html-source-note">Dokumen baru disimpan melalui API BAST Shockwave. Tidak ada penyimpanan lokal terpisah.
      Template dan arsip sebelumnya tetap tersedia.</p>
  </section>;
}

export function adaptBastHtmlPreview(kind:BastKind,draft:BastDraft):BastDraft{
  const html=draft.htmlData;if(!html)return draft;
  const fields:{[K in keyof BastFields]:BastFields[K]}={...draft.fields};
  const getRows=(key:string)=>html.rows[key]??[];
  const toLines=(rows:Record<string,string>[],columns:string[])=>rows.map(row=>
    columns.map(key=>escapeRow(row[key]??'')).join(' | ')).join('\n');
  let table='';
  switch(kind){
    case 'ceklis': table=toLines(getRows('checklist').map(row=>({
      ...row,item:[row.sub,row.item].filter(Boolean).join(' — '),
      accepted:row.result==='Diterima'?'✓':'',
      rejected:row.result==='Tidak diterima'?'✓':'',
    })),['group','no','item','bq','bqu','installed','insunit','accepted','rejected','note']);break;
    case 'laporan100':table=toLines(getRows('prestasi'),['no','description','percent']);break;
    case 'sit':table=toLines(getRows('sitTests'),['module','no','type','script','status']);
      if(getRows('sitActors').length)fields.additionalSigners=toLines(getRows('sitActors'),['unit','name','role']);break;
    case 'onboarding':table=toLines(getRows('staff').map((row,i)=>({...row,no:String(i+1)})),['no','criteria','name','start']);break;
    case 'uat':if(getRows('approvers').length)fields.additionalSigners=toLines(getRows('approvers'),['unit','name','role']);break;
    case 'golive':if(getRows('approvers').length)fields.additionalSigners=toLines(getRows('approvers'),['unit','name','role']);
      table=toLines(getRows('operation'),['no','scenario','status','evidence']);break;
    case 'sla':if(html.fields.totalSla||html.fields.finalSla)
      table=[['Total SLA tercapai',html.fields.totalSla],['SLA Final',html.fields.finalSla]]
        .map(row=>row.join(' | ')).join('\n');break;
  }
  if(table.trim())fields.tableRows=table;
  if(html.fields.conclusion&&!fields.details)fields.details=html.fields.conclusion;
  if(html.fields.evaluation&&!fields.details)fields.details=html.fields.evaluation;
  return {...draft,fields};
}

// Extra fields remain printable in a template-specific appendix, rather than
// silently disappearing from Word/PDF when they have no legacy document slot.
export function BastHtmlSupplement({kind,draft}:Pick<Props,'kind'|'draft'>){
  const template=bastHtmlTemplates[kind];
  const html=draft.htmlData;
  if(!template||!html)return null;
  const groups=template.groups.map(group=>({title:group.title,fields:group.fields
    .filter(field=>!sourceFieldsBase[field.key]&&(html.fields[field.key]??'').trim())
    .map(field=>({label:field.label,value:html.fields[field.key]}))})).filter(group=>group.fields.length);
  const rows=template.rows.filter(spec=>(html.rows[spec.key]??[]).length&&
    !['checklist','prestasi','sitTests','sitActors','staff','approvers','operation'].includes(spec.key));
  if(!groups.length&&!rows.length)return null;
  return <section className="bast-html-document-supplement">
    <h3>Rincian tambahan sesuai {template.title}</h3>
    {groups.map(group=><section key={group.title}>
      <h4>{group.title}</h4>
      <dl>{group.fields.map(item=><div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
    </section>)}
    {rows.map(spec=><section key={spec.key}>
      <h4>{spec.title}</h4>
      <table><thead><tr>{spec.columns.map(field=><th key={field.key}>{field.label}</th>)}</tr></thead>
        <tbody>{(html.rows[spec.key]??[]).map((row,i)=><tr key={i}>
          {spec.columns.map(field=><td key={field.key}>{row[field.key]||'—'}</td>)}
        </tr>)}</tbody></table>
    </section>)}
  </section>;
}
