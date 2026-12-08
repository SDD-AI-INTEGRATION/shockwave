"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { X, Printer, Download, Maximize } from "lucide-react";
import { SDD_LOGO } from "./logo";
import { printPaper, wordPaper, paperExcel, type Paper } from "./exports";
import { PaperPdfPreview } from "./paper-pdf-preview";
import { downloadPaperPdf } from "./paper-pdf";
import { paperBlocks } from "./paper-text";
import { useDocumentLogo } from "./document-branding";
import { ProgressCurve } from "./progress-curve";
export function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled = false,
  options,
  required = false,
  maxLength = 10000,
}: {
  label: string;
  value: string | number;
  onChange: (v: string) => void;
  type?: string;
  disabled?: boolean;
  options?: [string, string][];
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <label className="pmo-field">
      <span>{label}</span>
      {options ? (
        <select
          aria-label={label}
          value={value}
          disabled={disabled}
          required={required}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      ) : type === "textarea" ? (
        <textarea
          aria-label={label}
          rows={3}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          required={required}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          aria-label={label}
          type={type}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          required={required}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}
export function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const previous = document.activeElement as HTMLElement,
      old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = document.querySelector<HTMLElement>("[data-pmo-dialog]")!;
    dialog.querySelector<HTMLElement>("input,button")?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const nodes = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            "input:not(:disabled),button:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]",
          ),
        );
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="modal-backdrop">
      <section
        data-pmo-dialog
        className="modal pmo-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-header">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Tutup dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function PaperView({
  paper: documentPaper,
  onError,
  allowPrint = false,
  formats = ["Word", "Excel", "PDF"],
  blocked = "",
}: {
  paper: Paper;
  onError: (s: string) => void;
  allowPrint?: boolean;
  formats?: ("Word" | "Excel" | "PDF")[];
  blocked?: string;
}) {
  const logo = useDocumentLogo();
  const paper = useMemo(() => ({ ...documentPaper, logo: documentPaper.logo ?? logo }), [documentPaper, logo]);
  const panel = useRef<HTMLElement>(null);
  const article = useRef<HTMLElement>(null);
  const [pdfView, setPdfView] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const hint = useId();
  const run = async (fn: () => unknown) => {
    if (blocked || working.current) return;
    working.current = true;
    setBusy(true);
    if (menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }
    try {
      await fn();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const exporters = { Word: wordPaper, Excel: paperExcel, PDF: downloadPaperPdf };
  return (
    <section className="panel pmo-preview" ref={panel}>
      <div className="pmo-toolbar">
        <strong>Pratinjau dokumen</strong>
        {blocked && <span className="pmo-hint" id={hint}>{blocked}</span>}
        {formats.includes("PDF") && <button type="button" className="secondary" aria-pressed={pdfView} onClick={() => setPdfView(!pdfView)}>
          {pdfView ? "Tampilan dokumen" : "Tampilan PDF"}
        </button>}
        {typeof document !== "undefined" && document.fullscreenEnabled && <button type="button" className="secondary"
          aria-label="Ubah mode layar penuh" onClick={() => {
            const action = document.fullscreenElement === panel.current ? document.exitFullscreen() : panel.current?.requestFullscreen();
            void action?.catch(() => onError("Mode layar penuh tidak tersedia."));
          }}><Maximize size={16} /></button>}
        {allowPrint && (
          <button className="secondary" disabled={busy || !!blocked} onClick={() => run(() => article.current && printPaper(article.current, paper.title))}>
            <Printer size={15} /> Cetak
          </button>
        )}
        {busy || blocked ? (
          <button className="primary" disabled aria-describedby={blocked ? hint : undefined}>
            <Download size={15} /> {busy ? "Menyiapkan…" : "Unduh"}
          </button>
        ) : (
          <details className="pmo-download-menu" ref={menu} onKeyDown={(event) => {
            if (event.key === "Escape" && menu.current?.open) {
              event.stopPropagation();
              menu.current.open = false;
              menu.current.querySelector("summary")?.focus();
            }
          }}>
            <summary className="primary"><Download size={15} /> Unduh <span aria-hidden="true">▾</span></summary>
            <div>{formats.map((format) => (
              <button key={format} type="button" onClick={() => run(() => exporters[format](paper))}>{format}</button>
            ))}</div>
          </details>
        )}
      </div>
      <div className="pmo-paper-stage">
      {pdfView && <PaperPdfPreview paper={paper} />}
      <article className="pmo-paper" ref={article} hidden={pdfView}>
        <header>
          <img src={paper.logo || SDD_LOGO} alt="Logo dokumen" />
          <h2>{paper.title}</h2>
          <p>{paper.subtitle}</p>
          {paper.status && (
            <span className="status planning">{paper.status}</span>
          )}
        </header>
        {paper.curve && <ProgressCurve {...paper.curve} />}
        {paper.sections.map((s, i) => (
          <section key={i}>
            <h3>{s.heading}</h3>
            {s.text && (s.structured ? paperBlocks(s.text).map((block, index) => {
              if ("items" in block) {
                const List = block.kind === "numbered" ? "ol" : "ul";
                return <List key={index}>{block.items.map((item, row) => <li key={row}>{item}</li>)}</List>;
              }
              if (block.kind === "heading") return <h4 key={index}>{block.text}</h4>;
              if (block.kind === "subheading") return <h5 key={index}>{block.text}</h5>;
              return <p key={index}>{block.text}</p>;
            }) : <p>{s.text}</p>)}
            {s.rows && (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {s.columns!.map((c, j) => (
                        <th key={j}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k} className={k === s.highlightColumn ? "pmo-paper-highlight" : undefined}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
        <div className="pmo-photos">
          {paper.photos?.map((p, i) => (
            <img src={p} key={i} alt={`Dokumentasi ${i + 1}`} />
          ))}
        </div>
        <footer className="pmo-paper-footer">PT Swadharma Duta Data · PMO</footer>
      </article>
      </div>
    </section>
  );
}
