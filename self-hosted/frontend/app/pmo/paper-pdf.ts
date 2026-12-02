import type { Paper } from "./exports";
import { SDD_LOGO } from "./logo";
import { paperBlocks } from "./paper-text";

export async function downloadPaperPdf(paper: Paper) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const margin = 13;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const bottom = pdf.internal.pageSize.getHeight() - margin;
  let y = margin;
  const room = (height: number) => {
    if (y + height > bottom) {
      pdf.addPage();
      y = margin;
    }
  };
  function paragraph(value: string, { size = 10, bold = false, indent = 0 } = {}) {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor("#1c2940");
    const lineHeight = size * 0.44;
    const lines: string[] = pdf.splitTextToSize(value, width - indent);
    for (const line of lines) {
      room(lineHeight);
      pdf.text(line, margin + indent, y + lineHeight * 0.75);
      y += lineHeight;
    }
    y += 1.25;
  }
  function heading(value: string) {
    room(14);
    pdf.setFillColor("#f2f5ff");
    pdf.rect(margin, y, width, 7, "F");
    y += 1;
    paragraph(value, { size: 11, bold: true, indent: 2 });
    y += 2;
  }
  pdf.addImage(paper.logo || SDD_LOGO, "PNG", margin, y, 30, 13);
  y += 17;
  paragraph(paper.title, { size: 19, bold: true });
  paragraph(paper.subtitle);
  if (paper.status) paragraph(paper.status, { bold: true });
  pdf.setDrawColor("#2031a7");
  pdf.line(margin, y, margin + width, y);
  y += 4;

  if (paper.curve) {
    const { history, selected } = paper.curve;
    heading("Kurva S");
    paragraph("Rencana · Realisasi · Schedule Index (%)", { size: 9 });
    const points = history.slice(0, selected + 1);
    for (let start = 0; start < points.length; start += 10) {
      const chunk = points.slice(start, start + 10);
      room(52);
      const pad = 10, chartTop = y + 5, chartBottom = y + 39;
      const x = (i: number) => margin + pad + (width - 2 * pad) * i / Math.max(1, chunk.length - 1);
      const chartY = (value: number) => chartBottom - Math.min(125, value) * (chartBottom - chartTop) / 125;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      pdf.setDrawColor("#c5d0e2");
      pdf.line(x(0), chartTop, x(0), chartBottom);
      pdf.line(x(0), chartBottom, margin + width, chartBottom);
      chunk.forEach((_, i) => pdf.text(`W${start + i}`, x(i), chartBottom + 6, { align: "center" }));
      const series = [
        { color: "#254bc0", offset: -1.6, values: chunk.map((point) => point.plan) },
        { color: "#087e70", offset: 3.1, values: chunk.map((point) => point.actual) },
        { color: "#9b5b0a", offset: -5.5, values: chunk.map((point) => point.index === null ? null : point.index * 100) },
      ];
      for (const { color, offset, values } of series) {
        pdf.setDrawColor(color);
        pdf.setFillColor(color);
        pdf.setTextColor(color);
        values.forEach((point, i) => {
          if (point === null) return;
          const previous = values[i - 1];
          if (previous != null) pdf.line(x(i - 1), chartY(previous), x(i), chartY(point));
          pdf.circle(x(i), chartY(point), 0.55, "F");
          pdf.text(`${Number(point.toFixed(1))}%`, x(i), chartY(point) + offset, { align: "center" });
        });
      }
      pdf.setTextColor("#1c2940");
      y += 52;
    }
  }
  for (const section of paper.sections) {
    heading(section.heading);
    if (section.text && section.structured) {
      for (const block of paperBlocks(section.text)) {
        if ("items" in block) block.items.forEach((item, i) => paragraph(
          `${block.kind === "numbered" ? `${i + 1}.` : "•"} ${item}`, { indent: 4 },
        ));
        else paragraph(block.text, { bold: block.kind !== "paragraph" });
      }
    } else if (section.text) paragraph(section.text);
    if (section.columns && section.rows) {
      room(13);
      autoTable(pdf, {
        startY: y,
        head: [section.columns],
        body: section.rows,
        margin: { left: margin, right: margin, top: margin, bottom: margin + 2 },
        theme: "grid",
        rowPageBreak: "avoid",
        styles: { fontSize: 8.5, cellPadding: 1.7, overflow: "linebreak", textColor: "#1c2940" },
        headStyles: { fillColor: "#e8eeff", textColor: "#132583" },
        didParseCell: ({ cell, column, section: part }) => {
          if (part === "body" && column.index === section.highlightColumn)
            cell.styles.fillColor = "#fff1c7";
        },
      });
      const result = pdf as typeof pdf & { lastAutoTable: { finalY: number } };
      y = result.lastAutoTable.finalY + 4;
    }
    y += 2;
  }
  for (const image of paper.photos || []) {
    const props = pdf.getImageProperties(image);
    const scale = Math.min(width / props.width, 80 / props.height);
    room(props.height * scale);
    pdf.addImage(image, "PNG", margin, y, props.width * scale, props.height * scale);
    y += props.height * scale + 3;
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.setTextColor("#526079");
    pdf.text("PT Swadharma Duta Data · PMO", margin, bottom + 6);
    pdf.text(`${page} / ${pages}`, margin + width, bottom + 6, { align: "right" });
  }
  pdf.save(`${paper.title.replace(/[^a-z0-9 -]/gi, "_")}.pdf`);
}
