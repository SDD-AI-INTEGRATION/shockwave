import { z } from "zod";

export const bastTemplates = {
  pekerjaan: { label: "BAST Pekerjaan", title: "Berita Acara Serah Terima Pekerjaan" },
  monitoring: { label: "Laporan Monitoring PDN", title: "Laporan Monitoring Capaian PDN" },
  verifikasi: { label: "Pernyataan Verifikasi PDN", title: "Pernyataan Verifikasi Akhir PDN" },
} as const;
export const bastKinds = ["pekerjaan", "monitoring", "verifikasi"] as const;
const field = z.string().trim().max(250).default("");
const notes = z.string().trim().max(3000).default("");
const date = z.iso.date().or(z.literal("")).default("");
const percentage = z.number().min(0).max(100).nullable().default(null);
export const bastDocumentSchema = z.object({
  kind: z.enum(bastKinds),
  fields: z.object({
    work: field, location: notes, date, city: field, attachments: notes, start: date, end: date,
    customer: field, division: field, customerSigner: field, customerRole: field,
    provider: field, providerSigner: field, providerRole: field, address: notes,
    spk: field, spkDate: date, pks: field, pksDate: date,
    ppn: z.enum(["Termasuk PPN", "Belum termasuk PPN", "Tanpa keterangan"]).default("Termasuk PPN"),
    commitment: percentage, progress: percentage, interim: percentage, final: percentage,
  }),
  billing: z.array(z.object({
    id: z.uuid(), document: field, description: notes, amount: z.number().int().min(0).max(999_999_999_999),
  })).max(50),
}).superRefine(({ fields, billing, kind }, context) => {
  if (fields.start && fields.end && fields.start > fields.end)
    context.addIssue({ code: "custom", path: ["fields", "end"], message: "Tanggal selesai sebelum tanggal mulai." });
  if (kind !== "pekerjaan" && billing.length)
    context.addIssue({ code: "custom", path: ["billing"], message: "Tagihan hanya tersedia pada BAST Pekerjaan." });
  if (new Set(billing.map((item) => item.id)).size !== billing.length)
    context.addIssue({ code: "custom", path: ["billing"], message: "ID rincian tagihan harus unik." });
});
export const bastSchema = z.object({ documents: z.array(bastDocumentSchema).max(3) })
  .refine(({ documents }) => new Set(documents.map(({ kind }) => kind)).size === documents.length,
    { message: "Maksimal satu draf untuk setiap templat BAST dalam proyek." });
export type BastData = z.infer<typeof bastSchema>;
export type BastDocument = z.infer<typeof bastDocumentSchema>;

const digits = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
export function terbilang(amount: number): string {
  if (amount === 0) return "nol";
  if (amount < 12) return digits[amount];
  if (amount < 20) return `${terbilang(amount - 10)} belas`;
  for (const [value, unit] of [[1e12, "triliun"], [1e9, "miliar"], [1e6, "juta"], [1000, "ribu"], [100, "ratus"], [10, "puluh"]] as const) {
    if (amount < value) continue;
    const head = Math.floor(amount / value);
    const tail = amount % value;
    const prefix = head === 1 && value === 100 ? "seratus" : head === 1 && value === 1000 ? "seribu" : `${terbilang(head)} ${unit}`;
    return tail ? `${prefix} ${terbilang(tail)}` : prefix;
  }
  return "";
}
