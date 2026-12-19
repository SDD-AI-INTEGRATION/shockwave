"use client";
import { DocumentWorkspace } from "./document-workspace";
import { useState } from "react";
import {
  bastDocumentSchema, bastKinds, bastTemplates, terbilang, type BastDocument, type BastData,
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
type PreviewTemplate = "existing" | "software" | "infrastructure" | "managed-service";
type SoftwareKind = "fsd" | "sit" | "uat" | "go-live" | "pir";
const softwareKinds: [SoftwareKind, string][] = [["fsd", "BA FSD"], ["sit", "BA SIT"], ["uat", "BA UAT"], ["go-live", "BA Go Live"], ["pir", "BA PIR"]];
const softwareTitles: Record<SoftwareKind, string> = {
  fsd: "FUNCTIONAL SPECIFICATION DOCUMENT / FSD", sit: "SYSTEM INTEGRATION TEST / SIT",
  uat: "USER ACCEPTANCE TEST / UAT", "go-live": "GO LIVE", pir: "POST IMPLEMENTATION REVIEW (PIR)",
};
function softwarePaper(draft: BastDocument, project: Project, template: SoftwareKind): Paper {
  const f = draft.fields;
  const name = shown(f.work || project.name);
  const customer = shown(f.customer || project.customer);
  const provider = shown(f.provider);
  const statements: Record<SoftwareKind, string> = {
    fsd: `PIHAK KEDUA telah menyelesaikan dan menyerahkan dokumen FSD untuk ${name}. PIHAK PERTAMA telah menerima dan memeriksa dokumen FSD sesuai kebutuhan.`,
    sit: `Pada tanggal tersebut telah dilakukan System Integration Test (SIT) untuk ${name}. Hasil pengujian dicatat dalam lampiran.`,
    uat: `PIHAK PERTAMA dan PIHAK KEDUA menyatakan telah dilakukan User Acceptance Test (UAT) untuk ${name}. Hasil pengujian dicatat dalam lampiran.`,
    "go-live": `PIHAK PERTAMA dan PIHAK KEDUA menyatakan ${name} telah memenuhi kebutuhan dan dipromosikan ke lingkungan production.`,
    pir: `PIHAK PERTAMA dan PIHAK KEDUA menyatakan ${name} telah berjalan dengan baik berdasarkan hasil Post Implementation Review (PIR).`,
  };
  return { title: `BERITA ACARA ${softwareTitles[template]}`, subtitle: `${project.code} · ${name}`, status: "DRAF", sections: [
    { heading: "Dasar pekerjaan", text: `SPK: ${shown(f.spk)} · ${date(f.spkDate)}\nPKS: ${shown(f.pks)} · ${date(f.pksDate)}\nNama proyek: ${name}` },
    { heading: "Para pihak", text: `Pada ${date(f.date)} di ${shown(f.city)}, para pihak yang bertanda tangan:\nPIHAK PERTAMA: ${customer}, ${shown(f.customerSigner)} (${shown(f.customerRole)}).\nPIHAK KEDUA: ${provider}, ${shown(f.providerSigner)} (${shown(f.providerRole)}).` },
    { heading: "Pernyataan", text: statements[template] },
    ...(f.attachments ? [{ heading: "Lampiran", text: f.attachments }] : []),
    { heading: "Penutup", text: "Berita acara ini berlaku setelah ditandatangani oleh wakil sah masing-masing pihak." },
    { heading: "Tanda tangan", text: `${shown(f.city)}, ${date(f.date)}`, columns: ["PIHAK PERTAMA", "PIHAK KEDUA"], rows: [[`${customer}\n${shown(f.customerSigner)}\n${shown(f.customerRole)}`, `${provider}\n${shown(f.providerSigner)}\n${shown(f.providerRole)}`]] },
  ] };
}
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
  const work = kind === "pekerjaan";
  const monitoring = kind === "monitoring";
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
      { heading: "Pernyataan serah terima", text: `${shown(f.customer)} selaku Pihak Pertama menerima hasil pekerjaan ${shown(f.work)} dari ${shown(f.provider)} selaku Pihak Kedua.` },
      {
        heading: "Rincian tagihan", text: `Total ${money(total)}${ppn}. Terbilang ${terbilang(total)} rupiah.`,
        columns: ["No.", "Dokumen", "Deskripsi", "Nominal"],
        rows: billing.map((row, i) => [String(i + 1), row.document, row.description, money(row.amount)]),
      },
    );
  } else {
    sections.push(
      { heading: "Penyedia barang dan/atau jasa", text: [f.provider, f.providerSigner, f.providerRole, f.address].filter(Boolean).join("\n") },
      {
        heading: monitoring ? "Hasil monitoring" : "Hasil verifikasi akhir",
        text: [`Komitmen PDN: ${percentage(f.commitment)}`,
          monitoring ? `Progres pekerjaan: ${percentage(f.progress)}\nCapaian sementara: ${percentage(f.interim)}` :
            `PDN hasil verifikasi: ${percentage(f.final)}`,
          !monitoring && variance !== null ? variance === 0 ? "Capaian sama dengan komitmen." :
            `Capaian ${Math.abs(variance).toLocaleString("id-ID")} poin persentase ${variance > 0 ? "di atas" : "di bawah"} komitmen.` : "",
        ].filter(Boolean).join("\n"),
      },
    );
  }
  const provider = [f.provider, f.providerSigner, f.providerRole].filter(Boolean).join("\n");
  sections.push({
    heading: "Penanda tangan",
    text: `${shown(f.city)}, ${date(f.date)}`,
    columns: work ? ["Pihak Pertama", "Pihak Kedua"] : ["Penyedia Barang dan/atau Jasa"],
    rows: [work ? [[f.customer, f.division, f.customerSigner, f.customerRole].filter(Boolean).join("\n"), provider] : [provider]],
  });
  return { title: bastTemplates[kind].title, subtitle: `${project.code} · ${shown(f.work)}`, status: "DRAF", sections };
}

export function BastView({ project, data, setData, save, readonly, saving, onError }: {
  project: Project; data: BastData; setData: (data: BastData) => void; save: () => Promise<void>;
  readonly: boolean; saving: boolean; onError: (error: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("pekerjaan");
  const [previewTemplate, setPreviewTemplate] = useState<PreviewTemplate>("existing");
  const [softwareKind, setSoftwareKind] = useState<SoftwareKind>("fsd");
  const draft = data.documents.find((item) => item.kind === kind) || blank(kind, project);
  const change = (item: BastDocument) => setData({ documents: [...data.documents.filter((document) => document.kind !== kind), item] });
  const setFields = (fields: Partial<Fields>) => change({ ...draft, fields: { ...draft.fields, ...fields } });
  const percentageFields: [keyof Pick<Fields, "commitment" | "progress" | "interim" | "final">, string][] = kind === "monitoring" ?
    [["commitment", "Komitmen PDN (%)"], ["progress", "Progres pekerjaan (%)"], ["interim", "Capaian sementara (%)"]] :
    [["commitment", "Komitmen PDN (%)"], ["final", "PDN hasil verifikasi (%)"]];
  const locked = readonly || saving;
  return (
    <>
      <div className="panel pmo-toolbar">
        <Field label="Templat BAST" value={kind} options={bastKinds.map((key) => [key, bastTemplates[key].label])}
          onChange={(value) => setKind(value as Kind)} />
        <Field label="Template pratinjau" value={previewTemplate} options={[
          ["existing", "BAST saat ini"], ["software", "BA Template Software"],
          ["infrastructure", "BA Template Infrastructure"], ["managed-service", "BA Template Managed Service"],
        ]} onChange={(value) => setPreviewTemplate(value as PreviewTemplate)} />
        {previewTemplate === "software" && <Field label="Jenis BA Software" value={softwareKind}
          options={softwareKinds} onChange={(value) => setSoftwareKind(value as SoftwareKind)} />}
        {!readonly && <>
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
            {[...common, ...(kind === "pekerjaan" ? acceptance : [["address", "Alamat penyedia", "textarea"]] as typeof common)]
              .map(([key, label, type]) => <Field key={key} label={label} type={type} disabled={locked}
                maxLength={type === "textarea" ? 3000 : 250} value={draft.fields[key]} onChange={(value) => setFields({ [key]: value })} />)}
            {kind === "pekerjaan" ? <Field label="Pajak" value={draft.fields.ppn} disabled={locked}
              options={["Termasuk PPN", "Belum termasuk PPN", "Tanpa keterangan"].map((value) => [value, value])}
              onChange={(value) => setFields({ ppn: value as Fields["ppn"] })} /> :
              percentageFields.map(([key, label]) => <PercentageField label={label} key={`${kind}:${key}`}
                value={draft.fields[key]} disabled={locked} onChange={(value) => setFields({ [key]: value })} />)}
          </div>
          {kind === "pekerjaan" && <div className="pmo-section">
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
      } preview={previewTemplate === "infrastructure" || previewTemplate === "managed-service" ?
        <section className="panel pmo-preview" role="status">
          <h2>{previewTemplate === "infrastructure" ? "BA Template Infrastructure" : "BA Template Managed Service"}</h2>
          <p>Template pratinjau akan disiapkan setelah format dokumennya ditentukan.</p>
        </section> : <PaperView paper={previewTemplate === "software" ? softwarePaper(draft, project, softwareKind) : bastPaper(draft, project)} onError={onError} />} />
    </>
  );
}
