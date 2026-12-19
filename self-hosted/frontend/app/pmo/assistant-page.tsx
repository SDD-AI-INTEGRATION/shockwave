"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BookOpen, Bot, Search, Send } from "lucide-react";
import { api, labelDate, type Project } from "./client";
import { PageHeading } from "./governance";
import { Field } from "./ui";
import { assistantFileReply, downloadAssistantFile, type AssistantFile } from "./assistant-files";
import { readAssistantAttachment, type Attachment } from "./assistant-attachment";

type ConversationListItem = { id:string; title:string; updated_at:string };
type Turn = { question: string; answer: string; citations?: {code:string;section:string;source:string;excerpt:string;citation:string}[]; mode: string; model?: string; provider?: string; sources: string[]; file?: AssistantFile; coverage?: {selected:number;accessible:number}; usage?: {input_tokens:number;output_tokens:number;total_tokens:number;cost_usd:number|null}; fallback_reason?:string };
const suggestions = [
  "Proyek mana yang berisiko terlambat bulan ini?",
  "Apa blocker proyek yang paling kritis?",
  "Ringkas progres minggu ini",
  "Termin mana yang belum ditagih atau belum dibayar?",
  "Dokumen apa yang masih menunggu verifikasi?",
  "Radar proyek: deteksi dini risiko dan rekomendasi tindak lanjut",
];

export function AssistantPage({ projects, allowFinance = true }: { projects: Project[]; allowFinance?: boolean }) {
  const [projectId, setProjectId] = useState(""),
    [question, setQuestion] = useState(""),
    [turns, setTurns] = useState<Turn[]>([]),
    [busy, setBusy] = useState(false),
    [streaming, setStreaming] = useState(""),
    [status, setStatus] = useState<{ mode: string; model: string | null; models?: string[]; memory?:boolean } | null>(null),
    [model, setModel] = useState(""),
    [fallback, setFallback] = useState(''),
    [error, setError] = useState("");
  const [conversationId,setConversationId]=useState<string|null>(null);
  const [conversations,setConversations]=useState<ConversationListItem[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(false);
  const [shareAttachmentText, setShareAttachmentText] = useState(false);
  useEffect(() => {
    api("/assistant/status").then(setStatus).catch(() => setStatus(null));
  }, []);
  useEffect(() => {
    if(status?.memory) void refreshConversations();
  },[status?.memory]);
  async function refreshConversations(){
    const response=await api("/assistant/conversations") as {conversations:ConversationListItem[]};
    setConversations(response.conversations||[]);
  }
  async function openConversation(id:string){
    if(busy)return;
    try{
      const response=await api("/assistant/conversations/detail?id="+encodeURIComponent(id)) as {turns:{question:string;answer:string;mode:string}[]};
      setProjectId("");
      setTurns(response.turns.map(turn=>({...turn,sources:[]})));
      setConversationId(id);
      setError("");
    }catch(failure){setError((failure as Error).message);}
  }
  async function deleteConversation(){
    if(!conversationId||busy)return;
    try{
      await api("/assistant/conversations/delete",{method:"POST",body:JSON.stringify({id:conversationId})});
      setConversationId(null);setTurns([]);await refreshConversations();
    }catch(failure){setError((failure as Error).message);}
  }
  async function persistTurn(q:string,answer:string,mode:string){
    if(!status?.memory||!answer.trim())return;
    try{
      const result=await api("/assistant/conversations/append",{
        method:"POST",body:JSON.stringify({
          conversation_id:conversationId,question:q,answer,mode,
        }),
      }) as {conversation_id:string|null};
      if(result.conversation_id)setConversationId(result.conversation_id);
      await refreshConversations();
    }catch(failure){setError("Jawaban berhasil ditampilkan, namun riwayat tidak tersimpan: "+(failure as Error).message);}
  }
  useEffect(() => {
    // scrollIntoView returns a Promise in current browsers; never return it as a cleanup.
    void end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);
  async function ask(q = question) {
    if (q.trim().length < 3 || busy || reading) return;
    setBusy(true);
    setError("");
    try {
      const result = attachments.length ? null : await assistantFileReply(q, projectId, allowFinance);
      if (result) {
        setFallback("");
        setTurns((items) => [...items, { question: q, mode: "document", ...result }]);
        await persistTurn(q,result.answer,"document");
        setQuestion("");
        return;
      }
      if (!attachments.length) {
        const response = await fetch('/api/assistant/stream', {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            model:model||undefined,question:q,project_id:projectId||null,
            conversation_id:conversationId,
            history:turns.filter(t=>t.mode!=='document').slice(-4).flatMap(t=>[
              {role:'user',content:t.question.slice(0,2000)},
              {role:'assistant',content:t.answer.slice(0,2000)},
            ]),
          }),
        });
        if(!response.ok || !response.body) throw new Error('Streaming Tanya Asisten tidak tersedia.');
        const reader=response.body.getReader();
        const decoder=new TextDecoder();
        let buffer='',answer='';
        let meta:Partial<Turn>={sources:[],mode:'partial'};
        let completed=false;
        const processLine=(line:string)=>{
          if(!line.trim())return;
          const event=JSON.parse(line);
          if(event.type==='delta'){answer+=event.text;setStreaming(answer);}
          if(event.type==='replace'){answer=event.text;setStreaming(answer);}
          if(event.type==='coverage'){meta.coverage=event.coverage;}
          if(event.type==='sources'){meta.sources=event.sources;meta.coverage=event.coverage;}
          if(event.type==='done'){meta={...meta,...event};completed=true;}
        };
        try {
          while(true){
            const chunk=await reader.read();
            if(chunk.done)break;
            buffer+=decoder.decode(chunk.value,{stream:true});
            let index;
            while((index=buffer.indexOf('\n'))>=0){
              const line=buffer.slice(0,index);buffer=buffer.slice(index+1);
              processLine(line);
            }
          }
          buffer+=decoder.decode();
          if(buffer.trim())processLine(buffer);
        }finally{reader.releaseLock();}
        if(!completed)throw new Error('Koneksi streaming terputus sebelum jawaban selesai.');
        setFallback(meta.fallback_reason||'');
        setTurns(t=>[...t,{question:q,answer,mode:meta.mode||'partial',model:meta.model,provider:meta.provider,
          sources:meta.sources||[],citations:meta.citations,coverage:meta.coverage,usage:meta.usage,fallback_reason:meta.fallback_reason}]);
        setStreaming('');
        setQuestion('');
        await persistTurn(q,answer,meta.mode||'partial');
        return;
      }
      const r = await api("/assistant/ask", {
        method: "POST",
        body: JSON.stringify({ model: model || undefined, question: q, project_id: projectId || null, conversation_id:conversationId, attachments, attachment_ai_consent: shareAttachmentText }),
      });
      setFallback(r.fallback_reason || '');
      setTurns((t) => [...t, { question: q, ...r }]);
      await persistTurn(q,r.answer,r.mode);
      setQuestion("");
      setShareAttachmentText(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStreaming("");
      setBusy(false);
    }
  }
  async function attach(files: File[]) {
    if (!files.length || busy || reading) return;
    if (attachments.length + files.length > 3) { setError("Maksimal tiga lampiran per pertanyaan."); return; }
    setReading(true);
    setError("");
    setShareAttachmentText(false);
    try {
      const next: Attachment[] = [];
      for (const file of files) next.push(await readAssistantAttachment(file));
      setAttachments([...attachments, ...next]);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setReading(false);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="PMO / INSIGHT"
        title="Asisten PMO"
        text="Tanyakan kondisi portofolio. Jawaban hanya memakai data proyek dan dokumen yang boleh Anda akses; asisten tidak mengubah data."
      >
        <span className={`pmo-chip ${status?.mode === "ai" && !fallback ? "approved" : "pending"}`}>
          {fallback ? 'Mode lokal · OpenAI belum tersedia' : status?.mode === "ai" ? `AI · OpenAI · ${status.model}` : "Mode aturan lokal"}
        </span>
      </PageHeading>
      <section className="panel pmo-section pmo-chat">
        {status?.mode === 'ai' && <p className="pmo-hint">Mode AI mengirim ringkasan proyek yang boleh Anda akses ke OpenAI untuk menjawab pertanyaan.</p>}
        {fallback && <p className="pmo-hint" role="status">Jawaban lokal digunakan karena {fallback}. Hubungi administrator untuk memeriksa konfigurasi atau saldo API.</p>}
        <div className="pmo-toolbar">
          {status?.mode === "ai" && !!status.models?.length && <Field label="Model GPT" value={model || status.model || "auto"} onChange={setModel}
            options={status.models.map(id => [id, id === "auto" ? "Otomatis" : id])} />}
          <Field label="Cakupan" value={projectId} onChange={(value)=>{setProjectId(value);setConversationId(null);setTurns([]);}} options={[["", "Seluruh portofolio saya"], ...projects.map((p) => [p.id, `${p.code} · ${p.name}`] as [string, string])]} />
        </div>
        {status?.memory && <div className="pmo-toolbar">
          <label className="pmo-hint" htmlFor="assistant-conversations">Riwayat percakapan</label>
          <select id="assistant-conversations" aria-label="Riwayat percakapan"
            value={conversationId||""} disabled={busy}
            onChange={(event)=>{if(event.target.value)void openConversation(event.target.value);
              else {setConversationId(null);setTurns([]);}}}>
            <option value="">Percakapan baru</option>
            {conversations.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          <button type="button" className="secondary" disabled={busy}
            onClick={()=>{setConversationId(null);setTurns([]);setQuestion("");}}>Chat baru</button>
          {conversationId && <button type="button" className="secondary" disabled={busy}
            onClick={()=>void deleteConversation()}>Hapus riwayat</button>}
        </div>}
        <details className="pmo-section">
          <summary>Contoh prompt</summary>
          <div className="pmo-suggestions">
            <button className="secondary" disabled={busy} onClick={() => setQuestion(`Ekspor proyek ${projects.find((project) => project.id === projectId)?.code || projects[0]?.code || "KODE-PROYEK"} minggu ke 3 dalam PDF`)}>Ekspor laporan mingguan</button>
            {allowFinance && <button className="secondary" disabled={busy} onClick={() => setQuestion("Buat summary revenue semua proyek infra dalam PDF")}>Ringkasan pendapatan infrastruktur</button>}
            <button className="secondary" disabled={busy} onClick={() => ask("Buat contoh MOM dalam Word")}>Buat contoh MOM</button>
          </div>
        </details>
        <div className="pmo-chat-log" aria-live="polite">
          {!turns.length && (
            <div className="pmo-chat-empty">
              <Bot size={28} />
              <p>Pilih contoh pertanyaan atau tulis pertanyaan Anda.</p>
              <div className="pmo-suggestions">
                {suggestions.map((s) => <button key={s} className="secondary" disabled={busy} onClick={() => ask(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="pmo-turn">
              <p className="q">{t.question}</p>
              <div className="a">
                <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{t.answer}</p>
                {t.file && <button className="secondary" onClick={() =>
                  downloadAssistantFile(t.file!).catch((failure) => setError(failure.message))}>Unduh {t.file.format}</button>}
                <small>{t.mode === "ai" ? `Dijawab OpenAI · ${t.model || 'AI'}` : t.mode === "document" ? "Dokumen" : "Aturan lokal"} </small>
                {!!t.citations?.length && <details><summary>Bukti dan referensi ({t.citations.length})</summary><ul>{t.citations.map((citation,i)=><li key={citation.citation+'-'+i}><strong>{citation.code}</strong> · {citation.source}: {citation.excerpt}</li>)}</ul></details>}
                {!!t.sources.length && <details><summary>Sumber konteks ({t.sources.length} proyek)</summary><small>{t.sources.join(", ")}</small></details>}
                {t.coverage && <small>Cakupan analisis: {t.coverage.selected} dari {t.coverage.accessible} proyek yang dapat diakses.</small>}
                {t.usage && <small>Token: {t.usage.input_tokens} input · {t.usage.output_tokens} output · biaya belum dihitung</small>}
                {t.fallback_reason && <small>Mode cadangan: {t.fallback_reason}</small>}
              </div>
            </div>
          ))}
          {busy && <div className="pmo-hint" role="status">{streaming ? <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{streaming}</p> : "Membaca data proyek…"}</div>}
          <div ref={end} />
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="pmo-toolbar">
          <label className="secondary pmo-file">
            {reading ? "Membaca lampiran…" : "Lampirkan file"}
            <input type="file" aria-label="Lampiran Asisten" multiple accept=".pdf,.docx,.xlsx,.txt,.md,.csv"
              disabled={busy || reading || attachments.length >= 3}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files || []);
                event.currentTarget.value = "";
                void attach(files);
              }} />
          </label>
          <span className="pmo-hint">PDF, Word, Excel, TXT, MD, CSV · hingga 5 MB per file.</span>
          {attachments.length > 0 && <button className="secondary" disabled={reading || busy}
            onClick={() => ask("Ringkas lampiran dan tampilkan tindak lanjut")}>Ringkas lampiran</button>}
        </div>
        {attachments.length > 0 && <>
          <ul className="pmo-attachment-links">{attachments.map((file, index) =>
            <li key={index}>{file.name} <button type="button" className="text-button" disabled={reading || busy}
              aria-label={`Lepas ${file.name}`} onClick={() => {
                setAttachments(attachments.filter((_, item) => item !== index));
                setShareAttachmentText(false);
              }}>Lepas</button></li>,
          )}</ul>
          {status?.mode === "ai" && <label className="pmo-check">
            <input type="checkbox" checked={shareAttachmentText} disabled={busy}
              onChange={(event) => setShareAttachmentText(event.currentTarget.checked)} /> Kirim teks lampiran ke OpenAI untuk pertanyaan ini
          </label>}
        </>}
        <form className="pmo-chat-input" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <input aria-label="Pertanyaan" placeholder="Contoh: Apa blocker proyek BTN?" value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)} />
          <button className="primary" disabled={busy || reading || question.trim().length < 3}><Send size={15} /> Tanya</button>
        </form>
      </section>
    </>
  );
}

type Lesson = {
  project_id: string;
  code: string;
  name: string;
  customer: string;
  pillar: string;
  closed_at: string | null;
  lesson: { id: string; category: string; title: string; insight: string; recommendation: string; tags: string };
};
export const lessonCategories: [string, string][] = [
  ["planning", "Perencanaan"],
  ["technical", "Teknis"],
  ["stakeholder", "Stakeholder"],
  ["resource", "Resource"],
  ["commercial", "Komersial"],
  ["quality", "Kualitas"],
  ["other", "Lainnya"],
];

export function KnowledgePage() {
  const [q, setQ] = useState(""),
    [data, setData] = useState<{ lessons: Lesson[]; documents: { id: string; name: string; category: string; code: string; project_name: string }[] } | null>(null),
    [error, setError] = useState("");
  const search = useCallback((query: string) => {
    api(`/knowledge?q=${encodeURIComponent(query)}`).then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    search("");
  }, [search]);
  return (
    <>
      <PageHeading eyebrow="PMO / INSIGHT" title="Knowledge Base" text="Lessons learned dari proyek yang sudah ditutup, dapat dicari seluruh tim. Dokumen terverifikasi ditampilkan sesuai akses proyek Anda." />
      <section className="panel pmo-section">
        <form className="pmo-chat-input" onSubmit={(e) => { e.preventDefault(); search(q); }}>
          <input aria-label="Cari pengalaman" placeholder="Cari: migrasi, akses server, BAST, nama klien…" value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} />
          <button className="primary"><Search size={15} /> Cari</button>
        </form>
        {error && <div className="error" role="alert">{error}</div>}
        {!data ? (
          <p className="pmo-empty">Memuat pengetahuan…</p>
        ) : (
          <>
            {!data.lessons.length ? (
              <p className="pmo-empty">{q ? "Tidak ada lessons learned yang cocok." : "Belum ada proyek yang ditutup dengan lessons learned."}</p>
            ) : (
              <div className="pmo-lessons">
                {data.lessons.map((l) => (
                  <article key={`${l.project_id}-${l.lesson.id}`} className="panel">
                    <span className="pmo-chip pending">{lessonCategories.find((c) => c[0] === l.lesson.category)?.[1]}</span>
                    <h3>{l.lesson.title}</h3>
                    <p>{l.lesson.insight}</p>
                    {l.lesson.recommendation && <p><strong>Rekomendasi:</strong> {l.lesson.recommendation}</p>}
                    <small><BookOpen size={12} /> {l.code} · {l.name} · {l.customer}{l.closed_at ? ` · ditutup ${labelDate(l.closed_at.slice(0, 10))}` : ""}{l.lesson.tags ? ` · #${l.lesson.tags.split(",").map((t) => t.trim()).filter(Boolean).join(" #")}` : ""}</small>
                  </article>
                ))}
              </div>
            )}
            {!!data.documents.length && (
              <>
                <h2 className="pmo-subheading">Dokumen terverifikasi</h2>
                <ul className="pmo-plain-list">
                  {data.documents.map((d) => <li key={d.id}><strong>{d.name}</strong> · {d.category.toUpperCase()} · {d.code} {d.project_name}</li>)}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}

type Note = { id: number; level: "red" | "amber" | "info"; title: string; body: string; read_at: string | null; created_at: string };

export function NotificationBell() {
  const [data, setData] = useState<{ notifications: Note[]; unread: number } | null>(null),
    [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    api("/notifications").then(setData).catch(() => {});
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  useEffect(() => {
    load();
    const t = setInterval(load, 120000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div className="pmo-bell" ref={root}>
      <button className="icon-button" aria-label={`Notifikasi${data?.unread ? `, ${data.unread} belum dibaca` : ""}`} aria-expanded={open} onClick={() => { if (!open) load(); setOpen(!open); }}>
        <Bell size={18} />
        {!!data?.unread && <span className="pmo-bell-count">{data.unread > 99 ? "99+" : data.unread}</span>}
      </button>
      {open && (
        <div className="pmo-bell-menu" role="dialog" aria-label="Notifikasi">
          <div className="pmo-bell-head">
            <strong>Notifikasi</strong>
            {!!data?.unread && (
              <button className="text-button" onClick={async () => { await api("/notifications/read-all", { method: "POST" }).catch(() => {}); load(); }}>
                Tandai semua dibaca
              </button>
            )}
          </div>
          {!data?.notifications.length ? (
            <p className="pmo-empty">Belum ada notifikasi.</p>
          ) : (
            <ul>
              {data.notifications.map((n) => (
                <li
                  key={n.id}
                  className={`${n.level} ${n.read_at ? "" : "unread"}`}
                  onClick={async () => {
                    if (!n.read_at) {
                      await api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
                      load();
                    }
                  }}
                >
                  <strong>{n.title}</strong>
                  {n.body && <span>{n.body}</span>}
                  <small>{new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(n.created_at))}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
