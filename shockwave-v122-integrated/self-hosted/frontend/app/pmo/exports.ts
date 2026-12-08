import {
  operationsSchema,
  planAt,
  type Operations,
} from "../../../backend/src/pmo-models";
import { type Project, iso, weekCount } from "./client";
import { SDD_LOGO } from "./logo";
import { paperBlocks } from "./paper-text";
import type { ProgressHistory } from "./progress-curve";
export type Paper = {
  title: string;
  subtitle: string;
  status?: string;
  logo?: string;
  sections: {
    heading: string;
    text?: string;
    structured?: boolean;
    columns?: string[];
    rows?: string[][];
    highlightColumn?: number;
  }[];
  photos?: string[];
  curve?: { history: ProgressHistory; selected: number };
};
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function printPaper(article: HTMLElement, title: string) {
  const popup = window.open("", "_blank", "width=1100,height=800");
  if (!popup) throw new Error("Izinkan pop-up untuk mencetak dokumen.");
  popup.opener = null;
  popup.document.title = title;
  popup.document.documentElement.lang = "id";
  popup.document.documentElement.className = "pmo-print-page";
  popup.document.body.className = "pmo-print-page";
  const styles = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  const ready = styles.map((style) => new Promise<void>((resolve) => {
    const link = popup.document.createElement("link");
    link.rel = "stylesheet";
    link.href = style.href;
    link.onload = link.onerror = () => resolve();
    popup.document.head.append(link);
  }));
  const copy = popup.document.importNode(article, true);
  copy.hidden = false;
  popup.document.body.append(copy);
  const images = Array.from(popup.document.images).map((image) => image.decode().catch(() => {}));
  void Promise.all([...ready, ...images]).then(() => {
    if (popup.closed) return;
    popup.focus();
    popup.print();
  });
}
export async function wordPaper(paper: Paper) {
  const D = await import("docx");
  const children: (
    InstanceType<typeof D.Paragraph> | InstanceType<typeof D.Table>
  )[] = [];
  function image(src: string, width: number, height: number) {
    const data = Uint8Array.from(atob(src.split(",")[1]), (c) => c.charCodeAt(0));
    const png = new DataView(data.buffer);
    const sourceWidth = png.getUint32(16), sourceHeight = png.getUint32(20);
    const scale = Math.min(width / sourceWidth, height / sourceHeight);
    return new D.Paragraph({
      spacing: { after: 100 },
      children: [new D.ImageRun({
        type: "png", data, transformation: {
          width: Math.round(sourceWidth * scale), height: Math.round(sourceHeight * scale),
        },
      })],
    });
  }
  children.push(
    image(paper.logo || SDD_LOGO, 100, 48),
    new D.Paragraph({ text: paper.title, heading: D.HeadingLevel.TITLE, keepNext: true }),
    new D.Paragraph({ text: paper.subtitle, keepNext: !!paper.status }),
  );
  if (paper.status) children.push(new D.Paragraph({
    children: [new D.TextRun({ text: paper.status, bold: true })],
  }));
  for (const s of paper.sections) {
    children.push(
      new D.Paragraph({
        text: s.heading, heading: D.HeadingLevel.HEADING_2, keepNext: true,
        border: { top: { style: D.BorderStyle.SINGLE, size: 4, color: "E7EAF2", space: 4 } },
      }),
    );
    if (s.text && s.structured)
      for (const block of paperBlocks(s.text)) {
        if ("items" in block) {
          block.items.forEach((value, i) => children.push(block.kind === "bullets"
            ? new D.Paragraph({ text: value, bullet: { level: 0 } })
            : new D.Paragraph({ text: `${i + 1}. ${value}`, indent: { left: 300 } })));
        } else {
          children.push(new D.Paragraph({
            text: block.text,
            heading: block.kind === "heading" ? D.HeadingLevel.HEADING_3 :
              block.kind === "subheading" ? D.HeadingLevel.HEADING_4 : undefined,
          }));
        }
      }
    else if (s.text)
      for (const line of s.text.split("\n")) children.push(new D.Paragraph(line));
    if (s.rows)
      children.push(
        new D.Table({
          width: { size: 100, type: D.WidthType.PERCENTAGE },
          margins: { top: 65, bottom: 65, left: 85, right: 85 },
          rows: [s.columns!, ...s.rows].map(
            (row, i) =>
              new D.TableRow({
                tableHeader: i === 0,
                cantSplit: true,
                children: row.map(
                  (text, column) =>
                    new D.TableCell({
                      shading: i === 0 ? { fill: "EAF0FC" } : column === s.highlightColumn ? { fill: "FFF1C7" } : undefined,
                      children: text.split("\n").map((text) => new D.Paragraph({
                        spacing: { after: 0 },
                        children: [new D.TextRun({ text, size: 18, bold: i === 0 })],
                      })),
                    }),
                ),
              }),
          ),
        }),
      );
  }
  for (const photo of paper.photos || []) children.push(image(photo, 380, 250));
  download(
    await D.Packer.toBlob(new D.Document({
      title: paper.title,
      styles: { default: {
        document: { run: { font: "Arial", size: 20, color: "14224B" }, paragraph: { spacing: { after: 90 } } },
        title: { run: { bold: true, size: 34, color: "0E1B4D" }, paragraph: { spacing: { after: 120 } } },
        heading2: { run: { bold: true, size: 22, color: "14224B" }, paragraph: { spacing: { before: 160, after: 75 } } },
      } },
      sections: [{
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 800, bottom: 800, left: 800, right: 800 } } },
        footers: { default: new D.Footer({ children: [new D.Paragraph({
          children: [new D.TextRun({ text: "PT Swadharma Duta Data · PMO", size: 16, color: "596987" })],
        })] }) },
        children,
      }],
    })),
    `${paper.title.replace(/[^a-z0-9 -]/gi, "_")}.docx`,
  );
}
type SheetRows = (string | number | null)[][];
export async function writeWorkbook(
  sheets: Record<string, SheetRows>,
  fileName: string,
) {
  const { default: writeExcel } = await import("write-excel-file/browser");
  const data = Object.entries(sheets).map(([sheet, rows]) => ({
    sheet,
    data: rows.map((r, i) =>
      r.map((value) =>
        i === 0
          ? {
              value: value ?? "",
              fontWeight: "bold" as const,
              textColor: "#132583",
              backgroundColor: "#E8EEFF",
            }
          : value,
      ),
    ),
    columns: Array.from(
      { length: Math.max(1, ...rows.map((r) => r.length)) },
      () => ({ width: 24 }),
    ),
    stickyRowsCount: 1,
  }));
  download(await writeExcel(data).toBlob(), fileName);
}
export async function paperExcel(paper: Paper) {
  const { default: writeExcel } = await import("write-excel-file/browser");
  function cell(value: string, style: "title" | "header" | "body" | "highlight" = "body") {
    return {
      value,
      type: String,
      wrap: true,
      alignVertical: "top" as const,
      fontFamily: "Arial",
      fontSize: style === "title" ? 15 : 11,
      fontWeight: style === "body" ? undefined : "bold" as const,
      textColor: "#14224B",
      backgroundColor: style === "header" ? "#EAF0FC" : style === "highlight" ? "#FFF1C7" : undefined,
    };
  }
  const cover = {
    sheet: "Document",
    data: [
      [{ ...cell(paper.title, "title"), columnSpan: 2, height: 30 }],
      [{ ...cell(paper.subtitle), columnSpan: 2, height: 32 }],
      ...(paper.status ? [[cell("Status", "header"), cell(paper.status, "highlight")]] : []),
      [],
      [cell("Bagian dokumen", "header"), cell("Lembar", "header")],
      ...paper.sections.map(({ heading }, i) => [cell(heading), cell(String(i + 1))]),
    ],
    columns: [{ width: 40 }, { width: 40 }],
  };
  const sections = paper.sections.map((section, i) => {
    const columnCount = Math.max(1, section.columns?.length ?? 0);
    const heading = { ...cell(section.heading, "title"), columnSpan: columnCount, height: 30 };
    const body = section.text && section.structured ? paperBlocks(section.text).flatMap((block) =>
      "items" in block ? block.items.map((item, index) => [cell(`${block.kind === "numbered" ? `${index + 1}.` : "•"} ${item}`)])
        : [[cell(block.text, block.kind === "paragraph" ? "body" : "header")]]) :
      (section.text ? section.text.split("\n").map((line) => [cell(line)]) : []);
    return {
      sheet: (`${i + 1} ${section.heading}`).replace(/[\\/?*\[\]:]/g, " ").slice(0, 31),
      data: [[heading], ...body.map(([value]) => [{ ...value, columnSpan: columnCount }]),
        ...(section.columns ? [section.columns.map((name) => cell(name, "header"))] : []),
        ...(section.rows ?? []).map((row) => row.map((value, column) => cell(value, column === section.highlightColumn ? "highlight" : "body"))),
      ],
      columns: Array.from({ length: columnCount }, (_, column) => ({
        width: columnCount === 1 ? 90 : Math.min(56, Math.max(14, (section.columns?.[column]?.length ?? 0) + 3,
          ...(section.rows ?? []).slice(0, 40).map((row) => Math.min(44, row[column]?.length ?? 0)))),
      })),
      stickyRowsCount: 1,
    };
  });
  download(await writeExcel([cover, ...sections]).toBlob(), paper.title.replace(/[^a-z0-9 -]/gi, "_") + ".xlsx");
}
export async function exportProjects(projects: Project[]) {
  await writeWorkbook(
    {
      Projects: [
        [
          "Kode",
          "Proyek",
          "Pelanggan",
          "PM",
          "Pilar",
          "Sub Pilar",
          "Mulai",
          "Selesai",
          "Progres",
          "Status",
          "Prognosa",
          "Realisasi", "Sales", "Jumlah sumber daya", "Ketentuan penagihan", "Catatan SPK/PKS", "Sumber",
        ],
        ...projects.map((p) => [
          p.code,
          p.name,
          p.customer,
          p.manager_name,
          p.pillar || "",
          p.sub_pillar || "",
          iso(p.start_date),
          iso(p.end_date),
          p.progress,
          p.status,
          p.revenue_forecast == null ? null : Number(p.revenue_forecast),
          p.revenue_actual == null ? null : Number(p.revenue_actual),
          p.sales_contact ?? "", p.resource_count ?? null, p.billing_terms ?? "", p.contract_notes ?? "", p.source ?? "",
        ]),
      ],
    },
    "Portofolio_Proyek.xlsx",
  );
}
const projectHeaders = [
  "Kode", "Proyek", "Pelanggan", "Mulai", "Selesai", "Deskripsi",
  "Status", "Progres", "Pilar", "Sub Pilar", "Prognosa", "Sales", "Jumlah sumber daya", "Ketentuan penagihan", "Catatan SPK/PKS",
];
export function projectImportTemplate() {
  return writeWorkbook({
    Projects: [projectHeaders],
    Guide: [
      ["Kolom", "Petunjuk"],
      ["Kode, Proyek, Pelanggan", "Wajib. Kode unik, 2–30 karakter, gunakan huruf, angka, tanda hubung atau garis bawah."],
      ["Mulai, Selesai", "Wajib. Format YYYY-MM-DD atau tanggal Excel. Selesai pada atau setelah Mulai."],
      ["Status", "planning, active, at_risk, atau completed. Kosong berarti planning."],
      ["Progres", "Angka 0–100 tanpa tanda persen. Kosong berarti 0."],
      ["Deskripsi, Pilar, Sub Pilar, Prognosa", "Opsional. Prognosa dalam rupiah tanpa simbol. Realisasi dihitung dari pembayaran."],
      ["Sales, Jumlah sumber daya, Ketentuan penagihan, Catatan SPK/PKS", "Opsional. Jumlah sumber daya harus bilangan bulat nonnegatif."],
      ["Penerapan", "Maksimal 200 proyek baru. Kode yang sudah ada ditolak. Admin pengimpor menjadi PM awal dan bisa mengalihkan penugasan."],
    ],
  }, "Template_Impor_Proyek.xlsx");
}
export async function readProjectWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024)
    throw new Error("Pilih workbook .xlsx berukuran maksimal 2 MB.");
  const { default: readExcel } = await import("read-excel-file/browser");
  const sheet = (await readExcel(file)).find((value) => value.sheet === "Projects");
  if (!sheet) throw new Error("Sheet Projects wajib tersedia.");
  const headers = (sheet.data[0] || []).map((cell) => String(cell ?? "").trim());
  for (const column of projectHeaders.slice(0, 5))
    if (!headers.includes(column)) throw new Error(`Kolom ${column} wajib tersedia.`);
  const rows = sheet.data.slice(1).filter((row) => row.some((cell) => cell != null && String(cell).trim() !== ""));
  if (!rows.length || rows.length > 200) throw new Error("Isi antara 1 dan 200 baris proyek.");
  return rows.map((row) => {
    const text = (column: string) => {
      const value = row[headers.indexOf(column)];
      return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "").trim();
    };
    const number = (column: string) => {
      const value = Number(text(column));
      if (!Number.isFinite(value)) throw new Error(`Proyek ${text("Kode")}: ${column} harus berupa angka.`);
      return value;
    };
    return {
      code: text("Kode"), name: text("Proyek"), customer: text("Pelanggan"),
      start_date: text("Mulai"), end_date: text("Selesai"), description: text("Deskripsi"),
      status: text("Status") || "planning", progress: number("Progres"),
      pillar: text("Pilar"), sub_pillar: text("Sub Pilar"), revenue_forecast: number("Prognosa"),
      sales_contact: text("Sales"), resource_count: text("Jumlah sumber daya") ? number("Jumlah sumber daya") : null,
      billing_terms: text("Ketentuan penagihan"), contract_notes: text("Catatan SPK/PKS"),
    };
  });
}
export async function operationsExcel(
  project: Project,
  operations: Operations,
  template = false,
) {
  const weeks = weekCount(project);
  const w: SheetRows = [["ID", "Level", "No", "Activity Name", "Weight (%)"]];
  const tl: SheetRows = [
    [
      "ID",
      "Level",
      "No",
      "Activity Name",
      "Weight (%)",
      "Start Week",
      "Duration",
      "Pattern",
      "Dependencies",
      "Lag",
      ...Array.from({ length: weeks }, (_, k) => `W${k}`),
    ],
  ];
  const a: SheetRows = [
    [
      "ID",
      "Level",
      "No",
      "Activity Name",
      "Weight (%)",
      ...Array.from({ length: weeks }, (_, k) => `W${k}`),
    ],
  ];
  if (!template)
    operations.phases.forEach((p, i) => {
      w.push([
        p.id,
        "Activity",
        String(i + 1),
        p.name,
        p.tasks.reduce((s, t) => s + t.weight, 0),
      ]);
      p.tasks.forEach((t, j) => {
        const no = `${i + 1}-${j + 1}`;
        w.push([t.id, "Sub Activity", no, t.name, t.weight]);
        tl.push([
          t.id,
          "Sub Activity",
          no,
          t.name,
          t.weight,
          t.start,
          t.duration,
          t.pattern,
          (t.dependencies||[]).join(';'),
          t.lag||0,
          ...Array.from({ length: weeks }, (_, k) => planAt(t, k)),
        ]);
        a.push([
          t.id,
          "Sub Activity",
          no,
          t.name,
          t.weight,
          ...Array.from({ length: weeks }, (_, k) => t.actual[k] ?? null),
        ]);
      });
    });
  const issues: SheetRows = [
    [
      "ID",
      "Task ID",
      "Category",
      "Description",
      "Impact",
      "Action",
      "PIC",
      "Due Date",
      "Status",
      "Week",
    ],
  ];
  if (!template)
    operations.issues.forEach((i) =>
      issues.push([
        i.id,
        i.task_id,
        i.category,
        i.description,
        i.impact,
        i.action,
        i.pic,
        i.due,
        i.status,
        i.week,
      ]),
    );
  const reports: SheetRows = [["Week", "Notes", "Done", "Todo", "Next"]];
  if (!template)
    Object.entries(operations.reports).forEach(([k, r]) =>
      reports.push([Number(k), r.notes, r.done, r.todo, r.next]),
    );
  const logbook: SheetRows = [
    ["ID", "Week", "Tanggal", "Aktivitas", "PIC", "Hasil / catatan", "ID lampiran", "Nama lampiran"],
  ];
  if (!template)
    for (const entry of operations.logbook || [])
      logbook.push([
        entry.id, entry.week, entry.date, entry.activity, entry.owner, entry.result,
        entry.attachments.map((file) => file.id).join(";"),
        entry.attachments.map((file) => file.name).join("\n"),
      ]);
  await writeWorkbook(
    {
      Project: [
        ["Field", "Value"],
        ["Code", project.code],
        ["Project Name", project.name],
        ["Start Date", iso(project.start_date)],
        ["End Date", iso(project.end_date)],
      ],
      WBS: w,
      Timeline: tl,
      Actual: a,
      Issues: issues,
      Reports: reports,
      "Log Book": logbook,
      Guide: [
        ["Panduan"],
        [
          "Tambahkan Activity dan Sub Activity di WBS; bobot total subaktivitas harus 100%. ID boleh kosong untuk baris baru.",
        ],
        [
          "Start Week dimulai W0. Pattern even/custom. Kolom W berisi rencana kumulatif.",
        ],
        [
          "Actual 0–100 tidak boleh menurun; sel kosong meneruskan realisasi minggu sebelumnya.",
        ],
        [
          "Code proyek harus sama dengan proyek aktif. Seluruh impor divalidasi sebelum disimpan.",
        ],
        [
          "Log Book: pertahankan ID catatan dan ID lampiran untuk impor ulang ke proyek yang sama. Berkas asli disimpan di Dokumen & OCR.",
        ],
        [
          "Template kosong: isi WBS, Timeline, dan Actual. Jangan mengubah nama kolom.",
        ],
      ],
    },
    `${template ? "Template" : "Operations"}_${project.code}.xlsx`,
  );
}
export async function importOperations(
  file: File,
  project: Project,
): Promise<Operations> {
  if (file.size > 5 * 1024 * 1024)
    throw new Error("Maksimal ukuran workbook 5 MB.");
  const { default: readExcel } = await import("read-excel-file/browser");
  const sheets = await readExcel(file);
  function rows(name: string) {
    const sheet = sheets.find((s) => s.sheet === name);
    if (!sheet) return [];
    if (sheet.data.length > 2000)
      throw new Error(`${name}: maksimal 2.000 baris.`);
    const headerIndex = sheet.data.findIndex(
      (row) =>
        row.some((v) => String(v || "") === "Level") ||
        row.some((v) =>
          ["Field", "Description", "Issue ID", "Week", "ID"].includes(
            String(v || ""),
          ),
        ),
    );
    if (headerIndex < 0) {
      if (["WBS", "Timeline", "Actual"].includes(name))
        throw new Error(`${name}: header workbook tidak dikenali.`);
      return [];
    }
    const headers = sheet.data[headerIndex].map((v) =>
      String(v || "")
        .split("\n")[0]
        .trim()
        .replace("ID (system)", "ID")
        .replace("Duration (weeks)", "Duration")
        .replace("Issue ID", "ID")
        .replace("Activity (No)", "Task ID")
        .replace("Target Date", "Due Date")
        .replace("Target", "Due Date"),
    );
    const body = sheet.data.slice(headerIndex + 1);
    return body.map((row) => {
      const item: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        const v = row[i];
        item[String(h || "")] =
          v instanceof Date ? v.toISOString().slice(0, 10) : (v ?? "");
      });
      return item;
    });
  }
  const projectRows = rows("Project"),
    code = projectRows.find((r) => r.Field === "Code")?.Value;
  if (code && code !== project.code)
    throw new Error("Workbook berasal dari kode proyek berbeda.");
  if (!sheets.some((s) => s.sheet === "WBS"))
    throw new Error("Sheet WBS wajib tersedia.");
  const result: Operations = { phases: [], issues: [], reports: {} },
    map = new Map<string, string>();
  const key = (raw: unknown) => {
    const s = String(raw || "");
    if (
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s)
    )
      return s;
    if (!s) return crypto.randomUUID();
    if (!map.has(s)) map.set(s, crypto.randomUUID());
    return map.get(s)!;
  };
  const n = (v: unknown) => {
    if (v === "" || v === null || v === undefined) return 0;
    const num = Number(String(v).replace(",", ".").replace(/^W/i, ""));
    if (!Number.isFinite(num))
      throw new Error(`Angka tidak valid: ${String(v)}`);
    return num;
  };
  const tasks = new Map<
    string,
    Operations["phases"][number]["tasks"][number]
  >();
  for (const row of rows("WBS")) {
    const level = String(row.Level).toLowerCase();
    if (!row["Activity Name"]) continue;
    if (level === "activity")
      result.phases.push({
        id: key(row.ID),
        name: String(row["Activity Name"]),
        tasks: [],
      });
    else if (level.replaceAll(" ", "") === "subactivity") {
      const phase = result.phases.at(-1);
      if (!phase)
        throw new Error("Sub Activity harus berada di bawah Activity.");
      const task = {
        id: key(row.ID),
        name: String(row["Activity Name"]),
        weight: n(row["Weight (%)"]),
        start: 0,
        duration: 1,
        pattern: "even" as const,
        plan: [],
        actual: {},
      };
      phase.tasks.push(task);
      tasks.set(String(row.ID || row.No), task);
      if (row.No) tasks.set(String(row.No), task);
    } else if (String(row["Activity Name"]).toLowerCase() !== "total")
      throw new Error("Level WBS harus Activity atau Sub Activity.");
  }
  for (const row of rows("Timeline")) {
    const t = tasks.get(String(row.ID || row.No));
    if (!t) continue;
    t.start = n(row["Start Week"]);
    t.duration = n(row.Duration) || 1;
    t.dependencies=String(row.Dependencies||'').split(';').map(s=>s.trim()).filter(Boolean).map(key);
    t.lag=n(row.Lag);
    t.pattern =
      String(row.Pattern).toLowerCase() === "custom" ? "custom" : "even";
    if (t.pattern === "custom")
      t.plan = Array.from({ length: t.duration }, (_, i) =>
        n(row[`W${t.start + i}`]),
      );
  }
  for (const row of rows("Actual")) {
    const t = tasks.get(String(row.ID || row.No));
    if (t)
      for (const k of Object.keys(row).filter((k) => /^W\d+$/.test(k)))
        if (row[k] !== "") t.actual[k.slice(1)] = n(row[k]);
  }
  result.issues = rows("Issues")
    .filter((r) => r.Description)
    .map((r) => ({
      id: key(r.ID),
      task_id: r["Task ID"]
        ? tasks.get(String(r["Task ID"]))?.id || key(r["Task ID"])
        : "",
      category:
        (
          {
            Technical: "quality",
            Resources: "resource",
            Infrastructure: "resource",
            Vendor: "resource",
            "User / Business": "scope",
          } as Record<string, string>
        )[String(r.Category)] || String(r.Category || "other").toLowerCase(),
      description: String(r.Description),
      impact: String(r.Impact || "medium").toLowerCase(),
      action: String(r.Action || ""),
      pic: String(r.PIC || ""),
      due: String(r["Due Date"] || ""),
      status: String(r.Status || "open")
        .toLowerCase()
        .replaceAll(" ", "_"),
      week: n(r.Week),
    })) as Operations["issues"];
  for (const row of rows("Reports"))
    if (row.Week !== "")
      result.reports[String(n(row.Week))] = {
        notes: String(row.Notes || ""),
        done: String(row.Done || ""),
        todo: String(row.Todo || ""),
        next: String(row.Next || ""),
      };
  if (sheets.some((sheet) => sheet.sheet === "Log Book"))
    result.logbook = rows("Log Book")
      .filter((row) => [row.ID, row.Week, row.Tanggal, row.Aktivitas, row.PIC, row["Hasil / catatan"], row["ID lampiran"]].some((value) => value !== "" && value !== undefined))
      .map((row) => {
        if (row.Week === "" || row.Week === undefined)
          throw new Error("Log Book: minggu wajib diisi.");
        return {
          id: key(row.ID),
          week: n(row.Week),
          date: String(row.Tanggal || ""),
          activity: String(row.Aktivitas || ""),
          owner: String(row.PIC || ""),
          result: String(row["Hasil / catatan"] || ""),
          attachments: String(row["ID lampiran"] || "").split(";").map((id) => id.trim()).filter(Boolean)
            .map((id, index) => ({ id, name: String(row["Nama lampiran"] || "").split("\n")[index] || "Lampiran" })),
        };
      });
  if (!result.phases.some((p) => p.tasks.length))
    throw new Error(
      "Workbook harus memiliki Activity dan Sub Activity. Impor kosong tidak diterapkan.",
    );
  const parsed = operationsSchema.safeParse(result);
  if (!parsed.success)
    throw new Error(parsed.error.issues.map((i) => i.message).join(" "));
  return parsed.data;
}
