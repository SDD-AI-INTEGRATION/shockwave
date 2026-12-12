import {months} from '../../../packages/shared/corporate-target';
import type {SnapshotHeader,SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {FormField,TextInput} from './form-controls';

export type ProjectPortfolioDetail={period:SnapshotHeader;row:SnapshotRow;version:number};
const metadata=[
  ['alias','Alias',3],['division','Divisi',5],['billingStatus','Status penagihan',25],
  ['documentStatus','Kelengkapan dokumen',26],['department','Unit pemegang proyek',29],['conclusion','Conclusion',30],
] as const;

export function ProjectPortfolioFields({record,disabled,onChange}:{record:ProjectPortfolioDetail;disabled:boolean;onChange:()=>void}){
  const {row,period}=record;
  function amount(name:string,label:string,value:string|null,signed=true){
    return <FormField key={name} label={label}><TextInput name={name} inputMode="text" defaultValue={value??''}
      pattern={(signed?'-?':'')+'(?:[0-9]{1,15}|[0-9]{1,3}(?:\\.[0-9]{3}){1,4})'}
      title="Masukkan Rupiah penuh tanpa desimal" maxLength={20}/></FormField>;
  }
  return <fieldset className="project-edit-fields" disabled={disabled} onChange={onChange}>
    <section className="field-grid project-fields-section">
      <h3 className="span-full">Data portofolio {period.year}</h3>
      {metadata.map(([name,label,index])=><FormField key={name} label={label}>
        <TextInput name={name} maxLength={500} defaultValue={String(row.source_values[index]??'')}/>
      </FormField>)}
      {amount('periodContract','Kontrak porsi '+period.year,row.contract_amount,false)}
      {amount('periodActual','Realisasi periode',row.actual_amount)}
    </section>
    <section className="field-grid project-fields-section">
      <h3 className="span-full">Invoice Januari–Desember {period.year}</h3>
      <p className="muted span-full">Masukkan nominal dalam Rupiah penuh. Isian kosong berarti belum tersedia.</p>
      {months.map((month,index)=>amount('invoice-'+index,'Invoice '+month,row.monthly_amounts[index]))}
    </section>
  </fieldset>;
}

export function readProjectPortfolioFields(form:HTMLFormElement,record:ProjectPortfolioDetail){
  const data=new FormData(form);
  const value=(name:string)=>String(data.get(name)??'').trim();
  const amount=(name:string)=>value(name).replace(/\./g,'')||null;
  return {snapshotId:record.period.id,version:record.version,
    ...Object.fromEntries(metadata.map(([name])=>[name,value(name)])),
    contract:amount('periodContract'),actual:amount('periodActual'),months:months.map((_,index)=>amount('invoice-'+index))};
}
