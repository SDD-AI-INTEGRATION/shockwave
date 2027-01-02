import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent} from './restyle-components';
import {Button as UiButton} from './ui';
import {SafeDocumentLogo} from './safe-document-logo';
import { useLoadingList, LoadingArea } from './loading-list';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { FieldLabel } from './form-controls';
import { NavIcon } from './nav-icon';
import {BastSoftwareFields,BastSoftwarePaper,isReviewedSoftwareKind,softwareLabels,softwareMarker,softwareRequired,softwareIssues,withSoftwareMarker} from './bast-software-approved';
import {BastManagedFields,BastManagedPaper,isReviewedManagedKind,managedMarker,managedRequired,managedIssues,withManagedMarker} from './bast-managed-approved';
import {BastComplianceFields,BastCompliancePaper,isReviewedComplianceKind,complianceFinal,complianceMarker,complianceRequired,complianceIssues,withComplianceMarker} from './bast-compliance-approved';
import {BastReferencePaper,hasBastSourceLayout} from './bast-reference-paper';
import {BastHtmlFields,BastHtmlSupplement,adaptBastHtmlPreview} from './bast-html-form';
import {bastHtmlTemplates,bastHtmlRequiredIssues} from './bast-html-source';
import {bastTableSpecs,bastCounterpartyKinds,bastConsultantKinds,bastAdditionalApprovalKinds,sourceHasTable,parsedBastRows,encodeBastRows} from './bast-source-layouts';
import { SessionDocumentLogo, useDocumentLogo } from './document-branding';
import { NumberInput } from './number-input';
import { TextInput, Textarea, Select } from './form-controls';
import { parseRupiahInput } from '../../../packages/shared/money';
import { CurrencyInput } from './money-input';
import { FolderOpen, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProjectRow } from '../../../packages/shared/domain';
import { DocumentEditorFooter, DocumentPreview, DocumentReadiness, DocumentWorkspace } from './document-workspace';
import { SearchableSelect } from './search-select';
import { DateInput } from './date-input';
import { DocumentExport, DocumentPrint } from './document-export';
import { paperLayout } from './document-layout';
import { DocumentRevisions } from './document-revisions';
import { useProjectEditGuard } from './project-edit-guard';
import { api, Button, ConfirmDialog, dateLabel, Dialog, Empty, ErrorBox, Heading, Pill } from './ui';
import {
  bastRequiredFields, bastTemplates, billingLimit, blankBastFields, blankBillingRow, currencyLabel, maxBillingAmount, newBastDraft, percentLabel,
  readPercentage, terbilang, verificationComparison, type BastDraft, type BastFields, type BastKind, type BillingRow,
} from './bast-templates';

type Field = { key:Exclude<keyof BastFields,'ppn'>; label:string; type?:'date'|'textarea'|'percentage' };
const common:Field[]=[
  {key:'work',label:'Nama pekerjaan'},{key:'date',label:'Tanggal dokumen',type:'date'},{key:'city',label:'Kota penandatanganan'},
  {key:'location',label:'Lokasi pekerjaan',type:'textarea'},
];
const customer:Field[]=[
  {key:'customer',label:'Perusahaan Pihak Pertama'},{key:'division',label:'Divisi Pihak Pertama'},
  {key:'customerSigner',label:'Penanda tangan Pihak Pertama'},{key:'customerRole',label:'Jabatan Pihak Pertama'},
];
const provider:Field[]=[
  {key:'provider',label:'Perusahaan penyedia'},{key:'providerSigner',label:'Nama penanda tangan'},
  {key:'providerRole',label:'Jabatan penanda tangan'},
];
const reference:Field[]=[
  {key:'spk',label:'Nomor SPK'},{key:'spkDate',label:'Tanggal SPK',type:'date'},
  {key:'pks',label:'Nomor PKS'},{key:'pksDate',label:'Tanggal PKS',type:'date'},
];
const monitoring=(subject:'PDN'|'TKDN'):Field[]=>[
  {key:'commitment',label:`${subject} komitmen (%)`,type:'percentage'},{key:'progress',label:'Progres pekerjaan (%)',type:'percentage'},
  {key:'interim',label:`${subject} capaian sementara (%)`,type:'percentage'},
];
const verification=(subject:'PDN'|'TKDN'):Field[]=>[
  {key:'commitment',label:`${subject} komitmen (%)`,type:'percentage'},{key:'final',label:`${subject} hasil verifikasi (%)`,type:'percentage'},
];
const bastSubject=(kind:BastKind):'PDN'|'TKDN'=>kind==='monitoringTkdn'||kind==='capaianTkdn'?'TKDN':'PDN';
const examples:Record<Field['key'],string>={
  work:'Proyek Contoh A',date:'24/11/2026',city:'Kota Contoh',location:'Lokasi Contoh A',
  attachments:'Berita acara pengujian\nLaporan penyelesaian pekerjaan',customer:'PT Contoh Satu',division:'Divisi Contoh',
  customerSigner:'Karyawan A',customerRole:'Manajer Contoh',provider:'PT Contoh Dua',
  providerSigner:'PM Contoh 1',providerRole:'Manajer Proyek',address:'Alamat Contoh A',
  start:'01/09/2026',end:'30/11/2026',spk:'SPK-CONTOH-001',spkDate:'27/08/2026',pks:'PKS-CONTOH-001',pksDate:'24/08/2026',
  commitment:'55,50',progress:'75',interim:'48,25',final:'57,80',details:'Rincian pekerjaan dan hasil uji.',tableRows:'',additionalSigners:'',documentNumber:'BA/CONTOH/001',periodLabel:'Periode Contoh',contractValue:'',finalContractValue:'',spml:'',spmlDate:'',deadline:'',maintenanceDays:'',signatureDate:'',consultant:'Konsultan Contoh',consultantSigner:'Karyawan Contoh',consultantRole:'Pengawas',
};
const templateKeys=Object.keys(bastTemplates) as BastKind[];
const creatableTemplateKeys=templateKeys.filter(id=>id!=='bast2');
const activeTemplateLabel=(id:BastKind)=>id==='bast1'?'BAST':isReviewedSoftwareKind(id)?softwareLabels[id]:bastTemplates[id].label;
type CompanyIdentity={companyName:string;companyAddress:string};
const templateCategories=['Infrastructure','Software','Managed Service','Lain-lain'] as const;
const dayName=new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'});
const monthName=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'UTC'});
const valueOrDash=(value:string)=>value.trim()||'—';

function introduction(date:string){
  if(!date)return 'Pada hari dan tanggal tersebut, kami yang bertanda tangan di bawah ini';
  const day=new Date(date+'T00:00:00Z');
  const dayNumber=day.getUTCDate();
  const inWords=terbilang(dayNumber);
  return `Pada hari ini, ${dayName.format(day)} tanggal ${dayNumber} (${inWords.charAt(0).toUpperCase()+inWords.slice(1)}) bulan ${monthName.format(day)} tahun ${day.getUTCFullYear()}, kami yang bertanda tangan di bawah ini`;
}

type BastRecord={id:string;version:number;updated:string;data:BastDraft&{kind:BastKind;published?:boolean;logo?:string}};
const endpoint='/documents/bast';
const recordDraft=({data:{projectId,fields,billing,showLogo,htmlData}}:BastRecord):BastDraft=>({projectId,fields:{...blankBastFields,...fields},billing,showLogo:showLogo??false,htmlData});
function hasInput(kind:BastKind,draft:BastDraft){
  return Boolean(draft.projectId)||Boolean(draft.htmlData&&(Object.keys(draft.htmlData.fields).length+Object.keys(draft.htmlData.rows).length))||draft.showLogo!==newBastDraft(kind).showLogo||Object.keys(blankBastFields).some(key=>draft.fields[key as keyof BastFields]!==blankBastFields[key as keyof BastFields])||
    draft.billing.some(row=>row.description||row.amount||row.document!=='Berita Acara Serah Terima Pekerjaan');
}

export function Bast({projects,allProjects=projects,userId,allowLogoChange,canCreate,canUpdate,canDelete,notify}:{
  projects:ProjectRow[];allProjects?:ProjectRow[];userId:string;allowLogoChange:boolean;canCreate:boolean;canUpdate:boolean;canDelete:boolean;notify:(message:string)=>void;
}){
  const [kind,setKind]=useState<BastKind>('bast1');
  const [logoPreviewOverride,setLogoPreviewOverride]=useState<boolean>();
  const [drafts,setDrafts]=useState(()=>({
    ...Object.fromEntries(templateKeys.map(id=>[id,newBastDraft(id)])) as Record<BastKind,BastDraft>,
  }));
  const [identity,setIdentity]=useState<CompanyIdentity>();
  useEffect(()=>{if(import.meta.env.MODE!=='self-hosted')return;let active=true;fetch('/api/auth/document-identity',{cache:'no-store',headers:{'X-Shockwave-Request':'1'}}).then(r=>r.ok?r.json():null).then(v=>{if(active&&v&&typeof v.companyName==='string'&&typeof v.companyAddress==='string')setIdentity({companyName:v.companyName,companyAddress:v.companyAddress});}).catch(()=>{});return()=>{active=false}},[]);
  const [error,setError]=useState('');
  const [opened,setOpened]=useState<Partial<Record<BastKind,BastRecord>>>({});
  const [archive,setArchive]=useState(false);
  const [query,setQuery]=useState('');
  const [busy,setBusy]=useState(false);
  const [publish,setPublish]=useState(false);
  const [remove,setRemove]=useState<BastRecord>();
  const [replace,setReplace]=useState<{record?:BastRecord}>();
  const [invalidDates,setInvalidDates]=useState<Partial<Record<BastKind,Partial<Record<keyof BastFields,boolean>>>>>({});
  const [editorEpoch,setEditorEpoch]=useState(0);
  const writing=useRef(false);
  const {items:records,setItems:setRecords,loading,error:loadError,retry}=useLoadingList<BastRecord>(archive?endpoint:undefined);
  const category = bastTemplates[kind].category;
  const availableTemplates = creatableTemplateKeys.filter(id => bastTemplates[id].category === category);
  if(kind==='bast2'&&opened.bast2)availableTemplates.push('bast2');
  function selectCategory(next:string){
    setLogoPreviewOverride(undefined);
    const first=creatableTemplateKeys.find(id=>bastTemplates[id].category===next);
    if(first)setKind(first);
    setError('');
  }
  function selectTemplate(next:string) {
    setLogoPreviewOverride(undefined);
    if(availableTemplates.includes(next as BastKind))setKind(next as BastKind);
    setError('');
  }

  const record=opened[kind];
  const allowDraft=!record?.data.published&&(record?canUpdate:canCreate);
  const savedRows=records.filter(({data,updated})=>{
    const project=allProjects.find(item=>item.id===data.projectId);
    return matchesSettingsSearch(query,project?.code,project?.detail.name,project?.detail.customer,
      data.fields.work,data.fields.customer,data.fields.provider,bastTemplates[data.kind].label,data.published?'Terbit':'Draf',
      data.fields.date,dateLabel(data.fields.date,'short'),dateLabel(updated,'short'));
  });

  const paper=useRef<HTMLElement>(null);
  const editor=useRef<HTMLElement>(null);
  const draft=drafts[kind];
  const showLogo=logoPreviewOverride??draft.showLogo===true;
  const fields=draft.fields;
  const reviewedSoftware=isReviewedSoftwareKind(kind)&&(!record||softwareMarker(draft));
  const reviewedManaged=isReviewedManagedKind(kind)&&(!record||managedMarker(draft));
  const reviewedCompliance=isReviewedComplianceKind(kind)&&(!record||complianceMarker(draft));
  const reviewed=reviewedSoftware||reviewedManaged||reviewedCompliance;
  const newDraft=(target:BastKind)=>{const d=newBastDraft(target);if(isReviewedComplianceKind(target)&&identity)d.fields={...d.fields,provider:identity.companyName.trim()||d.fields.provider,address:identity.companyAddress.trim()};return d;};
  useEffect(()=>{if(!reviewedCompliance||record||!identity)return;setDrafts(previous=>{if(hasInput(kind,previous[kind]))return previous;return {...previous,[kind]:newDraft(kind)};});},[kind,record,identity,reviewedCompliance]);
  const isAcknowledgment=bastTemplates[kind].form==='acknowledgment';
  const isWork=bastTemplates[kind].form==='work'||isAcknowledgment;
  const invalidPeriod=isWork&&Boolean(fields.start&&fields.end&&fields.end<fields.start);
  const billingAmount=(raw:string)=>{
    const parsed=parseRupiahInput(raw);
    return parsed!==null&&Number.isInteger(parsed)&&parsed<=maxBillingAmount?parsed:null;
  };
  const invalidPercent=(bastTemplates[kind].form==='monitoring'?monitoring(bastSubject(kind)):bastTemplates[kind].form==='verification'?verification(bastSubject(kind)):[]).some(({key})=>Boolean(fields[key])&&readPercentage(fields[key])===null);
  const invalidBilling=draft.billing.some(row=>Boolean(row.amount)&&billingAmount(row.amount)===null);
  // Preserve old table rows, but do not display a second, generic table next to the HTML-specific editor.
  const tableSpec=!reviewed&&(!bastHtmlTemplates[kind]&&sourceHasTable(kind)||Boolean(fields.tableRows.trim()))?bastTableSpecs[kind]:undefined;
  const tableRows=tableSpec?fields.tableRows.split(/\r?\n/).filter(line=>line.trim()).slice(0,350).map(line=>{
    const cells=line.split('|').map(cell=>cell.trim());
    if(kind==='ceklis'&&cells.length===6)
      return ['A',cells[0],cells[1],cells[2],'unit',cells[3],'unit',cells[4],'',cells[5]];
    if(kind==='sit'&&cells.length===4)
      return ['Modul belum ditentukan',...cells];
    return [...cells.slice(0,tableSpec.columns.length),
      ...Array(Math.max(0,tableSpec.columns.length-cells.length)).fill('')];
  }):[];
  const invalidTable=Boolean(tableSpec&&(fields.tableRows.split(/\r?\n/).filter(line=>line.trim()).length>350||fields.tableRows.split(/\r?\n/).filter(line=>line.trim()).some(line=>{const n=line.split('|').length;return n!==tableSpec.columns.length&&!(kind==='ceklis'&&n===6)&&!(kind==='sit'&&n===4)})));
  const invalidDate=Object.values(invalidDates[kind]??{}).some(Boolean);
  const total=draft.billing.reduce((sum,row)=>sum+(billingAmount(row.amount)??0),0);
  function hasChanges(target:BastKind){
    const old=opened[target];
    return Object.values(invalidDates[target]??{}).some(Boolean)||
      (old?JSON.stringify(recordDraft(old))!==JSON.stringify(drafts[target]):hasInput(target,isReviewedComplianceKind(target)?{...drafts[target],fields:{...drafts[target].fields,provider:drafts[target].fields.provider===newDraft(target).fields.provider?blankBastFields.provider:drafts[target].fields.provider,address:drafts[target].fields.address===newDraft(target).fields.address?'':drafts[target].fields.address}}:drafts[target]));
  }
  const guard=useProjectEditGuard(templateKeys.some(hasChanges)||busy,()=>writing.current,()=>{});
  const patch=(update:Partial<BastDraft>)=>{if(allowDraft&&!writing.current)setDrafts(previous=>{
    const prior=previous[kind];let next={...prior,...update};
    if(reviewedSoftware&&(update.fields||update.projectId!==undefined)&&!update.htmlData&&prior.htmlData?.fields.softwareConfirmed==='yes')
      next={...next,htmlData:{...prior.htmlData,fields:{...prior.htmlData.fields,softwareConfirmed:''}}};
    if(reviewedManaged&&(update.fields||update.projectId!==undefined)&&!update.htmlData&&prior.htmlData?.fields.managedConfirmed==='yes')
      next={...next,htmlData:{...prior.htmlData,fields:{...prior.htmlData.fields,managedConfirmed:''}}};
    if(reviewedCompliance&&(update.fields||update.projectId!==undefined)&&!update.htmlData&&prior.htmlData?.fields.complianceConfirmed==='yes')
      next={...next,htmlData:{...prior.htmlData,fields:{...prior.htmlData.fields,complianceConfirmed:''}}};
    return {...previous,[kind]:next};
  })};
  const changeField=(key:keyof BastFields,value:string)=>patch({fields:{...fields,[key]:value}});
  function chooseProject(id:string){
    const project=projects.find(row=>row.id===id);
    patch({projectId:id,fields:project?{
      ...fields,work:project.detail.name,providerSigner:project.detail.pm,...(isWork||reviewedSoftware||reviewedManaged?{customer:project.detail.customer}:{}),
      ...(reviewedCompliance&&id!==draft.projectId?{providerRole:'',...(draft.projectId?{location:'',spk:'',spkDate:'',pks:'',pksDate:'',periodLabel:''}:{})}:{}),
      ...(reviewedManaged&&id!==draft.projectId?{customerSigner:'',customerRole:'',providerRole:''}:{}),
    }:fields});
  }
  function install(next?:BastRecord){
    setLogoPreviewOverride(undefined);
    const nextKind=next?.data.kind??(kind==='bast2'?'bast1':kind);
    setKind(nextKind);
    setDrafts(previous=>({...previous,[nextKind]:next?recordDraft(next):newDraft(nextKind)}));
    setInvalidDates(previous=>({...previous,[nextKind]:undefined}));
    setEditorEpoch(value=>value+1);
    setOpened(previous=>({...previous,[nextKind]:next}));
    setArchive(false);setReplace(undefined);setError('');
    if(!next)notify('Formulir dokumen baru siap diisi.');
    requestAnimationFrame(()=>{editor.current?.scrollIntoView({block:'start',behavior:'smooth'});editor.current?.querySelector('input')?.focus()});
  }
  function open(next?:BastRecord){
    if(writing.current)return;
    setLogoPreviewOverride(undefined);
    const nextKind=next?.data.kind??(kind==='bast2'?'bast1':kind);
    if(hasChanges(nextKind))setReplace({record:next});else install(next);
  }
  async function save(issued=false){
    if(writing.current||!allowDraft||invalidDate||invalidPeriod||invalidBilling||invalidPercent||issued&&blocked)return;
    writing.current=true;setBusy(true);setError('');
    try{
      const saved=await api<BastRecord>(endpoint+'/'+(record?.id??crypto.randomUUID()),'PUT',{version:record?.version??0,data:{...(reviewedSoftware?withSoftwareMarker(draft):reviewedManaged?withManagedMarker({...draft,billing:[]}):reviewedCompliance?withComplianceMarker(draft):draft),kind},publish:issued});
      setOpened(previous=>({...previous,[kind]:saved}));
      setDrafts(previous=>({...previous,[kind]:recordDraft(saved)}));
      setRecords(list=>[saved,...list.filter(item=>item.id!==saved.id)]);
      setPublish(false);notify(issued?'BAST diterbitkan.':'Draf BAST disimpan.');
    }catch(error){setError((error as Error).message)}
    finally{writing.current=false;setBusy(false)}
  }
  async function deleteRecord(){
    if(!remove||writing.current)return;
    writing.current=true;setBusy(true);setError('');
    try{
      await api(endpoint+'/'+remove.id,'DELETE',{version:remove.version});
      setRecords(rows=>rows.filter(item=>item.id!==remove.id));
      const target=remove.data.kind;
      if(opened[target]?.id===remove.id){
        setOpened(previous=>({...previous,[target]:undefined}));
        setDrafts(previous=>({...previous,[target]:newDraft(target)}));
        if(target==='bast2')setKind('bast1');setInvalidDates(previous=>({...previous,[target]:undefined}));setEditorEpoch(value=>value+1);
      }
      setRemove(undefined);notify('Dokumen BAST dihapus.');
    }catch(error){setError((error as Error).message)}
    finally{writing.current=false;setBusy(false)}
  }
  function changeBilling(id:string, update:Partial<BillingRow>){
    patch({billing:draft.billing.map(row=>row.id===id?{...row,...update}:row)});
  }
  function changeTableCell(rowIndex:number,columnIndex:number,value:string){
    const next=tableRows.map((row,i)=>{
      if(i!==rowIndex)return row;
      const updated=row.map((cell,j)=>j===columnIndex?value.replaceAll('|','/'):cell);
      if(kind==='ceklis'&&value&&columnIndex===7)updated[8]='';
      if(kind==='ceklis'&&value&&columnIndex===8)updated[7]='';
      return updated;
    });
    changeField('tableRows',encodeBastRows(next));
  }
  const requiredFields=new Set(reviewedSoftware&&isReviewedSoftwareKind(kind)?softwareRequired(kind):reviewedManaged&&isReviewedManagedKind(kind)?managedRequired(kind):reviewedCompliance&&isReviewedComplianceKind(kind)?complianceRequired(kind):bastRequiredFields(kind));
  const invalid=invalidDate||invalidPeriod||invalidBilling||invalidPercent||invalidTable;
  const htmlIssues=reviewedSoftware&&isReviewedSoftwareKind(kind)?softwareIssues(kind,draft):reviewedManaged&&isReviewedManagedKind(kind)?managedIssues(kind,draft):reviewedCompliance&&isReviewedComplianceKind(kind)?complianceIssues(kind,draft):bastHtmlRequiredIssues(kind,fields,draft.htmlData);
  const blocked=invalid||htmlIssues.length>0||[...requiredFields].some(key=>!fields[key].trim());
  const fieldLabels:Record<string,string>={...Object.fromEntries([...common,...customer,...provider,...reference,...monitoring(bastSubject(kind)),...verification(bastSubject(kind))].map(item=>[item.key,item.label])),tableRows:'Isi tabel',details:'Keterangan',periodLabel:'Periode dokumen'};
  const readinessIssues=[...[...requiredFields].filter(key=>!fields[key].trim()).map(key=>'Lengkapi '+(fieldLabels[key]??key)),
    ...(invalidDate?['Periksa tanggal dokumen']:[]),...(invalidPeriod?['Periode pekerjaan tidak valid']:[]),
    ...(invalidBilling?['Periksa nilai tagihan']:[]),...(invalidPercent?['Periksa persentase']:[]),...(invalidTable?['Periksa tabel']:[]),...htmlIssues];
  const documentName=activeTemplateLabel(kind).replaceAll(' ','-')+(fields.date?'-'+fields.date:'');
  const inputs=(items:Field[])=>items.map(({key,label,type})=>{
    const placeholder=examples[key]??'';
    const required=requiredFields.has(key);
    const invalid=type==='percentage'&&!!fields[key]&&readPercentage(fields[key])===null;
    return <label key={key} className={type==='textarea'||key==='work'?'span-full':undefined}>
      <FieldLabel label={label} required={required}/>
      {type==='textarea'?<Textarea aria-required={required||undefined} placeholder={placeholder} grow="note" value={fields[key]} onChange={e=>changeField(key,e.target.value)}/>
        :type==='date'?<DateInput aria-required={required||undefined} label={label} placeholder={placeholder} aria-invalid={key==='end'&&invalidPeriod||undefined}
          aria-describedby={key==='end'&&invalidPeriod?'bast-period':undefined} value={fields[key]} onValue={value=>changeField(key,value)}
          onInvalidDraft={invalid=>setInvalidDates(previous=>({...previous,[kind]:{...previous[kind],[key]:invalid}}))}/>
        :type==='percentage'?<NumberInput aria-required={required||undefined} placeholder={placeholder} max={100}
          aria-invalid={invalid||undefined} aria-describedby={invalid?key+'-range':undefined}
          value={fields[key]} onValue={value=>changeField(key,value)}/>
        :<TextInput aria-required={required||undefined} type="text" placeholder={placeholder}
          value={fields[key]} onChange={e=>changeField(key,e.target.value)}/>}
      {invalid&&<small className="bast-invalid" id={key+'-range'}>Masukkan angka 0–100 hingga dua desimal.</small>}
      {key==='end'&&invalidPeriod&&<small className="bast-invalid" id="bast-period">Akhir periode tidak boleh mendahului awal periode.</small>}
    </label>;
  });

  return <div className="print-scope bast-page">
    <div className="no-print">
      <Heading title="BAST" actions={<>
        <Button className="button" disabled={busy} onClick={()=>{setError('');setArchive(true);retry()}}><FolderOpen size={16}/> Arsip dokumen</Button>
        {canCreate&&<Button className="button primary" disabled={busy} onClick={()=>open()}><Plus size={16}/> BAST Baru</Button>}
        {record&&<DocumentRevisions key={record.id} path={endpoint+'/'+record.id} version={record.version}/>}
      </>}/>
    </div>
    <div className="bast-template-selectors bast-template-spacing no-print">
      <label>BA Template — Kategori
        <Select searchable searchLabel="Kategori BA" value={category} disabled={busy} onChange={event=>selectCategory(event.currentTarget.value)}>
          {templateCategories.map(value => <option key={value}>{value}</option>)}
        </Select>
      </label>
      <label>Jenis berita acara
        <Select searchable searchLabel="Jenis berita acara" value={kind} disabled={busy} onChange={event=>selectTemplate(event.currentTarget.value)}>
          {availableTemplates.map(id => <option key={id} value={id}>{activeTemplateLabel(id)}</option>)}
        </Select>
      </label>
    </div>

    {error&&<ErrorBox message={error}/>}
    <DocumentWorkspace userId={userId} preview={<DocumentPreview key={kind} paper={paper}
      toolbar={<><Pill tone={record?.data.published?'green':'neutral'}>{record?.data.published?'Terbit':invalid?'Periksa isian':'Draf'}</Pill>
        {!record?.data.published&&<span className="muted" role="status">{readinessIssues.length?readinessIssues.length+' hal belum lengkap':'Isian siap'}</span>}
        {kind!=='ceklis'&&<label className="check"><input data-slot="checkbox" type="checkbox" checked={showLogo} onChange={event=>allowDraft?patch({showLogo:event.target.checked}):setLogoPreviewOverride(event.target.checked)}/> Tampilkan logo</label>}</>}
      actions={<><DocumentPrint disabled={blocked} paper={paper} name={documentName} onError={setError}/><DocumentExport disabled={blocked} paper={paper} name={documentName} formats={['Word','PDF']} onError={setError}/></>}>
      <article ref={paper} className={'paper bast-paper'+(reviewed?' bast-reviewed-paper':'')} {...paperLayout({font:'Arial',size:!reviewed&&hasBastSourceLayout(kind)?9:11,margin:25.4,showLogo})}>
         {reviewedSoftware&&isReviewedSoftwareKind(kind)?<BastSoftwarePaper kind={kind} draft={draft} savedLogo={record?.data.logo} showLogo={showLogo}/>:reviewedManaged&&isReviewedManagedKind(kind)?<BastManagedPaper kind={kind} draft={draft} savedLogo={record?.data.logo} showLogo={showLogo}/>:reviewedCompliance&&isReviewedComplianceKind(kind)?<BastCompliancePaper kind={kind} draft={draft} savedLogo={record?.data.logo} showLogo={showLogo}/>:hasBastSourceLayout(kind)?<>
           <BastReferencePaper kind={kind} draft={adaptBastHtmlPreview(kind,draft)} savedLogo={record?.data.logo} showLogo={showLogo}/>
           <BastHtmlSupplement kind={kind} draft={draft}/>
         </>:<BastDocument kind={kind} draft={draft} total={total} savedLogo={record?.data.logo} showLogo={showLogo}/>}
       </article>
    </DocumentPreview>}>
      {allowDraft&&<section ref={editor} tabIndex={-1} className="no-print bast-editor document-editor-cards" aria-label="Isi dokumen"><fieldset key={kind+':'+editorEpoch} disabled={busy} className="clean-fieldset document-editor-cards">
        {reviewedCompliance&&isReviewedComplianceKind(kind)?<>
        <EditGroup title="Informasi Dokumen">{inputs(common.slice(1,3))}{kind==='verifikasi'&&inputs([{key:'periodLabel',label:'Periode dokumen'}])}{inputs([{key:'attachments',label:'Lampiran (opsional)',type:'textarea'}])}</EditGroup>
        <EditGroup title="Informasi Proyek">
          {(projects.length>0||Boolean(draft.projectId))&&<div className="span-full field"><label htmlFor="bast-project">Proyek</label><SearchableSelect id="bast-project" label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual" example="Proyek Contoh" legacyLabel={allProjects.find(project=>project.id===draft.projectId)?.detail.name||fields.work} options={projects.map(project=>({id:project.id,label:[project.code,project.detail.name].filter(Boolean).join(' - ')}))} disabled={Boolean(record)||busy} onChange={chooseProject}/></div>}
          {inputs([{key:'work',label:'Nama proyek'},{key:'location',label:'Lokasi pekerjaan',type:'textarea'}])}</EditGroup>
        {complianceFinal(kind)&&<EditGroup title="Referensi SPK dan PKS">{inputs(reference)}</EditGroup>}
        <EditGroup title="Penyedia dan Penandatangan">{inputs([...provider,{key:'address',label:'Alamat penyedia',type:'textarea'}])}{identity&&<Button type="button" className="button compact" onClick={()=>patch({fields:{...fields,provider:identity.companyName.trim()||fields.provider,address:identity.companyAddress.trim()||fields.address}})}>Gunakan identitas perusahaan</Button>}</EditGroup>
        <EditGroup title="Capaian dan komitmen">{inputs(complianceFinal(kind)?[...verification(bastSubject(kind)),...(kind==='verifikasi'?[{key:'progress' as const,label:'Progres pekerjaan (%)',type:'percentage' as const}]:[])]:monitoring(bastSubject(kind)))}</EditGroup>
        <BastComplianceFields kind={kind} draft={draft} disabled={busy} onChange={next=>patch({htmlData:next.htmlData})}/>
        </>:reviewedManaged&&isReviewedManagedKind(kind)?<>
        <EditGroup title="Informasi Dokumen">{inputs(kind==='pekerjaan'?common.slice(1,2):common.slice(1,3))}{inputs([{key:'periodLabel',label:'Periode dokumen'}])}</EditGroup>
        <EditGroup title="Informasi Proyek">
          {(projects.length>0||Boolean(draft.projectId))&&<div className="span-full field"><label htmlFor="bast-project">Proyek</label><SearchableSelect id="bast-project" label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual" example="Proyek Contoh" legacyLabel={allProjects.find(project=>project.id===draft.projectId)?.detail.name||fields.work} options={projects.map(project=>({id:project.id,label:[project.code,project.detail.name].filter(Boolean).join(' - ')}))} disabled={Boolean(record)||busy} onChange={chooseProject}/></div>}
          {inputs([{key:'work',label:'Nama proyek'},{key:'details',label:'Rincian pelaksanaan dan bukti pendukung',type:'textarea'},{key:'attachments',label:'Lampiran (opsional)',type:'textarea'}])}</EditGroup>
        <EditGroup title="Referensi SPK dan PKS">{inputs(reference)}</EditGroup>
        <EditGroup title="Pihak Pertama">{inputs(customer.filter(item=>item.key!=='division'))}</EditGroup>
        <EditGroup title="Pihak Kedua">{inputs(provider)}</EditGroup>
        <BastManagedFields kind={kind} draft={draft} disabled={busy} onChange={next=>patch({htmlData:next.htmlData})}/>
        </>:reviewedSoftware&&isReviewedSoftwareKind(kind)?<>
        <EditGroup title="Informasi Dokumen">{inputs(kind==='fsdtsd'?common.slice(1,3):common.slice(1,2))}</EditGroup>
        <EditGroup title="Informasi Proyek">
          {(projects.length>0||Boolean(draft.projectId))&&<div className="span-full field"><label htmlFor="bast-project">Proyek</label><SearchableSelect id="bast-project" label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual" example="Proyek Contoh" legacyLabel={allProjects.find(project=>project.id===draft.projectId)?.detail.name||fields.work} options={projects.map(project=>({id:project.id,label:[project.code,project.detail.name].filter(Boolean).join(' - ')}))} disabled={Boolean(record)||busy} onChange={chooseProject}/></div>}
          {inputs([{key:'work',label:'Nama proyek'},{key:'attachments',label:'Lampiran (opsional)',type:'textarea'}])}</EditGroup>
        <EditGroup title="Referensi SPK dan PKS">{inputs(reference)}</EditGroup>
        <EditGroup title="Pihak Pertama">{inputs(customer)}</EditGroup>
        <EditGroup title="Pihak Kedua">{inputs(provider)}</EditGroup>
        <BastSoftwareFields kind={kind} draft={draft} disabled={busy} onChange={next=>patch({htmlData:next.htmlData})}/>
        </>:<><EditGroup title="Informasi Dokumen">{inputs(common.slice(1,3))}{hasBastSourceLayout(kind)&&kind!=='ceklis'&&inputs([{key:'documentNumber',label:'Nomor dokumen BA'}])}</EditGroup>
        <EditGroup title="Informasi Proyek">
          {(projects.length>0||Boolean(draft.projectId))&&<div className="span-full field"><label htmlFor="bast-project">Proyek</label>
            <SearchableSelect id="bast-project" label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual" example="Proyek Contoh A"
              legacyLabel={allProjects.find(project=>project.id===draft.projectId)?.detail.name||fields.work}
              options={projects.map(project=>({id:project.id,label:[project.code,project.detail.name].filter(Boolean).join(' · ')}))} disabled={Boolean(record)||busy} onChange={chooseProject}/>
          </div>}
          {inputs(common.slice(0,1))}
          {isWork&&inputs([{key:'start',label:'Awal periode pekerjaan',type:'date'},{key:'end',label:'Akhir periode pekerjaan',type:'date'}])}
          {inputs(common.slice(3))}
          {inputs([{key:'attachments',label:'Catatan dan lampiran',type:'textarea'}])}
        </EditGroup>
        {kind==='ceklis'&&<EditGroup title="Tanggal pengesahan">{inputs([{key:'signatureDate',label:'Tanggal penandatanganan (apabila berbeda)',type:'date'}])}</EditGroup>}
        {hasBastSourceLayout(kind)&&kind!=='ceklis'&&<EditGroup title="Referensi sesuai template BA">
          {(['monitoring','monitoringTkdn','verifikasi','capaianTkdn','onboarding','sla','pekerjaan','sit','uat','golive'] as BastKind[]).includes(kind)&&inputs([{key:'periodLabel',label:'Periode atau keterangan dokumen'}])}
          {(['bast1','parsial','progress100','laporan100'] as BastKind[]).includes(kind)&&inputs([
            {key:'contractValue',label:'Nilai kontrak awal'},{key:'finalContractValue',label:'Nilai kontrak akhir'},
            {key:'spml',label:'Nomor SPML / surat mulai kerja'},{key:'spmlDate',label:'Tanggal SPML',type:'date'},
            {key:'deadline',label:'Jatuh tempo proyek',type:'date'},
          ])}
          {kind==='bast1'&&inputs([{key:'maintenanceDays',label:'Masa pemeliharaan (hari)'}])}
        </EditGroup>}
        {(isWork||bastCounterpartyKinds.includes(kind))&&<EditGroup title="Pihak Pertama">{inputs(customer.slice(0,2))}</EditGroup>}
        <EditGroup title={isWork||bastCounterpartyKinds.includes(kind)?'Pihak Kedua':'Penyedia barang dan/atau jasa'}>
          {inputs(isWork?provider.slice(0,1):[...provider.slice(0,1),{key:'address',label:'Alamat penyedia',type:'textarea'}])}
        </EditGroup>
        {isWork?<><EditGroup title="Dasar serah terima">{inputs(reference)}</EditGroup>
          {!isAcknowledgment&&<EditGroup title="Rincian tagihan">
            <label>Perlakuan PPN<Select searchable searchLabel="Perlakuan PPN" value={fields.ppn} onChange={e=>changeField('ppn',e.target.value)}>
              <option>Termasuk PPN</option><option>Belum termasuk PPN</option><option>Tanpa keterangan</option>
            </Select></label>
            {draft.billing.map((row,index)=><fieldset key={row.id} className="clean-fieldset bast-billing-row span-full">
              <legend>Tagihan {index+1}</legend>
              <div className="field-grid">
                <label className="span-full">Nama dokumen<TextInput placeholder="BAST Tahap 1" value={row.document} onChange={e=>changeBilling(row.id,{document:e.target.value})}/></label>
                <label className="span-full">Deskripsi pekerjaan<Textarea grow="paragraph" placeholder="Implementasi dan pengujian portal" value={row.description} onChange={e=>changeBilling(row.id,{description:e.target.value})}/></label>
                <label>Total tagihan (Rp)<CurrencyInput whole maxAmount={maxBillingAmount} placeholder="25.000.000" value={row.amount}
                  onValue={value=>changeBilling(row.id,{amount:value})}/></label>
                <div className="bast-remove-line">
                  <UiButton className="icon-button danger-text" type="button" aria-label={'Hapus tagihan '+(index+1)} title="Hapus tagihan" onClick={()=>patch({billing:draft.billing.filter(item=>item.id!==row.id)})}><NavIcon name="trash"/></UiButton>
                </div>
              </div>
            </fieldset>)}
            <div className="split span-full bast-billing-total">
              <Button className="button compact" disabled={draft.billing.length>=billingLimit} onClick={()=>patch({billing:[...draft.billing,blankBillingRow()]})}><Plus size={15}/> Tambah tagihan</Button>
              <strong>{invalidBilling?'Periksa nilai tagihan':currencyLabel(total)}</strong>
            </div>
        </EditGroup>}
        {isAcknowledgment&&<EditGroup title="Pelaksanaan dan hasil">{inputs([{key:'details',label:kind==='onboarding'?'Posisi, personel dan rincian onboarding':'Rincian pekerjaan, hasil pemeriksaan dan lampiran',type:'textarea'}])}
          {bastConsultantKinds.includes(kind)&&inputs([{key:'consultant',label:'Konsultan pengawas'},{key:'consultantSigner',label:'Penanda tangan konsultan'},{key:'consultantRole',label:'Jabatan konsultan'}])}
        </EditGroup>}</>:<EditGroup title={bastTemplates[kind].form==='process'?'Pelaksanaan dan hasil':'Capaian '+bastSubject(kind)}>
          {bastTemplates[kind].form==='monitoring'?inputs(monitoring(bastSubject(kind))):bastTemplates[kind].form==='verification'?inputs(verification(bastSubject(kind))):<p className="span-full muted">{bastTemplates[kind].narrative}</p>}
          {bastTemplates[kind].form==='verification'&&readPercentage(fields.final)!==null&&readPercentage(fields.commitment)!==null&&<p className="span-full muted" aria-live="polite">{verificationComparison(fields,bastSubject(kind))}</p>}
        </EditGroup>}
        {tableSpec&&<EditGroup title={sourceHasTable(kind)?tableSpec.heading:'Lampiran tabel dari draf sebelumnya'}>
          <p className="span-full muted">{kind==='ceklis'?'Kolom Bagian menggunakan A (Telepon), B (Data LAN), C (Tata Suara), atau D (VoIP/IP Phone). Isikan satu baris untuk setiap item pemeriksaan.':'Tambahkan baris sesuai kolom pada dokumen sumber.'} Nilai dan hasil pengujian harus sesuai bukti aktual.</p>
          <div className="span-full" style={{overflowX:'auto'}}>
            <table className="bast-invoice-table" aria-label={tableSpec.heading}>
              <thead><tr>{tableSpec.columns.map(column=><th key={column}>{column}</th>)}<th>Aksi</th></tr></thead>
              <tbody>{tableRows.map((row,index)=><tr key={index}>
                {tableSpec.columns.map((column,columnIndex)=><td key={column}>
                  {kind==='ceklis'&&columnIndex===0?
                    <Select searchable aria-label={column+' baris '+(index+1)} value={row[columnIndex]??''} onChange={event=>changeTableCell(index,columnIndex,event.target.value)}>
                      <option value="">Pilih</option><option value="A">A — Telepon</option><option value="B">B — LAN</option><option value="C">C — Tata Suara</option><option value="D">D — VoIP</option>
                    </Select>:
                    kind==='ceklis'&&(columnIndex===7||columnIndex===8)?
                    <Select searchable aria-label={column+' baris '+(index+1)} value={row[columnIndex]??''} onChange={event=>changeTableCell(index,columnIndex,event.target.value)}>
                      <option value="">—</option><option value="✓">✓</option>
                    </Select>:
                    <TextInput aria-label={column+' baris '+(index+1)} type="text" value={row[columnIndex]??''}
                      onChange={event=>changeTableCell(index,columnIndex,event.target.value)}/>}
                </td>)}
                <td><Button className="button compact" onClick={()=>changeField('tableRows',encodeBastRows(tableRows.filter((_,rowIndex)=>rowIndex!==index)))}>Hapus</Button></td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="span-full"><Button className="button compact" disabled={tableRows.length>=350} onClick={()=>changeField('tableRows',encodeBastRows([...tableRows,kind==='ceklis'?['A',...Array.from({length:9},()=>'')]:tableSpec.columns.map(()=>'')]))}>Tambah baris</Button></div>
          {invalidTable&&<p className="span-full bast-invalid">Jumlah kolom tidak sesuai. Periksa tanda pemisah | pada data.</p>}
        </EditGroup>}
        {bastConsultantKinds.includes(kind)&&!isAcknowledgment&&<EditGroup title="Konsultan pengawas">{inputs([{key:'consultant',label:'Perusahaan konsultan'},{key:'consultantSigner',label:'Nama penanda tangan'},{key:'consultantRole',label:'Jabatan'}])}</EditGroup>}
        {bastAdditionalApprovalKinds.includes(kind)&&<EditGroup title={kind==='sit'?'Pelaksana SIT dan persetujuan':'Unit atau pihak yang menandatangani'}>
          <p className="span-full muted">Masukkan satu penandatangan per baris dengan format: Unit/Grup | Nama penandatangan | Jabatan. Isi sesuai berita acara sumber; untuk SIT, data tersebut menjadi tabel Pelaksana dan persetujuan.</p>
          {inputs([{key:'additionalSigners',label:'Daftar unit, nama, dan jabatan',type:'textarea'}])}
        </EditGroup>}
        {!isAcknowledgment&&bastTemplates[kind].form==='process'&&<EditGroup title="Keterangan pelaksanaan">{inputs([{key:'details',label:'Uraian pelaksanaan, hasil dan catatan',type:'textarea'}])}</EditGroup>}
        {(['bast1','parsial','manualBook','pekerjaan','monitoring','monitoringTkdn','verifikasi','capaianTkdn'] as BastKind[]).includes(kind)&&
          <EditGroup title="Keterangan sesuai dokumen sumber">{inputs([{key:'details',
            label:kind==='bast1'?'Dasar kewenangan penandatangan dan catatan kontrak':
              kind==='parsial'?'Catatan hasil pemeriksaan dan addendum':
              kind==='manualBook'?'Uraian dokumen panduan yang diserahkan':
              kind==='pekerjaan'?'Rincian pelaksanaan dan bukti pendukung':
              'Catatan monitoring atau verifikasi',type:'textarea'}])}</EditGroup>}
        <BastHtmlFields kind={kind} draft={draft} disabled={busy} onChange={next=>patch({fields:next.fields,htmlData:next.htmlData})}/>
        <EditGroup title="Penandatanganan">
          {(isWork||bastCounterpartyKinds.includes(kind))&&inputs(customer.slice(2))}
          {inputs(provider.slice(1))}
        </EditGroup></>}
        {kind!=='ceklis'&&<UiCard layout="existing" className="panel padded document-field-card document-logo-card"><UiCardHeader as="h3" layout="existing">Logo Dokumen</UiCardHeader><UiCardContent layout="existing"><label className="check"><input data-slot="checkbox" type="checkbox" checked={showLogo} onChange={event=>allowDraft?patch({showLogo:event.target.checked}):setLogoPreviewOverride(event.target.checked)}/> Tampilkan Logo</label>{allowLogoChange&&<SessionDocumentLogo scope="bast"/>}</UiCardContent></UiCard>}
        <DocumentReadiness issues={readinessIssues}/>
      </fieldset></section>}
      {allowDraft&&<DocumentEditorFooter status={<span role="status">{busy?'Menyimpan.':blocked?'Lengkapi isian dokumen':'Isian siap'}</span>}>
        <Button className="button" disabled={busy||invalid||Boolean(record&&!hasChanges(kind))} onClick={()=>void save()}>Simpan draf</Button>
        <Button className="button primary" disabled={busy||blocked} onClick={()=>setPublish(true)}>Terbitkan Dokumen</Button>
      </DocumentEditorFooter>}
    </DocumentWorkspace>
    {archive&&<Dialog title="Arsip dokumen BAST" restoreFocus close={()=>{if(!busy)setArchive(false)}}>
      <UiDialogContent className="fields">
        <SettingsSearch label="Cari arsip BAST" placeholder="Cari proyek, pelanggan, jenis, atau status…" value={query} change={setQuery} count={savedRows.length} total={records.length}/>
        {loading||loadError?<LoadingArea message="Memuat arsip BAST…" error={loadError} retry={retry}/>:
          !savedRows.length?<Empty>{query.trim()?'Tidak ada dokumen yang cocok.':'Belum ada dokumen BAST tersimpan.'}</Empty>:
          savedRows.map(item=><div className="history-row" key={item.id}>
            <Button className="table-link" disabled={busy} onClick={()=>open(item)}>{item.data.fields.work||bastTemplates[item.data.kind].label}
              <small className="block muted">{bastTemplates[item.data.kind].label} · {item.data.published?'Terbit':'Draf'} · {dateLabel(item.updated,'short')}</small>
            </Button>
            {canDelete&&<Button className="icon-button danger-text" disabled={busy} aria-label={'Hapus '+(item.data.fields.work||bastTemplates[item.data.kind].label)} onClick={()=>{setError('');setRemove(item)}}><NavIcon name="trash"/></Button>}
          </div>)}
      </UiDialogContent>
    </Dialog>}
    {publish&&<ConfirmDialog title="Terbitkan BAST" object={fields.work} consequence="Dokumen diterbitkan dan dikunci dari perubahan." confirmLabel="Terbitkan BAST"
      error={error} pending={busy?'Menerbitkan…':undefined} onCancel={()=>{if(!busy)setPublish(false)}} onConfirm={()=>save(true)}/>}
    {remove&&<ConfirmDialog title="Hapus BAST" object={remove.data.fields.work||bastTemplates[remove.data.kind].label}
      consequence="Dokumen akan dihapus permanen dari arsip." confirmLabel="Hapus dokumen" deleteAction error={error}
      pending={busy?'Menghapus…':undefined} onCancel={()=>{if(!busy)setRemove(undefined)}} onConfirm={deleteRecord}/>}
    {replace&&<ConfirmDialog title="Ganti draf aktif" object={bastTemplates[replace.record?.data.kind??kind].label}
      consequence="Perubahan yang belum disimpan pada draf aktif akan dibuang." confirmLabel="Lanjutkan"
      onCancel={()=>setReplace(undefined)} onConfirm={()=>install(replace.record)}/>}
    {guard.confirming&&<ConfirmDialog title="Buang perubahan BAST" object={bastTemplates[kind].label}
      consequence="Perubahan draf yang belum disimpan akan dibuang." confirmLabel="Buang perubahan"
      onCancel={guard.continueEditing} onConfirm={guard.discardChanges}/>}

  </div>;
}

function EditGroup({title,children}:{title:string;children:ReactNode}){
  return <UiCard layout="existing" className="panel padded bast-edit-group document-field-card">
    <UiCardHeader as="h3" layout="existing">{title}</UiCardHeader><UiCardContent layout="existing"><div className="field-grid">{children}</div></UiCardContent>
  </UiCard>;
}

function BastDocument({kind,draft,total,savedLogo,showLogo}:{kind:BastKind;draft:BastDraft;total:number;savedLogo?:string;showLogo:boolean}){
  const logo=useDocumentLogo('bast');
  const f=draft.fields;
  const isAcknowledgment=bastTemplates[kind].form==='acknowledgment';
  const isWork=bastTemplates[kind].form==='work'||isAcknowledgment;
  const hasConsultantSignature=bastConsultantKinds.includes(kind)&&Boolean(f.consultant.trim());
  const refs=[
    {label:'SPK',number:f.spk,date:f.spkDate},{label:'PKS',number:f.pks,date:f.pksDate},
  ].filter(item=>item.number||item.date);
  const period=[f.start,f.end].filter(Boolean).map(value=>dateLabel(value)).join(' – ');
  const ppn=f.ppn==='Tanpa keterangan'?'':' ('+f.ppn+')';
  return <>
    <header className="document-letterhead">
      {showLogo&&<SafeDocumentLogo className="paper-logo" logo={savedLogo??logo} alt="Logo dokumen"/>}
      <h2>{bastTemplates[kind].title}</h2>
      <p className="bast-work-title"><strong>{valueOrDash(f.work)}</strong></p>
      {isWork&&period&&<p>Periode pekerjaan {period}</p>}
    </header>
    <dl className="paper-fields bast-fields">
      <div><dt>Lokasi</dt><dd className="pre-wrap">{valueOrDash(f.location)}</dd></div>
      <div><dt>Tanggal</dt><dd>{dateLabel(f.date)}</dd></div>
      {f.attachments.trim()&&<div><dt>Lampiran</dt><dd className="pre-wrap">{f.attachments}</dd></div>}
    </dl>
    <div className="bast-body">
      <p>{introduction(f.date)}.</p>
      {isWork?<><ol>
        <li><strong>{valueOrDash(f.customer)}</strong>, selanjutnya disebut Pihak Pertama.</li>
        <li><strong>{valueOrDash(f.provider)}</strong>, selanjutnya disebut Pihak Kedua.</li>
      </ol>
      {refs.length>0&&<section className="paper-section">
        <h3>Dasar serah terima</h3><dl className="paper-fields bast-fields">
          {refs.map(({label,number,date})=><div key={label}><dt>{label}</dt><dd>{[number,date&&'tanggal '+dateLabel(date)].filter(Boolean).join(' · ')}</dd></div>)}
        </dl>
      </section>}
      <p>{bastTemplates[kind].narrative}</p>
      <p>Pihak Pertama telah menerima hasil pekerjaan <strong>{valueOrDash(f.work)}</strong> yang diserahkan oleh Pihak Kedua{f.spk?' sesuai dengan Surat Perintah Kerja '+f.spk:''}{f.spk&&f.spkDate?' tanggal '+dateLabel(f.spkDate):''}.</p>
      {isAcknowledgment?<section className="paper-section"><h3>Pelaksanaan dan hasil</h3><p className="pre-wrap">{valueOrDash(f.details)}</p></section>:<section className="paper-section">
        <h3>Rincian tagihan</h3>
        <p>Atas pekerjaan yang telah dilaksanakan, Pihak Kedua berhak menagihkan pembayaran kepada Pihak Pertama sebesar <strong>{draft.billing.some(row=>row.amount)?currencyLabel(total)+ppn:'—'}</strong>.</p>
        <table className="bast-invoice-table">
          <thead><tr><th>No</th><th>Nama dokumen</th><th>Deskripsi pekerjaan</th><th>Total tagihan</th></tr></thead>
          <tbody>{draft.billing.map((row,index)=><tr key={row.id}><td>{index+1}</td><td>{valueOrDash(row.document)}</td><td>{valueOrDash(row.description)}</td><td>{row.amount?currencyLabel(parseRupiahInput(row.amount)??0):'—'}</td></tr>)}</tbody>
        </table>
        {draft.billing.some(row=>row.amount)&&<p className="bast-terbilang"><strong>Terbilang</strong> · {terbilang(total)} rupiah.</p>}
      </section>}
      {isAcknowledgment&&kind==='laporan100'&&f.consultant&&<section className="paper-section"><h3>Konsultan pengawas</h3><p>{f.consultant}{f.consultantSigner?' · '+f.consultantSigner:''}{f.consultantRole?' ('+f.consultantRole+')':''}</p></section>}</>:<>
        <dl className="paper-fields bast-fields">
          <div><dt>Nama</dt><dd>{valueOrDash(f.providerSigner)}</dd></div><div><dt>Jabatan</dt><dd>{valueOrDash(f.providerRole)}</dd></div>
          <div><dt>Perusahaan</dt><dd>{valueOrDash(f.provider)}</dd></div><div><dt>Alamat</dt><dd className="pre-wrap">{valueOrDash(f.address)}</dd></div>
        </dl>
        <section className="paper-section">
          <h3>{bastTemplates[kind].form==='monitoring'?'Hasil monitoring':bastTemplates[kind].form==='verification'?'Hasil verifikasi':'Pelaksanaan dan hasil'}</h3>
          <p>{bastTemplates[kind].narrative} Objek pekerjaan: <strong>{valueOrDash(f.work)}</strong>.</p>
          {bastTemplates[kind].form==='monitoring'||bastTemplates[kind].form==='verification'?<>
          <ol>
            <li>Nilai {bastSubject(kind)} komitmen sebesar <strong>{percentLabel(f.commitment)}</strong>.</li>
            {bastTemplates[kind].form==='monitoring'?<li>Pada progres pekerjaan <strong>{percentLabel(f.progress)}</strong>, nilai {bastSubject(kind)} capaian sementara sebesar <strong>{percentLabel(f.interim)}</strong>.</li>:<>
              <li>Nilai {bastSubject(kind)} hasil verifikasi sebesar <strong>{percentLabel(f.final)}</strong>.</li>
              <li>{verificationComparison(f,bastSubject(kind))}</li>
            </>}
          </ol>
          {bastTemplates[kind].form==='verification'&&<p>{valueOrDash(f.provider)} menyatakan capaian telah diperiksa berdasarkan bukti pendukung yang dilampirkan.</p>}
          </>:<><p>Pelaksana: <strong>{valueOrDash(f.provider)}</strong>. Catatan dan bukti pelaksanaan: <span className="pre-wrap">{valueOrDash(f.attachments)}</span></p>{f.details&&<p className="pre-wrap">{f.details}</p>}</>}
        </section>
      </>}
      {bastTableSpecs[kind]&&<section className="paper-section">
        <h3>{bastTableSpecs[kind].heading}</h3>
        <table className="bast-invoice-table" aria-label={bastTableSpecs[kind].heading}>
          <thead><tr>{bastTableSpecs[kind].columns.map(column=><th key={column}>{column}</th>)}</tr></thead>
          <tbody>{parsedBastRows(f.tableRows,bastTableSpecs[kind].columns.length).map((row,index)=><tr key={index}>{row.map((cell,columnIndex)=><td key={columnIndex}>{valueOrDash(cell)}</td>)}</tr>)}</tbody>
        </table>
      </section>}

      {f.additionalSigners&&<section className="paper-section"><h3>Mengetahui dan menyetujui</h3><p className="pre-wrap">{f.additionalSigners}</p></section>}
      <p>Demikian {isWork||bastTemplates[kind].form==='process'?'berita acara ini':'pernyataan ini'} dibuat dan ditandatangani di {valueOrDash(f.city)} pada tanggal tersebut di atas untuk menjadi bukti pelaksanaan, hasil pemeriksaan, dan tindak lanjut para pihak.</p>
    </div>
    <div className="bast-signatures">
      <table aria-label="Penanda tangan">
        <thead><tr>{(isWork||bastCounterpartyKinds.includes(kind))&&<th scope="col">Pihak Pertama</th>}{hasConsultantSignature&&<th scope="col">Konsultan Pengawas</th>}<th scope="col">{isWork?'Pihak Kedua':'Penyedia Barang dan/atau Jasa'}</th></tr></thead>
        <tbody>
          <tr>{(isWork||bastCounterpartyKinds.includes(kind))&&<td>{valueOrDash(f.customer)}{f.division&&<><br/>{f.division}</>}</td>}{hasConsultantSignature&&<td>{f.consultant}</td>}<td>{valueOrDash(f.provider)}</td></tr>
          <tr data-export-row-height="44">{(isWork||bastCounterpartyKinds.includes(kind))&&<td/>}{hasConsultantSignature&&<td/>}<td/></tr>
          <tr>{(isWork||bastCounterpartyKinds.includes(kind))&&<td><strong>{valueOrDash(f.customerSigner)}</strong><br/>{valueOrDash(f.customerRole)}</td>}{hasConsultantSignature&&<td><strong>{valueOrDash(f.consultantSigner)}</strong><br/>{valueOrDash(f.consultantRole)}</td>}<td><strong>{valueOrDash(f.providerSigner)}</strong><br/>{valueOrDash(f.providerRole)}</td></tr>
        </tbody>
      </table>
    </div>
  </>;
}
