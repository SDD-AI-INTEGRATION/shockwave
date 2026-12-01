"use client";
import { useEffect, useState } from "react";
import { api } from "./client";

type Status = { configured: boolean; last_sync: string | null };
type Preview = { digest: string; rows: {
  action: "create" | "link" | "update" | "unchanged" | "skip";
  code: string; name: string; changes: string[];
}[] };
const labels: Record<Preview["rows"][number]["action"], string> = {
  create: "Proyek baru", link: "Tautkan", update: "Perbarui metadata", unchanged: "Tidak berubah", skip: "Lewati",
};

export function SimproSettings({ onUpdated }: { onUpdated: () => Promise<void> }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [link, setLink] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => setStatus(await api("/admin/simpro"));
  useEffect(() => { load().catch((failure) => setError(failure.message)); }, []);
  async function sync(mode: "preview" | "apply") {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api(`/admin/simpro/${mode}`, {
        method: "POST", body: JSON.stringify({ link_existing: link, digest: preview?.digest }),
      });
      if (mode === "preview") {
        setPreview(result);
      } else {
        setPreview(null);
        setMessage(`SIMPRO: ${result.created} dibuat, ${result.linked} ditautkan, ${result.updated} diperbarui.`);
        await Promise.all([load(), onUpdated()]);
      }
    } catch (failure) {
      setPreview(null);
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }
  return (
    <section className="panel pmo-section">
      <div className="pmo-toolbar"><h2>Sinkronisasi SIMPRO</h2>
        <span className="badge">{status?.configured ? "Terkonfigurasi" : status ? "Belum dikonfigurasi" : "Memuat status"}</span>
      </div>
      <p>{status?.configured
        ? "Tinjau proyek baru, tautan, dan pembaruan metadata sebelum menerapkan."
        : "Tim Infra mengatur endpoint, autentikasi, dan pemetaan kolom di server."}</p>
      {status?.last_sync && <p>Sinkronisasi terakhir {new Date(status.last_sync).toLocaleString("id-ID")}</p>}
      {status?.configured && <div className="pmo-toolbar">
        <label className="pmo-check"><input type="checkbox" checked={link} disabled={busy}
          onChange={(event) => { setLink(event.target.checked); setPreview(null); }} /> Tautkan proyek lokal dengan kode yang sama</label>
        <button className="secondary" disabled={busy} onClick={() => sync("preview")}>Pratinjau sinkronisasi</button>
      </div>}
      {preview && <>
        {preview.rows.length ? <div className="table-scroll"><table>
          <thead><tr><th>Kode</th><th>Proyek</th><th>Tindakan</th><th>Kolom</th></tr></thead>
          <tbody>{preview.rows.map((row) => <tr key={row.code}>
            <td>{row.code}</td><td>{row.name}</td><td>{labels[row.action]}</td>
            <td>{row.action === "update" ? row.changes.join(", ") : "—"}</td>
          </tr>)}</tbody>
        </table></div> : <p>SIMPRO mengembalikan daftar kosong.</p>}
        <button className="primary" disabled={busy || !preview.rows.some((row) => ["create", "link", "update"].includes(row.action))}
          onClick={() => sync("apply")}>Terapkan sinkronisasi</button>
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
