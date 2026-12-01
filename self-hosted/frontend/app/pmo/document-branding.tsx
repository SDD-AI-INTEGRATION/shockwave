"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { BrandingScope } from "../../../backend/src/appearance";
import { api } from "./client";

const DocumentLogo = createContext("");

export function useDocumentLogo() {
  return useContext(DocumentLogo);
}

export function BrandingPanel({ scope, editable, children }: { scope: BrandingScope; editable: boolean; children?: ReactNode }) {
  const [logo, setLogo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/auth/document-branding/${scope}`;
  useEffect(() => {
    let active = true;
    api(endpoint).then((value) => { if (active) setLogo(value.logo); })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [endpoint]);
  async function update(file?: File) {
    setBusy(true); setError("");
    try {
      const value = file ? await prepareLogo(file) : "";
      const result = await api(endpoint, { method: "PATCH", body: JSON.stringify({ logo: value }) });
      setLogo(result.logo);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <DocumentLogo.Provider value={logo}>
    {editable && <details className="panel pmo-section document-branding-controls">
      <summary>{scope === "global" ? "Logo dokumen workspace" : "Logo dokumen"}</summary>
      <div className="pmo-actions">
        <label className="secondary pmo-file">Unggah logo
          <input type="file" aria-label="Unggah logo" accept="image/png,image/jpeg,image/webp" disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void update(file);
            }} />
        </label>
        <button className="secondary" disabled={busy || !logo} onClick={() => update()}>Gunakan logo {scope === "global" ? "default" : "workspace"}</button>
      </div>
      <p>Logo ini berlaku selama sesi masuk aktif.</p>
      {busy && <p role="status">Menyimpan logo…</p>}
    </details>}
    {error && <p className="error" role="alert">{error}</p>}
    {children}
  </DocumentLogo.Provider>;
}

async function prepareLogo(file: File) {
  if (file.size < 1 || file.size > 5 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("Pilih logo PNG, JPEG, atau WebP maksimal 5 MB.");
  const image = await createImageBitmap(file, { resizeWidth: 240, resizeQuality: "high" });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 112 / image.height);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Logo tidak dapat diproses.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally { image.close(); }
}
