import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import {SafeDocumentLogo} from './safe-document-logo';
import { useEffect, useState, type FormEvent } from 'react';
import { SessionDocumentLogo, useDocumentLogo } from './document-branding';
import { SettingsSectionHeading } from './settings-section';
import { FormField, TextInput, Textarea } from './form-controls';
import { Button, ErrorBox } from './ui';

type DocumentIdentity={companyName:string;companyAddress:string;companyEmail:string;description:string};
const emptyIdentity:DocumentIdentity={companyName:'',companyAddress:'',companyEmail:'',description:''};

async function requestIdentity(method='GET',identity?:DocumentIdentity):Promise<DocumentIdentity>{
  const response=await fetch('/api/auth/document-identity',{
    method,cache:'no-store',headers:{'X-Shockwave-Request':'1',...(identity?{'Content-Type':'application/json'}:{})},
    body:identity?JSON.stringify(identity):undefined,
  });
  if(!response.ok){
    const data=await response.json().catch(()=>null);
    throw new Error(typeof data?.message==='string'?data.message:'Identitas dokumen tidak dapat diproses. Coba lagi.');
  }
  return response.json();
}

export function DocumentSettings(){
  const logo=useDocumentLogo();
  const hosted=import.meta.env.MODE==='self-hosted';
  const [identity,setIdentity]=useState(emptyIdentity);
  const [saved,setSaved]=useState(emptyIdentity);
  const [loading,setLoading]=useState(hosted);
  const [ready,setReady]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!hosted)return;
    let active=true;
    setLoading(true);setError('');
    requestIdentity().then(value=>{if(active){setIdentity(value);setSaved(value);setReady(true)}})
      .catch(e=>{if(active)setError(e.message)})
      .finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[hosted,retry]);
  const changed=(Object.keys(identity) as (keyof DocumentIdentity)[]).some(key=>identity[key]!==saved[key]);
  const update=(key:keyof DocumentIdentity,value:string)=>{setIdentity(previous=>({...previous,[key]:value}));setStatus('')};
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!ready||saving||!changed)return;
    setSaving(true);setError('');setStatus('');
    try{const value=await requestIdentity('PATCH',identity);setIdentity(value);setSaved(value);setStatus('Identitas perusahaan tersimpan.')}
    catch(e){setError((e as Error).message)}
    finally{setSaving(false)}
  }
  return <UiCard layout="existing" className="panel padded settings-document">
    <UiCardHeader layout="existing"><SettingsSectionHeading topic="identity" description="Identitas perusahaan tersimpan permanen dan tetap tersedia setelah masuk kembali. Logo dokumen tetap berlaku selama sesi ini."/></UiCardHeader>
    <UiCardContent layout="existing"><form onSubmit={save} className="fields">
      <fieldset className="field-grid clean-fieldset" disabled={!ready||saving}>
        <FormField label="Nama perusahaan"><TextInput value={identity.companyName} placeholder="PT Swadharma Duta Data" maxLength={200} onChange={e=>update('companyName',e.target.value)}/></FormField>
        <FormField label="Email perusahaan"><TextInput type="email" value={identity.companyEmail} placeholder="contact@swadharma.com" maxLength={254} onChange={e=>update('companyEmail',e.target.value)}/></FormField>
        <FormField label="Alamat perusahaan" className="span-full"><Textarea rows={3} value={identity.companyAddress} placeholder="Jl. Dewi Sartika No. 262, Cawang, Kramat Jati, Jakarta Timur, DKI Jakarta 13630, Indonesia" maxLength={1000} onChange={e=>update('companyAddress',e.target.value)}/></FormField>
        <FormField label="Keterangan" className="span-full"><Textarea rows={3} value={identity.description} placeholder="Penyedia solusi dan layanan teknologi informasi." maxLength={1000} onChange={e=>update('description',e.target.value)}/></FormField>
      </fieldset>
      {!hosted&&<p className="muted">Penyimpanan identitas tersedia pada aplikasi self-hosted.</p>}
      {loading&&<p role="status" className="muted">Memuat identitas dokumen…</p>}
      {error&&<ErrorBox message={error}/>}
      {error&&!ready&&<Button type="button" className="button" disabled={loading} onClick={()=>setRetry(n=>n+1)}>Coba lagi</Button>}
      <div className="heading-actions">
        <Button type="submit" className="button primary" disabled={!ready||!changed||saving}>Simpan identitas</Button>
        <span role="status" className="muted">{saving?'Menyimpan…':status|| (changed?'Perubahan belum disimpan':'')}</span>
      </div>
    </form>
    <div className="fields" style={{marginTop:'1.5rem'}}>
      <figure className="document-logo-control" style={{margin:0}}>
        <figcaption>Pratinjau logo dokumen</figcaption>
        <SafeDocumentLogo className="document-logo-preview" logo={logo} alt="Pratinjau logo dokumen aktif"/>
      </figure>
      <SessionDocumentLogo scope="global"/>
    </div></UiCardContent>
  </UiCard>;
}
