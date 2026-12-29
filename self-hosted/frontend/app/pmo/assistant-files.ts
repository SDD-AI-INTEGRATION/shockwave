import { rankedAnswer } from "./answer-ranking";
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
  const query = normalize(question).replace(/\b(pdf|word|excel|csv|xlsx|docx)nya\b/g,"$1");
  const ranking = await rankedAnswer(query,allowFinance,async()=>{
    const {projects}=await api("/projects") as {projects:Project[]};
    return projects.filter(p=>!selectedProject||p.id===selectedProject);
  }, kind=>api("/assistant/report?kind="+kind),()=>api("/v1/projects/portfolio-snapshot"));
  if(ranking){
    const {text:answer,sources,...paper}=ranking;
    return {answer,sources,file:sources.length?{format:formatOf(query,"PDF"),paper}:undefined};
  }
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
