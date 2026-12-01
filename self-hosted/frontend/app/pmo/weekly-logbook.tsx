"use client";
import { useState } from "react";
import { Download, Paperclip, Plus, Upload } from "lucide-react";
import {
  logbookAttachmentLimit,
  logbookLimit,
  type LogbookEntry,
} from "../../../backend/src/pmo-models";
import { labelDate, today, uploadProjectDocument } from "./client";
import { exportLogbook, importLogbook } from "./logbook-workbook";
import { Dialog, Field } from "./ui";

export function WeeklyLogbook({
  entries,
  projectId,
  projectCode,
  week,
  readonly,
  saving,
  onChange,
}: {
  entries: LogbookEntry[];
  projectId: string;
  projectCode: string;
  week: number;
  readonly: boolean;
  saving: boolean;
  onChange: (entries: LogbookEntry[]) => void;
}) {
  const [draft, setDraft] = useState<LogbookEntry | null>(null);
  const [remove, setRemove] = useState<LogbookEntry | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [workbookBusy, setWorkbookBusy] = useState(false);
  const scope = { projectId, projectCode, week };
  const rows = entries.filter((entry) => entry.week === week)
    .sort((a, b) => b.date.localeCompare(a.date));
  const start = (entry: LogbookEntry) => {
    setError("");
    setDraft(entry);
  };
  const set = (patch: Partial<LogbookEntry>) =>
    setDraft((entry) => entry && { ...entry, ...patch });
  async function attach(file: File) {
    setError("");
    setUploading(true);
    try {
      const attachment = await uploadProjectDocument(projectId, file, null, "logbook-file");
      setDraft((entry) => entry && { ...entry, attachments: [...entry.attachments, attachment] });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setUploading(false);
    }
  }
  async function workbook(action: () => Promise<void>) {
    setError("");
    setWorkbookBusy(true);
    try { await action(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setWorkbookBusy(false); }
  }
  return (
    <section className="panel pmo-section">
      <div className="pmo-toolbar">
        <h2>Log Book · W{week}</h2>
        <div className="pmo-actions">
          <button className="secondary" disabled={saving || workbookBusy}
            onClick={() => workbook(() => exportLogbook(scope, rows))}><Download size={15} /> Ekspor Log Book</button>
          {!readonly && <label className="secondary pmo-file">
            <Upload size={15} /> Impor Log Book
            <input type="file" aria-label="Impor Log Book" accept=".xlsx" disabled={saving || workbookBusy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void workbook(async () => onChange(await importLogbook(file, scope, entries)));
              }} />
          </label>}
        </div>
        {!readonly && (
          <button className="primary" disabled={saving || workbookBusy || entries.length >= logbookLimit}
            onClick={() => start({ id: crypto.randomUUID(), week, date: today(), activity: "", owner: "", result: "", attachments: [] })}>
            <Plus size={15} /> Tambah catatan
          </button>
        )}
      </div>
      {workbookBusy && <p role="status">Memproses workbook Log Book…</p>}
      {error && !draft && <p className="error" role="alert">{error}</p>}
      {rows.length ? <div className="table-scroll">
        <table>
          <thead><tr>
            <th>Tanggal</th><th>Aktivitas</th><th>PIC</th><th>Hasil / catatan</th><th>Lampiran</th>
            {!readonly && <th>Aksi</th>}
          </tr></thead>
          <tbody>{rows.map((entry) => (
            <tr key={entry.id}>
              <td>{labelDate(entry.date)}</td><td>{entry.activity}</td><td>{entry.owner || "—"}</td>
              <td className="pmo-preserve-lines">{entry.result || "—"}</td>
              <td>{entry.attachments.length ? <ul className="pmo-attachment-links">
                {entry.attachments.map((file) => (
                  <li key={file.id}><a href={`/api/projects/${projectId}/logbook-file/${file.id}`}>{file.name}</a></li>
                ))}
              </ul> : "—"}</td>
              {!readonly && <td>
                <details className="pmo-action-menu">
                  <summary>Aksi <span className="pmo-visually-hidden">{entry.activity}</span></summary>
                  <div>
                    <button type="button" disabled={saving} onClick={() => start(entry)}>Edit</button>
                    <button type="button" disabled={saving} onClick={() => setRemove(entry)}>Hapus</button>
                  </div>
                </details>
              </td>}
            </tr>
          ))}</tbody>
        </table>
      </div> : <p className="pmo-empty">Belum ada catatan untuk minggu ini.</p>}
      {draft && (
        <Dialog title="Catatan Log Book" onClose={() => { if (!uploading) setDraft(null); }}>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (uploading || saving || !draft.activity.trim()) return;
            onChange(entries.some((entry) => entry.id === draft.id)
              ? entries.map((entry) => entry.id === draft.id ? draft : entry)
              : [...entries, draft]);
            setDraft(null);
          }}>
            <div className="pmo-form-grid">
              <Field type="date" label="Tanggal" value={draft.date} required onChange={(date) => set({ date })} />
              <Field label="PIC" value={draft.owner} maxLength={150} onChange={(owner) => set({ owner })} />
            </div>
            <Field label="Aktivitas" value={draft.activity} maxLength={250} required onChange={(activity) => set({ activity })} />
            <Field label="Hasil / catatan" type="textarea" value={draft.result} onChange={(result) => set({ result })} />
            <ul className="pmo-attachment-links">
              {draft.attachments.map((file) => (
                <li key={file.id}><span>{file.name}</span> <button type="button" className="secondary" disabled={uploading}
                  onClick={() => set({ attachments: draft.attachments.filter((item) => item.id !== file.id) })}>
                  Lepas lampiran
                </button></li>
              ))}
            </ul>
            <label className="secondary pmo-file">
              <Paperclip size={15} /> {uploading ? "Mengunggah…" : "Unggah PDF, PNG, atau JPEG"}
              <input type="file" aria-label="Unggah lampiran Log Book" accept=".pdf,.png,.jpg,.jpeg"
                disabled={uploading || saving || draft.attachments.length >= logbookAttachmentLimit}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void attach(file);
                }} />
            </label>
            <p className="pmo-hint">Berkas juga tersimpan di Dokumen &amp; OCR proyek.</p>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary" disabled={uploading || saving || !draft.activity.trim()}>Terapkan catatan</button>
            <p className="pmo-hint">Klik Simpan operasi untuk menyimpan catatan ke server.</p>
          </form>
        </Dialog>
      )}
      {remove && (
        <Dialog title="Hapus catatan Log Book" onClose={() => setRemove(null)}>
          <p>{remove.activity}</p>
          <button className="primary" disabled={saving} onClick={() => {
            onChange(entries.filter((entry) => entry.id !== remove.id));
            setRemove(null);
          }}>Hapus catatan</button>
        </Dialog>
      )}
    </section>
  );
}
