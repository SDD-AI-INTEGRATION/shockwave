"use client";
import { canEdit } from "./client";
import { useEffect, useState } from "react";
import { Download, Save, Upload } from "lucide-react";
import {
  type Operations,
  type ModuleKind,
  type Risk,
  type Assignment,
  type Mom,
  operationsSchema,
} from "../../../backend/src/pmo-models";
import { api, type Project, type User, money } from "./client";
import { BrandingPanel } from "./document-branding";
import { CorporateMeetings } from "./meetings";
import { OperationsView } from "./operations";
import { AssignmentsView, MomView, RisksView } from "./documents";
import { Field } from "./ui";
import { exportProjects, projectImportTemplate, readProjectWorkbook } from "./exports";
import { ProjectAssistant } from "./assistant";
import {DocumentCenter} from './document-center';
import { ChangeRequestsView, ClosureView, FinanceView } from "./project-views";
import { BastView } from "./bast";
import type { BastData } from "../../../backend/src/bast-model";
import { mayUse } from "../../../backend/src/menu-access";
const projectPages: Record<string, string> = {
  "Change Request": "Perubahan scope, timeline, biaya, dan PIC beserta riwayat baseline.",
  "Keuangan & Termin": "Nilai kontrak, termin penagihan, BAST, invoice, dan pembayaran.",
  "Penutupan Proyek": "Checklist penutupan, serah terima, dan lessons learned.",
};
export const pmoPages = [
  "Corporate Meeting",
  "PM Assignment",
  "Risk Register",
  "WBS",
  "Timeline WBS",
  "Laporan",
  "MOM",
  "BAST",
  "Dokumen & OCR",
  ...Object.keys(projectPages),
];
type RiskData = { prepared: string; date: string; risks: Risk[] };
type ModuleData =
  Operations | RiskData | { letters: Assignment[] } | { documents: Mom[] } | BastData;
export function PmoSuite({
  page,
  projects,
  user,
  onUpdated,
  onDirty,
}: {
  page: string;
  projects: Project[];
  user: User;
  onUpdated: () => Promise<void>;
  onDirty: (v: boolean) => void;
}) {
  const [projectId, setProjectId] = useState(projects[0]?.id || ""),
    [dirty, setDirty] = useState(false);
  const mark = (value: boolean) => {
    setDirty(value);
    onDirty(value);
  };
  const project = projects.find((p) => p.id === projectId) || projects[0];
  if (page === "Corporate Meeting")
    return (
      <CorporateMeetings projects={projects} user={user} onDirty={onDirty} />
    );
  const kind: ModuleKind = ["WBS", "Timeline WBS", "Laporan"].includes(page)
    ? "operations"
    : page === "Risk Register"
      ? "risks"
      : page === "PM Assignment"
        ? "assignments"
        : page === "BAST" ? "bast" : "mom";
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">
            PMO / {kind === "operations" || projectPages[page] ? "OPERATIONS" : "GOVERNANCE"}
          </div>
          <h1>{page}</h1>
          <p>
            {projectPages[page] ||
              (kind === "operations"
                ? "WBS, jadwal, dan realisasi menggunakan satu sumber data proyek."
                : "Dokumen dan catatan tersimpan sesuai akses proyek Anda.")}
          </p>
        </div>
        <Field
          label="Proyek aktif"
          value={project?.id || ""}
          options={projects.map((p) => [p.id, `${p.code} · ${p.name}`])}
          onChange={(v) => {
            if (
              !dirty ||
              confirm(
                "Ganti proyek dan tinggalkan perubahan yang belum disimpan?",
              )
            ) {
              setProjectId(v);
              mark(false);
            }
          }}
        />
      </div>
      {!project ? (
        <div className="panel pmo-empty">
          Buat proyek terlebih dahulu melalui menu Proyek.
        </div>
      ) : (
        <>
          {page === "Keuangan & Termin" ? (
            <FinanceView key={project.id} project={project} user={user} />
          ) : page === "Change Request" ? (
            <ChangeRequestsView key={project.id} project={project} user={user} />
          ) : page === "Penutupan Proyek" ? (
            <ClosureView key={project.id} project={project} user={user} onUpdated={onUpdated} />
          ) : page==='Dokumen & OCR'?<DocumentCenter key={project.id} project={project} user={user}/>:<>
          {(!user.access_group || user.access_group.menus.includes("assistant")) && kind !== "bast" && <ProjectAssistant key={project.id} project={project} />}
          <BrandingPanel key={kind} scope={kind} editable={canEdit(user)}>
          <ProjectModule
            key={`${project.id}:${kind}`}
            project={project}
            kind={kind}
            page={page}
            user={user}
            onUpdated={onUpdated}
            onDirty={mark}
          />
          </BrandingPanel>
          </>}
        </>
      )}
    </>
  );
}
function ProjectModule({
  project,
  kind,
  page,
  user,
  onUpdated,
  onDirty,
}: {
  project: Project;
  kind: ModuleKind;
  page: string;
  user: User;
  onUpdated: () => Promise<void>;
  onDirty: (v: boolean) => void;
}) {
  // Each module has its own validated schema at the API boundary.
  const [data, setSaved] = useState<ModuleData | null>(null),
    [version, setVersion] = useState(0),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(false),
    [message, setMessage] = useState(""),
    [saving, setSaving] = useState(false);
  const mark = (v: boolean) => {
    setDirty(v);
    onDirty(v);
  };
  useEffect(() => {
    let active = true;
    api(`/projects/${project.id}/modules/${kind}`)
      .then((result) => {
        if (active) {
          setSaved(result.data);
          setVersion(result.version);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      onDirty(false);
    };
  }, [project.id, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    onDirty(dirty);
  }, [page, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const setData = (value: ModuleData) => {
    setSaved(value);
    mark(true);
    setMessage("");
  };
  async function save(value: ModuleData = data!, publish?: string) {
    setSaving(true);
    setError("");
    try {
      if (kind === "operations") {
        const parsed = operationsSchema.safeParse(value);
        if (!parsed.success)
          throw new Error(parsed.error.issues.map((i) => i.message).join(" "));
      }
      const result = await api(`/projects/${project.id}/modules/${kind}`, {
        method: "PUT",
        body: JSON.stringify({ version, data: value, publish }),
      });
      setSaved(result.data);
      setVersion(result.version);
      setConflict(false);
      mark(false);
      setMessage("Perubahan tersimpan di server.");
      await onUpdated();
      return result.data;
    } catch (e) {
      if ((e as { status?: number }).status === 409) setConflict(true);
      setError((e as Error).message);
      throw e;
    } finally {
      setSaving(false);
    }
  }
  async function reload() {
    setSaving(true);
    try {
      const result = await api(`/projects/${project.id}/modules/${kind}`);
      setSaved(result.data);
      setVersion(result.version);
      setConflict(false);
      setError("");
      setMessage("Versi tersimpan telah dimuat.");
      mark(false);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }
  if (!data)
    return (
      <div className="panel pmo-empty">{error || "Memuat data proyek…"}</div>
    );
  const readonly = !canEdit(user);
  return (
    <>
      <div className="pmo-save-status" role="status">
        <span>
          {dirty
            ? "● Perubahan belum disimpan"
            : message || `Versi ${version} · Data tersimpan di server`}
        </span>
        {readonly && <span>Akses hanya baca</span>}
      </div>
      {error && kind !== "operations" && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {kind === "operations" ? (
        <OperationsView
          project={project}
          data={data as Operations}
          setData={setData}
          save={save}
          readonly={readonly}
          tab={page}
          user={user}
          error={error}
          setError={setError}
          saving={saving}
        />
      ) : kind === "risks" ? (
        <RisksView
          project={project}
          data={data as RiskData}
          setData={setData}
          save={() => save()}
          reload={reload}
          readonly={readonly}
          dirty={dirty}
          saving={saving}
          conflict={conflict}
          onError={setError}
        />
      ) : kind === "assignments" ? (
        <AssignmentsView
          project={project}
          data={data as { letters: Assignment[] }}
          save={save}
          readonly={readonly}
          canIssue={user.access_group?.approve !== false}
          saving={saving}
          dirty={dirty}
          onError={setError}
          markDirty={mark}
        />
      ) : kind === "bast" ? (
        <BastView project={project} data={data as BastData} setData={setData} save={() => save()}
          readonly={readonly} saving={saving} onError={setError} />
      ) : (
        <MomView
          project={project}
          data={data as { documents: Mom[] }}
          save={save}
          readonly={readonly}
          onError={setError}
          markDirty={() => mark(true)}
        />
      )}
    </>
  );
}
export function PortfolioTools({
  projects,
  filtered,
  user,
  pillars,
  onPillars,
  onUpdated,
}: {
  projects: Project[];
  filtered: Project[];
  user: User;
  pillars: string[];
  onPillars: (values: string[]) => void;
  onUpdated: () => Promise<void>;
}) {
  const [selected, setSelected] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [workbook, setWorkbook] = useState<Awaited<ReturnType<typeof readProjectWorkbook>>>([]),
    [importMessage, setImportMessage] = useState("");
  const financial = mayUse(user.access_group, "finance");
  const p = projects.find((p) => p.id === selected),
    forecast = projects.reduce(
      (s, p) => s + Number(p.revenue_forecast || 0),
      0,
    ),
    actual = projects.reduce((s, p) => s + Number(p.revenue_actual || 0), 0);
  return (
    <div className="pmo-portfolio">
      {financial && <div className="pmo-metrics">
        <div className="panel">
          <span>Prognosa pendapatan</span>
          <strong>{money(forecast)}</strong>
        </div>
        <div className="panel">
          <span>Realisasi pendapatan</span>
          <strong>{money(actual)}</strong>
          <small>
            {forecast ? ((actual / forecast) * 100).toFixed(1) : 0}% dari
            prognosa
          </small>
        </div>
      </div>}
      <div className="panel pmo-toolbar">
        <div className="pmo-actions" role="group" aria-label="Filter pilar">
          {Array.from(new Set(projects.map((project) => project.pillar).filter((value): value is string => Boolean(value))))
            .sort((a, b) => a.localeCompare(b, "id"))
            .map((value) => <button className="secondary project-pillar-chip" key={value} aria-pressed={pillars.includes(value)}
              onClick={() => onPillars(pillars.includes(value) ? pillars.filter((item) => item !== value) : [...pillars, value])}>{value}</button>)}
        </div>
        <button
          className="secondary"
          onClick={() =>
            exportProjects(filtered).catch((e) => setError(e.message))
          }
        >
          <Download size={15} /> Ekspor Excel
        </button>
        {user.role === "admin" && <>
          <button className="secondary" onClick={() => projectImportTemplate().catch((failure) => setError(failure.message))}>
            <Download size={15} /> Template impor
          </button>
          <label className="secondary pmo-file">
            <Upload size={15} /> Buka workbook proyek
            <input type="file" aria-label="Pilih workbook proyek" accept=".xlsx" disabled={busy}
              onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                setError("");
                setImportMessage("");
                setWorkbook([]);
                setBusy(true);
                try {
                  setWorkbook(await readProjectWorkbook(file));
                } catch (failure) {
                  setError((failure as Error).message);
                } finally {
                  setBusy(false);
                }
              }} />
          </label>
        </>}
      </div>
      {workbook.length > 0 && <section className="panel pmo-section">
        <h2>Pratinjau impor proyek</h2>
        <p>{workbook.length} baris siap diperiksa. Impor membuat proyek baru dengan akunmu sebagai PM awal.</p>
        <ul className="pmo-plain-list">{workbook.slice(0, 10).map((row, index) =>
          <li key={index}>{row.code || "Kode kosong"} · {row.name || "Nama kosong"}</li>,
        )}</ul>
        {workbook.length > 10 && <p className="pmo-hint">Menampilkan 10 dari {workbook.length} baris.</p>}
        <div className="pmo-actions">
          <button className="secondary" disabled={busy} onClick={() => setWorkbook([])}>Batal</button>
          <button className="primary" disabled={busy} onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const result = await api("/projects/import", { method: "POST", body: JSON.stringify({ projects: workbook }) });
              setWorkbook([]);
              setImportMessage(`${result.imported} proyek berhasil diimpor.`);
              await onUpdated();
            } catch (failure) {
              setError((failure as Error).message);
            } finally {
              setBusy(false);
            }
          }}>Impor {workbook.length} proyek</button>
        </div>
      </section>}
      {importMessage && <p role="status">{importMessage}</p>}
      {canEdit(user) && (
        <details className="panel pmo-section">
          <summary>{financial ? "Kelola pilar dan pendapatan proyek" : "Kelola pilar proyek"}</summary>
          <p>Data dimasukkan oleh PMO. Integrasi SIMPRO belum dikonfigurasi.</p>
          <Field
            label="Proyek untuk metadata"
            value={selected}
            onChange={setSelected}
            options={[
              ["", "Pilih proyek"],
              ...projects.map((p) => [p.id, p.name] as [string, string]),
            ]}
          />
          {p && (
            <MetadataEditor
              key={p.id + String(p.revenue_actual) + p.pillar}
              project={p}
              financial={financial}
              busy={busy}
              onSave={async (data) => {
                setBusy(true);
                try {
                  await api(`/projects/${p.id}/metadata`, {
                    method: "PATCH",
                    body: JSON.stringify(data),
                  });
                  setError("");
                  await onUpdated();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
        </details>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
function MetadataEditor({
  project: p,
  onSave,
  busy,
  financial,
}: {
  project: Project;
  onSave: (data: unknown) => Promise<void>;
  busy: boolean;
  financial: boolean;
}) {
  const [data, setData] = useState({
    pillar: p.pillar || "",
    sub_pillar: p.sub_pillar || "",
    revenue_forecast: Number(p.revenue_forecast) || 0,
    revenue_actual: Number(p.revenue_actual) || 0,
    sales_contact: p.sales_contact ?? "",
    resource_count: p.resource_count == null ? "" : String(p.resource_count),
    billing_terms: p.billing_terms ?? "",
    contract_notes: p.contract_notes ?? "",
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const { pillar, sub_pillar, sales_contact, resource_count, ...finance } = data;
        const common = { pillar, sub_pillar, sales_contact, resource_count: resource_count ? Number(resource_count) : null };
        void onSave(financial ? { ...common, ...finance } : common);
      }}
    >
      <div className="pmo-form-grid">
        <Field
          label="Pilar"
          value={data.pillar}
          maxLength={100}
          onChange={(v) => setData({ ...data, pillar: v })}
        />
        <Field
          label="Sub pilar"
          value={data.sub_pillar}
          maxLength={100}
          onChange={(v) => setData({ ...data, sub_pillar: v })}
        />
        <Field label="Sales" value={data.sales_contact} maxLength={150} onChange={(sales_contact) => setData({ ...data, sales_contact })} />
        <Field label="Jumlah sumber daya" type="number" value={data.resource_count} onChange={(resource_count) => setData({ ...data, resource_count })} />
        {financial && <>
        <Field label="Ketentuan penagihan" value={data.billing_terms} type="textarea" maxLength={2000} onChange={(billing_terms) => setData({ ...data, billing_terms })} />
        <Field label="Catatan SPK/PKS" value={data.contract_notes} type="textarea" maxLength={2000} onChange={(contract_notes) => setData({ ...data, contract_notes })} />
        <Field
          label="Prognosa (Rp)"
          type="number"
          value={data.revenue_forecast}
          onChange={(v) => setData({ ...data, revenue_forecast: Number(v) })}
        />
        <Field
          label="Realisasi (Rp)"
          type="number"
          value={data.revenue_actual}
          onChange={(v) => setData({ ...data, revenue_actual: Number(v) })}
        /></>}
      </div>
      <button className="primary" disabled={busy}>
        <Save size={15} /> Simpan metadata
      </button>
    </form>
  );
}
