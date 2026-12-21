"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "./client";

type AuditLog = { id: string; actor: string | null; action: string; subject: string | null; time: string };
type SortKey = "time" | "actor" | "menu" | "action";
const formatTime = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", hour12: false,
});
const collator = new Intl.Collator("id-ID", { numeric: true, sensitivity: "base" });
function actionCode(action: string) {
  if (action === "request.create" || action.endsWith(".created")) return "C";
  if (action === "request.read") return "R";
  if (action === "request.delete" || action.endsWith(".deleted")) return "D";
  if (action === "request.export" || action.startsWith("export.")) return "E";
  if (action === "request.import" || action.includes("import")) return "I";
  return "U";
}
function menuName(log: AuditLog) {
  const path = (log.subject || "").toLowerCase();
  if (log.action.startsWith("auth.") || path.includes("/auth/")) return "Workspace";
  if (/meeting|corporate-target/.test(path) || log.action.startsWith("meeting.")) return "Rapat korporat";
  if (/assignment/.test(path) || log.action.includes("assignment")) return "Penunjukan PM";
  if (/risk/.test(path) || log.action.includes("risk")) return "Daftar risiko";
  if (/mom/.test(path) || log.action.includes("mom")) return "Notulen (MOM)";
  if (/bast/.test(path)) return "BAST";
  if (/lesson/.test(path)) return "Lesson Learned";
  if (/project-workflow|weekly|logbook|operations|wbs/.test(path)) return "Operasional";
  if (/project|portfolio/.test(path) || log.action.startsWith("project.")) return "Proyek";
  if (/user|group|department|master|settings|access/.test(path)) return "Pengaturan";
  if (/assistant/.test(path)) return "Asisten PMO";
  return "Workspace";
}
function description(log: AuditLog) {
  return log.action.startsWith("request.") ? log.action : log.action.replaceAll(".", " · ");
}

export function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<SortKey>("time");
  const [descending, setDescending] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await api("/v1/audit-logs");
      setLogs(Array.isArray(rows) ? rows : []);
      setPage(1);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const sorted = useMemo(() => [...logs].sort((a, b) => {
    const left = sort === "menu" ? menuName(a) : sort === "action" ? actionCode(a.action) : a[sort] || "";
    const right = sort === "menu" ? menuName(b) : sort === "action" ? actionCode(b.action) : b[sort] || "";
    const result = sort === "time"
      ? new Date(String(left)).getTime() - new Date(String(right)).getTime()
      : collator.compare(String(left), String(right));
    return (descending ? -result : result) || collator.compare(a.id, b.id);
  }), [logs, sort, descending]);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const current = Math.min(page, pages);
  const rows = sorted.slice((current - 1) * size, current * size);
  function order(key: SortKey) {
    if (sort === key) setDescending(!descending);
    else { setSort(key); setDescending(key === "time"); }
    setPage(1);
  }
  return <div className="audit-page">
    <div className="audit-title"><h1>Audit</h1><p>Tinjau aktivitas pengguna di ruang kerja.</p></div>
    <section className="audit-card audit-help" aria-label="Keterangan aksi">
      <h2>Keterangan aksi</h2>
      <p>C Create = menambahkan data · R Read = masuk ke menu / detail data · U Update = ubah data · D Delete = hapus data · E Export = ekspor data · I Import = impor data</p>
    </section>
    <section className="audit-card audit-log" aria-label="Log aktivitas">
      <div className="audit-log-header"><h2>Log aktivitas</h2><button type="button" onClick={() => void load()} disabled={loading}>Muat ulang</button></div>
      {error && <p className="audit-error" role="alert">{error} <button onClick={() => void load()}>Coba lagi</button></p>}
      <div className="audit-scroll"><table>
        <thead><tr>
          {([["time", "Waktu"], ["actor", "Pengguna"], ["menu", "Menu"], ["action", "Aksi"]] as const).map(([key, label]) =>
            <th key={key} scope="col" aria-sort={sort === key ? descending ? "descending" : "ascending" : "none"}>
              <button type="button" onClick={() => order(key)}>{label} <span aria-hidden="true">{sort === key ? descending ? "↓" : "↑" : "↕"}</span></button>
            </th>)}
          <th scope="col">Objek / aktivitas</th>
        </tr></thead>
        <tbody>{rows.map(log => <tr key={log.id}>
          <td>{formatTime.format(new Date(log.time))}</td>
          <td>{log.actor || "Pengguna tidak tersedia"}</td>
          <td>{menuName(log)}</td>
          <td><span className="audit-action" title={log.action}>{actionCode(log.action)}</span></td>
          <td><strong>{log.subject || log.action}</strong><small>{description(log)}</small></td>
        </tr>)}</tbody>
      </table>{!loading && !error && rows.length === 0 && <p className="audit-empty">Belum ada aktivitas yang tercatat.</p>}
      {loading && <p className="audit-empty" role="status">Memuat aktivitas…</p>}</div>
      <div className="audit-footer">
        <span>Menampilkan {sorted.length ? (current - 1) * size + 1 : 0}–{Math.min(current * size, sorted.length)} dari {sorted.length}</span>
        <div className="audit-pages"><label>Baris <span className="audit-select"><select value={size} onChange={event => { setSize(Number(event.target.value)); setPage(1); }} aria-label="Baris per halaman">
          <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
        </select><ChevronDown size={13} /></span></label>
          <button aria-label="Halaman sebelumnya" disabled={current <= 1} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></button>
          <span>{current} / {pages}</span>
          <button aria-label="Halaman berikutnya" disabled={current >= pages} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></button>
        </div>
      </div>
    </section>
  </div>;
}
