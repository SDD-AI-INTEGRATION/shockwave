export type Attachment = { name: string; text: string };
const maxBytes = 5 * 1024 * 1024;
const maxText = 12_000;

async function pdfText(file: File) {
  const pdfjs = await import("pdfjs-dist");
  const workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  pdfjs.GlobalWorkerOptions.workerPort = workerPort;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useWasm: false });
  let text = "";
  try {
    const pdf = await task.promise;
    for (let i = 1; i <= Math.min(pdf.numPages, 40) && text.length < maxText; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("") + "\n";
      page.cleanup();
    }
  } finally {
    try { await task.destroy(); } finally {
      if (pdfjs.GlobalWorkerOptions.workerPort === workerPort) pdfjs.GlobalWorkerOptions.workerPort = null;
      workerPort.terminate();
    }
  }
  return text;
}

async function officeText(file: File, extension: string) {
  const { unzipSync, strFromU8 } = await import("fflate");
  let total = 0, files = 0;
  const isWord = extension === "docx";
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => {
    total += entry.originalSize;
    if (++files > 500 || total > 20 * 1024 * 1024 || entry.originalSize > 5 * 1024 * 1024)
      throw new Error("Berkas Office melebihi batas setelah dibuka.");
    return isWord && entry.name === "word/document.xml";
  } });
  if (isWord) {
    const content = archive["word/document.xml"];
    if (!content) throw new Error("Dokumen Word tidak dapat dibaca.");
    const document = new DOMParser().parseFromString(strFromU8(content), "application/xml");
    const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    return Array.from(document.getElementsByTagNameNS(ns, "p"),
      (paragraph) => Array.from(paragraph.getElementsByTagNameNS(ns, "t"), (node) => node.textContent || "").join(""),
    ).join("\n");
  }
  const { default: readExcel } = await import("read-excel-file/browser");
  return (await readExcel(file)).slice(0, 8).map((sheet) => [
    sheet.sheet, ...sheet.data.slice(0, 300).map((row) => row.map((cell) =>
      cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell ?? "")).join(" | ")),
  ].join("\n")).join("\n");
}

export async function readAssistantAttachment(file: File): Promise<Attachment> {
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (!file.size || file.size > maxBytes) throw new Error("Ukuran lampiran harus 1 byte–5 MB.");
  const text = extension === "pdf" ? await pdfText(file) :
    extension === "docx" || extension === "xlsx" ? await officeText(file, extension) :
    extension && ["txt", "md", "csv"].includes(extension) ? await file.text() : "";
  if (!extension || !["pdf", "docx", "xlsx", "txt", "md", "csv"].includes(extension))
    throw new Error("Pilih PDF, DOCX, XLSX, TXT, MD, atau CSV.");
  const clean = text.replaceAll("\u0000", "").trim().slice(0, maxText);
  if (!clean) throw new Error("Teks tidak ditemukan. Untuk PDF pindai, gunakan Dokumen & OCR terlebih dahulu.");
  return { name: file.name.slice(0, 180), text: clean };
}
