import Excel from "exceljs";
import { saveAs } from "file-saver";
import jsPDF from "jspdf";
import logoUrl from "../../../assets/logo.png";
import { Row } from "./hubApi";

/*
 * Excel and PDF of a report, made to be handed on: the DBL mark, what the report was (period, filters, who made it)
 * and its key figures.
 *  - Excel: a Summary sheet, then every row of the filter (for one person: the list of their work).
 *  - PDF: one page with no list of records (toSheet): figures with their change, the trend, the breakdowns,
 *    the top lists or one person's cards, and a few sentences made from the figures. The records are in Excel.
 */

export type CellTone = "good" | "bad" | "warn";
export type ExportCol = {
  header: string;
  /** the column's width, in characters */
  width: number;
  value: (r: Row) => string | number | null | undefined;
  /** colours the cell: green, red or amber */
  tone?: (r: Row) => CellTone | null | undefined;
};
export type ExportInfo = {
  title: string; // "Tickets report"
  range: string; // "1 – 30 Nov 2026"
  filters: string[]; // "Status: Solved"
  /** the key figures: a card each */
  figures: { label: string; value: string; note?: string }[];
  /** one person's report (the Combined report): who they are */
  person?: { name: string; employeeId?: string | null; designation?: string | null; department?: string | null; units?: string | null };
  /** ... and their cards (tickets, tasks, working day), line by line */
  sections?: { title: string; rows: { label: string; value: string; tone?: "good" | "bad" }[] }[];
  /** a few sentences made from the figures (the Summary sheet): their heading, then each */
  notesTitle?: string;
  notes?: { text: string; tone?: "good" | "bad" }[];
  /** the rows: "Tickets", "Work done"; and what one of them is called ("tickets", "items") */
  list: string;
  noun: string;
  by: string; // who made it
};
/** The one-page PDF: what is drawn on it, top to bottom. */
export type SheetInfo = {
  title: string; // "Tickets report"
  /** the file's name and the foot, when they say more than the heading (a person's name) */
  fileTitle?: string;
  range: string;
  /** what the dates are of: "by the date raised" */
  dateNote?: string;
  /** the period the changes are against: "1 – 31 Oct 2026" */
  compared?: string;
  filters: string[];
  by: string;
  /** one person's page: who they are, and where they stand ("#3 of 25 by work done") */
  person?: NonNullable<ExportInfo["person"]> & { chips?: string[] };
  /** the key figures: the change on the period before, and a meter for a rate (0..100) */
  figures: { label: string; value: string; note?: string; change?: { text: string; dir: number; tone: string } | null; meter?: number | null }[];
  /**
   * the trend: two figures a day (or a month), drawn as lines. years: the points are years instead, drawn as bars,
   * one chart for each figure ("Assets by purchase year", "Value by purchase year"; money is in taka)
   */
  trend?: {
    title: string;
    a: string;
    b?: string;
    points: { name: string; a: number; b: number }[];
    years?: { title: string; key: "a" | "b"; money?: boolean }[];
  };
  /** breakdowns drawn as a bar in parts ("tickets" by status) */
  splits: { title: string; unit: string; rows: { name: string; value: number; color: string }[] }[];
  /** top lists: the value sets the bar, the text is what is printed */
  lists: { title: string; rows: { name: string; value: number; text: string; note?: string }[] }[];
  /** one person's cards, in place of the top lists */
  sections?: ExportInfo["sections"];
  notesTitle: string;
  notes: { text: string; tone?: "good" | "bad" }[];
};

const fileName = (info: { title: string; range: string }, ext: string) =>
  `${info.title} ${info.range}`.replace(/[^\w –-]+/g, "").replace(/\s+/g, " ").trim().replace(/ /g, "-").toLowerCase() + `.${ext}`;
const stamp = () => new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const count = (n: number) => n.toLocaleString("en-US");
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const initials = (name: string) =>
  name
    .replace(/^(md\.?|mohammad|mohammed|mst\.?)\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase();

/** The DBL mark, small and on white (the file's own is 1,563 px wide: far too heavy to put in every export). */
let logoOnce: Promise<string | null> | null = null;
const logoData = () =>
  (logoOnce ||= new Promise<string | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 192;
        const g = c.getContext("2d");
        if (!g) return resolve(null);
        g.fillStyle = "#fff";
        g.fillRect(0, 0, 192, 192);
        g.drawImage(img, 0, 0, 192, 192);
        resolve(c.toDataURL("image/jpeg", 0.92));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = logoUrl;
  }));

/* ───────────────────────────── Excel ───────────────────────────── */
const XL = { navy: "FF1A237E", ink: "FF0F172A", text: "FF334155", muted: "FF64748B", line: "FFE2E8F0", soft: "FFF5F8FC", white: "FFFFFFFF" };
const XL_TONE: Record<CellTone, string> = { good: "FF047857", bad: "FFB91C1C", warn: "FFB45309" };
const XL_BANDS = ["FF2563EB", "FF7C3AED", "FFD97706"]; // one person's cards: tickets, tasks, working day
const solid = (argb: string): Excel.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const sheetName = (t: string) => t.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Data";
const letter = (n: number) => {
  let s = "";
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
};

/**
 * Two sheets. "Summary": the mark, what the report was, the key figures (and one person's details and cards).
 * Then the rows: a title, then a table with a filter on every heading, a heading that stays while scrolling,
 * shaded lines and coloured results; set up to print on landscape pages with the heading on each.
 */
export const toExcel = async (info: ExportInfo, cols: ExportCol[], rows: Row[]) => {
  const book = new Excel.Workbook();
  book.creator = "DBL Connect";
  book.created = new Date();
  const made = stamp();

  // ── Summary
  const sum = book.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  sum.columns = [{ width: 9 }, { width: 30 }, { width: 60 }];
  const logo = await logoData();
  if (logo) sum.addImage(book.addImage({ base64: logo, extension: "jpeg" }), { tl: { col: 0.18, row: 0.2 }, ext: { width: 46, height: 46 } });
  sum.mergeCells("B1:C1");
  Object.assign(sum.getCell("B1"), { value: info.title, font: { bold: true, size: 16, color: { argb: XL.navy } }, alignment: { vertical: "middle" } });
  sum.getRow(1).height = 27;
  sum.mergeCells("B2:C2");
  Object.assign(sum.getCell("B2"), { value: `${info.range}  ·  ${count(rows.length)} ${info.noun}`, font: { size: 10.5, color: { argb: XL.muted } }, alignment: { vertical: "middle" } });
  sum.getRow(2).height = 19;

  let at = 4;
  const band = (title: string, argb = XL.navy) => {
    sum.mergeCells(at, 2, at, 3);
    Object.assign(sum.getCell(at, 2), { value: title, font: { bold: true, size: 10.5, color: { argb: XL.white } }, fill: solid(argb), alignment: { vertical: "middle", indent: 1 } });
    sum.getRow(at).height = 21;
    at++;
  };
  const line = (label: string, value: Excel.CellValue, tone?: CellTone | null, strong = false) => {
    const a = sum.getCell(at, 2);
    const b = sum.getCell(at, 3);
    Object.assign(a, { value: label, font: { size: 10, color: { argb: XL.muted } }, alignment: { vertical: "top", indent: 1 } });
    Object.assign(b, { value, font: { size: 10, bold: strong, color: { argb: tone ? XL_TONE[tone] : XL.ink } }, alignment: { vertical: "top", horizontal: "left", wrapText: true } });
    a.border = b.border = { bottom: { style: "thin", color: { argb: XL.line } } };
    at++;
  };
  band("Report details");
  line("Report", info.title, null, true);
  line("Period", info.range);
  line("Filters", info.filters.length ? info.filters.join("; ") : "None");
  line(upper(info.noun), rows.length);
  line("Made by", info.by);
  line("Made on", made);
  at++;
  if (info.person) {
    const p = info.person;
    band("Person");
    line("Name", p.name, null, true);
    (
      [
        ["Employee ID", p.employeeId],
        ["Designation", p.designation],
        ["Department", p.department],
        ["Looks after", p.units],
      ] as [string, string | null | undefined][]
    ).forEach(([k, v]) => v && line(k, v));
    at++;
  }
  if (info.figures.length) {
    band("Key figures");
    info.figures.forEach((f) =>
      line(f.label, f.note ? { richText: [{ text: f.value, font: { size: 10, bold: true, color: { argb: XL.ink } } }, { text: `     ${f.note}`, font: { size: 9.5, color: { argb: XL.muted } } }] } : f.value, null, true)
    );
    at++;
  }
  (info.sections || []).forEach((sec, i) => {
    band(sec.title, XL_BANDS[i % XL_BANDS.length]);
    sec.rows.forEach((r) => line(r.label, r.value, r.tone, true));
    at++;
  });
  if (info.notes?.length) {
    band(info.notesTitle || "Highlights");
    info.notes.forEach((nt) => {
      sum.mergeCells(at, 2, at, 3);
      const c = sum.getCell(at, 2);
      Object.assign(c, { value: nt.text, font: { size: 10, color: { argb: nt.tone ? XL_TONE[nt.tone] : XL.text } }, alignment: { vertical: "top", wrapText: true, indent: 1 } });
      c.border = { bottom: { style: "thin", color: { argb: XL.line } } };
      sum.getRow(at).height = 15 * Math.max(1, Math.ceil(nt.text.length / 98)); // (a merged cell does not grow by itself)
      at++;
    });
    at++;
  }
  sum.pageSetup = { orientation: "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ── the rows
  const HEAD = 4;
  const sheet = book.addWorksheet(sheetName(info.list), { views: [{ state: "frozen", ySplit: HEAD, showGridLines: false }] });
  const sample = rows.slice(0, 60);
  const numeric = cols.map((c) => {
    const vals = sample.map((r) => c.value(r)).filter((v) => v != null && v !== "");
    return vals.length > 0 && vals.every((v) => typeof v === "number");
  });
  sheet.columns = cols.map((c, i) => ({
    key: `c${i}`,
    width: Math.max(c.width, c.header.length + 4),
    style: { font: { size: 10, color: { argb: XL.text } }, alignment: { vertical: "top", wrapText: c.width >= 36 } },
  }));
  const across = Math.max(1, Math.min(cols.length, 8));
  sheet.mergeCells(1, 1, 1, across);
  Object.assign(sheet.getCell(1, 1), { value: info.title, font: { bold: true, size: 14, color: { argb: XL.navy } }, alignment: { vertical: "middle", wrapText: false } });
  sheet.getRow(1).height = 24;
  sheet.mergeCells(2, 1, 2, across);
  Object.assign(sheet.getCell(2, 1), {
    value: [info.range, ...info.filters, `${count(rows.length)} ${info.noun}`, `Made by ${info.by} on ${made}`].join("  ·  "),
    font: { size: 9.5, color: { argb: XL.muted } },
    alignment: { vertical: "middle", wrapText: false },
  });
  const head = sheet.getRow(HEAD);
  cols.forEach((c, i) => {
    Object.assign(head.getCell(i + 1), {
      value: c.header,
      font: { bold: true, size: 10, color: { argb: XL.white } },
      fill: solid(XL.navy),
      alignment: { vertical: "middle", horizontal: numeric[i] ? "right" : "left", wrapText: true },
      border: { right: { style: "thin", color: { argb: "FF303B9A" } } },
    });
  });
  head.height = 24;
  sheet.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: HEAD, column: cols.length } };
  const toned = cols.map((c, i) => (c.tone ? i : -1)).filter((i) => i >= 0);
  rows.forEach((r) => {
    const row = sheet.addRow(cols.map((c) => c.value(r) ?? ""));
    toned.forEach((i) => {
      const tone = (cols[i].tone as NonNullable<ExportCol["tone"]>)(r);
      if (tone) row.getCell(i + 1).font = { size: 10, bold: true, color: { argb: XL_TONE[tone] } };
    });
  });
  if (rows.length) {
    // every other line shaded (one rule for the whole table, however long)
    sheet.addConditionalFormatting({
      ref: `A${HEAD + 1}:${letter(cols.length)}${HEAD + rows.length}`,
      rules: [{ type: "expression", priority: 1, formulae: ["MOD(ROW(),2)=0"], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: XL.soft } } } }],
    });
  }
  sheet.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } };
  sheet.headerFooter.oddFooter = `&L&8DBL Connect · ${info.title.replace(/&/g, "&&")} · ${info.range}&R&8Page &P of &N`;

  saveAs(new Blob([await book.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName(info, "xlsx"));
};

/* ───────────────────────────── PDF ───────────────────────────── */
type RGB = [number, number, number];
const NAVY: RGB = [26, 35, 126];
const INK: RGB = [15, 23, 42];
const TEXT: RGB = [51, 65, 85];
const MUTED: RGB = [100, 116, 139];
const LINE: RGB = [226, 232, 240];
const SOFT: RGB = [247, 249, 252];
const TRACK: RGB = [238, 242, 247];
const WHITE: RGB = [255, 255, 255];
type Accent = { main: RGB; soft: RGB; ink: RGB };
const BLUE: Accent = { main: [37, 99, 235], soft: [239, 245, 255], ink: [29, 78, 216] };
const GREEN: Accent = { main: [5, 150, 105], soft: [236, 253, 245], ink: [4, 120, 87] };
const AMBER: Accent = { main: [217, 119, 6], soft: [255, 251, 235], ink: [180, 83, 9] };
const VIOLET: Accent = { main: [124, 58, 237], soft: [245, 243, 255], ink: [109, 40, 217] };
const SKY: Accent = { main: [2, 132, 199], soft: [240, 249, 255], ink: [3, 105, 161] };
const ROSE: Accent = { main: [225, 29, 72], soft: [255, 241, 242], ink: [190, 18, 60] };
const CARD_ACCENTS = [BLUE, GREEN, AMBER, VIOLET, SKY, ROSE]; // the key figures, as on the page
const SECTION_ACCENTS = [BLUE, VIOLET, AMBER]; // one person's cards: tickets, tasks, working day
const LIST_ACCENTS = [BLUE, GREEN, VIOLET]; // the top lists
const PDF_TONE: Record<CellTone, RGB> = { good: [4, 120, 87], bad: [185, 28, 28], warn: [180, 83, 9] };

// the PDF's built-in font has no taka sign and only western letters
const plain = (v: unknown) =>
  String(v ?? "")
    .replace(/৳/g, "BDT ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF–—·×]/g, "?");
const rgbOf = (hex: string): RGB => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return MUTED;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** The PDF's pen (font, colours, text cut to its room) and the parts every report's page has. */
const penOf = (doc: jsPDF) => {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 36;
  const font = (style: "normal" | "bold", size: number, color: RGB) => doc.setFont("helvetica", style).setFontSize(size).setTextColor(color[0], color[1], color[2]);
  const fillOf = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const strokeOf = (c: RGB, w: number) => doc.setDrawColor(c[0], c[1], c[2]).setLineWidth(w);
  /** One line of the current font, cut with dots when it is wider than the room. */
  const fit = (text: string, room: number) => {
    let t = plain(text);
    if (doc.getTextWidth(t) <= room) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > room) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  /** The current font's lines for a room: at most `max`, the last cut with dots when there was more. */
  const wrap = (text: string, room: number, max: number) => {
    const lines = doc.splitTextToSize(plain(text), room) as string[];
    if (lines.length <= max) return lines;
    return [...lines.slice(0, max - 1), fit(lines.slice(max - 1).join(" "), room)];
  };
  /** A white card with a hairline border. */
  const card = (x: number, y: number, w: number, h: number, fill: RGB = WHITE) => {
    fillOf(fill);
    strokeOf(LINE, 0.8);
    doc.roundedRect(x, y, w, h, 7, 7, "FD");
  };

  /** The head of the first page: the mark, what the report is, who made it. Returns where the page goes on. */
  const head = (logo: string | null, title: string, sub: string, by: string, made: string) => {
    const side = Math.min(190, W * 0.29);
    let x = M;
    if (logo) {
      doc.addImage(logo, "JPEG", M, 22, 46, 46);
      x = M + 58;
    }
    font("bold", 18, NAVY);
    doc.text(fit(title, W - M - x - side - 10), x, 44);
    font("normal", 10, MUTED);
    if (doc.getTextWidth(plain(sub)) > W - M - x - side - 10) font("normal", 9, MUTED);
    doc.text(fit(sub, W - M - x - side - 10), x, 61);
    font("bold", 10, NAVY);
    doc.text("DBL Connect", W - M, 38, { align: "right" });
    // (a long name gets a smaller size before it is cut)
    const who = `Made by ${by}`;
    font("normal", [8.5, 7.8, 7.2].find((z) => font("normal", z, MUTED).getTextWidth(plain(who)) <= side) || 7.2, MUTED);
    doc.text(fit(who, side), W - M, 51, { align: "right" });
    font("normal", 8.5, MUTED);
    doc.text(made, W - M, 63, { align: "right" });
    strokeOf(LINE, 1);
    doc.line(M, 80, W - M, 80);
    strokeOf(BLUE.main, 2.4);
    doc.line(M, 80, M + 70, 80);
    return 94;
  };

  /** The filters, as chips. Returns where the page goes on (the same place when there are none). */
  const chips = (filters: string[], top: number) => {
    if (!filters.length) return top;
    let y = top;
    font("normal", 8.5, MUTED);
    doc.text("Filters", M, y + 12.2);
    let cx = M + doc.getTextWidth("Filters") + 9;
    filters.forEach((f) => {
      font("bold", 8.5, BLUE.ink);
      const t = fit(f, 280);
      const w = doc.getTextWidth(t) + 16;
      if (cx + w > W - M) {
        cx = M;
        y += 23;
      }
      fillOf(BLUE.soft);
      strokeOf([191, 219, 254], 0.6);
      doc.roundedRect(cx, y, w, 18, 9, 9, "FD");
      doc.text(t, cx + 8, y + 12.2);
      cx += w + 6;
    });
    return y + 28;
  };

  const SEC_HEAD = 23;
  const sectionsHeight = (list: NonNullable<ExportInfo["sections"]>, rowH: number) => (list.length ? SEC_HEAD + Math.max(...list.map((s) => s.rows.length)) * rowH + 7 : 0);
  /** One person's cards, side by side: a coloured heading, then a line each. */
  const sections = (list: NonNullable<ExportInfo["sections"]>, y: number, rowH: number) => {
    const n = list.length;
    const gap = 10;
    const sw = (W - 2 * M - gap * (n - 1)) / n;
    const sh = sectionsHeight(list, rowH);
    list.forEach((sec, i) => {
      const a = SECTION_ACCENTS[i % SECTION_ACCENTS.length];
      const sx = M + i * (sw + gap);
      fillOf(WHITE);
      doc.roundedRect(sx, y, sw, sh, 7, 7, "F");
      fillOf(a.soft);
      doc.roundedRect(sx, y, sw, SEC_HEAD, 7, 7, "F");
      doc.rect(sx, y + SEC_HEAD - 8, sw, 8, "F"); // (square under the rounded top)
      fillOf(a.main);
      doc.circle(sx + 15, y + SEC_HEAD / 2, 3, "F");
      font("bold", 9.5, a.ink);
      doc.text(plain(sec.title), sx + 24, y + SEC_HEAD / 2 + 3.3);
      sec.rows.forEach((r, k) => {
        const ry = y + SEC_HEAD + rowH - 2.5 + k * rowH;
        font("bold", 8.5, r.tone ? PDF_TONE[r.tone] : INK);
        const vw = doc.getTextWidth(plain(r.value));
        doc.text(plain(r.value), sx + sw - 12, ry, { align: "right" });
        font("normal", 8.5, TEXT);
        doc.text(fit(r.label, sw - 24 - vw - 6), sx + 12, ry);
        if (k < sec.rows.length - 1) {
          strokeOf(TRACK, 0.5);
          doc.line(sx + 12, ry + 4.8, sx + sw - 12, ry + 4.8);
        }
      });
      strokeOf(LINE, 0.8);
      doc.roundedRect(sx, y, sw, sh, 7, 7, "S");
    });
    return y + sh;
  };

  /** Every page: the report's name at the foot (and, after the first page, at the top), with the page number. */
  const foot = (title: string, range: string) => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      if (i > 1) {
        font("bold", 9, NAVY);
        doc.text(fit(title, W / 2), M, 30);
        font("normal", 8.5, MUTED);
        doc.text(plain(range), W - M, 30, { align: "right" });
        strokeOf(LINE, 0.6);
        doc.line(M, 37, W - M, 37);
      }
      strokeOf(LINE, 0.6);
      doc.line(M, H - 30, W - M, H - 30);
      font("normal", 8, MUTED);
      doc.text(fit(`DBL Connect   ·   ${title}   ·   ${range}`, W - 2 * M - 90), M, H - 17);
      doc.text(`Page ${i} of ${pages}`, W - M, H - 17, { align: "right" });
    }
  };
  return { W, H, M, font, fillOf, strokeOf, fit, wrap, card, head, chips, sections, sectionsHeight, foot };
};

/* ───────────────────────────── the one-page PDF ───────────────────────────── */
/** A round step for a chart's lines: 1, 2, 5, 10, 20, 50 ... (whole numbers: these are counts). */
const stepOf = (peak: number, lines: number) => {
  const raw = peak / lines;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))));
  const n = raw / pow;
  return Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow);
};
const short = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v));
/** taka on a chart: crore, lakh, thousand */
const shortMoney = (v: number) => (v >= 1e7 ? `${Math.round(v / 1e6) / 10}Cr` : v >= 1e5 ? `${Math.round(v / 1e4) / 10}L` : short(Math.round(v)));
/** Which points get their name under a chart: every nth, and the last one when it is not on top of another. */
const namedOf = (n: number, every: number) => {
  const last = n - 1;
  const out: number[] = [];
  for (let i = 0; i <= last; i += every) out.push(i);
  if (out[out.length - 1] !== last) {
    if (last - out[out.length - 1] < every * 0.6 && out.length > 1) out.pop();
    out.push(last);
  }
  return out;
};

/**
 * One A4 page to hand on, with no list of records (every report): the mark and who made it; the
 * filters; one person's details; the key figures with their change on the period before; the trend, drawn
 * (lines by day or month, or bars by year);
 * the breakdowns; the top lists (or one person's cards); and a few sentences made from the figures.
 * The chart takes the room that is left, and a line of a list or a note goes before the page would run over.
 */
export const toSheet = async (info: SheetInfo) => {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  const pen = penOf(doc);
  const { W, H, M, font, fillOf, strokeOf, fit, wrap } = pen;
  const CW = W - 2 * M;
  const GAP = 11;
  const END = H - 41; // (the foot's line is at H - 30)

  let y = pen.head(await logoData(), info.title, [info.range, info.dateNote].filter(Boolean).join("   ·   "), info.by, stamp());
  y = pen.chips(info.filters, y);

  // ── one person: who they are, and where they stand
  if (info.person) {
    const p = info.person;
    const h = 64;
    pen.card(M, y, CW, h, SOFT);
    fillOf(BLUE.main);
    doc.circle(M + 32, y + h / 2, 18, "F");
    font("bold", 12, WHITE);
    doc.text(plain(initials(p.name)) || "?", M + 32, y + h / 2 + 4.2, { align: "center" });
    const left = 206;
    const about = [p.employeeId ? `ID ${p.employeeId}` : "", p.designation || ""].filter(Boolean).join("   ·   ");
    const tags = (p.chips || []).join("   ·   ");
    const ty = tags ? y + 23 : y + 29;
    font("bold", 13, INK);
    doc.text(fit(p.name, left), M + 61, ty);
    font("normal", 9, MUTED);
    doc.text(fit(about, left), M + 61, ty + 14);
    if (tags) {
      font("bold", 8, BLUE.ink);
      doc.text(fit(tags, left), M + 61, ty + 27.5);
    }
    // department, and the units they look after (up to three lines)
    const fx = M + 61 + left + 24;
    const lw = 62;
    const room = W - M - 13 - fx - lw;
    strokeOf(LINE, 0.8);
    doc.line(fx - 12, y + 11, fx - 12, y + h - 11);
    let fy = y + 20;
    (
      [
        ["DEPARTMENT", p.department, 1],
        ["LOOKS AFTER", p.units, 3],
      ] as [string, string | null | undefined, number][]
    ).forEach(([k, v, max]) => {
      if (!v) return;
      font("bold", 6.8, MUTED);
      doc.text(k, fx, fy);
      font("normal", 9, INK);
      const lines = wrap(v, room, max);
      doc.text(lines, fx + lw, fy, { lineHeightFactor: 1.22 });
      fy += lines.length * 11 + 4;
    });
    y += h + GAP;
  }

  // ── the key figures: a card each, with its change on the period before
  if (info.figures.length) {
    font("bold", 10, NAVY);
    doc.text("Key figures", M, y + 8);
    if (info.compared) {
      font("normal", 8, MUTED);
      doc.text(plain(`Change against ${info.compared}`), W - M, y + 8, { align: "right" });
    }
    y += 15;
    const n = info.figures.length;
    const per = Math.min(5, Math.max(n, 3));
    const gap = 8;
    const cw = (CW - gap * (per - 1)) / per;
    const ch = 77;
    info.figures.forEach((f, i) => {
      const cx = M + (i % per) * (cw + gap);
      const cy = y + Math.floor(i / per) * (ch + gap);
      const a = CARD_ACCENTS[i % CARD_ACCENTS.length];
      const tx = cx + 16;
      const room = cw - 24;
      pen.card(cx, cy, cw, ch);
      fillOf(a.main);
      doc.roundedRect(cx + 7, cy + 10, 3, ch - 20, 1.5, 1.5, "F");
      // (the font has no taka sign: the currency goes to the label, and the figure keeps its size)
      const taka = f.value.startsWith("\u09f3");
      const value = taka ? f.value.slice(1).trim() : f.value;
      font("bold", 6.8, MUTED);
      doc.text(fit(`${f.label}${taka ? " (BDT)" : ""}`.toUpperCase(), room), tx, cy + 16);
      const size = [15, 13.5, 12, 10.5].find((z) => font("bold", z, INK).getTextWidth(plain(value)) <= room) || 10.5;
      font("bold", size, INK);
      doc.text(fit(value, room), tx, cy + 34);
      let ty = cy + 46;
      if (f.change) {
        if (!f.change.dir) {
          font("normal", 7.5, MUTED);
          doc.text("No change", tx, ty);
        } else {
          const col = f.change.tone === "good" ? PDF_TONE.good : f.change.tone === "bad" ? PDF_TONE.bad : MUTED;
          fillOf(col);
          if (f.change.dir > 0) doc.triangle(tx, ty - 0.5, tx + 5.6, ty - 0.5, tx + 2.8, ty - 5.4, "F");
          else doc.triangle(tx, ty - 5.2, tx + 5.6, ty - 5.2, tx + 2.8, ty - 0.3, "F");
          font("bold", 7.5, col);
          doc.text(fit(f.change.text, room - 9), tx + 8.2, ty);
        }
        ty += 10.5;
      }
      const meter = f.meter != null && Number.isFinite(f.meter);
      if (f.note) {
        font("normal", 6.8, MUTED);
        doc.text(wrap(f.note, room, f.change ? 2 : 3), tx, ty, { lineHeightFactor: 1.2 });
      }
      if (meter) {
        fillOf(TRACK);
        doc.roundedRect(tx, cy + ch - 7.5, room, 2.6, 1.3, 1.3, "F");
        const part = Math.max(0, Math.min(100, f.meter as number)) / 100;
        if (part > 0) {
          fillOf(a.main);
          doc.roundedRect(tx, cy + ch - 7.5, Math.max(2.6, room * part), 2.6, 1.3, 1.3, "F");
        }
      }
    });
    y += Math.ceil(n / per) * (ch + gap) - gap + GAP;
  }

  // ── what is still to draw, measured: the chart takes the room that is left
  const secs = info.sections || [];
  const SEC_ROW = 15;
  const secH = pen.sectionsHeight(secs, SEC_ROW);
  const splitCols = (rows: number) => (info.splits.length === 1 ? Math.min(4, Math.max(1, rows)) : rows <= 2 ? 1 : 2);
  const splitH = info.splits.length ? 45 + Math.max(1, ...info.splits.map((s) => Math.ceil(s.rows.length / splitCols(s.rows.length)))) * 13 + 5 : 0;
  const LIST_HEAD = 27;
  const rowH = (r: { note?: string }) => (r.note ? 25.5 : 17.5);
  const listBody = (take: number) => Math.max(17.5, ...info.lists.map((l) => l.rows.slice(0, take).reduce((a, r) => a + rowH(r), 0)));
  const listH = (take: number) => (info.lists.length ? LIST_HEAD + listBody(take) + 5 : 0);
  const NOTE_ROOM = CW - 48;
  font("normal", 9, TEXT);
  const noteLines = info.notes.map((nt) => doc.splitTextToSize(plain(nt.text), NOTE_ROOM) as string[]);
  const notesH = (k: number) => (k ? 27 + noteLines.slice(0, k).reduce((a, l) => a + l.length * 11.7 + 4.5, 0) + 4 : 0);
  const rest = (take: number, k: number) => [secH, splitH, listH(take), notesH(k)].filter(Boolean).reduce((a, h) => a + h + GAP, 0) - GAP;
  let take = 6;
  let keep = info.notes.length;
  const chartRoom = () => END - y - rest(take, keep) - GAP;
  if (info.trend) {
    while (chartRoom() < 132 && take > 4) take--;
    while (chartRoom() < 100 && keep > 2) keep--;
    while (chartRoom() < 100 && take > 2) take--;
  } else {
    while (y + rest(take, keep) > END && take > 2) take--;
    while (y + rest(take, keep) > END && keep > 1) keep--;
  }

  // ── by year: a bar a year, one chart for each figure (how many, and what they cost)
  if (info.trend?.years) {
    const t = info.trend;
    const panels = info.trend.years;
    const h = Math.max(96, Math.min(190, chartRoom()));
    const gap = 10;
    const w = (CW - gap * (panels.length - 1)) / panels.length;
    const pts = t.points;
    panels.forEach((pn, i) => {
      const a = i ? GREEN : BLUE;
      const x0 = M + i * (w + gap);
      pen.card(x0, y, w, h);
      font("normal", 8, MUTED);
      const uw = pn.money ? doc.getTextWidth("in BDT") + 10 : 0;
      if (pn.money) doc.text("in BDT", x0 + w - 13, y + 18, { align: "right" });
      font("bold", 9.5, INK);
      doc.text(fit(pn.title, w - 26 - uw), x0 + 13, y + 18);
      const px = x0 + 38;
      const pw = w - 38 - 14;
      const py = y + 39;
      const ph = h - 39 - 25;
      const base = py + ph;
      const peak = Math.max(0, ...pts.map((p) => p[pn.key]));
      if (!pts.length || !peak) {
        font("normal", 9, MUTED);
        doc.text(pn.money ? "No prices on record" : "Nothing to show", x0 + w / 2, py + ph / 2 + 3, { align: "center" });
        return;
      }
      const axis = pn.money ? shortMoney : short;
      const said = (v: number) => (pn.money ? shortMoney(v) : count(v));
      const step = stepOf(peak, ph < 70 ? 2 : 4);
      const top = Math.ceil(peak / step) * step;
      const Y = (v: number) => base - (v / top) * ph;
      for (let k = 0; k * step <= top + 1e-9; k++) {
        const gy = Y(k * step);
        strokeOf(k ? [228, 233, 240] : [203, 213, 225], 0.5);
        doc.line(px, gy, px + pw, gy);
        font("normal", 7, MUTED);
        doc.text(axis(k * step), px - 6, gy + 2.4, { align: "right" });
      }
      const slot = pw / pts.length;
      const bar = Math.min(22, slot * 0.64);
      const X = (k: number) => px + slot * (k + 0.5);
      // a number on every bar when there are few; else on the tallest
      const each = slot >= 26;
      const tallest = pts.findIndex((p) => p[pn.key] === peak);
      pts.forEach((p, k) => {
        const v = p[pn.key];
        if (!(v > 0)) return;
        const tall = Math.max(0.8, base - Y(v));
        const r = Math.min(2, bar / 2);
        fillOf(a.main);
        if (tall > 2 * r + 1) {
          doc.roundedRect(X(k) - bar / 2, base - tall, bar, tall, r, r, "F");
          doc.rect(X(k) - bar / 2, base - r - 0.5, bar, r + 0.5, "F"); // (square on the line)
        } else doc.rect(X(k) - bar / 2, base - tall, bar, tall, "F");
        if (each || k === tallest) {
          font("bold", 7.5, a.ink);
          const tw = doc.getTextWidth(said(v));
          const tx = Math.min(Math.max(X(k), px + tw / 2), px + pw - tw / 2);
          fillOf(WHITE); // (clear of the chart's lines)
          doc.rect(tx - tw / 2 - 2, base - tall - 10.2, tw + 4, 8.4, "F");
          font("bold", 7.5, a.ink);
          doc.text(said(v), tx, base - tall - 3.5, { align: "center" });
        }
      });
      font("normal", 7, MUTED);
      namedOf(pts.length, Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(pw / 30))))).forEach((k) => doc.text(plain(pts[k].name), X(k), base + 12, { align: "center" }));
    });
    y += h + GAP;
  }

  // ── the trend, drawn: an area and a line for the first figure, a line for the second
  if (info.trend && !info.trend.years) {
    const t = info.trend;
    const h = Math.max(96, Math.min(190, chartRoom()));
    pen.card(M, y, CW, h);
    font("bold", 9.5, INK);
    doc.text(plain(t.title), M + 13, y + 18);
    let lx = W - M - 13;
    (
      [
        [t.b, GREEN],
        [t.a, BLUE],
      ] as [string | undefined, Accent][]
    ).forEach(([label, a]) => {
      if (!label) return;
      font("normal", 8, TEXT);
      const w = doc.getTextWidth(plain(label));
      doc.text(plain(label), lx, y + 18, { align: "right" });
      if (a === GREEN) {
        strokeOf(a.main, 1.3);
        doc.setLineDashPattern([3.4, 2.4], 0);
        doc.line(lx - w - 18, y + 15.2, lx - w - 5, y + 15.2);
        doc.setLineDashPattern([], 0);
        lx -= w + 30;
      } else {
        fillOf(a.main);
        doc.circle(lx - w - 6, y + 15.2, 2.6, "F");
        lx -= w + 22;
      }
    });
    const px = M + 38;
    const pw = CW - 38 - 18;
    const py = y + 33;
    const ph = h - 33 - 25;
    const base = py + ph;
    const pts = t.points;
    const peak = Math.max(0, ...pts.map((p) => Math.max(p.a, t.b ? p.b : 0)));
    if (!pts.length || !peak) {
      font("normal", 9, MUTED);
      doc.text("Nothing in this period", M + CW / 2, py + ph / 2 + 3, { align: "center" });
    } else {
      const step = stepOf(peak, ph < 70 ? 2 : 4);
      const top = Math.ceil(peak / step) * step;
      const few = pts.length <= 3; // a day or two: bars
      const X = (i: number) => (few ? px + (pw * (i + 0.5)) / pts.length : px + (i * pw) / (pts.length - 1));
      const Y = (v: number) => base - (v / top) * ph;
      if (!few) {
        fillOf([228, 238, 255]);
        doc.lines([[0, Y(pts[0].a) - base], ...pts.slice(1).map((p, i) => [X(i + 1) - X(i), Y(p.a) - Y(pts[i].a)]), [0, base - Y(pts[pts.length - 1].a)]], X(0), base, [1, 1], "F", true);
      }
      for (let k = 0; k * step <= top + 1e-9; k++) {
        const gy = Y(k * step);
        strokeOf(k ? [228, 233, 240] : [203, 213, 225], 0.5);
        doc.line(px, gy, px + pw, gy);
        font("normal", 7, MUTED);
        doc.text(short(k * step), px - 6, gy + 2.4, { align: "right" });
      }
      if (few) {
        const bar = Math.min(30, pw / pts.length / 5);
        pts.forEach((p, i) =>
          (
            [
              ["a", BLUE, t.b ? -bar - 1.5 : -bar / 2],
              ["b", GREEN, 1.5],
            ] as ["a" | "b", Accent, number][]
          ).forEach(([key, a, dx]) => {
            if (key === "b" && !t.b) return;
            const up = Y(p[key]);
            fillOf(a.main);
            if (base - up >= 4) doc.roundedRect(X(i) + dx, up, bar, base - up, 2, 2, "F");
            else if (p[key] > 0) doc.rect(X(i) + dx, up, bar, base - up, "F");
            font("bold", 7.5, a.ink);
            doc.text(count(p[key]), X(i) + dx + bar / 2, up - 3.5, { align: "center" });
          })
        );
      }
      doc.setLineJoin("round");
      doc.setLineCap("round");
      (
        [
          ["a", BLUE],
          ["b", GREEN],
        ] as ["a" | "b", Accent][]
      ).forEach(([key, a]) => {
        if (few || (key === "b" && !t.b)) return;
        strokeOf(a.main, 1.3);
        doc.setLineDashPattern(key === "b" ? [2.6, 3.4] : [], 0);
        if (pts.length > 1) doc.lines(pts.slice(1).map((p, i) => [X(i + 1) - X(i), Y(p[key]) - Y(pts[i][key])]), X(0), Y(pts[0][key]), [1, 1], "S", false);
        doc.setLineDashPattern([], 0);
        if (pts.length <= 14)
          pts.forEach((p, i) => {
            fillOf(WHITE);
            strokeOf(a.main, 1.1);
            doc.circle(X(i), Y(p[key]), 2, "FD");
          });
      });
      doc.setLineJoin("miter");
      doc.setLineCap("butt");
      // about seven dates under it; the last one too, when it is not on top of another
      font("normal", 7, MUTED);
      namedOf(pts.length, Math.max(1, Math.ceil(pts.length / 7))).forEach((i) => doc.text(plain(pts[i].name), X(i), base + 12, { align: "center" }));
    }
    y += h + GAP;
  }

  // ── one person's cards: tickets, tasks, working day
  if (secs.length) y = pen.sections(secs, y, SEC_ROW) + GAP;

  // ── the breakdowns: a bar in parts, then each part with its number and share
  if (info.splits.length) {
    const n = info.splits.length;
    const gap = 10;
    const sw = (CW - gap * (n - 1)) / n;
    info.splits.forEach((sp, i) => {
      const sx = M + i * (sw + gap);
      const total = sp.rows.reduce((a, r) => a + r.value, 0);
      pen.card(sx, y, sw, splitH);
      font("bold", 9.5, INK);
      doc.text(plain(sp.title), sx + 13, y + 18);
      font("normal", 8, MUTED);
      doc.text(plain(`${count(total)} ${sp.unit}`), sx + sw - 13, y + 18, { align: "right" });
      const bx = sx + 13;
      const bw = sw - 26;
      fillOf(TRACK);
      doc.rect(bx, y + 27, bw, 8, "F");
      if (total) {
        let at = bx;
        sp.rows.forEach((r) => {
          const w = (bw * r.value) / total;
          const c = rgbOf(r.color);
          fillOf(c);
          doc.rect(at, y + 27, w, 8, "F");
          at += w;
        });
        // a white hairline between the parts
        at = bx;
        strokeOf(WHITE, 1);
        sp.rows.slice(0, -1).forEach((r) => {
          at += (bw * r.value) / total;
          doc.line(at, y + 26.5, at, y + 35.5);
        });
      }
      const cols = splitCols(sp.rows.length);
      const colW = (bw - (cols - 1) * 14) / cols;
      const pctOf = (r: { value: number }) => (total ? `${Math.round((r.value / total) * 1000) / 10}%` : "");
      font("normal", 7.5, MUTED);
      const pw = Math.max(0, ...sp.rows.map((r) => doc.getTextWidth(pctOf(r)))) + 6;
      sp.rows.forEach((r, k) => {
        const ex = bx + (k % cols) * (colW + 14);
        const ey = y + 51 + Math.floor(k / cols) * 13;
        fillOf(rgbOf(r.color));
        doc.circle(ex + 3, ey - 2.8, 2.6, "F");
        font("normal", 7.5, MUTED);
        doc.text(pctOf(r), ex + colW, ey, { align: "right" });
        font("bold", 8, INK);
        const vw = doc.getTextWidth(count(r.value));
        doc.text(count(r.value), ex + colW - pw, ey, { align: "right" });
        font("normal", 8, TEXT);
        doc.text(fit(r.name, colW - 10 - pw - vw - 5), ex + 10, ey);
      });
      if (!sp.rows.length) {
        font("normal", 8, MUTED);
        doc.text("Nothing in this period", bx, y + 51);
      }
    });
    y += splitH + GAP;
  }

  // ── the top lists: a rank, a name, its number, a bar, and a note under it
  if (info.lists.length) {
    const n = info.lists.length;
    const gap = 10;
    const lw = (CW - gap * (n - 1)) / n;
    const h = listH(take);
    info.lists.forEach((l, i) => {
      const a = LIST_ACCENTS[i % LIST_ACCENTS.length];
      const lx = M + i * (lw + gap);
      pen.card(lx, y, lw, h);
      fillOf(a.main);
      doc.circle(lx + 15, y + 14.5, 2.8, "F");
      font("bold", 9.5, INK);
      doc.text(fit(l.title, lw - 36), lx + 23, y + 18);
      // as many lines as the card has room for (a list without notes shows more), spread a little to fill it
      const body = listBody(take);
      const rows: typeof l.rows = [];
      let used = 0;
      for (const r of l.rows) {
        if (used + rowH(r) > body + 0.01) break;
        rows.push(r);
        used += rowH(r);
      }
      const air = rows.length && rows.length < l.rows.length ? Math.min(4, (body - used) / rows.length) : 0;
      const max = Math.max(1e-9, ...rows.map((r) => r.value));
      let ry = y + LIST_HEAD + air / 2;
      if (!rows.length) {
        font("normal", 8, MUTED);
        doc.text("Nothing in this period", lx + 13, ry + 10);
      }
      rows.forEach((r, k) => {
        font("bold", 7.5, [148, 163, 184]);
        doc.text(String(k + 1), lx + 13, ry + 8.6);
        font("bold", 8.5, INK);
        const vw = doc.getTextWidth(plain(r.text));
        doc.text(plain(r.text), lx + lw - 12, ry + 8.6, { align: "right" });
        font("normal", 8.5, TEXT);
        doc.text(fit(r.name, lw - 24 - 12 - vw - 6), lx + 24, ry + 8.6);
        fillOf(TRACK);
        doc.roundedRect(lx + 24, ry + 11.8, lw - 36, 2.4, 1.2, 1.2, "F");
        fillOf(a.main);
        doc.roundedRect(lx + 24, ry + 11.8, Math.max(2.4, ((lw - 36) * Math.max(0, r.value)) / max), 2.4, 1.2, 1.2, "F");
        if (r.note) {
          font("normal", 6.6, MUTED);
          doc.text(fit(r.note, lw - 36), lx + 24, ry + 21.6);
        }
        ry += rowH(r) + air;
      });
    });
    y += h + GAP;
  }

  // ── a few sentences made from the figures
  if (keep) {
    const h = notesH(keep);
    pen.card(M, y, CW, h, SOFT);
    fillOf(BLUE.main);
    doc.roundedRect(M + 8, y + 10, 3, h - 20, 1.5, 1.5, "F");
    font("bold", 10, NAVY);
    doc.text(plain(info.notesTitle), M + 20, y + 19.5);
    let ny = y + 35;
    info.notes.slice(0, keep).forEach((nt, i) => {
      fillOf(nt.tone ? PDF_TONE[nt.tone] : BLUE.main);
      doc.circle(M + 23.5, ny - 3, 2, "F");
      font("normal", 9, TEXT);
      doc.text(noteLines[i], M + 31, ny, { lineHeightFactor: 1.3 });
      ny += noteLines[i].length * 11.7 + 4.5;
    });
  }

  pen.foot(info.fileTitle || info.title, info.range);
  doc.save(fileName({ title: info.fileTitle || info.title, range: info.range }, "pdf"));
};
