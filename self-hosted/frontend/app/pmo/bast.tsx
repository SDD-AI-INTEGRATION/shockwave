"use client";
import { DocumentWorkspace } from "./document-workspace";
import { useState } from "react";
import {
  bastDocumentSchema, bastTemplates, terbilang, type BastDocument, type BastData,
} from "../../../backend/src/bast-model";
import { labelDate, money, type Project } from "./client";
import type { Paper } from "./exports";
import { Field, PaperView } from "./ui";

type Kind = BastDocument["kind"];
type Fields = BastDocument["fields"];
type StringField = Exclude<keyof Fields, "ppn" | "commitment" | "progress" | "interim" | "final">;
const common: [StringField, string, string?][] = [
  ["work", "Nama pekerjaan"], ["date", "Tanggal dokumen", "date"], ["city", "Kota penandatanganan"],
  ["location", "Lokasi pekerjaan", "textarea"], ["attachments", "Daftar lampiran", "textarea"],
  ["provider", "Perusahaan penyedia"], ["providerSigner", "Penanda tangan penyedia"],
  ["providerRole", "Jabatan penanda tangan penyedia"],
];
const acceptance: typeof common = [
  ["start", "Mulai pekerjaan", "date"], ["end", "Selesai pekerjaan", "date"],
  ["customer", "Perusahaan Pihak Pertama"], ["division", "Divisi Pihak Pertama"],
  ["customerSigner", "Penanda tangan Pihak Pertama"], ["customerRole", "Jabatan penanda tangan Pihak Pertama"],
  ["spk", "Nomor SPK"], ["spkDate", "Tanggal SPK", "date"],
  ["pks", "Nomor PKS"], ["pksDate", "Tanggal PKS", "date"],
];
const percentage = (value: number | null) =>
  value === null ? "—" : `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value)}%`;
const date = (value: string) => value ? labelDate(value) : "—";
const shown = (value: string) => value.trim() || "—";
const templateGroups = {
  Infrastructure: ["bast1", "bast2", "progress100", "laporan100", "parsial", "ceklis", "tescom", "trainingInfra", "manualBook"],
  Software: ["fsdtsd", "sit", "uat", "golive", "pir", "trainingSoftware"],
  "Managed Service": ["pekerjaan", "sla", "onboarding"],
  "Lain-lain": ["monitoring", "verifikasi", "monitoringTkdn", "capaianTkdn"],
} as const satisfies Record<string, readonly Kind[]>;
type TemplateCategory = keyof typeof templateGroups;
const categoryFor = (kind: Kind): TemplateCategory =>
  (Object.keys(templateGroups) as TemplateCategory[]).find((category) =>
    (templateGroups[category] as readonly Kind[]).includes(kind)) ?? "Infrastructure";
const workKinds: readonly Kind[] = ["bast1", "bast2", "parsial", "manualBook", "pekerjaan"];
// Reusable input columns derived from supplied document structures, not client data.
const sourceTables: Partial<Record<Kind,{heading:string;columns:string[]}>> = {
  ceklis:{heading:"Ceklis pemeriksaan pekerjaan",columns:["No.","Uraian pekerjaan","Vol. BQ","Vol. terpasang","Diterima","Keterangan"]},
  laporan100:{heading:"Laporan prestasi pekerjaan",columns:["No.","Uraian pekerjaan","Prestasi"]},
  progress100:{heading:"Ringkasan pemeriksaan prestasi pekerjaan",columns:["No.","Uraian pekerjaan","Hasil pemeriksaan"]},
  tescom:{heading:"Hasil test commissioning",columns:["No.","Objek pengujian","Hasil","Catatan"]},
  trainingInfra:{heading:"Materi dan pelaksanaan training",columns:["No.","Materi","Peserta/Unit","Hasil"]},
  manualBook:{heading:"Dokumen panduan yang diserahterimakan",columns:["No.","Dokumen panduan","Versi","Keterangan"]},
  parsial:{heading:"Pekerjaan yang digunakan lebih dahulu",columns:["No.","Lingkup pekerjaan","Status","Keterangan"]},
  bast1:{heading:"Kelengkapan serah terima pertama",columns:["No.","Dokumen pendukung","Keterangan"]},
  onboarding:{heading:"Rincian tenaga ahli yang di-onboard",columns:["No.","Kriteria tenaga ahli","Nama tenaga ahli","Tanggal mulai"]},
  sla:{heading:"Evaluasi pencapaian SLA",columns:["Keterangan","SLA tercapai"]},
  pekerjaan:{heading:"Rincian pelaksanaan pekerjaan",columns:["No.","Uraian pekerjaan","Periode/Hasil"]},
  sit:{heading:"Daftar hasil pengujian SIT",columns:["No.","Jenis","Test script","Status SIT"]},
  uat:{heading:"Daftar skenario UAT",columns:["No.","Jenis uji","Skenario","Status UAT"]},
  golive:{heading:"Hasil test operation / bukti go-live",columns:["No.","Hasil test operation","Status","Bukti/Lampiran"]},
};
const parseTable=(data:string,count:number)=>data.split(/\r?\n/).filter(line=>line.trim()).slice(0,350).map(line=>{
  const cells=line.split("|").map(value=>value.trim());return [...cells.slice(0,count),...Array(Math.max(0,count-cells.length)).fill("")];
});
const metricFor = (kind: Kind) => kind === "monitoringTkdn" || kind === "capaianTkdn" ? "TKDN" : "PDN";
const narrative: Record<Kind, string> = {
  bast1: "Pihak Pertama menerima hasil pekerjaan tahap pertama sesuai ruang lingkup dan kriteria penerimaan yang disepakati.",
  bast2: "Pihak Pertama menerima hasil pekerjaan tahap kedua setelah pemeriksaan kelengkapan dan kesesuaiannya.",
  progress100: "Para pihak telah memeriksa seluruh pekerjaan dan mencatat penyelesaian progres 100% sesuai kontrak dan lampiran pemeriksaan.",
  laporan100: "Para pihak menyampaikan dan menyetujui laporan penyelesaian pekerjaan 100% beserta hasil pemeriksaan dan lampiran yang relevan.",
  parsial: "Serah terima ini berlaku untuk bagian pekerjaan yang dirinci dalam lampiran. Kewajiban atas bagian lainnya tetap berlaku.",
  ceklis: "Pemeriksaan dilakukan berdasarkan daftar cek. Status setiap butir, catatan, dan tindak lanjut dicatat dalam lampiran.",
  tescom: "Test commissioning dilaksanakan untuk memastikan perangkat dan sistem terpasang serta berfungsi sesuai parameter teknis.",
  trainingInfra: "Pelatihan pengoperasian dan pemeliharaan infrastruktur telah dilaksanakan. Materi dan daftar hadir dilampirkan.",
  manualBook: "Pihak Kedua menyerahkan manual book yang berisi petunjuk penggunaan, konfigurasi, dan pemeliharaan kepada Pihak Pertama.",
  fsdtsd: "Dokumen Functional Specification Document (FSD) dan Technical Specification Document (TSD) diserahkan dan diperiksa terhadap kebutuhan serta rancangan yang disepakati.",
  sit: "System Integration Test (SIT) telah dilaksanakan. Skenario, hasil, temuan, dan tindak lanjut pengujian dicatat dalam lampiran.",
  uat: "User Acceptance Test (UAT) telah dilaksanakan bersama pengguna. Hasil penerimaan dan catatan pengujian dicatat dalam lampiran.",
  golive: "Para pihak menyatakan kesiapan dan persetujuan pengoperasian sistem di lingkungan produksi setelah pemeriksaan prasyarat go-live.",
  pir: "Post Implementation Review (PIR) mengevaluasi hasil implementasi, kendala, manfaat, dan rekomendasi perbaikan setelah sistem beroperasi.",
  trainingSoftware: "Pelatihan penggunaan aplikasi telah dilaksanakan. Materi, daftar hadir, dan evaluasi pelatihan dilampirkan.",
  pekerjaan: "Pihak Pertama menerima pekerjaan layanan terkelola yang telah dilaksanakan sesuai ruang lingkup dan ketentuan kontrak.",
  sla: "Para pihak mengevaluasi pencapaian Service Level Agreement (SLA) pada periode terkait. Metrik, bukti, pengecualian, dan tindak lanjut dilampirkan.",
  onboarding: "Pihak Kedua telah melaksanakan proses onboarding personel sesuai kebutuhan pekerjaan dan penugasan yang disepakati.",
  monitoring: "Monitoring dilakukan terhadap komitmen dan capaian Produk Dalam Negeri (PDN) pada pekerjaan ini.",
  verifikasi: "Capaian Produk Dalam Negeri (PDN) diverifikasi berdasarkan dokumen pendukung dan hasil pemeriksaan.",
  monitoringTkdn: "Monitoring dilakukan terhadap komitmen dan realisasi Tingkat Komponen Dalam Negeri (TKDN) pada pekerjaan ini.",
  capaianTkdn: "Capaian Tingkat Komponen Dalam Negeri (TKDN) diverifikasi berdasarkan dokumen pendukung dan hasil pemeriksaan.",
};
function PercentageField({ label, value, onChange, disabled }: {
  label: string; value: number | null; onChange: (value: number | null) => void; disabled: boolean;
}) {
  const [input, setInput] = useState<string | null>(null);
  return <label className="pmo-field">
    <span>{label}</span>
    <input aria-label={label} inputMode="decimal" disabled={disabled} value={input ?? value ?? ""}
      onBlur={() => setInput(null)}
      onChange={(event) => {
        const text = event.currentTarget.value;
        if (!/^\d{0,3}(?:[.,]\d{0,2})?$/.test(text)) return;
        const number = Number(text.replace(",", "."));
        if (number > 100) return;
        setInput(text);
        if (!text) onChange(null);
        else if (Number.isFinite(number)) onChange(number);
      }} />
  </label>;
}
const blank = (kind: Kind, project: Project) => bastDocumentSchema.parse({
  kind, fields: { work: project.name, customer: project.customer, provider: "PT Swadharma Duta Data" }, billing: [],
});
function sample(kind: Kind): BastDocument {
  return bastDocumentSchema.parse({
    kind,
    fields: {
      work: "Portal Layanan Aurora", location: "Kantor Koperasi Cahaya Fiktif, Jakarta", date: "2026-11-16",
      city: "Jakarta", start: "2026-08-01", end: "2026-10-31", attachments: "Daftar hadir pelatihan\nLaporan SLA",
      customer: "Koperasi Cahaya Fiktif", division: "Divisi Teknologi", customerSigner: "Rani Fiktif",
      customerRole: "Kepala Divisi", provider: "PT Swadharma Duta Data", providerSigner: "Naya Fiktif",
      providerRole: "Project Manager", address: "Kantor Proyek Aurora, Jakarta",
      spk: "SPK/DEMO/014", spkDate: "2026-07-21", pks: "PKS/DEMO/021", pksDate: "2026-07-24",
      commitment: 80, progress: 75, interim: 82.5, final: 84,
    },
    billing: kind === "pekerjaan" ? [{
      id: crypto.randomUUID(), document: "Berita Acara Serah Terima Pekerjaan",
      description: "Pengembangan, pengujian, dan serah terima", amount: 145000000,
    }] : [],
  });
}

export function bastPaper(draft: BastDocument, project: Project): Paper {
  const { fields: f, kind, billing } = draft;
  const work = workKinds.includes(kind);
  const monitoring = kind === "monitoring" || kind === "monitoringTkdn";
  const verification = kind === "verifikasi" || kind === "capaianTkdn";
  const total = billing.reduce((sum, row) => sum + row.amount, 0);
  const ppn = f.ppn === "Tanpa keterangan" ? "" : ` (${f.ppn})`;
  const variance = f.final === null || f.commitment === null ? null : Number((f.final - f.commitment).toFixed(2));
  const sections: Paper["sections"] = [
    {
      heading: "Informasi dokumen",
      text: [`Lokasi: ${shown(f.location)}`, `Tanggal: ${date(f.date)}`,
        work ? `Periode: ${date(f.start)} – ${date(f.end)}` : "",
        f.attachments && `Lampiran:\n${f.attachments}`].filter(Boolean).join("\n"),
    },
  ];
  if (work) {
    sections.push(
      { heading: "Dasar serah terima", text: `SPK: ${shown(f.spk)} · ${date(f.spkDate)}\nPKS: ${shown(f.pks)} · ${date(f.pksDate)}` },
      { heading: "Pernyataan serah terima", text: `${shown(f.customer)} selaku Pihak Pertama menerima hasil pekerjaan ${shown(f.work)} dari ${shown(f.provider)} selaku Pihak Kedua. ${narrative[kind]}` },
      ...(billing.length ? [{
        heading: "Rincian tagihan", text: `Total ${money(total)}${ppn}. Terbilang ${terbilang(total)} rupiah.`,
        columns: ["No.", "Dokumen", "Deskripsi", "Nominal"],
        rows: billing.map((row, i) => [String(i + 1), row.document, row.description, money(row.amount)]),
      }] : []),
    );
  } else if (monitoring || verification) {
    sections.push(
      { heading: "Penyedia barang dan/atau jasa", text: [f.provider, f.providerSigner, f.providerRole, f.address].filter(Boolean).join("\n") },
      {
        heading: monitoring ? "Hasil monitoring" : "Hasil verifikasi akhir",
        text: [narrative[kind], `Komitmen ${metricFor(kind)}: ${percentage(f.commitment)}`,
          monitoring ? `Progres pekerjaan: ${percentage(f.progress)}\nCapaian sementara ${metricFor(kind)}: ${percentage(f.interim)}` :
            `${metricFor(kind)} hasil verifikasi: ${percentage(f.final)}`,
          !monitoring && variance !== null ? variance === 0 ? "Capaian sama dengan komitmen." :
            `Capaian ${Math.abs(variance).toLocaleString("id-ID")} poin persentase ${variance > 0 ? "di atas" : "di bawah"} komitmen.` : "",
        ].filter(Boolean).join("\n"),
      },
    );
  } else {
    sections.push(
      { heading: "Para pihak", text: `Pihak Pertama: ${shown(f.customer)}.\nPihak Kedua: ${shown(f.provider)}.` },
      { heading: "Pelaksanaan dan hasil", text: `${narrative[kind]}\nObjek pekerjaan: ${shown(f.work)}.\nRincian pekerjaan: ${shown(f.details)}.\nCatatan dan bukti: ${shown(f.attachments)}` },
    );
  }
  const sourceTable=sourceTables[kind];
  if(sourceTable)sections.push({
    heading:sourceTable.heading,text:"Rincian sesuai hasil pemeriksaan dan dokumen pendukung.",
    columns:sourceTable.columns,rows:parseTable(f.tableRows,sourceTable.columns.length),
  });
  if(f.consultant)sections.push({heading:"Konsultan pengawas",text:[f.consultant,f.consultantSigner,f.consultantRole].filter(Boolean).join("\n")});
  if(f.additionalSigners)sections.push({heading:"Mengetahui dan menyetujui",text:f.additionalSigners});
  const provider = [f.provider, f.providerSigner, f.providerRole].filter(Boolean).join("\n");
  sections.push({
    heading: "Penanda tangan",
    text: `${shown(f.city)}, ${date(f.date)}`,
    columns: work || (!monitoring && !verification) ? ["Pihak Pertama", "Pihak Kedua"] : ["Penyedia Barang dan/atau Jasa"],
    rows: [work || (!monitoring && !verification) ? [[f.customer, f.division, f.customerSigner, f.customerRole].filter(Boolean).join("\n"), provider] : [provider]],
  });
  return { title: bastTemplates[kind].title, subtitle: `${project.code} · ${shown(f.work)}`, status: "DRAF", sections };
}

export function BastView({ project, data, setData, save, readonly, saving, onError }: {
  project: Project; data: BastData; setData: (data: BastData) => void; save: () => Promise<void>;
  readonly: boolean; saving: boolean; onError: (error: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("pekerjaan");
  const [category, setCategory] = useState<TemplateCategory>(() => categoryFor(kind));
  const draft = data.documents.find((item) => item.kind === kind) || blank(kind, project);
  const change = (item: BastDocument) => setData({ documents: [...data.documents.filter((document) => document.kind !== kind), item] });
  const setFields = (fields: Partial<Fields>) => change({ ...draft, fields: { ...draft.fields, ...fields } });
  const monitoring = kind === "monitoring" || kind === "monitoringTkdn";
  const verification = kind === "verifikasi" || kind === "capaianTkdn";
  const work = workKinds.includes(kind);
  const acknowledgment = kind === "laporan100" || kind === "onboarding";
  const percentageFields: [keyof Pick<Fields, "commitment" | "progress" | "interim" | "final">, string][] = monitoring ?
    [["commitment", `Komitmen ${metricFor(kind)} (%)`], ["progress", "Progres pekerjaan (%)"], ["interim", `Capaian sementara ${metricFor(kind)} (%)`]] :
    [["commitment", `Komitmen ${metricFor(kind)} (%)`], ["final", `${metricFor(kind)} hasil verifikasi (%)`]];
  const locked = readonly || saving;
  const sourceTable=sourceTables[kind];
  const tableRows=sourceTable?parseTable(draft.fields.tableRows,sourceTable.columns.length):[];
  const editTableRow=(row:number,column:number,value:string)=>{
    const updated=tableRows.map((cells,index)=>index===row?cells.map((cell,j)=>j===column?value:cell):cells);
    setFields({tableRows:updated.map(cells=>cells.join(" | ")).join("\n")});
  };
  return (
    <>
      <div className="panel pmo-toolbar">
        <Field label="BA Template — Kategori" value={category} options={(Object.keys(templateGroups) as TemplateCategory[]).map((name) => [name, name])}
          onChange={(value) => { const next = value as TemplateCategory; setCategory(next); setKind(templateGroups[next][0]); }} />
        <Field label="Jenis berita acara" value={kind} options={templateGroups[category].map((key) => [key, bastTemplates[key].label])}
          onChange={(value) => setKind(value as Kind)} />
        {!readonly && <>
          <button className="primary" disabled={saving} onClick={() => {
            if (data.documents.some((item) => item.kind === kind) &&
              !confirm(`Ganti draf ${bastTemplates[kind].label} yang sudah ada dengan dokumen baru?`)) return;
            change(blank(kind, project));
          }}>Tambah dokumen baru</button>
          <button className="secondary" disabled={saving} onClick={() => {
            if (!data.documents.some((item) => item.kind === kind) || confirm("Ganti draf templat ini dengan data contoh?"))
              change(sample(kind));
          }}>Muat contoh</button>
          <button className="primary" disabled={saving || !data.documents.length}
            onClick={() => save().catch((failure) => onError(failure.message))}>Simpan draf BAST</button>
        </>}
      </div>
      <DocumentWorkspace editor={
        <section className="panel pmo-section">
          <h2>Isi dokumen</h2>
          <div className="pmo-form-grid">
            {[...common, ...(work || !monitoring && !verification ? acceptance : [["address", "Alamat penyedia", "textarea"]] as typeof common)]
              .map(([key, label, type]) => <Field key={key} label={label} type={type} disabled={locked}
                maxLength={type === "textarea" ? 3000 : 250} value={draft.fields[key]} onChange={(value) => setFields({ [key]: value })} />)}
            {acknowledgment && <Field label="Rincian pelaksanaan, personel dan hasil pemeriksaan" type="textarea" value={draft.fields.details} disabled={locked} maxLength={3000} onChange={(details) => setFields({ details })} />}
            {(["ceklis","tescom","laporan100","progress100","parsial"] as Kind[]).includes(kind) && <><Field label="Konsultan pengawas" value={draft.fields.consultant} disabled={locked} onChange={(consultant) => setFields({ consultant })} /><Field label="Penanda tangan konsultan" value={draft.fields.consultantSigner} disabled={locked} onChange={(consultantSigner) => setFields({ consultantSigner })} /><Field label="Jabatan konsultan" value={draft.fields.consultantRole} disabled={locked} onChange={(consultantRole) => setFields({ consultantRole })} /></>}
            {!acknowledgment && !monitoring && !verification && <Field label="Uraian pelaksanaan dan hasil" type="textarea" maxLength={3000} value={draft.fields.details} disabled={locked} onChange={(details)=>setFields({details})} />}
            {(["sit","uat","golive"] as Kind[]).includes(kind)&&<Field label="Pihak yang mengetahui dan menyetujui" type="textarea" maxLength={3000} value={draft.fields.additionalSigners} disabled={locked} onChange={(additionalSigners)=>setFields({additionalSigners})}/>}
            {work ? <Field label="Pajak" value={draft.fields.ppn} disabled={locked}
              options={["Termasuk PPN", "Belum termasuk PPN", "Tanpa keterangan"].map((value) => [value, value])}
              onChange={(value) => setFields({ ppn: value as Fields["ppn"] })} /> :
              (monitoring || verification ? percentageFields : []).map(([key, label]) => <PercentageField label={label} key={`${kind}:${key}`}
                value={draft.fields[key]} disabled={locked} onChange={(value) => setFields({ [key]: value })} />)}
          </div>
          {sourceTable&&<div className="pmo-section">
            <h3>{sourceTable.heading}</h3>
            {tableRows.map((row,rowIndex)=><div key={rowIndex} className="pmo-action-card">
              {sourceTable.columns.map((column,columnIndex)=><Field key={columnIndex} label={column+" "+(rowIndex+1)} value={row[columnIndex]??""} disabled={locked} onChange={(value)=>editTableRow(rowIndex,columnIndex,value)}/>)}
              {!readonly&&<button className="secondary" disabled={saving} onClick={()=>setFields({tableRows:tableRows.filter((_,i)=>i!==rowIndex).map(cells=>cells.join(" | ")).join("\n")})}>Hapus baris</button>}
            </div>)}
            {!readonly&&<button className="secondary" disabled={saving||tableRows.length>=350} onClick={()=>setFields({tableRows:[...tableRows,sourceTable.columns.map(()=>"")].map(cells=>cells.join(" | ")).join("\n")})}>Tambah baris</button>}
          </div>}
          {work && <div className="pmo-section">
            <h3>Rincian tagihan</h3>
            {draft.billing.map((row, index) => {
              const edit = (patch: Partial<typeof row>) => change({
                ...draft, billing: draft.billing.map((item) => item.id === row.id ? { ...row, ...patch } : item),
              });
              return <div className="pmo-action-card" key={row.id}>
                <Field label={`Dokumen ${index + 1}`} value={row.document} disabled={locked} onChange={(document) => edit({ document })} />
                <Field label={`Deskripsi tagihan ${index + 1}`} value={row.description} disabled={locked} onChange={(description) => edit({ description })} />
                <Field label={`Nominal tagihan ${index + 1}`} type="number" value={row.amount} disabled={locked} onChange={(value) => {
                  const amount = Number(value);
                  if (Number.isSafeInteger(amount) && amount >= 0 && amount <= 999_999_999_999) edit({ amount });
                }} />
                {!readonly && <button className="secondary" disabled={saving}
                  onClick={() => change({ ...draft, billing: draft.billing.filter((item) => item.id !== row.id) })}>Hapus baris</button>}
              </div>;
            })}
            {!readonly && <button className="secondary" disabled={saving || draft.billing.length >= 50}
              onClick={() => change({
                ...draft, billing: [...draft.billing, { id: crypto.randomUUID(), document: "BAST Pekerjaan", description: "", amount: 0 }],
              })}>Tambah rincian</button>}
          </div>}
        </section>
      } preview={<PaperView paper={bastPaper(draft, project)} onError={onError} />} />
    </>
  );
}
