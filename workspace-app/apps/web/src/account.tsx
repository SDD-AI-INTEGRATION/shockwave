import Antigravity from './vendor/react-bits/antigravity';
import {DialogContent as UiDialogContent,DialogFooter as UiDialogFooter,Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import {Card,CardHeader,CardContent,CardFooter} from './restyle-components';
import { NavIcon } from './nav-icon';
import { TabWorkspace } from './choice-bar';
import { SettingsSectionHeading } from './settings-section';
import { PasskeySettings, canUsePasskeys, loginWithPasskey } from './passkeys';
import { PasswordField, TextInput, Select } from './form-controls';
import { DocumentSettings, WorkspaceAccessSettings } from './workspace-settings';
import { MasterSettings } from './master-settings';
import { RecycleBin } from './recycle-bin';
import { CorporateTargetSettings } from './corporate-target-settings';
import { LogIn, Mail, Moon, Pause, Play, Plus, Sun, Unlock, ToggleLeft, ToggleRight, KeyRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { roleNames, roles } from '../../../packages/shared/domain';
import { Button, api, ConfirmDialog, FieldLabel, DataTable, dateLabel, Dialog, ErrorBox, Heading, PendingButton, PendingStatus, Pill, TableAction, type Appearance, type User } from './ui';

type MfaChallenge={mfa:true;token:string;setupKey:string|null};
type Security={mfa:boolean;sessions:{id:string;created:number;seen:number;current:boolean}[]};

function MfaForm({challenge,done,cancel}: {challenge:MfaChallenge;done:(user:User)=>void;cancel:()=>void}){
  const [code,setCode]=useState('');
  const [asBackup,setAsBackup]=useState(false);
  const [busy,setBusy]=useState(false);
  const working=useRef(false);
  const [error,setError]=useState('');
  const [backup,setBackup]=useState<{user:User;backupCodes:string[]}|null>(null);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    try{
      const result=await api<{user:User;backupCodes:string[]}>('/auth/mfa','POST',{token:challenge.token,code,trust:false});
      if(result.backupCodes.length)setBackup(result);else done(result.user);
    }catch(e){setError((e as Error).message)}finally{working.current=false;setBusy(false)}
  }
  if(backup)return <div className="fields"><h2>Simpan kode cadangan</h2><p className="muted">Simpan kode di tempat aman. Setiap kode berlaku satu kali.</p><div className="recovery-codes">{backup.backupCodes.map(code=><code key={code}>{code}</code>)}</div><Button type="button" className="button primary" onClick={()=>done(backup.user)}>Lanjutkan</Button></div>;
  return <form className="fields mfa-form" onSubmit={submit}>
    <small className="muted">Langkah 2 dari 2</small>
    <h2>{challenge.setupKey?'Aktifkan verifikasi dua langkah':'Kode verifikasi'}</h2>
    <p className="muted">{asBackup?'Pakai salah satu kode cadangan Anda.':'Masukkan 6 digit dari aplikasi autentikator.'}</p>
    {challenge.setupKey&&<><p className="muted">Tambahkan kunci ini ke aplikasi autentikator.</p><code className="setup-key">{challenge.setupKey}</code></>}
    <label htmlFor="mfa-code" className={asBackup?'':'otp-field'}>
      {asBackup?'Kode cadangan':<span className="visually-hidden">Kode 6 digit</span>}
      {!asBackup&&<span className="otp-slots" aria-hidden="true">{Array.from({length:6},(_,index)=><span className={index===Math.min(code.length,5)?'current':''} key={index}>{code[index]}</span>)}</span>}
      <TextInput id="mfa-code" name="code" placeholder={asBackup?'12 karakter kode cadangan':'123456'} autoFocus autoComplete="one-time-code" minLength={asBackup?12:6} maxLength={asBackup?12:6} inputMode={asBackup?'text':'numeric'} value={code} onChange={e=>setCode(asBackup?e.target.value.replace(/[^0-9a-f]/gi,''):e.target.value.replace(/[^0-9]/g,''))} required />
    </label>
    {error&&<ErrorBox message={error}/>}
    <PendingStatus hidden message={busy?'Memverifikasi kode…':undefined}/><PendingButton className="button primary" pending={busy?'Memverifikasi kode…':undefined}>Verifikasi</PendingButton>
    {!challenge.setupKey&&<button type="button" className="subtle-button" disabled={busy} onClick={()=>{setAsBackup(!asBackup);setCode('')}}>{asBackup?'Pakai kode autentikator':'Pakai kode cadangan'}</button>}
    <button type="button" className="subtle-button" disabled={busy} onClick={cancel}>Kembali</button>
  </form>;
}

function LoginWallpaper(){
  const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [compact,setCompact]=useState(()=>window.matchMedia('(max-width: 600px)').matches);
  const [preference,setPreference]=useState<'play'|'pause'|null>(()=>{
    try{const saved=localStorage.getItem('shockwave:login-wave');return saved==='play'||saved==='pause'?saved:null}catch{return null}
  });
  useEffect(()=>{
    const query=window.matchMedia('(prefers-reduced-motion: reduce)');
    const change=()=>setReduced(query.matches);query.addEventListener('change',change);
    return()=>query.removeEventListener('change',change);
  },[]);
  useEffect(()=>{const query=window.matchMedia('(max-width: 600px)');const change=()=>setCompact(query.matches);query.addEventListener('change',change);return()=>query.removeEventListener('change',change)},[]);
  const paused=preference===null?reduced:preference==='pause';
  function toggle(){const next=paused?'play':'pause';setPreference(next);try{localStorage.setItem('shockwave:login-wave',next)}catch{}}
  return <><div className="login-particles" data-paused={paused} data-motion-opt-in={preference==='play'} aria-hidden="true"><Antigravity className="login-antigravity" count={compact?260:640} colors={['#2563eb','#7c3aed','#0891b2']} lightMode opacity={0.82} particleSize={1.05} magnetRadius={15} ringRadius={12} waveSpeed={0.36} waveAmplitude={0.9} waveCount={3} ambient={0.24} depthFactor={0.22} fieldStrength={8} colorMode="random" colorSpeed={0} maxDevicePixelRatio={1.5} intro={false} autoAnimate={!paused} interactive={!paused} clickRipple={!paused} paused={paused} allowReducedMotion={preference==='play'}/></div>
    <button className="login-motion" type="button" aria-label={paused?'Lanjutkan animasi background':'Jeda animasi background'} aria-pressed={paused} title={paused?'Putar animasi background':'Jeda animasi background'} onClick={toggle}>
      {paused?<Play size={15} aria-hidden="true"/>:<Pause size={15} aria-hidden="true"/>}
    </button></>;
}
export function Login({demo,loggedIn,startupError,resetAvailable,passkeyAvailable}: {demo:boolean;loggedIn:(user:User)=>void;startupError:string;resetAvailable:boolean;passkeyAvailable:boolean}) {
  const [caps,setCaps]=useState(false);
  const [pending,setPending]=useState<'login'|'passkey'|'reset'|'demo'|null>(null);
  const working=useRef(false);
  const [error,setError]=useState(startupError);
  const [challenge,setChallenge]=useState<MfaChallenge|null>(null);
  const manualRecovery=import.meta.env.MODE==='self-hosted'&&!resetAvailable;
  const [mode,setMode]=useState(!manualRecovery&&location.hash.startsWith('#reset/')?'reset':'login');
  const [notice,setNotice]=useState('');
  const [feedback,setFeedback]=useState<{action:'recovery';message:string}|null>(null);
  const busy=pending!==null;

  function clearFeedback() {
    setError('');
    setNotice('');
    setFeedback(null);
  }
  function switchMode(next:string) {
    clearFeedback();
    setMode(next);
    if(next==='login') location.hash='login';
  }
  function showFeedback(action:'recovery',message:string) {
    clearFeedback();
    setFeedback({action,message});
  }
  async function reset(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(working.current)return;
    working.current=true;setPending('reset');
    clearFeedback();
    const values=Object.fromEntries(new FormData(event.currentTarget));
    try{
      if(mode==='manual'){
        if(values.password!==values.confirm)throw new Error('Kedua kata sandi harus sama.');
        if(values.password===values.old)throw new Error('Gunakan kata sandi baru yang berbeda.');
        await api('/auth/login','POST',{id:values.id,password:values.old});
        try{
          await api('/auth/password','PATCH',{old:values.old,password:values.password});
        }catch(error){
          await api('/auth/logout','POST').catch(()=>undefined);
          throw error;
        }
        location.hash='login';
        setNotice('Kata sandi diperbarui. Masuk dengan kata sandi baru.');
      }else if(mode==='reset'){
        if(values.password!==values.confirm)throw new Error('Kedua kata sandi harus sama.');
        await api('/auth/reset','POST',{password:values.password,token:location.hash.split('/')[1]});
        location.hash='login';
        setNotice('Kata sandi diperbarui. Masuk dengan kata sandi baru.');
      }else{
        await api('/auth/forgot','POST',values);
        setNotice('Jika akun terdaftar, tautan akan dikirim ke email Anda.');
      }
      setMode('login');
    }catch(e){setError((e as Error).message)}finally{working.current=false;setPending(null)}
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(working.current)return;
    const data=new FormData(event.currentTarget);
    working.current=true;
    setPending('login');
    clearFeedback();
    try {
      const result=await api<{user:User}|MfaChallenge>('/auth/login','POST',Object.fromEntries(data));
      if('mfa' in result)setChallenge(result);else loggedIn(result.user);
    } catch(e){setError((e as Error).message)}finally{working.current=false;setPending(null)}
  }
  async function submitPasskey() {
    if (working.current || !passkeyAvailable || !canUsePasskeys()) return;
    working.current = true;
    setPending('passkey');
    clearFeedback();
    try {
      const result = await loginWithPasskey<{user:User}>(phase => {
        setNotice(phase === 'device'
          ? 'Konfirmasi Passkey melalui Windows Hello atau perangkat Anda.'
          : 'Memverifikasi Passkey...');
      });
      loggedIn(result.user);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Login Passkey gagal.');
    } finally {
      working.current = false;
      setPending(null);
    }
  }
  async function openDemo() {
    if(working.current)return;
    working.current=true;setPending('demo');
    clearFeedback();
    try {loggedIn((await api<{user:User}>('/auth/demo','POST')).user)}
    catch(e){setError((e as Error).message)}finally{working.current=false;setPending(null)}
  }

  const status = pending==='login'?'Sedang masuk…':pending==='passkey'?'Memverifikasi Passkey…':pending==='reset'
    ?(mode!=='forgot'?'Menyimpan kata sandi…':'Mengirim tautan…'):pending==='demo'?'Memuat ruang kerja demo…':undefined;

  return <main className="login-screen"><LoginWallpaper/>
    <section className="login-brand">
      <img src="/brand/shockwave.png" width={360} height={131} alt="Shockwave"/>
    </section>
    <section data-slot="card" data-layout="existing" className="login-form-pane" aria-label="Autentikasi">
      <PendingStatus hidden message={status}/>
      {challenge?<div className="login-form"><MfaForm challenge={challenge} done={loggedIn} cancel={()=>setChallenge(null)}/></div>:
      mode!=='login'?<form key={mode} data-slot="card-content" className="login-form fields" onSubmit={reset}>
        <h1>{mode==='reset'?'Buat kata sandi baru':'Lupa kata sandi'}</h1>
        {mode!=='forgot'?<>
          {mode==='manual'?<>
            <p className="muted">Minta kata sandi sementara kepada administrator setelah identitas Anda diverifikasi.</p>
            <label><FieldLabel label="Email" required/><TextInput autoFocus name="id" type="email" autoComplete="username" maxLength={254} required/></label>
            <PasswordField label="Kata sandi sementara" name="old" autoComplete="current-password" maxLength={128} required/>
          </>:<p className="muted">Tautan ini berlaku 30 menit dan hanya sekali pakai.</p>}
          <PasswordField label="Kata sandi baru" autoFocus={mode==='reset'} required minLength={12} maxLength={128} name="password" autoComplete="new-password" placeholder="Minimal 12 karakter" hint="Minimal 12 karakter."/>
          <PasswordField label="Konfirmasi kata sandi" required minLength={12} maxLength={128} name="confirm" autoComplete="new-password" placeholder="Minimal 12 karakter"/>
        </>:<label><FieldLabel label="Email" required/><TextInput autoFocus name="id" type="email" placeholder="nama@example.com" autoComplete="email" required/></label>}
        {error&&<ErrorBox message={error}/>}
        <PendingButton className="button primary" pending={pending==='reset'?status:undefined}>{mode!=='forgot'?'Simpan kata sandi':'Kirim tautan'}</PendingButton>
        {mode!=='forgot'&&<p className="login-footnote">Semua perangkat lain akan dikeluarkan.</p>}
        <Button type="button" className="button" disabled={busy} onClick={()=>switchMode('login')}>Kembali</Button>
      </form>:
      <form data-slot="card-content" className="fields login-form" onSubmit={submit}>
        <header data-slot="card-header"><h1>Masuk</h1><p className="muted">Gunakan akun Anda untuk melanjutkan.</p></header>
        {notice&&<p role="status" className="notice-box">{notice}</p>}
        <label htmlFor="login-id"><FieldLabel label="Email" required/><span className="login-email"><Mail size={18} aria-hidden="true"/><TextInput id="login-id" type="email" required name="id" autoComplete="username" placeholder="nama@perusahaan.com"/></span></label>
        <PasswordField lucideEye labelAction={<button type="button" className="login-link" disabled={busy} onClick={()=>manualRecovery?switchMode('manual'):resetAvailable?switchMode('forgot'):showFeedback('recovery','Reset kata sandi belum tersedia di Preview karena layanan email belum dikonfigurasi.')}>Lupa kata sandi?</button>} label="Kata sandi" id="login-password" name="password" autoComplete="current-password"
          placeholder="Masukkan kata sandi Anda" required onKeyDown={e=>setCaps(e.getModifierState('CapsLock'))}
          onKeyUp={e=>setCaps(e.getModifierState('CapsLock'))} onBlur={()=>setCaps(false)}/>
        {caps&&<small className="amber-text" role="status">Caps Lock menyala.</small>}

        {feedback?.action==='recovery'&&<ErrorBox message={feedback.message}/>}
        {error&&<ErrorBox message={error}/>}
        <PendingButton className="button primary" disabled={busy&&pending!=='login'} pending={pending==='login'?status:undefined}><LogIn size={16} aria-hidden="true"/> Masuk</PendingButton>
        <div className="login-alternatives">
          <div className="login-divider">atau</div>
          <Button type="button" className="button" disabled={busy||!passkeyAvailable||!canUsePasskeys()} onClick={submitPasskey}>
            <KeyRound size={16} aria-hidden="true"/> Masuk dengan Passkey
          </Button>
          {!passkeyAvailable?<small className="muted">Passkey belum tersedia pada server ini.</small>:!canUsePasskeys()&&<small className="muted">Passkey memerlukan HTTPS tepercaya dan browser yang mendukung WebAuthn.</small>}
        </div>
        {demo&&<Button type="button" className="button" disabled={busy} onClick={openDemo}>{pending==='demo'?'Memproses…':'Buka ruang kerja demo'}</Button>}
      </form>}
    </section>
  </main>;
}

const accents=[['shockwave','Biru','#1e31ae'],['violet','Ungu','#6b4ce6'],['teal','Toska','#138e82'],['green','Hijau','#16915f'],['orange','Oranye','#be6218'],['red','Merah','#bf4444'],['graphite','Grafit','#545e78']];
const themes=[['system','Ikuti perangkat'],['light','Terang'],['dark','Gelap']] as const;

function SettingsProfile({user}:{user:User}){
  const initials=user.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toLocaleUpperCase('id-ID');
  return <Card><CardHeader><SettingsSectionHeading topic="profile"/></CardHeader><CardContent>
    <div className="settings-profile-content">
      <div className="settings-profile">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <div><strong>{user.name}</strong><span>{user.accessGroupName||roleNames[user.role]}</span></div>
      </div>
      <dl className="detail-grid settings-profile-details">
        <div><dt>Email</dt><dd>{user.email||'—'}</dd></div>
        <div><dt>Department</dt><dd>{user.departmentName||'Belum ditetapkan'}</dd></div>
        {user.nik&&<div><dt>NIK</dt><dd>{user.nik}</dd></div>}
      </dl>
    </div>
  </CardContent></Card>;
}

function SettingsAppearance({appearance,changeAppearance}:{appearance:Appearance;changeAppearance:(value:Appearance)=>void}){
  return <Card><CardHeader><SettingsSectionHeading topic="appearance" description="Sesuaikan tema dan warna aksen aplikasi."/></CardHeader><CardContent>
    <div className="settings-preferences">
      <div className="settings-preference">
        <h4 id="settings-theme-label">Tema</h4>
        <div className="theme-options" role="group" aria-labelledby="settings-theme-label">
          {themes.map(([id,label])=><Button type="button" key={id} className="button theme-option" aria-pressed={appearance.theme===id} onClick={()=>changeAppearance({...appearance,theme:id})}>
            {id==='system'?<NavIcon name="sessions"/>:id==='light'?<Sun size={17} aria-hidden="true"/>:<Moon size={17} aria-hidden="true"/>}
            <span>{label}</span>
          </Button>)}
        </div>
      </div>
      <div className="settings-preference">
        <h4 id="settings-accent-label">Warna aksen</h4>
        <div className="accent-options" role="group" aria-labelledby="settings-accent-label">
          {accents.map(([id,label,color])=><Button key={id} type="button" className="button accent-option" aria-pressed={appearance.accent===id} onClick={()=>changeAppearance({...appearance,accent:id})}>
            <i className="settings-swatch" style={{backgroundColor:color}} aria-hidden="true"/><span>{label}</span>
          </Button>)}
        </div>
      </div>
    </div>
  </CardContent></Card>;
}

export function Account({user,appearance,changeAppearance,notify,masterChanged,recycleChanged,projectContent,showProjects,openProjects,openSettings}: {masterChanged:()=>void;recycleChanged?:()=>Promise<void>;user:User;appearance:Appearance;changeAppearance:(value:Appearance)=>void;notify:(text:string)=>void;projectContent?:ReactNode;showProjects:boolean;openProjects:()=>void;openSettings:()=>void}) {
  type Category='personal'|'access'|'master'|'documents'|'target'|'recycle';
  const [category,setCategory]=useState<Category>('personal');
  const settingsTabs:Array<{id:Category;label:string}>=[{id:'personal',label:'Personal'}];
  const selfHosted=import.meta.env.MODE==='self-hosted';
  if(user.workspaceAdmin){
    settingsTabs.push({id:'access',label:'Pengguna'});
    settingsTabs.push({id:'documents',label:'Dokumen'});
    if(selfHosted)settingsTabs.push({id:'recycle',label:'Recycle Bin'});
  }
  const canManageMaster=selfHosted&&Boolean(user.workspaceAdmin||user.pmoAdmin);
  if(canManageMaster||projectContent)settingsTabs.push({id:'master',label:'Master'});
  // Keep the existing read-only target access for finance users without admin access.
  const canReadTarget=selfHosted&&Boolean(user.financeAccess);
  if(!user.workspaceAdmin&&canReadTarget)settingsTabs.push({id:'target',label:'Target korporat'});
  const [password,setPassword]=useState(false);
  const [security,setSecurity]=useState<Security|null>(null);
  const loadSecurity=()=>api<Security>('/auth/security').then(setSecurity);
  useEffect(()=>{if(!user.demo)loadSecurity().catch(e=>notify(e.message))},[user.id,notify]);
  async function revoke(id:string){try{await api('/auth/sessions/'+id,'DELETE');await loadSecurity();notify('Sesi dicabut.')}catch(e){notify((e as Error).message)}}

  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function updatePassword(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError('');
    try{await api('/auth/password','PATCH',Object.fromEntries(new FormData(e.currentTarget)));setPassword(false);notify('Kata sandi diperbarui.')}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const selected=showProjects?'master':settingsTabs.some(t=>t.id===category)?category:'personal';
  return <><Heading title="Pengaturan" />
    <TabWorkspace label="Pengaturan" tabs={settingsTabs} value={selected} onChange={next=>{setCategory(next);if(showProjects&&next!=='master')openSettings()}}>
    {selected==='master'?<MasterSettings notify={notify} changed={masterChanged} userId={user.id} canManageMaster={canManageMaster} canManageSystemMaster={selfHosted&&Boolean(user.workspaceAdmin)} projectContent={projectContent} showProjects={showProjects} openProjects={openProjects} closeProjects={()=>{setCategory('master');openSettings()}}/>
      :selected==='target'&&!user.workspaceAdmin&&canReadTarget?<CorporateTargetSettings notify={notify} canEdit={false}/>
      :category==='access'&&user.workspaceAdmin?<WorkspaceAccessSettings notify={notify} currentUserId={user.id} masterChanged={masterChanged}/>
      :category==='documents'&&user.workspaceAdmin?<DocumentSettings/>
      :selected==='recycle'&&user.workspaceAdmin?<RecycleBin notify={notify} changed={recycleChanged??masterChanged}/>
      :<div className="settings-sections">
      <SettingsProfile user={user}/>
      <SettingsAppearance appearance={appearance} changeAppearance={changeAppearance}/>
      <Card><CardHeader><SettingsSectionHeading topic="security" description="Kelola kata sandi akun."/></CardHeader><CardContent>
        {user.demo?<p className="muted">Pengaturan keamanan tersedia setelah masuk dengan akun.</p>:<div className="heading-actions settings-actions">
          <Button type="button" className="button" onClick={()=>{setError('');setPassword(true)}}><NavIcon name="security"/> Ganti kata sandi</Button>
        </div>}
      </CardContent></Card>
      {selfHosted&&!user.demo&&<PasskeySettings notify={notify}/>}
      <Card><CardHeader><SettingsSectionHeading topic="sessions" description="Lihat sesi masuk akun yang tersedia."/></CardHeader><CardContent>
        {security?security.sessions.map(session=><div className="settings-session-row" key={session.id}>
          <span>{dateLabel(new Date(session.created).toISOString(),'short')} · {new Date(session.created).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}</span>
          {session.current?<Pill tone="green">Sesi ini</Pill>:<Button className="button compact" onClick={()=>revoke(session.id)}>Cabut sesi</Button>}
        </div>):<p className="muted" role="status">Informasi sesi belum tersedia.</p>}
      </CardContent></Card>
    </div>}</TabWorkspace>{password&&<Dialog title="Ganti kata sandi" restoreFocus close={()=>setPassword(false)}><form onSubmit={updatePassword}><UiDialogContent className="fields"><PasswordField label="Kata sandi saat ini" required name="old" placeholder="Kata sandi yang digunakan sekarang" autoComplete="current-password"/><PasswordField label="Kata sandi baru" required minLength={12} name="password" autoComplete="new-password" placeholder="Minimal 12 karakter"/>{error&&<ErrorBox message={error}/>}</UiDialogContent><UiDialogFooter className=""><Button className="button primary" disabled={busy}>Simpan kata sandi</Button></UiDialogFooter></form></Dialog>}</>;
}

type Log = {id:number|string;actor:string|null;action:string;subject:string|null;time:string};

const auditMeanings = {
  C:'Create = menambahkan data',
  R:'Read = masuk ke menu / detail data',
  U:'Update = ubah data',
  D:'Delete = hapus data',
  E:'Export = ekspor data',
  I:'Import = impor data',
} as const;

const auditTones:Record<keyof typeof auditMeanings,string> = {
  C:'green',R:'blue',U:'amber',D:'red',E:'audit-purple',I:'audit-cyan',
};
function AuditActionBadge({code,legend=false}:{code:keyof typeof auditMeanings;legend?:boolean}) {
  return <span className="audit-action-badge" title={auditMeanings[code]}><Pill tone={auditTones[code]}>{code}</Pill>{legend&&<span>{auditMeanings[code]}</span>}</span>;
}

function auditCode(action:string):keyof typeof auditMeanings {
  const value = action.toLowerCase();
  if (/import/.test(value)) return 'I';
  if (/export|download/.test(value)) return 'E';
  if (/delete|archive|remove|revoked/.test(value)) return 'D';
  if (/create|added|issued|requested/.test(value)) return 'C';
  if (/read|view|opened/.test(value)) return 'R';
  return 'U';
}

function auditMenu(log:Log) {
  const source = (log.action.startsWith('request.') ? log.subject ?? '' : log.action).toLowerCase();
  if (/workspace\/users|user\.|\/users/.test(source)) return 'Pengguna';
  if (/workspace\/groups|group\.|\/groups/.test(source)) return 'Hak akses';
  if (/master|corporate.target/.test(source)) return 'Master';
  if (/project|portfolio/.test(source)) return 'Proyek';
  if (/meeting|mom/.test(source)) return 'Rapat korporat';
  if (/document|bast|lesson|closure/.test(source)) return 'Dokumen';
  if (/finance|billing|milestone/.test(source)) return 'Keuangan';
  if (/assignment/.test(source)) return 'Penunjukan PM';
  if (/risk/.test(source)) return 'Daftar risiko';
  if (/operations|logbook/.test(source)) return 'Operasional';
  return 'Workspace';
}

function auditTime(log:Log) {
  return dateLabel(log.time,'short')+' · '+new Date(log.time).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
}

function AuditLog({logs}:{logs:Log[]}) {
  return <UiCard layout="existing" className="panel space-top"><UiCardHeader as="div" layout="existing" className="table-heading spaced"><h2>Log aktivitas</h2></UiCardHeader><UiCardContent layout="existing"><DataTable rows={logs} rowKey={log=>String(log.id)} columns={[
    {id:'time',label:'Waktu',sort:l=>l.time,render:auditTime},
    {id:'actor',label:'Pengguna',sort:l=>l.actor??'',render:l=>l.actor??'Sistem'},
    {id:'action',label:'Aktivitas',sort:l=>l.action,render:l=>l.action},
    {id:'about',label:'Objek',sort:l=>l.subject??'',render:l=>l.subject},
  ]} empty="Belum ada aktivitas."/></UiCardContent></UiCard>;
}

export function Audit() {
  const [logs,setLogs]=useState<Log[]|null>(null);
  const [error,setError]=useState('');
  const refresh = useCallback(async () => {
    setError('');
    try { setLogs(await api<Log[]>('/audit-logs')); }
    catch (error) { setError((error as Error).message); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return <>
    <Heading title="Audit" />
    {error&&<ErrorBox message={error}/>}
    <UiCard layout="existing" className="panel padded">
      <UiCardHeader as="h2" layout="existing">Keterangan aksi</UiCardHeader>
      <UiCardContent layout="existing"><div className="audit-action-legend">{(Object.keys(auditMeanings) as (keyof typeof auditMeanings)[]).map(code=><AuditActionBadge key={code} code={code} legend/>)}</div></UiCardContent>
    </UiCard>
    <UiCard layout="existing" className="panel space-top">
      <UiCardHeader as="div" layout="existing" className="table-heading spaced">
        <h2>Log aktivitas</h2>
        <Button className="button compact" onClick={()=>void refresh()}>Muat ulang</Button>
      </UiCardHeader>
      <UiCardContent layout="existing">{logs ? <DataTable rows={logs} rowKey={log=>String(log.id)} columns={[
        {id:'time',label:'Waktu',sort:l=>l.time,render:auditTime},
        {id:'actor',label:'Pengguna',sort:l=>l.actor??'',render:l=>l.actor||'Sistem'},
        {id:'menu',label:'Menu',sort:auditMenu,render:auditMenu},
        {id:'code',label:'Aksi',sort:l=>auditCode(l.action),render:l=><AuditActionBadge code={auditCode(l.action)}/>},
        {id:'about',label:'Objek / aktivitas',sort:l=>(l.subject??'')+' '+l.action,render:l=><><strong>{l.subject||'—'}</strong><small className="block muted">{l.action}</small></>},
      ]} empty="Belum ada aktivitas."/> : !error&&<PendingStatus message="Memuat log aktivitas…"/>}</UiCardContent>
    </UiCard>
  </>;
}
export function Admin({notify,user}: {notify:(text:string)=>void;user:User}) {
  const [people,setPeople]=useState<(User&{mfa?:boolean})[]>([]);
  const [logs,setLogs]=useState<Log[]>([]);
  const [error,setError]=useState('');
  const [adding,setAdding]=useState(false);
  const [busy,setBusy]=useState(false);
  const [locked,setLocked]=useState(false);
  const [resetAccount,setResetAccount]=useState<User>();
  async function refresh(){const [users,activity]=await Promise.all([api<(User&{mfa?:boolean})[]>('/users'),api<Log[]>('/audit-logs')]);setPeople(users);setLogs(activity)}
  useEffect(()=>{refresh().catch(e=>setError(e.message))},[]);
  async function patch(id:string,values:unknown){setError('');try{await api('/users/'+id,'PATCH',values);await refresh();notify('Akun diperbarui.')}catch(e){setError((e as Error).message)}}
  async function add(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError('');
    try{await api('/users','POST',Object.fromEntries(new FormData(e.currentTarget)));await refresh();notify('Pengguna ditambahkan.');setAdding(false)}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <><Heading title="Pengguna & audit" description="Kelola akses dan tinjau aktivitas ruang kerja." actions={<Button className="button primary" onClick={()=>{setError('');setAdding(true)}}><Plus size={17}/> Tambah Pengguna</Button>}/>{error&&!adding&&<ErrorBox message={error}/>}<UiCard layout="existing" className="panel"><UiCardHeader as="div" layout="existing" className="table-heading spaced"><h2>Pengguna</h2><button className={'chip '+(locked?'filter-selected':'')} onClick={()=>setLocked(!locked)}>Terkunci</button></UiCardHeader><UiCardContent layout="existing"><DataTable rows={people.filter(p=>!locked||p.locked)} rowKey={p=>p.id} columns={[
    {id:'name',label:'Nama',sort:p=>p.name,render:p=><><strong>{p.name}</strong><br/><small>{p.email}</small></>},
    {id:'role',label:'Peran',sort:p=>p.role,render:p=>p.id===user.id||p.demo?roleNames[p.role]:<Select searchable aria-label={'Peran '+p.name} value={p.role} onChange={e=>patch(p.id,{role:e.target.value})}>{roles.map(r=><option value={r} key={r}>{roleNames[r]}</option>)}</Select>},
    {id:'state',label:'Status',sort:p=>p.locked?'Terkunci':p.disabled?'Nonaktif':'Aktif',render:p=><Pill dot tone={p.locked?'amber':p.disabled?'neutral':'green'}>{p.locked?'Terkunci':p.disabled?'Nonaktif':'Aktif'}</Pill>},
    {id:'mfa',label:'MFA',sort:p=>p.mfa?'Aktif':'Belum aktif',render:p=><Pill tone={p.mfa?'green':'neutral'}>{p.mfa?'Aktif':'Belum aktif'}</Pill>},
    {id:'action',label:'Tindakan',render:p=>p.id!==user.id&&!p.demo&&<div className="row-actions">{p.locked&&<TableAction label="Buka kunci" onClick={()=>patch(p.id,{unlock:true})}><Unlock size={17} aria-hidden="true"/></TableAction>}<TableAction label={p.disabled?'Aktifkan':'Nonaktifkan'} onClick={()=>patch(p.id,{disabled:!p.disabled})}>{p.disabled?<ToggleLeft size={19} aria-hidden="true"/>:<ToggleRight size={19} aria-hidden="true"/>}</TableAction>{p.mfa&&<TableAction label="Reset MFA" onClick={()=>setResetAccount(p)}><KeyRound size={17} aria-hidden="true"/></TableAction>}</div>},
  ]}/></UiCardContent></UiCard><AuditLog logs={logs}/>
  {resetAccount&&<ConfirmDialog title="Reset MFA" object={resetAccount.name}
    consequence="Konfigurasi MFA direset dan seluruh sesi pengguna ini dicabut." confirmLabel="Reset MFA"
    onCancel={()=>setResetAccount(undefined)} onConfirm={()=>{void patch(resetAccount.id,{resetMfa:true});setResetAccount(undefined)}}/>}
  {adding&&<Dialog title="Tambah Pengguna" close={()=>setAdding(false)}><form onSubmit={add}><UiDialogContent className="fields"><label><FieldLabel label="Nama" required/><TextInput name="name" placeholder="Rani Pratama" required/></label><label><FieldLabel label="Email" required/><TextInput name="email" type="email" placeholder="rani@example.com" required/></label><label><FieldLabel label="NIK" required/><TextInput name="nik" placeholder="20260014" required/></label><label>Peran<Select searchable searchLabel="Peran" name="role" defaultValue="VIEWER">{roles.map(r=><option value={r} key={r}>{roleNames[r]}</option>)}</Select></label><PasswordField label="Kata sandi awal" name="password" minLength={12} placeholder="Minimal 12 karakter" required autoComplete="new-password"/>{error&&<ErrorBox message={error}/>}</UiDialogContent><UiDialogFooter className=""><Button className="button primary" disabled={busy}>Buat pengguna</Button></UiDialogFooter></form></Dialog>}</>;
}

export function RequiredPasswordChange({done}:{done:()=>void}){
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    if(fields.password!==fields.confirm){setError('Kedua kata sandi harus sama.');return}
    setBusy(true);
    try{await api('/auth/password','PATCH',{old:fields.old,password:fields.password});done()}
    catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <main className="login-screen"><LoginWallpaper/>
    <section className="login-brand"><img src="/brand/shockwave.png" width={360} height={131} alt="Shockwave"/></section>
    <section data-slot="card" data-layout="existing" className="login-form-pane" aria-label="Autentikasi"><form data-slot="card-content" className="fields login-form" onSubmit={save}>
    <h1>Ganti kata sandi sementara</h1>
    <p>Setelah menyimpan, masuk kembali dengan kata sandi baru.</p>
    <PasswordField label="Kata sandi saat ini" required name="old" autoComplete="current-password"/>
    <PasswordField label="Kata sandi baru" required minLength={12} name="password" autoComplete="new-password"/>
    <PasswordField label="Konfirmasi kata sandi" required name="confirm" autoComplete="new-password"/>
    {error&&<ErrorBox message={error}/>}
    <PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan kata sandi</PendingButton>
    </form></section>
  </main>;
}
