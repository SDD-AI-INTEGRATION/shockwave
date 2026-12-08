"use client";
import { useEffect, useState } from "react";
import type { ExecutiveMemo } from "../../../backend/src/executive-memo";
import { api, labelDate } from "./client";
import { PaperView } from "./ui";

export function ExecutiveMemoView({ id, title, version, editable }: { id: string; title: string; version: number; editable: boolean }) {
  const [memo, setMemo] = useState<ExecutiveMemo | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/meetings/${id}/executive-memo`;
  useEffect(() => {
    let active = true;
    api(endpoint).then(({ memo }) => { if (active) setMemo(memo); })
      .catch((failure) => { if (active) { setError(failure.message); setMemo(null); } });
    return () => { active = false; };
  }, [endpoint]);
  async function generate() {
    setError("");
    setBusy(true);
    try {
      const result = await api(endpoint, { method: "POST", body: JSON.stringify({ version }) });
      setMemo(result.memo);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    {memo === undefined ? <p role="status">Memuat memo…</p> : memo ?
      <PaperView onError={setError} paper={{
        title: "Memo Eksekutif Rapat Korporat",
        subtitle: title + " · " + labelDate(memo.generatedAt.slice(0, 10)),
        status: `Arsip rapat versi ${memo.sourceVersion}`,
        sections: [
          { heading: "Cakupan tinjauan", text: `${memo.coverage.reviewed}/${memo.coverage.total} proyek ditinjau · ${memo.coverage.updated} diperbarui · ${memo.coverage.unchanged} tanpa perubahan` },
          ...([["Ringkasan eksekutif", memo.summary], ["Keputusan", memo.decisions], ["Risiko dan eskalasi", memo.risks]] as const)
            .map(([heading, notes]) => ({ heading, text: notes.map((note) => `${note.projectName} · ${note.text}`).join("\n") || "—" })),
          { heading: "Tindak lanjut terbuka", columns: ["Proyek", "Tindakan", "PIC", "Target", "Status"],
            rows: memo.actions.map((action) => [action.projectName, action.text, action.pic, labelDate(action.due),
              { not_started: "Belum mulai", in_progress: "Berjalan", pending: "Tertunda" }[action.status] ?? action.status]) },
        ],
      }} /> :
      <div className="panel pmo-section">
        <p>Memo Eksekutif belum dibuat untuk versi final rapat ini.</p>
        {editable && <button className="primary" onClick={generate} disabled={busy}>{busy ? "Membuat memo…" : "Buat Memo Eksekutif"}</button>}
      </div>}
  </>;
}
