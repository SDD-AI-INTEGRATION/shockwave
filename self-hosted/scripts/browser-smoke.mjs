import { chromium } from "playwright";
import { Pool } from "pg";
import argon2 from "argon2";
import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createApp } from "../backend/dist/app.js";
import { migrate } from "../backend/dist/migrate.js";

dotenv.config({ path: resolve("backend/.env"), quiet: true });
if (!process.env.DATABASE_URL)
  throw new Error("DATABASE_URL diperlukan untuk tes browser.");
const webPort=Number(process.env.TEST_WEB_PORT||3000),apiPort=Number(process.env.TEST_API_PORT||4000),webOrigin=`http://localhost:${webPort}`;
process.env.APP_ORIGIN = webOrigin;
process.env.ASSISTANT_AI = 'off';
const schema = `test_${randomUUID().replaceAll("-", "")}`;
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema},public`,
});
let app, web, browser, page;
const errors = [];
try {
  await db.query(`CREATE SCHEMA ${schema}`);
  await migrate(pool);
  const password = randomUUID() + randomUUID();
  await pool.query(
    `INSERT INTO users(email,name,password_hash,role) VALUES('qa@example.test','QA Manager',$1,'admin')`,
    [
      await argon2.hash(password, {
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      }),
    ],
  );
  app = await createApp(pool);
  await app.listen(apiPort, "127.0.0.1");
  web = spawn(
    process.execPath,
    [resolve("node_modules/next/dist/bin/next"), "start", "-p", String(webPort)],
    {
      cwd: resolve("frontend"),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env:{...process.env,NODE_ENV:'production'},
    },
  );
  let webError = "";
  web.stderr.on("data", (v) => (webError += v.toString()));
  web.on("error", (e) => {
    webError = e.message;
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (web.exitCode !== null) throw new Error(`Frontend gagal: ${webError}`);
    try {
      if ((await fetch(webOrigin)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error("Frontend belum siap.");
  browser = await chromium.launch({
    ...(process.env.BROWSER_EXECUTABLE_PATH
      ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH }
      : { channel: process.env.BROWSER_CHANNEL || "chrome" }),
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (dialog) => dialog.accept());
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 500)
      errors.push(`API ${response.status()} ${response.url()}`);
  });
  await page.goto(webOrigin);
  await page.getByRole("heading", { name: "Masuk" }).waitFor();
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({
    path: "artifacts/login-desktop.png",
    fullPage: true,
  });
  await page.getByLabel("Email").fill("qa@example.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("incorrect-password");
  await page
    .getByRole("button", { name: "Masuk", exact: true })
    .click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Email atau password salah." })
    .waitFor();
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Masuk", exact: true })
    .click();
  await page.getByRole("heading", { name: "Proyek", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Ciutkan sidebar", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".sidebar").getBoundingClientRect().width <= 100,
  );
  await page
    .getByRole("button", { name: "Perluas sidebar", exact: true })
    .click();
  await page.getByRole("button", { name: "Tambah proyek", exact: true }).click();
  await page.getByLabel("Nama proyek").fill("Implementasi Core Banking");
  await page.getByLabel("Kode proyek").fill("QA-001");
  await page.getByLabel("Pelanggan", { exact: true }).fill("Bank Mitra");
  await page.getByLabel("Tanggal mulai").fill("2026-11-17");
  await page.getByLabel("Target selesai").fill("2026-12-17");
  await page.getByLabel("Status proyek").selectOption("active");
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Detail Implementasi Core Banking",
      exact: true,
    })
    .click();
  await page.getByRole("slider").fill("45");
  await page.getByRole("button", { name: "Simpan progres" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  await page.getByRole("heading", { name: "Proyek", exact: true }).waitFor();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page
    .getByRole("heading", { name: "Setiap proyek, dalam kendali." })
    .waitFor();
  await page.getByText("45%", { exact: true }).first().waitFor();
  await page.screenshot({
    path: "artifacts/dashboard-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await page.getByRole("heading", { name: "Timeline proyek" }).waitFor();
  await page.getByText("45% terealisasi").waitFor();
  // Prototype feature regression checks use only the isolated fixture schema.
  await page.getByRole("button", { name: "WBS", exact: true }).click();
  await page
    .getByRole("button", { name: "Terapkan template", exact: true })
    .click();
  await page.getByLabel("Nama aktivitas 1", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Simpan operasi", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  await page
    .getByRole("button", { name: "Simpan baseline", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Baseline tersimpan", exact: true })
    .waitFor();
  const workbookEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Ekspor", exact: true }).click();
  const workbook = await workbookEvent;
  await workbook.saveAs("artifacts/operations-roundtrip.xlsx");
  const { default: readExcel } = await import("read-excel-file/node");
  const sheets = await readExcel(
    resolve("artifacts/operations-roundtrip.xlsx"),
  );
  if (
    !sheets.some((s) => s.sheet === "WBS") ||
    !sheets.some((s) => s.sheet === "Actual")
  )
    throw new Error("Operations export is missing required sheets.");
  await page
    .getByLabel("Impor Operations", { exact: true })
    .setInputFiles("artifacts/operations-roundtrip.xlsx");
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan belum disimpan" })
    .waitFor();
  await page
    .getByRole("button", { name: "Simpan operasi", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  await page.getByRole("button", { name: "Timeline WBS", exact: true }).click();
  await page
    .getByRole("heading", { name: "Timeline WBS", exact: true })
    .waitFor();
  await page.getByRole("columnheader", { name: "W0", exact: true }).waitFor();
  await page.getByLabel('Dependency Analisis & desain',{exact:true}).selectOption({label:'Inisiasi'});
  await page.getByRole('button',{name:'Susun jadwal dependency',exact:true}).click();
  await page.getByRole('button',{name:'Simpan operasi',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Perubahan tersimpan'}).waitFor();
  const persistedOperations=(await pool.query("SELECT data FROM project_modules WHERE kind='operations'")).rows[0].data;
  if(persistedOperations.phases[1].tasks[0].dependencies.length!==1)throw Error('Dependency was not persisted');
  await page.screenshot({
    path: "artifacts/wbs-timeline-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Operasional", exact: true }).click();
  await page.getByRole("heading", { name: "Kurva S", exact: true }).waitFor();
  if (!(await page.getByRole("region", { name: "Grafik Kurva S" }).locator("circle").count()))
    throw new Error("Kurva S tidak menampilkan node.");
  await page.getByLabel("Realisasi Inisiasi", { exact: true }).fill("40");
  await page
    .getByLabel("Catatan laporan", { exact: true })
    .fill("Catatan laporan pengujian.");
  await page.getByRole("button", { name: "Kendala", exact: true }).click();
  await page
    .getByLabel("Uraian kendala", { exact: true })
    .fill("Menunggu akses UAT");
  await page
    .getByLabel("Tindakan", { exact: true })
    .fill("Koordinasi dengan pelanggan");
  await page
    .getByRole("button", { name: "Terapkan kendala", exact: true })
    .click();
  await page.getByRole("button", { name: "Tambah catatan", exact: true }).click();
  const logbook = page.getByRole("dialog", { name: "Catatan Log Book" });
  await logbook.getByLabel("Aktivitas", { exact: true }).fill("Pengecekan lampiran UAT");
  await logbook.getByLabel("PIC", { exact: true }).fill("QA Manager");
  await logbook.getByLabel("Unggah lampiran Log Book").setInputFiles({
    name: "logbook-fixture.pdf", mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nSynthetic Log Book attachment"),
  });
  await logbook.getByText("logbook-fixture.pdf", { exact: true }).waitFor();
  await logbook.getByRole("button", { name: "Terapkan catatan" }).click();
  await page
    .getByRole("button", { name: "Simpan operasi", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  const portableDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Ekspor Log Book", exact: true }).click();
  await (await portableDownload).saveAs("artifacts/logbook-portable.xlsx");
  const portable = (await readExcel(resolve("artifacts/logbook-portable.xlsx"))).find((sheet) => sheet.sheet === "Lampiran");
  if (Buffer.from(portable.data[1][4], "base64").toString() !== "%PDF-1.4\nSynthetic Log Book attachment")
    throw new Error("Isi file lampiran hilang dari workbook.");
  await page.getByLabel("Impor Log Book", { exact: true }).setInputFiles("artifacts/logbook-portable.xlsx");
  await page.getByRole("status").filter({ hasText: "Perubahan belum disimpan" }).waitFor();
  await page.getByRole("button", { name: "Simpan operasi", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Perubahan tersimpan" }).waitFor();
  const importedFile = await page.getByRole("link", { name: "logbook-fixture.pdf", exact: true }).getAttribute("href");
  const importedResponse = await page.request.get(new URL(importedFile, webOrigin).href);
  if (!importedResponse.ok() || (await importedResponse.text()) !== "%PDF-1.4\nSynthetic Log Book attachment")
    throw new Error("File lampiran impor tidak dapat dibuka.");
  const exportedLogbook = page.waitForEvent("download");
  await page.getByRole("button", { name: "Ekspor", exact: true }).click();
  const logbookWorkbook = await exportedLogbook;
  await logbookWorkbook.saveAs("artifacts/operations-logbook.xlsx");
  const logbookSheet = (await readExcel(resolve("artifacts/operations-logbook.xlsx")))
    .find((sheet) => sheet.sheet === "Log Book");
  if (!logbookSheet?.data[1]?.includes("Pengecekan lampiran UAT"))
    throw new Error("Log Book tidak ikut diekspor.");
  await page.getByLabel("Impor Operations", { exact: true }).setInputFiles("artifacts/operations-logbook.xlsx");
  await page.getByRole("status").filter({ hasText: "Perubahan belum disimpan" }).waitFor();
  await page.getByRole("button", { name: "Simpan operasi", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Perubahan tersimpan" }).waitFor();
  await page.getByRole("link", { name: "logbook-fixture.pdf", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Daftar risiko", exact: true })
    .click();
  await page.getByLabel("Prepared by", { exact: true }).fill("QA Manager");
  await page.getByLabel("Tanggal register", { exact: true }).fill("2026-11-17");
  await page.getByRole("button", { name: "Risiko", exact: true }).click();
  await page
    .getByLabel("Identifikasi risiko", { exact: true })
    .fill("Keterlambatan persetujuan UAT");
  await page
    .getByLabel("Risk response plan", { exact: true })
    .fill("Jadwalkan review dan eskalasi");
  await page
    .getByRole("button", { name: "Terapkan risiko", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Simpan register", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  const assistant = page.locator("details.pmo-assistant");
  await assistant.locator("summary").click();
  await assistant.getByRole("button", { name: "Risiko", exact: true }).click();
  await assistant
    .getByRole("status")
    .filter({ hasText: "Keterlambatan persetujuan UAT" })
    .waitFor();
  const riskMenu = page.locator(".pmo-download-menu");
  async function downloadDocument(format) {
    await riskMenu.locator("summary").click();
    const event = page.waitForEvent("download");
    await riskMenu.getByRole("button", { name: format, exact: true }).click();
    return event;
  }
  await page.getByRole("button", { name: "Tampilan PDF", exact: true }).click();
  await page.locator(".pmo-pdf-preview canvas").waitFor();
  const pagination = page.getByRole("navigation", { name: "Halaman PDF" });
  await pagination.getByRole("status").filter({ hasText: /Halaman 1 dari/ }).waitFor();
  await page.screenshot({ path: "artifacts/risk-pdf-preview.png" });
  const pdfFile = await downloadDocument("PDF");
  await pdfFile.saveAs("artifacts/risk-register.pdf");
  if (!(await readFile("artifacts/risk-register.pdf")).subarray(0, 5).equals(Buffer.from("%PDF-")))
    throw new Error("Unduh PDF gagal menghasilkan dokumen.");
  await page.getByRole("button", { name: "Tampilan dokumen", exact: true }).click();
  const word = await downloadDocument("Word");
  await word.saveAs("artifacts/risk-register.docx");
  const { unzipSync, strFromU8 } = await import("fflate");
  const docx = unzipSync(await readFile("artifacts/risk-register.docx"));
  if (!strFromU8(docx["word/document.xml"]).includes("Keterlambatan persetujuan UAT"))
    throw new Error("Konten daftar risiko hilang dari Word.");
  const riskExcel = await downloadDocument("Excel");
  await riskExcel.saveAs("artifacts/risk-register.xlsx");
  const riskSheets = await readExcel(resolve("artifacts/risk-register.xlsx"));
  if (!riskSheets.some((sheet) => sheet.data.flat().includes("Keterlambatan persetujuan UAT")))
    throw new Error("Konten daftar risiko hilang dari Excel.");
  await page.screenshot({
    path: "artifacts/risk-register-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Penunjukan PM", exact: true })
    .click();
  await page.getByLabel("Penandatangan", { exact: true }).fill("Manager PMO");
  await page.getByLabel("Unit PM", { exact: true }).fill("Delivery");
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  await page.getByRole("button", { name: "Terbitkan surat", exact: true }).click();
  await page.locator(".pmo-paper").getByText("TERBIT", { exact: true }).waitFor();
  if (!(await page.getByLabel("Nama PM", { exact: true }).isDisabled()))
    throw new Error("Surat terbit masih bisa diedit.");
  await page.getByRole("button", { name: "Lesson Learned", exact: true }).click();
  await page.getByRole("button", { name: "Lesson Learned baru", exact: true }).click();
  await page.getByLabel("Deskripsi pembelajaran", { exact: true }).fill("Lakukan peninjauan kesiapan akses UAT sebelum kickoff.");
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Draf tersimpan" }).waitFor();
  await page.getByRole("button", { name: "Kembali ke arsip", exact: true }).click();
  await page.getByRole("button", { name: "Buka", exact: true }).click();
  if (!(await page.getByLabel("Deskripsi pembelajaran").inputValue()).includes("akses UAT"))
    throw new Error("Draf Lesson Learned hilang setelah membuka arsip.");
  await page.getByRole("button", { name: "Notulen (MOM)", exact: true }).click();
  await page
    .getByLabel("Tujuan rapat", { exact: true })
    .fill("Review implementasi");
  await page.getByLabel("Nama notulis", { exact: true }).fill("QA Manager");
  await page.getByLabel("Diketahui oleh", { exact: true }).fill("Manager PMO");
  await page
    .getByLabel("Hasil rapat saat ini", { exact: true })
    .fill("# Hasil evaluasi\n> Risiko\n- Risiko telah direview.\n\n1. Selesaikan UAT\n1. Konfirmasi jadwal");
  await page.getByRole("heading", { name: "Hasil evaluasi", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Simpan notulen", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Perubahan tersimpan" })
    .waitFor();
  await page.getByRole("button", { name: "BAST", exact: true }).click();
  for (const [kind, title] of [
    ["pekerjaan", "Berita Acara Serah Terima Pekerjaan"],
    ["monitoring", "Laporan Monitoring Capaian PDN"],
    ["verifikasi", "Pernyataan Verifikasi Akhir PDN"],
  ]) {
    await page.getByLabel("Templat BAST", { exact: true }).selectOption(kind);
    await page.getByRole("button", { name: "Muat contoh", exact: true }).click();
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
  }
  await page.getByLabel("PDN hasil verifikasi (%)", { exact: true }).fill("82,5");
  await page.getByText(/Capaian 2,5 poin persentase di atas komitmen/).waitFor();
  await page.getByRole("button", { name: "Simpan draf BAST", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Perubahan tersimpan" }).waitFor();
  const bast = (await pool.query("SELECT data FROM project_modules WHERE kind='bast'")).rows[0].data;
  if (bast.documents.length !== 3) throw new Error("Tiga draf BAST tidak tersimpan.");
  await page
    .getByRole("button", { name: "Rapat korporat", exact: true })
    .click();
  await page.getByRole("button", { name: "Buat rapat", exact: true }).click();
  await page
    .getByLabel("Judul rapat", { exact: true })
    .fill("Review portofolio QA");
  await page.getByLabel("Tanggal rapat", { exact: true }).fill("2026-11-23");
  await page.getByLabel("Moderator", { exact: true }).fill("Manager PMO");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Buat rapat", exact: true })
    .click();
  await page
    .getByLabel("Status review", { exact: true })
    .selectOption("updated");
  await page
    .getByLabel("Ringkasan pembaruan", { exact: true })
    .fill("Implementasi telah direview.");
  await page
    .getByRole("button", { name: "Simpan review proyek", exact: true })
    .click();
  await page.getByRole("button", { name: "Finalisasi", exact: true }).click();
  await page.getByText(/Final \/ terkunci/).waitFor();
  await page
    .getByRole("button", { name: "Pratinjau dokumen", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: "Summary & Memo — Corporate Meeting",
      exact: true,
    })
    .waitFor();
  await page.screenshot({
    path: "artifacts/corporate-meeting-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Memo Eksekutif", exact: true }).click();
  await page.getByRole("button", { name: "Buat Memo Eksekutif", exact: true }).click();
  await page.getByRole("heading", { name: "Memo Eksekutif Rapat Korporat", exact: true }).waitFor();
  await page.locator(".pmo-paper").getByText(/Implementasi telah direview/).waitFor();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();

  await page.getByRole('button',{name:'Asisten PMO',exact:true}).click();
  await page.getByRole('heading',{name:'Asisten PMO',exact:true}).waitFor();
  await page.getByText('Mode aturan lokal',{exact:true}).waitFor();
  await page.getByLabel('Pertanyaan',{exact:true}).fill('Ringkas progres minggu ini');
  await page.getByRole('button',{name:'Tanya',exact:true}).click();
  await page.locator('.pmo-turn .a').filter({hasText:'QA-001'}).waitFor();
  await page.getByLabel("Pertanyaan", { exact: true }).fill("Ekspor proyek QA-001 minggu ke 3 dalam PDF");
  await page.getByRole("button", { name: "Tanya", exact: true }).click();
  await page.getByText("Laporan QA-001 minggu W3 siap diunduh.", { exact: true }).waitFor();
  const weeklyPdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh PDF", exact: true }).click();
  await (await weeklyPdf).saveAs("artifacts/assistant-weekly.pdf");
  await page.locator("summary").filter({ hasText: "Contoh prompt" }).click();
  await page.getByRole("button", { name: "Buat contoh MOM", exact: true }).click();
  const sampleMom = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh Word", exact: true }).click();
  await (await sampleMom).saveAs("artifacts/assistant-sample-mom.docx");
  await page.getByLabel("Lampiran Asisten", { exact: true }).setInputFiles([
    "artifacts/assistant-weekly.pdf", "artifacts/assistant-sample-mom.docx", "artifacts/operations-logbook.xlsx",
  ]);
  await page.getByRole("button", { name: "Ringkas lampiran", exact: true }).click();
  const excerpts = page.locator(".pmo-turn .a").filter({ hasText: "Kutipan lampiran yang relevan" });
  for (const filename of ["assistant-weekly.pdf", "assistant-sample-mom.docx", "operations-logbook.xlsx"])
    await excerpts.getByText(filename, { exact: false }).first().waitFor();
  await page.screenshot({path:'artifacts/assistant-desktop.png',fullPage:true});
  // Exercise AI and quota-error presentation without sending fixture data to a paid API.
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.route('**/api/assistant/status',route=>route.fulfill({json:{mode:'ai',provider:'openai',model:'auto',models:['auto','gpt-6-luna','gpt-6.1-sol']}}));
  await page.route('**/api/assistant/ask',route=>route.fulfill({json:{answer:'QA-001: ringkasan sintetis.',mode:'ai',provider:'openai',model:route.request().postDataJSON().model,sources:['QA-001']}}));
  await page.getByRole('button',{name:'Asisten PMO',exact:true}).click();
  await page.getByText('AI · OpenAI · auto',{exact:true}).waitFor();
  await page.getByLabel('Model GPT').selectOption('gpt-6.1-sol');
  await page.getByLabel('Pertanyaan',{exact:true}).fill('Ringkas progres minggu ini');
  await page.getByRole('button',{name:'Tanya',exact:true}).click();
  await page.getByText(/Dijawab OpenAI · gpt-6.1-sol/).waitFor();
  await page.unroute('**/api/assistant/ask');
  await page.route('**/api/assistant/ask',route=>route.fulfill({json:{answer:'Ringkasan lokal sintetis.',mode:'rules',provider:'openai',fallback_reason:'saldo atau kuota OpenAI API tidak mencukupi',sources:['QA-001']}}));
  await page.getByLabel('Pertanyaan',{exact:true}).fill('Ringkas progres minggu ini');
  await page.getByRole('button',{name:'Tanya',exact:true}).click();
  await page.getByText('Mode lokal · OpenAI belum tersedia',{exact:true}).waitFor();
  await page.getByRole('status').filter({hasText:'Jawaban lokal digunakan karena saldo'}).waitFor();
  await page.screenshot({path:'artifacts/openai-quota-fallback.png',fullPage:true});
  await page.unroute('**/api/assistant/status');await page.unroute('**/api/assistant/ask');
  await page.getByRole('button',{name:'Administrasi',exact:true}).click();
  await page.getByRole("heading", { name: "Grup hak akses", exact: true }).waitFor();
  await page.getByText("Staff PMO", { exact: true }).first().waitFor();
  await page.getByText("Manajer PMO", { exact: true }).first().waitFor();
  await page.getByRole('heading',{name:'Status layanan',exact:true}).waitFor();
  await page.getByRole('button',{name:'Pengguna baru',exact:true}).click();
  const tempPassword=randomUUID()+randomUUID(),newPassword=randomUUID()+randomUUID();
  await page.getByLabel('Nama pengguna',{exact:true}).fill('QA Additional PM');
  await page.getByLabel('Email pengguna',{exact:true}).fill('newpm@example.test');
  await page.getByLabel('Role',{exact:true}).selectOption('pm');
  await page.getByLabel('Password sementara (minimal 12 karakter)',{exact:true}).fill(tempPassword);
  await page.getByRole('button',{name:'Simpan pengguna',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByText('newpm@example.test',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Pengaturan proyek',exact:true}).click();
  await page.getByLabel('Tambah anggota',{exact:true}).selectOption({label:'QA Additional PM · pm'});
  await page.getByRole('button',{name:'Tambahkan anggota',exact:true}).click();
  await page.getByText('QA Additional PM · pm',{exact:true}).first().waitFor();
  const other=await browser.newContext(),otherPage=await other.newPage();
  await otherPage.goto(webOrigin);
  await otherPage.getByLabel('Email').fill('newpm@example.test');
  await otherPage.getByLabel('Kata sandi',{exact:true}).fill(tempPassword);
  await otherPage.getByRole('button',{name:'Masuk',exact:true}).click();
  await otherPage.getByRole('heading',{name:'Ganti password',exact:true}).waitFor();
  await otherPage.getByLabel('Password saat ini',{exact:true}).fill(tempPassword);
  await otherPage.getByLabel('Password baru',{exact:true}).fill(newPassword);
  await otherPage.getByLabel('Konfirmasi password baru',{exact:true}).fill(newPassword);
  await otherPage.getByRole('button',{name:'Simpan password dan masuk kembali',exact:true}).click();
  await otherPage.getByRole('heading',{name:'Masuk'}).waitFor();
  await otherPage.getByLabel('Email').fill('newpm@example.test');
  await otherPage.getByLabel('Kata sandi',{exact:true}).fill(newPassword);
  await otherPage.getByRole('button',{name:'Masuk',exact:true}).click();
  await otherPage.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  if(await otherPage.getByRole('button',{name:'Administrasi',exact:true}).count())throw Error('PM can see admin navigation');
  await other.close();
  await page.getByRole('button',{name:'Dokumen & OCR',exact:true}).click();
  await page.getByRole('heading',{name:'Dokumen & OCR',exact:true}).waitFor();
  await page.getByLabel('File dokumen',{exact:true}).setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\\nSynthetic API browser upload fixture')});
  await page.getByRole('button',{name:'fixture.pdf',exact:true}).waitFor();
  const docId=(await pool.query('SELECT id FROM documents WHERE name=$1', ['fixture.pdf'])).rows[0].id;
  await pool.query("UPDATE documents SET status='needs_review',revision=1,category='bast',raw_text='BAST Browser Fixture',extracted_data=$1 WHERE id=$2",[JSON.stringify({fields:{document_number:{value:'BAST-001',page:1,box:null,confidence:null}},lines:[{text:'Nomor BAST: BAST-001',page:1,confidence:null}]}),docId]);
  await page.getByRole('button',{name:'Muat ulang hasil',exact:true}).click();
  await page.getByLabel('document_number',{exact:true}).fill('BAST-001-VERIFIED');
  await page.getByLabel('Catatan verifikasi',{exact:true}).fill('Checked synthetic source in automated browser test');
  await page.getByRole('button',{name:'Sahkan verifikasi',exact:true}).click();
  await page.getByText('Terverifikasi',{exact:true}).first().waitFor();
  await page.getByLabel('Cari nama atau isi dokumen',{exact:true}).fill('Browser Fixture');
  await page.getByRole('button',{name:'fixture.pdf',exact:true}).waitFor();
  await page.screenshot({path:'artifacts/document-center-desktop.png',fullPage:true});
  await page.getByRole("button", { name: "Proyek", exact: true }).click();
  const { default: writeExcel } = await import("write-excel-file/node");
  await writeExcel([
    { sheet: "Projects", data: [
      ["Kode", "Proyek", "Pelanggan", "Mulai", "Selesai", "Pilar"],
      ["QA-IMPORT-01", "Proyek impor QA", "Bank Mitra", "2026-11-17", "2026-12-17", "Infrastructure"],
    ] },
  ]).toFile("artifacts/project-import.xlsx");
  await page.getByRole("button", { name: "Impor Excel", exact: true }).click();
  await page.getByLabel("Pilih workbook proyek", { exact: true }).setInputFiles("artifacts/project-import.xlsx");
  await page.getByRole("button", { name: "Impor 1 proyek", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "1 proyek berhasil diimpor." }).waitFor();
  await page.getByRole("button", { name: "Detail Proyek impor QA", exact: true }).waitFor();
  await page.getByRole("group", { name: "Filter pilar" }).getByRole("button", { name: "Infrastructure", exact: true }).click();
  await page.getByRole("button", { name: "Detail Proyek impor QA", exact: true }).waitFor();
  await page.getByRole("button", { name: "Reset filter", exact: true }).click();
  const customerColumn = page.getByRole("columnheader", { name: "Pelanggan", exact: true });
  await customerColumn.getByRole("button").click();
  await customerColumn.getByRole("button").click();
  if (await customerColumn.getAttribute("aria-sort") !== "descending")
    throw new Error("Pengurutan kolom proyek gagal.");
  await page.getByRole("button", { name: "Detail Proyek impor QA", exact: true }).click();
  await page.getByRole("dialog").getByText("Sumber data", { exact: true }).waitFor();
  await page.getByRole("dialog").getByText("Excel", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Tutup", exact: true }).click();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();

  const webauthn = await page.context().newCDPSession(page);
  await webauthn.send("WebAuthn.enable");
  await webauthn.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });
  await page.getByRole("button", { name: "Pengaturan akun", exact: true }).click();
  await page.getByRole("button", { name: "Gelap", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.getByRole("button", { name: "Ungu", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.dataset.accent === "violet");
  await page.getByText("Sesi ini", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Tambah passkey", exact: true }).click();
  await page.getByLabel("Nama perangkat", { exact: true }).fill("Chromium virtual");
  await page.getByLabel("Konfirmasi password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Daftar", exact: true }).click();
  await page.getByRole("button", { name: "Hapus Chromium virtual", exact: true }).waitFor();
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await page.getByRole("button", { name: "Masuk dengan passkey", exact: true }).click();
  await page.getByRole("heading", { name: "Proyek", exact: true }).waitFor();
  await page.getByRole("region", { name: "Ringkasan portofolio" }).waitFor();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Cari proyek atau halaman" });
  await search.getByRole("searchbox").fill("QA-IMPORT-01");
  await search.getByRole("button", { name: /Proyek impor QA/ }).click();
  await page.getByRole("dialog", { name: "Proyek impor QA" }).waitFor();
  await page.getByRole("button", { name: "Tutup", exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 676 });
  await page.screenshot({ path: "artifacts/project-workspace-dark.png" });
  await webauthn.detach();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Buka navigasi" }).click();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector(".sidebar").getBoundingClientRect().right <= 0,
  );
  await page.screenshot({
    path: "artifacts/dashboard-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Buka navigasi" }).click();
  await page.getByRole("button", { name: "Penunjukan PM", exact: true }).click();
  const tabs = page.getByRole("group", { name: "Tampilan dokumen" });
  await tabs.getByRole("button", { name: "Pratinjau", exact: true }).click();
  await page.locator(".pmo-paper").waitFor();
  if (await page.getByLabel("Nama PM", { exact: true }).isVisible())
    throw new Error("Panel input masih terlihat di mode pratinjau mobile.");
  await page.getByRole("button", { name: "Buka navigasi" }).click();
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await page.getByRole("heading", { name: "Masuk" }).waitFor();
  await page.screenshot({ path: "artifacts/login-mobile.png", fullPage: true });
  await page.reload();
  await page.getByRole("heading", { name: "Masuk" }).waitFor();
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    "Browser smoke passed: password and passkey login, project import, portable Log Book, BAST, assignment archive, Lesson Learned, executive memo, theme preferences, document exports, assistant, group administration, OCR verification and mobile navigation.",
  );
} catch (error) {
  if (page) {
    await page
      .screenshot({ path: "artifacts/browser-failure.png", fullPage: true })
      .catch(() => {});
    console.error(
      (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(-6000),
    );
  }
  throw error;
} finally {
  await browser?.close();
  if (web) {
    web.kill();
    await new Promise((r) => {
      if (web.exitCode !== null) r();
      else web.once("exit", r);
    });
  }
  await app?.close();
  await pool.end();
  if (!/^test_[a-f0-9]{32}$/.test(schema)) throw new Error("Unsafe schema.");
  await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await db.end();
}
