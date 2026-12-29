import type { Operations } from "../../../backend/src/pmo-models";
import { api, money, weekCount, type Project } from "./client";
import { download, paperExcel, wordPaper, type Paper } from "./exports";
import { downloadPaperPdf } from "./paper-pdf";
import { weeklyProgress } from "./progress-curve";
import { weeklyPaper } from "./weekly-report";

export type AssistantFile = { format: "Word" | "Excel" | "CSV" | "PDF"; paper: Paper };
type FileReply = { answer: string; sources: string[]; file?: AssistantFile };
export const downloadAssistantFile = ({ paper, format }: AssistantFile) =>
  ({ CSV: async (data: Paper) => download(new Blob([asCsv(data)], {type:"text/csv;charset=utf-8"}), "Shockwave.csv"), Word: wordPaper, Excel: paperExcel, PDF: downloadPaperPdf })[format](paper);

type Published = { project_id: string | null; contract_amount: string | null };
export function rankPortions(projects: Project[], rows: Published[], limit: number) {
  const amounts = new Map<string, number>();
  for (const row of rows) {
    if (!row.project_id || !row.contract_amount?.trim()) continue;
    const amount = Number(row.contract_amount);
    if (Number.isFinite(amount)) amounts.set(row.project_id, amount);
  }
  const valid = projects.flatMap(p => {
    const amount = amounts.get(p.id);
    return amount === undefined ? [] : [{p, amount}];
  });
  valid.sort((a,b) => b.amount - a.amount || a.p.code.localeCompare(b.p.code));
  return { top: valid.slice(0, limit), missing: projects.length - valid.length };
}

export function asCsv(paper: Paper) {
  const quote = (cell: string) => {
    const safe = /^[\s\uFEFF]*[=+@-]/.test(cell) ? "'" + cell : cell;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + paper.sections.flatMap(section => [
    [section.heading], ...(section.text ? [[section.text]] : []),
    ...(section.columns ? [section.columns] : []), ...(section.rows || [])
  ]).map(row => row.map(quote).join(',')).join('\r\n');
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function containsPhrase(query: string, phrase: string) {
  const token = normalize(phrase);
  return token.length > 1 && ` ${query} `.includes(` ${token} `);
}
// Revenue presentation only; the original spreadsheet amounts and scope stay unchanged.
const revenueMillions = (value: unknown) => {
  const amount = Number(value) || 0;
  return (amount < 0 ? '-' : '') + 'Rp ' + new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Math.abs(amount) / 1_000_000) + ' juta';
};
const requestFile = /\b(?:ekspor(?:t|kan)?|export|unduh(?:kan)?|download|buat(?:kan)?|bikin|susun|siapkan|generate|file|pdf|docx|csv|xlsx|excel|word)\b/;
const formatOf = (query: string, fallback: AssistantFile["format"]) =>
  /\bcsv\b/.test(query) ? "CSV" : /\b(?:word|docx)\b/.test(query) ? "Word" : /\b(?:xlsx|excel)\b/.test(query) ? "Excel" :
    /\bpdf\b/.test(query) ? "PDF" : fallback;

export async function assistantFileReply(question: string, selectedProject: string, allowFinance: boolean): Promise<FileReply | null> {
  const query = normalize(question);
  if (!requestFile.test(query)) return null;

  if (/\b(?:mom|minut(?:es)? of meeting|notulen)\b/.test(query) && /\b(?:contoh|template|templat|sample)\b/.test(query)) {
    return {
      answer: "Contoh Notulen Rapat dalam Word siap diunduh. Isinya menggunakan data fiktif.",
      sources: [],
      file: { format: "Word", paper: {
        title: "Contoh Notulen Rapat",
        subtitle: "MOM/CONTOH/001 · Review kesiapan UAT",
        status: "CONTOH",
        sections: [
          { heading: "Informasi rapat", text: "Tanggal: 1 Desember 2026\nWaktu: 09.00–10.00 WIB\nTempat: Ruang rapat proyek" },
          { heading: "Peserta", text: "Internal: PM dan tim QA\nEksternal: Perwakilan pengguna" },
          { heading: "Hasil rapat", structured: true, text:
            "# Kesiapan UAT\n> Keputusan\n- UAT dimulai setelah akun pengujian siap.\n- Temuan dicatat di register proyek." },
          { heading: "Tindak lanjut", columns: ["Tindakan", "PIC", "Target", "Status"],
            rows: [["Siapkan akun pengujian", "Tim QA", "2 Desember 2026", "Belum dimulai"], ["Konfirmasi jadwal UAT", "PM", "3 Desember 2026", "Berjalan"]] },
          { heading: "Pengesahan", text: "Notulis: Tim PMO\nDisetujui oleh: Ketua rapat" },
        ],
      } },
    };
  }
  if (/\b(?:kontrak|contract)\b/.test(query) && /\b(?:pdf|excel|xlsx|word|docx|csv|ekspor|export|unduh|download)\b/.test(query)) {
    const stop = (answer: string) => ({ answer, sources: [] as string[] });
    if (!allowFinance) return stop("Grup Anda tidak memiliki akses ekspor keuangan.");
    const count = /\btop (\d+)\b/.exec(query);
    if (!count || !Number(count[1]) || !/\bporsi\b/.test(query) ||
        !/\b(?:infra|infrastructure|infrastruktur)\b/.test(query) ||
        /\b(?:terkecil|terendah|bottom|revenue|pendapatan|aplikasi|layanan)\b/.test(query))
      return stop("Untuk peringkat kontrak, gunakan ‘Top 5 proyek Infra berdasarkan kontrak porsi terbesar dalam PDF’. Format lain tersedia setelah laporan dibuat.");
    const { projects } = await api("/projects") as { projects: Project[] };
    const infra = projects.filter(p => (!selectedProject || p.id === selectedProject) &&
      /\b(?:infra|infrastruktur|infrastructure)\b/.test(normalize(p.pillar || "")));
    const { snapshot, rows } = await api("/v1/projects/portfolio-snapshot") as {
      snapshot: {year: number; month: number} | null; rows: Published[];
    };
    const year = /\b20\d\d\b/.exec(query);
    if (!snapshot || (year && Number(year[0]) !== snapshot.year))
      return stop("Snapshot aktif untuk tahun tersebut tidak tersedia.");
    const { top, missing } = rankPortions(infra, rows, Number(count[1]));
    if (!top.length) return stop("Tidak ada nilai kontrak porsi yang dapat dibaca untuk proyek Infra terhubung dalam cakupan Anda.");
    const subtitle = "Periode " + snapshot.month + "/" + snapshot.year + " · " + infra.length +
      " proyek Infra dalam cakupan · " + missing + " tanpa nilai tersedia, dikecualikan";
    const format = formatOf(query, "PDF");
    return {
      answer: "Peringkat " + top.length + " proyek berdasarkan kontrak porsi terbesar siap diunduh. " + subtitle,
      sources: top.map(({p}) => p.code),
      file: { format, paper: {
        title: "Kontrak Porsi Terbesar — Infrastruktur", subtitle,
        sections: [{ heading: subtitle, columns: ["No", "Kode", "Proyek", "Kontrak porsi (Rp)"],
          rows: top.map(({p, amount}, i) => [String(i+1), p.code, p.name, String(amount)]) }]
      } }
    };
  }
  const requestedWeek = /\b(?:minggu|pekan|week) (?:ke )?(\d+)\b|\bw(\d+)\b/.exec(query);
  const revenue = /\b(?:revenue|pendapatan|omzet|omset)\b/.test(query);
  if (!requestedWeek && !revenue) return null;
  if (revenue && !allowFinance) return { answer: "Grup Anda tidak memiliki akses ke ekspor keuangan.", sources: [] };
  const { projects } = await api("/projects") as { projects: Project[] };
  const scope = selectedProject ? projects.filter((project) => project.id === selectedProject) : projects;
  if (revenue) {
    const infrastructure = /\b(?:infra|infrastruktur|infrastructure)\b/;
    const application = /\b(?:aplikasi|application)\b/;
    const service = /\b(?:service|layanan)\b/;
    const pillar = [infrastructure, application, service].find((option) => option.test(query));
    const named = scope.filter((project) => containsPhrase(query, project.code) || containsPhrase(query, project.name));
    const matches = (named.length ? named : scope).filter((project) => !pillar || pillar.test(normalize(project.pillar || "")));
    if (!matches.length) return { answer: "Tidak ada proyek dalam cakupan yang cocok dengan permintaan pendapatan.", sources: [] };
    const forecast = matches.reduce((total, project) => total + Number(project.revenue_forecast || 0), 0);
    const actual = matches.reduce((total, project) => total + Number(project.revenue_actual || 0), 0);
    const format = formatOf(query, 'PDF');
    const currency = (format === 'Excel' || format === 'CSV') ? money : revenueMillions;
    return {
      answer: `Ringkasan pendapatan ${matches.length} proyek siap diunduh. Prognosa ${revenueMillions(forecast)}, realisasi ${revenueMillions(actual)}.`,
      sources: matches.map((project) => project.code),
      file: {
        format,
        paper: {
          title: "Ringkasan Pendapatan Proyek",
          subtitle: `${matches.length} proyek · ${(format === "Excel" || format === "CSV") ? "Rupiah penuh" : "Rp juta (maksimal dua desimal)"}`,
          sections: [
            { heading: "Total", text: `Prognosa: ${currency(forecast)}\nRealisasi: ${currency(actual)}` },
            { heading: "Rincian", columns: ["Kode", "Proyek", "Pilar", "Prognosa", "Realisasi"],
              rows: matches.map((project) => [
                project.code, project.name, project.pillar || "—", currency(project.revenue_forecast), currency(project.revenue_actual),
              ]) },
          ],
        },
      },
    };
  }
  const matches = scope.filter((project) => containsPhrase(query, project.code) || containsPhrase(query, project.name));
  const project = matches.length === 1 ? matches[0] : !matches.length && selectedProject ? scope[0] : undefined;
  if (!project) return { answer: "Sebutkan kode atau nama proyek, atau pilih satu proyek pada Cakupan.", sources: [] };
  const week = Number(requestedWeek?.[1] || requestedWeek?.[2]);
  const weeks = weekCount(project);
  if (!Number.isSafeInteger(week) || week < 0 || week >= weeks)
    return { answer: `Minggu di luar periode ${project.code}. Pilih W0–W${weeks - 1}.`, sources: [project.code] };
  const { data } = await api(`/projects/${project.id}/modules/operations`) as { data: Operations };
  return {
    answer: `Laporan ${project.code} minggu W${week} siap diunduh.`,
    sources: [project.code],
    file: { format: formatOf(query, "PDF"), paper: weeklyPaper(project, data, week, weeklyProgress(data, weeks)) },
  };
}
