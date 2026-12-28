import { z } from "zod";

export const bastTemplates = {
  pekerjaan:{label:"BAST Pekerjaan",title:"Berita Acara Serah Terima Pekerjaan"},monitoring:{label:"BA MONITORING PDN",title:"Laporan Monitoring Capaian PDN"},verifikasi:{label:"BA CAPAIAN PDN",title:"Pernyataan Verifikasi Akhir PDN"},
  bast1:{label:"BAST 1",title:"Berita Acara Serah Terima Tahap 1"},bast2:{label:"BAST 2",title:"Berita Acara Serah Terima Tahap 2"},progress100:{label:"BA Pemeriksaan Progress 100%",title:"Berita Acara Pemeriksaan Prestasi Pekerjaan Progres 100%"},laporan100:{label:"BA Laporan Pekerjaan 100%",title:"Berita Acara Laporan Prestasi Pekerjaan Progres 100%"},parsial:{label:"BA Parsial",title:"Berita Acara Serah Terima Parsial"},ceklis:{label:"BA Ceklis",title:"Berita Acara Pemeriksaan dan Ceklis"},tescom:{label:"BA Tescom",title:"Berita Acara Test Commissioning"},trainingInfra:{label:"BA Training",title:"Berita Acara Training Infrastruktur"},manualBook:{label:"BAST Manual Book",title:"Berita Acara Serah Terima Manual Book"},
  fsdtsd:{label:"BA FSD & TSD",title:"Berita Acara Serah Terima FSD dan TSD"},sit:{label:"BA SIT",title:"Berita Acara Tes Pengujian System Integration Testing (SIT)"},uat:{label:"BA UAT",title:"Berita Acara User Acceptance Test (UAT)"},golive:{label:"BA GOLIVE",title:"Berita Acara Go Live"},pir:{label:"BA PIR",title:"Berita Acara Post Implementation Review"},trainingSoftware:{label:"BA TRAINING",title:"Berita Acara Pelatihan Aplikasi"},sla:{label:"BA SLA",title:"Berita Acara Evaluasi Service Level Agreement"},onboarding:{label:"BA Onboarding",title:"Berita Acara Onboarding Pekerjaan"},monitoringTkdn:{label:"BA MONITORING TKDN",title:"Laporan Monitoring Capaian TKDN"},capaianTkdn:{label:"BA CAPAIAN TKDN",title:"Pernyataan Verifikasi Akhir TKDN"},
} as const;
export const bastKinds = ["bast1","bast2","progress100","laporan100","parsial","ceklis","tescom","trainingInfra","manualBook","fsdtsd","sit","uat","golive","pir","trainingSoftware","pekerjaan","sla","onboarding","monitoring","verifikasi","monitoringTkdn","capaianTkdn"] as const;
const field = z.string().trim().max(250).default("");
const notes = z.string().trim().max(3000).default("");
const date = z.iso.date().or(z.literal("")).default("");
const percentage = z.number().min(0).max(100).nullable().default(null);
// Source-specific fields/rows from the 18 HTML BA references. Additive JSON,
// versioned independently of old drafts and bounded for DB/API safety.
const sourceKey=z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
const sourceFieldMap=z.record(sourceKey,z.string().max(3000))
  .refine(value=>Object.keys(value).length<=200,'Terlalu banyak field BA.');
const sourceRow=z.record(sourceKey,z.string().max(3000))
  .refine(value=>Object.keys(value).length<=20,'Terlalu banyak kolom BA.');
export const bastHtmlDataSchema=z.strictObject({
  version:z.literal(1),fields:sourceFieldMap,
  rows:z.record(sourceKey,z.array(sourceRow).max(350))
    .refine(value=>Object.keys(value).length<=20,'Terlalu banyak tabel BA.'),
}).refine(value=>JSON.stringify(value).length<=100000,'Data template BA terlalu besar.');
export const bastDocumentSchema = z.object({
  kind: z.enum(bastKinds),
  htmlData: bastHtmlDataSchema.optional(),
  fields: z.object({
    work: field, location: notes, date, city: field, attachments: notes, start: date, end: date,
    customer: field, division: field, customerSigner: field, customerRole: field,
    provider: field, providerSigner: field, providerRole: field, address: notes,
    spk: field, spkDate: date, pks: field, pksDate: date,
    details: notes, tableRows: z.string().max(50000).default(""), additionalSigners: notes,
    documentNumber:field,periodLabel:field,contractValue:field,finalContractValue:field,spml:field,spmlDate:date,deadline:date,maintenanceDays:field,signatureDate:date,
    consultant: field, consultantSigner: field, consultantRole: field,
    ppn: z.enum(["Termasuk PPN", "Belum termasuk PPN", "Tanpa keterangan"]).default("Termasuk PPN"),
    commitment: percentage, progress: percentage, interim: percentage, final: percentage,
  }),
  billing: z.array(z.object({
    id: z.uuid(), document: field, description: notes, amount: z.number().int().min(0).max(999_999_999_999),
  })).max(50),
}).superRefine(({ fields, billing, kind }, context) => {
  if (fields.start && fields.end && fields.start > fields.end)
    context.addIssue({ code: "custom", path: ["fields", "end"], message: "Tanggal selesai sebelum tanggal mulai." });
  if (!["pekerjaan","bast1","bast2","parsial","manualBook","fsdtsd"].includes(kind) && billing.length)
    context.addIssue({ code: "custom", path: ["billing"], message: "Tagihan hanya tersedia pada BAST Pekerjaan." });
  if (new Set(billing.map((item) => item.id)).size !== billing.length)
    context.addIssue({ code: "custom", path: ["billing"], message: "ID rincian tagihan harus unik." });
});
export const bastSchema = z.object({ documents: z.array(bastDocumentSchema).max(bastKinds.length) })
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
