"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Paper } from "./exports";
import { buildPaperPdf } from "./paper-pdf";

export function PaperPdfPreview({ paper }: { paper: Paper }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [rendered, setRendered] = useState(false);
  const surface = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    setPdf(undefined);
    setPage(1);
    setError("");
    void (async () => {
      const [pdfjs, generated] = await Promise.all([import("pdfjs-dist"), buildPaperPdf(paper)]);
      if (!active) return;
      const port = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
      const worker = pdfjs.PDFWorker.create({ port });
      dispose = () => { worker.destroy(); port.terminate(); };
      const task = pdfjs.getDocument({ data: generated.output("arraybuffer"), worker, useWasm: false });
      dispose = () => { void task.destroy().catch(() => {}).finally(() => { worker.destroy(); port.terminate(); }); };
      const document = await task.promise;
      if (active) setPdf(document);
    })().catch(() => { if (active) setError("Pratinjau PDF gagal dimuat."); });
    return () => { active = false; dispose?.(); };
  }, [paper]);

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let cancel: (() => void) | undefined;
    setRendered(false);
    setError("");
    void pdf.getPage(page).then(async (source) => {
      if (!active || !surface.current) return;
      const canvas = document.createElement("canvas");
      const viewport = source.getViewport({ scale: 1.55 });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const render = source.render({ canvas, viewport });
      cancel = () => render.cancel();
      try {
        await render.promise;
        const target = surface.current;
        if (!active || !target) return;
        target.width = canvas.width;
        target.height = canvas.height;
        target.getContext("2d")?.drawImage(canvas, 0, 0);
        setRendered(true);
      } finally { source.cleanup(); }
    }).catch(() => { if (active) setError("Halaman PDF gagal ditampilkan."); });
    return () => { active = false; cancel?.(); };
  }, [pdf, page]);

  return <div className="pmo-pdf-preview">
    {pdf && <div role="navigation" className="pmo-pdf-navigation" aria-label="Halaman PDF">
      <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
      <span role="status">Halaman {page} dari {pdf.numPages}</span>
      <button className="secondary" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}>Berikutnya</button>
    </div>}
    {error ? <p className="error" role="alert">{error}</p> : !rendered && <p role="status">Memuat halaman PDF…</p>}
    <canvas ref={surface} hidden={!rendered || Boolean(error)} role="img" aria-label={`${paper.title}, halaman ${page}`} />
  </div>;
}
