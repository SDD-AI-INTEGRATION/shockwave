import { TextInput, Textarea, Select } from './form-controls';
import { useId, type ReactNode, type Ref } from 'react';
import { contractAmount, parseContractDates, pillarOptions, projectStatuses, type Project } from '../../../packages/shared/domain';
import { masterLabels, type ProjectCatalog, type ProjectDraft, type ProjectErrors } from '../../../packages/shared/project-entry';
import { DateInput } from './date-input';
import { SearchableSelect } from './search-select';
import { CurrencyInput } from './money-input';
import { NumberInput } from './number-input';
import { FieldLabel } from './ui';

export function ProjectFields({draft,errors,catalog,update,disabled,previous,nameField,showWeeklyNotes,onInvalidDate,operational=false,reportStatusControl}:{
  showWeeklyNotes:boolean;operational?:boolean;reportStatusControl?:ReactNode;draft:ProjectDraft;errors:ProjectErrors;catalog:ProjectCatalog;disabled:boolean;previous?:Project;nameField?:Ref<HTMLInputElement>;
  onInvalidDate:(key:'start'|'end',invalid:boolean)=>void;
  update:<K extends keyof ProjectDraft>(key:K,value:ProjectDraft[K])=>void;
}){
  const prefix=useId();
  function props(key:keyof ProjectDraft){
    return {id:prefix+key,name:key,'aria-invalid':Boolean(errors[key]),'aria-describedby':errors[key]?prefix+key+'-error':undefined};
  }
  function field(key:keyof ProjectDraft,label:string,control:ReactNode,wide=false,required=false){
    return <div className={'project-field'+(wide?' span-full':'')}>
      <label htmlFor={prefix+key}><FieldLabel label={label} required={required}/></label>{control}
      {errors[key]&&<small id={prefix+key+'-error'} className="project-field-error" role="alert">{errors[key]}</small>}
    </div>;
  }
  const text=(key:'name'|'billing')=><TextInput {...props(key)} required={key==='name'} placeholder={key==='name'?'Pengembangan Portal Layanan':'Bulanan atau per milestone'} maxLength={key==='name'?500:16000}
    ref={key==='name'?nameField:undefined} value={draft[key]} onChange={event=>update(key,event.target.value)}/>;
  function master(key:keyof typeof masterLabels){
    const options=key==='pmId'&&draft.departmentId?catalog.pmId.filter(pm=>pm.departmentId===draft.departmentId):catalog[key];
    return field(key,masterLabels[key],<SearchableSelect id={prefix+key} name={key} label={masterLabels[key]} options={options}
      emptyLabel={options.length?'Pilih '+masterLabels[key].toLowerCase():key==='pmId'&&draft.departmentId?'Belum ada PM di Department ini':'Referensi belum tersedia'}
      example={options.length?{customerId:'PT Contoh Dokumen 01',pmId:'PM Dokumen Contoh 01',salesId:'Sales Dokumen Contoh 01'}[key]:undefined}
      legacyLabel={previous?.detail[{customerId:'customer',pmId:'pm',salesId:'sales'}[key] as 'customer'|'pm'|'sales']}
      value={draft[key]} invalid={Boolean(errors[key])} describedBy={props(key)['aria-describedby']} onChange={value=>update(key,value)}/>);
  }
  function date(key:'start'|'end',label:string){
    return field(key,label,<DateInput {...props(key)} label={label} placeholder={key==='start'?'24/11/2026':'31/03/2027'} value={draft[key]} onValue={value=>update(key,value)} onInvalidDraft={invalid=>onInvalidDate(key,invalid)}/>);
  }
  return <fieldset className="project-edit-fields" disabled={disabled}>
    <section className="field-grid project-fields-section" aria-labelledby={prefix+'main'}>
      <h3 className="span-full" id={prefix+'main'}>Informasi proyek</h3>
      {field('name','Nama proyek',text('name'),true,true)}
      {field('pillarId','Pilar',<Select searchable searchLabel="Pilar" {...props('pillarId')} required placeholder="IT Infrastructure" value={draft.pillarId}
        onChange={e=>update('pillarId',e.target.value)}>
        {pillarOptions.map(option=><option value={option.id} key={option.id}>{option.label}</option>)}
      </Select>,false,true)}
      {operational&&reportStatusControl?<div className="field-grid span-full project-status-pair">{reportStatusControl}{field('status','Stat Opr',<Select searchable searchLabel="Stat Opr" {...props('status')} value={draft.status} onChange={e=>update('status',e.target.value)}>{projectStatuses.map(status=><option key={status} value={status}>{status==='Aktif'?'Open':'Closed'}</option>)}</Select>)}</div>:field('status',operational?'Stat Opr':'Status proyek',<Select searchable searchLabel={operational?'Stat Opr':'Status proyek'} {...props('status')} value={draft.status} onChange={e=>update('status',e.target.value)}>{projectStatuses.map(status=><option key={status} value={status}>{operational?(status==='Aktif'?'Open':'Closed'):status}</option>)}</Select>)}
      {catalog.departments&&field('departmentId','Department pemegang proyek',<Select searchable searchLabel="Department pemegang proyek" {...props('departmentId')} value={draft.departmentId??''} onChange={event=>{
        const departmentId=event.target.value;
        update('departmentId',departmentId);
        if(departmentId&&!catalog.pmId.some(pm=>pm.id===draft.pmId&&pm.departmentId===departmentId))update('pmId','');
      }}>
        <option value="">Pilih Department</option>
        {previous?.ownerDepartment&&!catalog.departments.some(department=>department.id===previous.ownerDepartment?.id)&&
          <option value={previous.ownerDepartment.id}>{previous.ownerDepartment.code} · {previous.ownerDepartment.name}</option>}
        {catalog.departments.map(department=><option key={department.id} value={department.id}>{department.code} · {department.name}</option>)}
      </Select>)}
      {master('customerId')}{master('pmId')}{master('salesId')}
    </section>
    <section className="field-grid project-fields-section" aria-labelledby={prefix+'contract'}>
      <h3 className="span-full" id={prefix+'contract'}>Informasi kontrak</h3>
      {date('start','Tanggal mulai kontrak')}{date('end','Tanggal akhir kontrak')}
      {previous?.detail.period&&!previous.contractDates&&!parseContractDates(previous.detail.period)&&<p className="muted span-full">Periode tercatat: {previous.detail.period}</p>}
      {field('value','Nilai kontrak',<div className="project-money-input"><span aria-hidden="true">Rp</span>
        <CurrencyInput {...props('value')} placeholder="125.000.000,00" value={draft.value} onValue={value=>update('value',value)}/>
      </div>)}
      {field('billing','Ketentuan penagihan',text('billing'))}
      {previous?.detail.value&&contractAmount(previous.detail.value)===null&&<p className="muted span-full">Nilai tercatat: {previous.detail.value}</p>}
    </section>
    <section className="field-grid project-fields-section" aria-labelledby={prefix+'extra'}>
      <h3 className="span-full" id={prefix+'extra'}>Informasi tambahan</h3>
      {field('resourceCount','Jumlah sumber daya',<NumberInput {...props('resourceCount')} integer storeUngrouped placeholder="5"
        value={draft.resourceCount} onValue={value=>update('resourceCount',value)}/>)}
      {previous?.detail.resourceCount&&!/^\d+$/.test(String(previous.detail.resourceCount).trim())&&
        <p className="muted span-full">Sumber daya tercatat: {previous.detail.resourceCount}</p>}
      {field('notes','Catatan SPK/PKS',<Textarea grow="note" {...props('notes')} placeholder="SPK/DEMO/014/2026, termin pertama setelah UAT." value={draft.notes} onChange={e=>update('notes',e.target.value)}/>,true)}
    </section>
    {showWeeklyNotes&&<section className="field-grid project-fields-section" aria-labelledby={prefix+'weekly'}>
      <h3 className="span-full" id={prefix+'weekly'}>Keterangan mingguan</h3>
      {field('lastWeek','Keterangan Minggu Lalu',<Textarea grow="note" {...props('lastWeek')} placeholder="Ringkasan progres minggu lalu" maxLength={16000} value={draft.lastWeek??''} onChange={e=>update('lastWeek',e.target.value)}/>)}
      {field('currentWeek','Keterangan Saat Ini',<Textarea grow="note" {...props('currentWeek')} placeholder="Ringkasan progres minggu ini" maxLength={16000} value={draft.currentWeek??''} onChange={e=>update('currentWeek',e.target.value)}/>)}
    </section>}
  </fieldset>;
}
