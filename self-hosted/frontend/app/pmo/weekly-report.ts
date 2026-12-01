import { actualAt, metrics, planAt, type Operations } from "../../../backend/src/pmo-models";
import { labelDate, type Project } from "./client";
import type { Paper } from "./exports";
import { scheduleIndexLabel, type ProgressHistory } from "./progress-curve";

export function weeklyPaper(project: Project, data: Operations, week: number, history: ProgressHistory): Paper {
  const tasks = data.phases.flatMap((phase) => phase.tasks);
  const current = metrics(data, week);
  const report = data.reports[week];
  return {
    title: "Laporan Mingguan Proyek",
    subtitle: `${project.code} · ${project.name} · W${week}`,
    curve: tasks.length ? { history: history.slice(0, week + 1), selected: week } : undefined,
    sections: [
      {
        heading: "Ringkasan",
        text: `Rencana ${current.plan}% · Realisasi ${current.actual}% · Deviasi ${current.deviation}% · ${scheduleIndexLabel} ${history[week]?.index?.toFixed(3) ?? "—"}`,
      },
      {
        heading: "Riwayat kemajuan",
        columns: ["Minggu", "Rencana", "Realisasi", scheduleIndexLabel],
        rows: history.slice(0, week + 1).map((point, index) => [
          `W${index}`, `${point.plan}%`, `${point.actual}%`, point.index?.toFixed(3) ?? "—",
        ]),
      },
      {
        heading: "Aktivitas WBS",
        columns: ["Aktivitas", "Bobot", "Rencana", "Realisasi", "Deviasi"],
        rows: tasks.map((task) => [
          task.name, `${task.weight}%`, `${planAt(task, week).toFixed(1)}%`,
          `${actualAt(task, week)}%`, `${(actualAt(task, week) - planAt(task, week)).toFixed(1)}%`,
        ]),
      },
      { heading: "Selesai / berjalan", text: report?.done },
      { heading: "Belum dikerjakan", text: report?.todo },
      { heading: "Target minggu depan", text: report?.next },
      {
        heading: "Kendala",
        columns: ["Kendala", "Dampak", "Tindakan", "PIC", "Target", "Status"],
        rows: data.issues.filter((issue) => issue.week <= week)
          .map((issue) => [issue.description, issue.impact, issue.action, issue.pic, issue.due, issue.status]),
      },
      { heading: "Catatan", text: report?.notes },
      {
        heading: "Log Book",
        columns: ["Tanggal", "Aktivitas", "PIC", "Hasil / catatan", "Lampiran"],
        rows: (data.logbook || []).filter((entry) => entry.week === week).map((entry) => [
          labelDate(entry.date), entry.activity, entry.owner, entry.result,
          entry.attachments.map((file) => file.name).join("\n"),
        ]),
      },
    ],
  };
}
