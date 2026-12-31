import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
import {bastDocumentSchema,bastHtmlDataSchema,bastKinds} from './bast-model.js';
import {parse} from './db.js';

// Sites uses locale-formatted text values. Validate that representation and
// the existing backend numeric model before retaining the original draft.
const fieldNames=['work','location','date','city','attachments','start','end','customer','division','customerSigner','customerRole','provider','providerSigner','providerRole','address','spk','spkDate','pks','pksDate','ppn','commitment','progress','interim','final','details','tableRows','additionalSigners','documentNumber','periodLabel','contractValue','finalContractValue','spml','spmlDate','deadline','maintenanceDays','signatureDate','consultant','consultantSigner','consultantRole'] as const;
const optionalFields=new Set<string>(['details','tableRows','additionalSigners','documentNumber','periodLabel','contractValue','finalContractValue','spml','spmlDate','deadline','maintenanceDays','signatureDate','consultant','consultantSigner','consultantRole']);
const fieldShape=Object.fromEntries(fieldNames.map(k=>{const field=z.string().max(k==='tableRows'?50000:['location','attachments','address','details','additionalSigners'].includes(k)?3000:250);return [k,optionalFields.has(k)?field.optional():field]})) as Record<typeof fieldNames[number],z.ZodString|z.ZodOptional<z.ZodString>>;
const draftSchema=z.strictObject({
  kind:z.enum(bastKinds),projectId:z.union([z.uuid(),z.literal('')]),showLogo:z.boolean().optional(),htmlData:bastHtmlDataSchema.optional(),
  fields:z.strictObject(fieldShape),
  billing:z.array(z.strictObject({id:z.uuid(),document:z.string().max(250),description:z.string().max(3000),amount:z.string().max(32)})).max(50)
});
function numeric(raw:string,percentage:boolean){
  const value=raw.trim();
  if(!value)return null;
  const grouped=/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value);
  const decimal=percentage&&/^\d+\.\d{1,2}$/.test(value);
  const n=Number(decimal?value:value.replaceAll('.','').replace(',','.'));
  if((!grouped&&!decimal)||!Number.isFinite(n)||n<0||n>(percentage?100:999_999_999_999)||(!percentage&&!Number.isSafeInteger(n)))throw new BadRequestException('Nilai tagihan atau persentase tidak valid.');
  return n;
}
export function validateSitesBast(input:unknown,publish=false){
  const draft=parse(draftSchema,input);
  const f={...draft.fields,details:draft.fields.details??'',tableRows:draft.fields.tableRows??'',additionalSigners:draft.fields.additionalSigners??'',documentNumber:draft.fields.documentNumber??'',periodLabel:draft.fields.periodLabel??'',contractValue:draft.fields.contractValue??'',finalContractValue:draft.fields.finalContractValue??'',spml:draft.fields.spml??'',spmlDate:draft.fields.spmlDate??'',deadline:draft.fields.deadline??'',maintenanceDays:draft.fields.maintenanceDays??'',signatureDate:draft.fields.signatureDate??'',consultant:draft.fields.consultant??'',consultantSigner:draft.fields.consultantSigner??'',consultantRole:draft.fields.consultantRole??''} as Record<typeof fieldNames[number],string>;
  parse(bastDocumentSchema,{kind:draft.kind,htmlData:draft.htmlData,fields:{...f,commitment:numeric(f.commitment,true),progress:numeric(f.progress,true),interim:numeric(f.interim,true),final:numeric(f.final,true)},
    billing:draft.billing.map(row=>({...row,amount:numeric(row.amount,false)??0}))});
  const tableWidths:Record<string,number>={ceklis:10,laporan100:3,progress100:3,tescom:4,trainingInfra:4,
    manualBook:4,parsial:4,bast1:3,onboarding:4,sla:2,pekerjaan:3,sit:5,uat:4,golive:4};
  if(f.tableRows.trim()){
    const rows=f.tableRows.split(/\r?\n/).filter(row=>row.trim());
    const width=tableWidths[draft.kind];
    if(!width||rows.length>350||rows.some(row=>row.split('|').length!==width&&!(draft.kind==='ceklis'&&row.split('|').length===6)&&!(draft.kind==='sit'&&row.split('|').length===4)))
      throw new BadRequestException('Jumlah baris atau kolom tabel BA tidak sesuai templat.');
  }
  const software=draft.htmlData?.fields.softwareLayout==='reviewed-v1';
  const softwareKinds=['fsdtsd','sit','uat','golive','pir','trainingSoftware'];
  if(software&&!softwareKinds.includes(draft.kind))throw new BadRequestException('Layout Software tidak sesuai jenis BA.');
  if(software){
    const extras=draft.htmlData!.fields;
    for(const key of ['softwareStDate','softwareReportDate','softwareTrainingStart','softwareTrainingEnd'])
      if(extras[key]&&!z.iso.date().safeParse(extras[key]).success)throw new BadRequestException('Tanggal BA Software tidak valid.');
    if(extras.softwareTrainingStart&&extras.softwareTrainingEnd&&extras.softwareTrainingEnd<extras.softwareTrainingStart)
      throw new BadRequestException('Tanggal akhir training mendahului awal.');
    if(extras.softwareCopies!==undefined&&!/^(?:[1-9]|[1-9][0-9]|100)$/.test(extras.softwareCopies)&&publish)
      throw new BadRequestException('Jumlah rangkap harus 1–100.');
    if(publish){
      const required=['work','date','customer','customerSigner','customerRole','provider','providerSigner','providerRole',...(draft.kind==='fsdtsd'?['city']:[])];
      if(required.some(key=>!f[key as keyof typeof f]?.trim()))throw new BadRequestException('Lengkapi isian wajib BA Software.');
      const perKind:Record<string,string[]>={fsdtsd:[],sit:['softwareParticipants','softwareSupportTeam'],uat:['softwareParticipants'],golive:[],pir:['softwareReport','softwareReportIssuer'],trainingSoftware:['softwareTrainingStart','softwareTrainingLocation','softwareParticipants','softwareTrainer']};
      if((perKind[draft.kind]??[]).some(key=>!extras[key]?.trim())||
         draft.kind==='fsdtsd'&&extras.softwareFsdDocument!==undefined&&!extras.softwareFsdDocument.trim()||
         draft.kind==='golive'&&extras.softwareEnvironment!==undefined&&!extras.softwareEnvironment.trim())
        throw new BadRequestException('Lengkapi informasi pelaksanaan BA Software.');
      for(const [number,date] of [[f.spk,f.spkDate],[f.pks,f.pksDate],[extras.softwareSt??'',extras.softwareStDate??'']])
        if(Boolean(number.trim())!==Boolean(date.trim()))throw new BadRequestException('Lengkapi pasangan nomor dan tanggal referensi.');
      if(['sit','trainingSoftware'].includes(draft.kind)){
        const rows=draft.htmlData!.rows.softwareActivities??[];
        if(!rows.length||rows.length>100||rows.some(row=>!row.activity?.trim()))throw new BadRequestException('Lengkapi daftar kegiatan atau materi.');
      }
      if(extras.softwareConfirmed!=='yes')throw new BadRequestException('Konfirmasi pelaksanaan dan isi berita acara sebelum terbit.');
    }
  }
  const managed=draft.htmlData?.fields.managedLayout==='reviewed-v1';
  const managedKinds=['pekerjaan','onboarding','sla'];
  if(managed&&(!managedKinds.includes(draft.kind)||software))throw new BadRequestException('Layout Managed Service tidak sesuai jenis BA.');
  if(managed){
    const extras=draft.htmlData!.fields;
    if(extras.managedStDate&&!z.iso.date().safeParse(extras.managedStDate).success)throw new BadRequestException('Tanggal ST tidak valid.');
    if(draft.billing.length)throw new BadRequestException('Rincian tagihan tidak termasuk format Managed Service ini.');
    if(publish){
      const required=['work','date','periodLabel','customer','customerSigner','customerRole','provider','providerSigner','providerRole',...(draft.kind==='pekerjaan'?[]:['city'])];
      if(required.some(key=>!f[key as keyof typeof f]?.trim()))throw new BadRequestException('Lengkapi isian wajib BA Managed Service.');
      for(const [number,date] of [[f.spk,f.spkDate],[f.pks,f.pksDate],[extras.managedSt??'',extras.managedStDate??'']])
        if(Boolean(number.trim())!==Boolean(date.trim()))throw new BadRequestException('Lengkapi pasangan nomor dan tanggal referensi.');
      if(draft.kind==='pekerjaan'){
        if(!extras.executionPeriod?.trim()||!/^(?:[1-9]|[1-9][0-9]|100)$/.test(extras.copies??'3'))throw new BadRequestException('Lengkapi periode pelaksanaan dan jumlah rangkap (1-100).');
        const rows=draft.htmlData!.rows.managedWorkRows??[];
        if(!rows.length||rows.length>100||rows.some(row=>!row.description?.trim()||!row.result?.trim()))throw new BadRequestException('Lengkapi rincian pelaksanaan pekerjaan.');
      }else if(draft.kind==='onboarding'){
        const rows=draft.htmlData!.rows.staff??[];
        if(!rows.length||rows.length>100||rows.some(row=>!row.criteria?.trim()||!row.name?.trim()||!z.iso.date().safeParse(row.start??'').success))throw new BadRequestException('Lengkapi rincian tenaga ahli dan tanggal mulai.');
        const keys=rows.map(row=>row.name.trim().toLowerCase()+'|'+row.start);
        if(new Set(keys).size!==keys.length)throw new BadRequestException('Nama dan tanggal mulai tenaga ahli tidak boleh duplikat.');
      }else{
        for(const key of ['totalSla','finalSla'])if(numeric(extras[key]??'',true)===null)throw new BadRequestException('Lengkapi nilai SLA 0-100.');
      }
      if(extras.managedConfirmed!=='yes')throw new BadRequestException('Konfirmasi pelaksanaan dan isi BA Managed Service sebelum terbit.');
    }
  }
  const compliance=draft.htmlData?.fields.complianceLayout==='reviewed-v1';
  if(compliance&&(!['verifikasi','capaianTkdn','monitoring','monitoringTkdn'].includes(draft.kind)||software||managed))
    throw new BadRequestException('Layout PDN/TKDN tidak sesuai jenis BA.');
  if(compliance&&publish){
    const extras=draft.htmlData!.fields,final=['verifikasi','capaianTkdn'].includes(draft.kind);
    const required=['work','date','city','location','provider','providerSigner','providerRole','address','commitment',...(final?['final']:['progress','interim']),...(draft.kind==='verifikasi'?['progress','periodLabel']:[])];
    if(required.some(key=>!f[key as keyof typeof f]?.trim()))throw new BadRequestException('Lengkapi isian wajib BA PDN/TKDN.');
    if(final)for(const [number,date] of [[f.spk,f.spkDate],[f.pks,f.pksDate]])
      if(Boolean(number.trim())!==Boolean(date.trim()))throw new BadRequestException('Lengkapi pasangan nomor dan tanggal referensi.');
    if(draft.kind==='verifikasi'&&numeric(extras.achievement??'',true)===null)
      throw new BadRequestException('Lengkapi nilai capaian akhir PDN.');
    if(draft.kind==='capaianTkdn'&&numeric(f.commitment,true)===0&&!extras.tkdnZeroComparison?.trim())
      throw new BadRequestException('Komitmen nol: narasi perbandingan perlu dikonfirmasi manual.');
    if(extras.complianceConfirmed!=='yes')throw new BadRequestException('Konfirmasi isi dan hasil BA PDN/TKDN sebelum terbit.');
  }
  if(publish&&draft.htmlData&&!software&&!managed&&!compliance){
    const rowRequirements:Record<string,{key:string;min:number;required:string[]}[]>={
      ceklis:[{key:'checklist',min:1,required:['group','sub','item','bq','bqu','installed','insunit','result']}],
      laporan100:[{key:'prestasi',min:1,required:['description','percent']}],
      sit:[{key:'sitTests',min:1,required:['module','type','script','status']},
        {key:'sitActors',min:1,required:['name','role','unit']}],
      uat:[{key:'approvers',min:1,required:['unit','name','role']}],
      golive:[{key:'approvers',min:1,required:['unit','name','role']},
        {key:'operation',min:1,required:['scenario','status']}],
      onboarding:[{key:'staff',min:1,required:['criteria','name','start']}],
    };
    for(const spec of rowRequirements[draft.kind]??[]){
      const rows=draft.htmlData.rows[spec.key]??[];
      if(rows.length<spec.min||rows.some(row=>spec.required.some(key=>!row[key]?.trim())))
        throw new BadRequestException('Lengkapi baris '+spec.key+' sesuai templat BA sebelum menerbitkan.');
    }
    for(const row of draft.htmlData.rows.sitTests??[])
      if(!['Positif','Negatif','Abnormal'].includes(row.type??'')||
         !['OK','Not OK','N/A','Pending'].includes(row.status??''))
        throw new BadRequestException('Status pengujian SIT tidak valid.');
    for(const row of draft.htmlData.rows.checklist??[])
      if(!['A','B','C','D'].includes(row.group??'')||
        !['Diterima','Tidak diterima'].includes(row.result??''))
        throw new BadRequestException('Kategori atau penerimaan BA Ceklis tidak valid.');
  }
  if(publish&&!software&&!managed&&!compliance){
    const workKinds=['pekerjaan','bast1','bast2','parsial','manualBook'];
    const acknowledgmentKinds=['laporan100','onboarding'];
    const monitoringKinds=['monitoring','monitoringTkdn'];
    const verificationKinds=['verifikasi','capaianTkdn'];
    const required=['work','date','city','provider','providerSigner','providerRole',
      ...(workKinds.includes(draft.kind)?['customer','customerSigner','customerRole','start','end'] as const:
        acknowledgmentKinds.includes(draft.kind)?['customer','customerSigner','customerRole'] as const:
        monitoringKinds.includes(draft.kind)?['commitment','progress','interim'] as const:
          verificationKinds.includes(draft.kind)?['commitment','final'] as const:[])] as const;
    if(required.some(key=>!f[key].trim()))throw new BadRequestException('Lengkapi isian wajib sebelum menerbitkan BAST.');
  }
  return draft;
}
