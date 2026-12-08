"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { money, type Project } from "./client";

const states = [
  ["all", "Semua"], ["active", "Aktif"], ["completed", "Selesai"],
  ["planning", "Perencanaan"], ["at_risk", "Perlu perhatian"],
] as const;
const columns = [
  ["name", "Proyek"], ["pillar", "Pilar"], ["customer", "Pelanggan"],
  ["manager_name", "PM"], ["end_date", "Berakhir"], ["revenue_actual", "Pendapatan"], ["status", "Status"],
] as const;
export type ProjectSort = typeof columns[number][0];
const colors = ["#138b82", "#8054e9", "#3156e4", "#dba859", "#d071a0"];
const month = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });

function amount(value: Project["revenue_actual"]) {
  return value == null ? "—" : money(value);
}
function percentage(actual: number, forecast: number) {
  return forecast > 0 ? Math.round(actual * 100 / forecast) : null;
}

export function ProjectWorkspace({
  projects, rows, resultCount, page, lastPage, onPage, financial, filter, onFilter,
  pillars, onPillars, query, onQuery, sort, onSort, onReset, onOpen, loading,
}: {
  projects: Project[]; rows: Project[]; resultCount: number; page: number; lastPage: number;
  onPage: (page: number) => void; financial: boolean; filter: string; onFilter: (value: string) => void;
  pillars: string[]; onPillars: (value: string[]) => void; query: string; onQuery: (text: string) => void;
  sort: { key: ProjectSort; descending: boolean }; onSort: (value: ProjectSort) => void;
  onReset: () => void; onOpen: (project: Project) => void; loading: boolean;
}) {
  const groupNames = Array.from(new Set(projects.map((p) => p.pillar?.trim()).filter((p): p is string => Boolean(p))))
    .sort((a, b) => a.localeCompare(b, "id"));
  const counts = new Map<string, number>(states.map(([state]) => [state, state === "all" ? projects.length : 0]));
  const groupTotals = new Map<string, number>();
  let forecast = 0, actual = 0, comparableForecast = 0, comparableActual = 0;
  let hasForecast = false, hasActual = false;
  for (const project of projects) {
    counts.set(project.status, (counts.get(project.status) ?? 0) + 1);
    if (!financial) continue;
    const plan = Number(project.revenue_forecast ?? 0), result = Number(project.revenue_actual ?? 0);
    hasForecast ||= project.revenue_forecast != null;
    hasActual ||= project.revenue_actual != null;
    forecast += plan;
    actual += result;
    if (project.revenue_actual != null && plan > 0) {
      comparableForecast += plan;
      comparableActual += result;
    }
    const group = project.pillar?.trim() || "Tanpa pilar";
    groupTotals.set(group, (groupTotals.get(group) ?? 0) + result);
  }
  const showGroups = [...groupNames, ...(groupTotals.has("Tanpa pilar") ? ["Tanpa pilar"] : [])];
  const color = (pillar: string) => colors[Math.max(0, showGroups.indexOf(pillar)) % colors.length];
  const attainment = percentage(comparableActual, comparableForecast);
  return <>
    <section className={`panel sw-project-overview${financial ? "" : " sw-project-overview-counts"}`} aria-label="Ringkasan portofolio">
      {financial && <div className="sw-project-revenue">
        <span>Realisasi pendapatan · Seluruh portofolio</span>
        <strong>{hasActual ? money(actual) : "—"}</strong>
        <p>Prognosa <b>{hasForecast ? money(forecast) : "—"}</b></p>
        {actual > 0 && <div className="sw-project-composition" aria-hidden="true">
          {showGroups.map((name) => <i key={name} style={{ width: `${(groupTotals.get(name) ?? 0) / actual * 100}%`, background: color(name) }} />)}
        </div>}
        <div className="sw-project-legend">{showGroups.map((name) => <span key={name}>
          <i style={{ background: color(name) }} />{name}<b>{money(groupTotals.get(name) ?? 0)}</b>
        </span>)}</div>
      </div>}
      <div className="sw-project-metrics">
        {([["active", "Proyek aktif"], ["completed", "Proyek selesai"]] as const).map(([value, label]) =>
          <button key={value} className="sw-project-metric" aria-pressed={filter === value}
            onClick={() => onFilter(filter === value ? "all" : value)}>
            <span>{label}</span><strong>{counts.get(value)}</strong><small>Dari {projects.length} proyek</small>
          </button>)}
        {financial && <div className="sw-project-metric">
          <span>Capaian prognosa</span><strong className="sw-project-percent">{attainment === null ? "—" : `${attainment}%`}</strong>
          <small>Untuk proyek dengan realisasi dan prognosa</small>
        </div>}
      </div>
    </section>

    <section className="panel sw-project-list" aria-label="Daftar proyek">
      <div className="sw-project-list-header">
        <h2>Daftar proyek</h2>
        <p role="status">{resultCount} dari {projects.length} proyek dalam hasil</p>
        <div className="sw-project-filters">
          <div role="group" aria-label="Status">
            <span>Status</span>
            <div className="sw-project-chips">{states.filter(([value]) => value === "all" || (counts.get(value) ?? 0) > 0)
              .map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => onFilter(value)}>
                {label} <small>{counts.get(value)}</small>
              </button>)}</div>
          </div>
          {groupNames.length > 0 && <div role="group" aria-label="Filter pilar">
            <span>Pilar</span>
            <div className="sw-project-chips">{groupNames.map((value) => <button key={value} type="button"
              aria-pressed={pillars.includes(value)} onClick={() => onPillars(pillars.includes(value) ? pillars.filter((item) => item !== value) : [...pillars, value])}>
              <i style={{ background: color(value) }} />{value}
            </button>)}</div>
          </div>}
          <label className="sw-project-search"><Search size={16} /><input type="search" aria-label="Cari proyek"
            placeholder="Cari proyek…" value={query} onChange={(event) => onQuery(event.target.value)} /></label>
        </div>
        {(filter !== "all" || pillars.length > 0 || query) && <button type="button" className="sw-project-reset" onClick={onReset}>Reset filter</button>}
      </div>
      {loading ? <p className="pmo-empty" role="status">Memuat proyek…</p> : rows.length === 0 ?
        <p className="pmo-empty">{projects.length ? "Tidak ada proyek yang sesuai." : "Belum ada proyek."}</p> :
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabel proyek">
          <table>
            <thead><tr><th scope="col">No</th>{columns.filter(([key]) => financial || key !== "revenue_actual").map(([key, label]) => {
              const SortIcon = sort.key !== key ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
              return <th key={key} scope="col" aria-sort={sort.key === key ? sort.descending ? "descending" : "ascending" : undefined}>
                <button type="button" onClick={() => onSort(key)}>{label}<SortIcon size={12} /></button>
              </th>;
            })}</tr></thead>
            <tbody>{rows.map((project, index) => {
              const ratio = percentage(Number(project.revenue_actual ?? 0), Number(project.revenue_forecast ?? 0));
              return <tr key={project.id}>
                <td>{(page - 1) * 25 + index + 1}</td>
                <td><button className="sw-project-name" type="button" aria-label={`Detail ${project.name}`}
                  onClick={() => onOpen(project)}><strong>{project.name}</strong><small>{project.code}</small></button></td>
                <td>{project.pillar ? <><i className="sw-project-pillar-dot" style={{ background: color(project.pillar.trim()) }} />{project.pillar}</> : "—"}
                  {project.sub_pillar && <small>{project.sub_pillar}</small>}</td>
                <td>{project.customer || "—"}</td><td>{project.manager_name || "—"}</td>
                <td>{project.end_date ? month.format(new Date(project.end_date)) : "—"}</td>
                {financial && <td><strong>{amount(project.revenue_actual)}</strong>
                  {ratio !== null && project.revenue_actual != null && <><small>{ratio}%</small>
                    <div className="progress-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }} /></div></>}
                  <small>Prognosa {amount(project.revenue_forecast)}</small></td>}
                <td><span className={`status ${project.status}`}>{states.find(([key]) => key === project.status)?.[1]}</span></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {lastPage > 1 && <div className="panel-footer project-pagination" aria-label="Halaman daftar proyek">
        <button type="button" className="icon-button" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
        <span>Halaman {page} dari {lastPage}</span>
        <button type="button" className="icon-button" aria-label="Halaman berikutnya" disabled={page === lastPage} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
      </div>}
    </section>
  </>;
}
