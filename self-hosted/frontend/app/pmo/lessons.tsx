"use client";
import { DocumentWorkspace } from "./document-workspace";
import { useEffect, useState } from "react";
import {
  lessonAnswers, lessonCode, lessonCounts, lessonFinalErrors, lessonSeed, lessonToday, moveLessonEntry, moveLessonQuestion,
  type LessonData, type LessonIndex, type LessonProject, type LessonRecord, type LessonStatus, type LessonWrite,
} from "../../../backend/src/lesson-learned";
import { api, labelDate, type User } from "./client";
import { Field, PaperView } from "./ui";
import type { Paper } from "./exports";

export function LessonsPage({ user, onDirty }: { user: User; onDirty: (value: boolean) => void }) {
  const [index, setIndex] = useState<LessonIndex>();
  const [editor, setEditor] = useState<{ id: string; data: LessonData; record?: LessonRecord }>();
  const [structure, setStructure] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canEdit = user.role !== "viewer" && user.access_group?.edit !== false;
  const canFinalize = canEdit && user.access_group?.approve !== false;
  useEffect(() => {
    let active = true;
    api("/lessons").then((value) => { if (active) setIndex(value); })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);
  const mark = (value: boolean) => { setDirty(value); onDirty(value); };
  const safelyLeave = () => !dirty || confirm("Tinggalkan perubahan Lesson Learned yang belum disimpan?");
  const clear = () => { setError(""); setNotice(""); setStructure(false); mark(false); };
  async function open(id: string) {
    if (!safelyLeave()) return;
    setBusy(true);
    try {
      const record: LessonRecord = await api(`/lessons/${id}`);
      setEditor({ id, data: record.data, record }); clear();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  function create() {
    if (!safelyLeave()) return;
    const project = index?.projects[0];
    if (!project) return;
    setEditor({ id: crypto.randomUUID(), data: {
      projectId: project.id, projectName: project.name, preparedByName: user.name, projectManagerName: project.pm,
      documentDate: lessonToday(), categories: lessonSeed(), description: "",
    } });
    clear();
  }
  function update(data: Partial<LessonData>) {
    if (!editor) return;
    setEditor({ ...editor, data: { ...editor.data, ...data } });
    setNotice(""); mark(true);
  }
  async function save(status: LessonStatus) {
    if (!editor) return;
    if (status === "FINAL" && !confirm("Finalisasi Lesson Learned dan simpan sebagai arsip?")) return;
    setBusy(true); setError(""); setNotice("");
    const body: LessonWrite = { expectedVersion: editor.record?.version ?? 0, requestId: crypto.randomUUID(), status, data: editor.data };
    try {
      const record: LessonRecord = await api(`/lessons/${editor.id}`, { method: "PUT", body: JSON.stringify(body) });
      setEditor({ id: record.id, data: record.data, record });
      const { projectId, projectName, preparedByName, documentDate } = record.data;
      setIndex((value) => value && ({ ...value, records: [{
        id: record.id, status: record.status, updatedAt: record.updatedAt, finalizedAt: record.finalizedAt,
        projectId, projectName, preparedByName, documentDate,
      }, ...value.records.filter((row) => row.id !== record.id)] }));
      mark(false); setNotice(status === "FINAL" ? "Dokumen final tersimpan di arsip." : "Draf tersimpan.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const final = editor?.record?.status === "FINAL";
  const locked = !canEdit || final || busy;
  return <>
    <div className="page-heading">
      <div><h1>Lesson Learned</h1><p>Checklist dan pembelajaran dari proyek.</p></div>
      {canEdit && <button className="primary" disabled={busy || !index?.projects.length} onClick={create}>Lesson Learned baru</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="pmo-save-status" role="status">{notice}</p>}
    {editor ? <>
      <div className="pmo-toolbar">
        <button className="secondary" disabled={busy} onClick={() => { if (safelyLeave()) { setEditor(undefined); clear(); } }}>Kembali ke arsip</button>
        <span className="pmo-chip">{final ? "Final" : "Draf"}</span>
        {canEdit && !final && <button className="secondary" disabled={busy} aria-pressed={structure} onClick={() => setStructure(!structure)}>Ubah struktur checklist</button>}
      </div>
      <DocumentWorkspace editor={
        <LessonEditor data={editor.data} disabled={Boolean(locked)} structure={structure} projects={index?.projects ?? []}
          saved={Boolean(editor.record)} update={update} />
      } preview={
        <PaperView paper={lessonPaper(editor.data, Boolean(final))} onError={setError} allowPrint />
      } />
      {canEdit && !final && <div className="panel pmo-section lesson-actions">
        {lessonFinalErrors(editor.data).length > 0 && <ul>{lessonFinalErrors(editor.data).map((message) => <li key={message}>{message}</li>)}</ul>}
        <div className="pmo-actions">
          <button className="secondary" disabled={busy} onClick={() => save("DRAFT")}>Simpan draf</button>
          {canFinalize && <button className="primary" disabled={busy || lessonFinalErrors(editor.data).length > 0} onClick={() => save("FINAL")}>Finalisasi</button>}
        </div>
      </div>}
    </> : <section className="panel pmo-section">
      <h2>Arsip Lesson Learned</h2>
      {!index ? <p role="status">{error ? "Arsip tidak dapat dimuat." : "Memuat arsip…"}</p> : index.records.length === 0 ? <p>Belum ada dokumen.</p> :
        <div className="table-scroll"><table><thead><tr><th>Proyek</th><th>Penyusun</th><th>Tanggal</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>{index.records.map((record) => <tr key={record.id}>
            <td>{record.projectName}</td><td>{record.preparedByName}</td><td>{record.documentDate ? labelDate(record.documentDate) : "—"}</td>
            <td><span className="pmo-chip">{record.status === "FINAL" ? "Final" : "Draf"}</span></td>
            <td><button className="secondary" disabled={busy} onClick={() => open(record.id)}>Buka</button></td>
          </tr>)}</tbody></table></div>}
    </section>}
  </>;
}

function LessonEditor({ data, disabled, structure, projects, saved, update }: {
  data: LessonData; disabled: boolean; structure: boolean; projects: LessonProject[]; saved: boolean;
  update: (data: Partial<LessonData>) => void;
}) {
  const counts = lessonCounts(data.categories);
  const setCategory = (id: string, patch: Partial<LessonData["categories"][number]>) =>
    update({ categories: data.categories.map((row) => row.id === id ? { ...row, ...patch } : row) });
  return <section className="panel pmo-section lesson-editor">
    <h2>Informasi dokumen</h2>
    <Field label="Proyek" value={data.projectId} disabled={disabled || saved} options={projects.map((project) => [project.id, project.name])}
      onChange={(id) => {
        const project = projects.find((item) => item.id === id);
        if (project) update({ projectId: id, projectName: project.name, projectManagerName: project.pm });
      }} />
    <Field label="Nama proyek" value={data.projectName} disabled={disabled} maxLength={220} onChange={(projectName) => update({ projectName })} />
    <div className="pmo-form-grid">
      <Field label="Penyusun" value={data.preparedByName} disabled={disabled} maxLength={160} onChange={(preparedByName) => update({ preparedByName })} />
      <Field label="Project Manager" value={data.projectManagerName} disabled={disabled} maxLength={160} onChange={(projectManagerName) => update({ projectManagerName })} />
    </div>
    <Field label="Tanggal dokumen" type="date" value={data.documentDate} disabled={disabled} onChange={(documentDate) => update({ documentDate })} />
    <h2>Checklist</h2>
    <p>{counts.answered}/{counts.total} terisi · {counts.YES} Ya · {counts.NO} Tidak · {counts.NA} N/A</p>
    {data.categories.map((category, index) => <details className="lesson-category" key={category.id}>
      <summary>{category.name} · {lessonCounts([category]).answered}/{category.items.length}</summary>
      {structure && !disabled && <div className="pmo-actions">
        <Field label="Nama kategori" value={category.name} maxLength={160} onChange={(name) => setCategory(category.id, { name })} />
        <button className="secondary" disabled={index === 0} onClick={() => update({ categories: moveLessonEntry(data.categories, index, index - 1) })}>Naikkan</button>
        <button className="secondary" disabled={index === data.categories.length - 1} onClick={() => update({ categories: moveLessonEntry(data.categories, index, index + 1) })}>Turunkan</button>
        <button className="secondary" onClick={() => {
          if (confirm("Hapus kategori dan semua pertanyaannya?"))
            update({ categories: data.categories.filter((item) => item.id !== category.id) });
        }}>Hapus kategori</button>
      </div>}
      <ol>{category.items.map((item, row) => {
        const changeItem = (patch: Partial<typeof item>) => setCategory(category.id, {
          items: category.items.map((question) => item.id === question.id ? { ...question, ...patch } : question),
        });
        return <li key={item.id}>
          {structure && !disabled ?
            <Field label="Pertanyaan" value={item.prompt} maxLength={1500} onChange={(prompt) => changeItem({ prompt, answer: null })} /> : <p>{item.prompt}</p>}
          <Field label="Jawaban" value={item.answer ?? ""} disabled={disabled} options={[["", "Belum terisi"], ...lessonAnswers.map(([value, label]): [string, string] => [value, label])]}
            onChange={(answer) => changeItem({ answer: (answer || null) as typeof item.answer })} />
          {structure && !disabled && <div className="pmo-actions">
            <button className="secondary" disabled={row === 0} onClick={() => setCategory(category.id, { items: moveLessonEntry(category.items, row, row - 1) })}>Naikkan</button>
            <button className="secondary" disabled={row === category.items.length - 1} onClick={() => setCategory(category.id, { items: moveLessonEntry(category.items, row, row + 1) })}>Turunkan</button>
            <button className="secondary" onClick={() => {
              if (confirm("Hapus pertanyaan ini?")) setCategory(category.id, { items: category.items.filter((question) => question.id !== item.id) });
            }}>Hapus</button>
            {data.categories.length > 1 && <Field label="Pindah ke kategori" value="" options={[["", "Pilih kategori"],
              ...data.categories.filter((entry) => entry.id !== category.id).map(({ id, name }): [string, string] => [id, name])]}
              onChange={(target) => target && update({ categories: moveLessonQuestion(data.categories, category.id, target, item.id) })} />}
          </div>}
        </li>;
      })}</ol>
      {structure && !disabled && <button className="secondary" disabled={counts.total >= 300}
        onClick={() => setCategory(category.id, { items: [...category.items, { id: crypto.randomUUID(), prompt: "Pertanyaan baru", answer: null }] })}>Tambah pertanyaan</button>}
    </details>)}
    {structure && !disabled && <button className="secondary" disabled={data.categories.length >= 100} onClick={() =>
      update({ categories: [...data.categories, { id: crypto.randomUUID(), name: "Kategori baru", items: [] }] })}>Tambah kategori</button>}
    <Field label="Deskripsi pembelajaran" type="textarea" maxLength={24000} value={data.description} disabled={disabled} onChange={(description) => update({ description })} />
  </section>;
}

function lessonPaper(data: LessonData, final: boolean): Paper {
  let row = 0;
  return {
    title: "Project Lessons-Learned Checklist",
    subtitle: `${lessonCode} · ${data.projectName}`,
    status: final ? "FINAL" : "DRAF",
    sections: [
      { heading: "Identitas proyek", text: `Penyusun: ${data.preparedByName}\nProject Manager: ${data.projectManagerName}\nTanggal: ${data.documentDate ? labelDate(data.documentDate) : "—"}` },
      ...data.categories.map((category) => ({ heading: category.name, columns: ["No.", "Lesson Learned", "Yes", "No", "N/A"],
        rows: category.items.map(({ prompt, answer }) => [String(++row), prompt, ...lessonAnswers.map(([value]) => value === answer ? "X" : "")]) })),
      { heading: "Project Lessons-Learned Description", text: data.description || "—" },
    ],
  };
}
