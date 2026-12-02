import type { Review } from "./pmo-models.js";

export const healthLabels: Record<Review["health"], string> = {
  unrated: "Belum dinilai", on_track: "On Track", attention: "Needs Attention", critical: "Critical",
};
const decisionLine = /^(?:keputusan\b|diputuskan\b|disepakati\b)/i;
const riskLine = /^(?:risiko|kendala|hambatan|eskalasi)\s*:/i;

type ProjectReview = {
  project_id: string;
  snapshot: { name: string; previous_review_health?: Review["health"] };
  review: Review;
};
type MemoNote = { projectId: string; projectName: string; text: string };
export type ExecutiveMemo = {
  sourceVersion: number;
  generatedAt: string;
  coverage: { reviewed: number; total: number; updated: number; unchanged: number };
  summary: MemoNote[];
  decisions: MemoNote[];
  risks: MemoNote[];
  actions: (MemoNote & { pic: string; due: string; status: string })[];
};

function excerpt(text: string) {
  const line = text.trim().replace(/\s+/g, " ");
  if (line.length <= 540) return line;
  const boundary = line.slice(0, 541).lastIndexOf(" ");
  return line.slice(0, boundary > 400 ? boundary : 540) + "…";
}

export function createExecutiveMemo(version: number, projects: ProjectReview[]): ExecutiveMemo {
  const memo: ExecutiveMemo = {
    sourceVersion: version, generatedAt: new Date().toISOString(),
    coverage: { reviewed: 0, total: projects.length, updated: 0, unchanged: 0 },
    summary: [], decisions: [], risks: [], actions: [],
  };
  for (const { project_id, snapshot, review } of projects) {
    if (review.review === "pending") continue;
    memo.coverage.reviewed++;
    memo.coverage[review.review]++;
    const project = { projectId: project_id, projectName: snapshot.name };
    const unchanged = review.review === "unchanged";
    const health = unchanged ? snapshot.previous_review_health ?? review.health : review.health;
    const label = healthLabels[health];
    const lines = unchanged ? [] : [review.summary, ...review.items.map((item) => item.text)]
      .flatMap((text) => text.split(/\r?\n/))
      .map((line) => line.replace(/^\s*(?:(?:[-•*]|\d+[.)])\s+)?/, "").trim())
      .filter(Boolean);
    const summary = unchanged ? "Tidak ada perubahan dari rapat referensi."
      : lines.find((line) => !decisionLine.test(line) && !riskLine.test(line)) ?? lines[0];
    const overview = excerpt([health !== "unrated" ? label : "", summary].filter(Boolean).join(" · "));
    if (overview) memo.summary.push({ ...project, text: overview });
    const risks = lines.filter((line) => riskLine.test(line));
    if (!unchanged) risks.push(...review.items.filter((item) => item.type === "issue").map((item) => item.text));
    if (health === "attention" || health === "critical") risks.unshift("Kondisi proyek · " + label);
    for (const [notes, destination] of [[lines.filter((line) => decisionLine.test(line)), memo.decisions], [risks, memo.risks]] as const)
      for (const text of new Set(notes.map(excerpt).filter(Boolean))) destination.push({ ...project, text });
    for (const action of review.actions)
      if (action.text.trim() && action.status !== "done")
        memo.actions.push({ ...project, text: action.text.trim(), pic: action.pic, due: action.due, status: action.status });
  }
  return memo;
}
