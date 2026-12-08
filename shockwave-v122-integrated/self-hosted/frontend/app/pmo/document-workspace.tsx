"use client";
import { useState, type ReactNode } from "react";

export function DocumentWorkspace({ editor, preview }: { editor: ReactNode; preview: ReactNode }) {
  const [view, setView] = useState<"editor" | "preview">("editor");

  return <div className="pmo-document-workspace pmo-document-grid" data-view={view}>
    <div className="pmo-document-switch" role="group" aria-label="Tampilan dokumen">
      <button type="button" aria-pressed={view === "editor"} onClick={() => setView("editor")}>Input</button>
      <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Pratinjau</button>
    </div>
    <div className="pmo-document-editor">{editor}</div>
    <div className="pmo-document-preview">{preview}</div>
  </div>;
}
