"use client";
import { z } from "zod";
import { logbookAttachmentLimit, logbookEntrySchema, logbookLimit, type LogbookEntry } from "../../../backend/src/pmo-models";
import { uploadProjectDocument } from "./client";
import { writeWorkbook } from "./exports";

const maxBytes = 16 * 1024 * 1024;
const chunkLength = 24_000;
const records = ["ID catatan", "Tanggal", "Aktivitas", "PIC", "Hasil / catatan", "Nama file"];
const files = ["ID catatan", "ID file", "Nama file", "Bagian", "Data"];
const url = (projectId: string, id: string) => `/api/projects/${projectId}/logbook-file/${id}`;
type Scope = { projectId: string; projectCode: string; week: number };
type Embedded = { id: string; name: string; chunks: Map<number, string> };
const uuid = z.uuid();

export async function exportLogbook(scope: Scope, entries: LogbookEntry[]) {
  const attachmentSheet: (string | number)[][] = [files];
  const cache = new Map<string, string>();
  let bytes = 0;
  for (const entry of entries) {
    for (const attachment of entry.attachments) {
      let data = cache.get(attachment.id);
      if (data === undefined) {
        const response = await fetch(url(scope.projectId, attachment.id));
        if (!response.ok) throw new Error(`Simpan Log Book sebelum mengekspor lampiran ${attachment.name}.`);
        const blob = await response.blob();
        if (blob.size > maxBytes - bytes) throw new Error("Total isi lampiran dalam workbook maksimal 16 MB.");
        data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
          reader.onerror = () => reject(new Error("Lampiran gagal dibaca."));
          reader.readAsDataURL(blob);
        });
        cache.set(attachment.id, data);
      }
      bytes += data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
      if (bytes > maxBytes) throw new Error("Total isi lampiran dalam workbook maksimal 16 MB.");
      for (let offset = 0; offset < data.length; offset += chunkLength)
        attachmentSheet.push([entry.id, attachment.id, attachment.name, offset / chunkLength + 1, data.slice(offset, offset + chunkLength)]);
    }
  }
  await writeWorkbook({
    Panduan: [["Panduan Log Book"], ["Gunakan proyek dan minggu yang sama dengan lembar Konteks."],
      ["Tanggal memakai YYYY-MM-DD. Pertahankan ID catatan untuk memperbarui entri."],
      ["Lembar Lampiran membawa isi file. Pertahankan lembar ini saat mengimpor ulang."]],
    Konteks: [["Proyek", scope.projectCode], ["Minggu", scope.week]],
    "Log Book": [records, ...entries.map((entry) => [entry.id, entry.date, entry.activity, entry.owner, entry.result, entry.attachments.map((file) => file.name).join(", ")])],
    Lampiran: attachmentSheet,
  }, `LogBook-${scope.projectCode}-W${scope.week}.xlsx`);
}

function mimeType(bytes: Uint8Array) {
  if (bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70 && bytes[4] === 45) return "application/pdf";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  throw new Error("Lampiran harus berupa PDF, PNG, atau JPEG.");
}

export async function importLogbook(workbook: File, scope: Scope, existing: LogbookEntry[]) {
  if (!/\.xlsx$/i.test(workbook.name) || workbook.size > 25 * 1024 * 1024)
    throw new Error("Pilih workbook .xlsx maksimal 25 MB.");
  const [{ unzipSync }, { default: read }] = await Promise.all([import("fflate"), import("read-excel-file/browser")]);
  let expanded = 0;
  let parts = 0;
  unzipSync(new Uint8Array(await workbook.arrayBuffer()), { filter: (part) => {
    expanded += part.originalSize;
    if (++parts > 1000 || expanded > 40 * 1024 * 1024) throw new Error("Isi workbook terlalu besar.");
    return false;
  } });
  const sheets = await read(workbook);
  const context = sheets.find((sheet) => sheet.sheet === "Konteks")?.data;
  if (context?.[0]?.[1] !== scope.projectCode || Number(context?.[1]?.[1]) !== scope.week)
    throw new Error("Workbook berasal dari proyek atau minggu lain.");
  function table(name: string, headers: string[], required: boolean) {
    const sheet = sheets.find((item) => item.sheet === name)?.data;
    if (!sheet && !required) return [];
    if (!sheet || !headers.every((header, index) => sheet[0]?.[index] === header))
      throw new Error(`Kolom lembar ${name} tidak sesuai templat.`);
    return sheet.slice(1).filter((row) => row.some((cell) => cell !== null && cell !== ""));
  }
  const incoming = table("Log Book", records, true);
  if (incoming.length === 0 || incoming.length > logbookLimit) throw new Error("Jumlah catatan dalam workbook tidak valid.");
  const embedded = new Map<string, Map<string, Embedded>>();
  let encodedLength = 0;
  for (const [entry, id, name, part, data] of table("Lampiran", files, false)) {
    if (typeof entry !== "string" || typeof id !== "string" || !uuid.safeParse(entry).success || !uuid.safeParse(id).success ||
        typeof name !== "string" || !name || name.length > 200 || /[\\/\u0000-\u001f]/.test(name) ||
        !Number.isInteger(Number(part)) || Number(part) < 1 || Number(part) > Math.ceil(maxBytes * 4 / 3 / chunkLength) ||
        typeof data !== "string" || !data || data.length > chunkLength)
      throw new Error("Data lampiran Log Book tidak valid.");
    encodedLength += data.length;
    if (encodedLength > Math.ceil(maxBytes / 3) * 4 + 4 * logbookLimit * logbookAttachmentLimit)
      throw new Error("Total isi lampiran dalam workbook maksimal 16 MB.");
    const row = embedded.get(entry) ?? new Map<string, Embedded>();
    const file = row.get(id) ?? { id, name, chunks: new Map<number, string>() };
    if (file.name !== name || file.chunks.has(Number(part))) throw new Error("Bagian lampiran berulang.");
    file.chunks.set(Number(part), data);
    row.set(id, file);
    if (row.size > logbookAttachmentLimit) throw new Error("Jumlah lampiran dalam catatan melebihi batas.");
    embedded.set(entry, row);
  }
  const existingById = new Map(existing.map((entry) => [entry.id, entry]));
  const pending = new Map<string, File>();
  const seen = new Set<string>();
  let bytesRead = 0;
  for (const [raw, date, activity, owner, result] of incoming) {
    const id = raw ? String(raw) : crypto.randomUUID();
    if (seen.has(id)) throw new Error("ID catatan berulang.");
    seen.add(id);
    const parts = embedded.get(id);
    const previous = existingById.get(id);
    if (previous && previous.week !== scope.week) throw new Error("ID catatan sudah digunakan pada minggu lain.");
    const attachments = parts ? [...parts.values()].map((file) => {
      const content = Array.from({ length: file.chunks.size }, (_, index) => file.chunks.get(index + 1) ?? "").join("");
      if ([...file.chunks.keys()].some((index) => index > file.chunks.size) || !/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length % 4)
        throw new Error(`Isi lampiran ${file.name} tidak lengkap.`);
      const bytes = Uint8Array.from(atob(content), (char) => char.charCodeAt(0));
      bytesRead += bytes.length;
      if (bytesRead > maxBytes) throw new Error("Total isi lampiran dalam workbook maksimal 16 MB.");
      const temporaryId = crypto.randomUUID();
      pending.set(temporaryId, new File([bytes], file.name, { type: mimeType(bytes) }));
      return { id: temporaryId, name: file.name };
    }) : previous?.attachments ?? [];
    const input = logbookEntrySchema.safeParse({ id, week: scope.week,
      date: date instanceof Date ? date.toISOString().slice(0, 10) : String(date ?? ""),
      activity: String(activity ?? ""), owner: String(owner ?? ""), result: String(result ?? ""), attachments });
    if (!input.success) throw new Error(`Periksa catatan Log Book ${seen.size}: ${input.error.issues[0].message}`);
    existingById.set(id, input.data);
    embedded.delete(id);
  }
  if (embedded.size) throw new Error("Ada lampiran tanpa catatan yang sesuai.");
  if (existingById.size > logbookLimit) throw new Error(`Maksimal ${logbookLimit} catatan per proyek.`);
  const uploaded = new Map<string, { id: string; name: string }>();
  for (const [id, file] of pending) uploaded.set(id, await uploadProjectDocument(scope.projectId, file, null, "logbook-file"));
  return [...existingById.values()].map((entry) => ({
    ...entry, attachments: entry.attachments.map((attachment) => uploaded.get(attachment.id) ?? attachment),
  }));
}
