import dayjs from "dayjs";
import { CalendarClock, ChartNoAxesCombined, ClipboardCheck, ClipboardList, HandCoins, Package, Ticket } from "lucide-react";
import React from "react";
import { PhotoFill } from "../../chat/utils/photos";
import type { ExportCol } from "./exporting";
import { Params, ReportKey, Row } from "./hubApi";
import { Preset, bucketText, dateText, duration, hours, money, num, pctText, share, taka } from "./ranges";

/* What each report on the Reports page shows: its filters, figures, breakdowns, table, details and export. */

export type FilterValue = { value: string; label: string; /** a second line in the choice (a person's employee ID) */ sub?: string };
export type Filters = Record<string, FilterValue>;
export type OptionSource = "units" | "ticketCategories" | "taskCategories" | "assetCategories" | "people";
export type FilterDef = {
  name: string;
  label: string;
  /** "people": the admins, each with their employee ID (found by name or ID) */
  options: OptionSource | FilterValue[];
  /** a people filter: the unit filter that narrows it (the old report pages' Unit, then Admin) */
  within?: string;
  /** stays in the first row on a phone, where the other filters fold away */
  lead?: boolean;
  /** the report's main choice (the person of the Combined report): larger */
  hero?: boolean;
};
export type Tone = "blue" | "green" | "amber" | "violet" | "rose" | "sky" | "teal" | "slate";

export type Kpi = {
  label: string;
  value: string;
  raw?: number | null;
  prev?: number | null;
  /** how the change is written: a % change, points, minutes; "plain" shows none */
  kind: "count" | "rate" | "duration" | "plain";
  /** which direction is good news (none: neither) */
  good?: "up" | "down";
  note?: string;
};
export type DimRow = { id: string | number; name: string; value: number; note?: string; color?: string; /** a person's employee ID (their photo) */ employeeId?: string; /** shown in place of the number (a rate) */ text?: string };
export type Dim = { key: string; label: string; filter?: string; rows: (s: Row) => DimRow[]; /** what the shares are of (the report's total when not given) */ total?: (s: Row) => number; /** the rows are people (shown with their initials) */ people?: boolean; title?: string };
export type Col = { key: string; title: string; sort?: string; align?: "right"; hide?: "md" | "lg"; width?: number | string; render: (r: Row) => React.ReactNode };
export type Detail = { title: string; tag?: React.ReactNode; groups: { title?: string; items: [string, React.ReactNode][] }[] };
export type { ExportCol };
/** The records of a report: what "View ..." opens and what Excel / PDF carry. */
export type ListView = {
  noun: string;
  title: string;
  /** what the records panel's search box looks in (no box without it) */
  searchHint?: string;
  columns: Col[];
  defaultSort: { key: string; dir: "asc" | "desc" };
  rowKey: (r: Row) => string | number;
  mobile: (r: Row) => { title: React.ReactNode; right?: React.ReactNode; meta: React.ReactNode };
  detail?: (r: Row) => Detail;
  exportCols: ExportCol[];
};
/** One person's figures as a card: a headline number, a share as a ring or two bars to compare, then the lines. */
/** A sentence of the one-page PDF, made from the figures (green or red when it is good or bad news). */
export type Note = { text: string; tone?: "good" | "bad" };
/** What the sentences are made from: the summary, the period before, everyone's summary (one person's page). */
export type NoteCtx = { s: Row; p: Row | null; all: Row | null; f: Filters; prevText: string; name?: string; /** no period is set */ allTime: boolean };
export type Panel = {
  key: string;
  title: string;
  icon: React.ReactNode;
  tone: Tone;
  value: string;
  caption: string;
  ring?: { pct: number | null; label: string };
  bars?: { label: string; value: number; text: string; tone?: "good" | "bad" }[];
  rows: { label: string; value: string; tone?: "good" | "bad" }[];
};

export type ReportDef = {
  key: ReportKey;
  label: string;
  icon: React.ReactNode;
  /** the colour of its tab */
  tone: Tone;
  /** "tickets", for "2,413 tickets" */
  noun: string;
  /** what the donut counts, when that is not the noun (the Combined report: work items, not people) */
  splitNoun?: string;
  /** what the date range applies to */
  dateNote: string;
  defaultRange: Preset;
  searchHint: string;
  filters: FilterDef[];
  extraParams?: Params;
  kpis: (s: Row, p?: Row | null, f?: Filters) => Kpi[];
  trend: { title: string; kind: "time" | "year"; metrics: { key: "a" | "b"; label: string; money?: boolean }[] };
  dims: Dim[];
  /** the dimension drawn as the donut, one drawn as a bar under it, and the (up to three) drawn as ranked lists */
  split: string;
  split2?: string;
  cards?: string[];
  columns: Col[];
  defaultSort: { key: string; dir: "asc" | "desc" };
  rowKey: (r: Row) => string | number;
  mobile: (r: Row) => { title: React.ReactNode; right?: React.ReactNode; meta: React.ReactNode };
  detail?: (r: Row) => Detail;
  /** a row click sets this filter instead of opening details (the team report: a person) */
  rowFilter?: { name: string; value: (r: Row) => string; label: (r: Row) => string };
  /** rows that come with the summary (sorted and paged in the browser) */
  localRows?: (s: Row) => Row[];
  localSort?: Record<string, (r: Row) => number | string>;
  exportCols: ExportCol[];
  /**
   * The report's PDF: one page with no list of records: figures, trend, breakdowns, top lists (or one person's
   * cards) and these sentences. splits: the breakdowns drawn on it (the page's two, when not given).
   */
  sheet: { splits?: string[]; notes: (c: NoteCtx) => Note[] };
  /**
   * The Combined report is mainly read for one person: once this filter is set, the page shows that person's
   * figures (these cards in place of the ranked lists) and the records become their own work.
   */
  person?: { filter: string; panels: (s: Row) => Panel[]; list: ListView };
};

/* ── shared look-ups ── */
export const TICKET_STATUS: Record<string, { label: string; color: string }> = {
  solved: { label: "Solved", color: "#34d399" },
  unsolved: { label: "Unsolved", color: "#f87171" },
  inprogress: { label: "In progress", color: "#60a5fa" },
  inprocess: { label: "In progress", color: "#60a5fa" },
  forward: { label: "Forwarded", color: "#fbbf24" },
};
export const PRIORITY: Record<string, { label: string; color: string }> = {
  urgent: { label: "Urgent", color: "#fb7185" },
  high: { label: "High", color: "#fb923c" },
  medium: { label: "Medium", color: "#facc15" },
  low: { label: "Low", color: "#b6c2d4" },
};
const TASK_STATUS: Record<string, { label: string; color: string }> = {
  complete: { label: "Complete", color: "#34d399" },
  inprogress: { label: "In progress", color: "#60a5fa" },
  incomplete: { label: "Not started", color: "#b6c2d4" },
};
const ASSET_STATUS: Record<string, { label: string; color: string }> = {
  assigned: { label: "Assigned", color: "#60a5fa" },
  in_stock: { label: "In stock", color: "#34d399" },
};
const of = (map: Record<string, { label: string; color: string }>, k?: string | null) => map[String(k || "")] || { label: k || "—", color: "#9ca3af" };

/** A status as a soft badge in its colour. */
export const Dot: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span className="rp-dot" style={{ ["--c" as any]: color }}>
    <i aria-hidden="true" />
    {children}
  </span>
);
export const initials = (name?: string | null) =>
  String(name || "?")
    .replace(/^(md\.?|mohammad|mohammed|mst\.?)\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase();
const AVATAR_TONES = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0284c7", "#0d9488", "#c026d3"];
/** A person's photo when they have one (found by user id or employee ID), else their initials on their own steady colour. */
export const Avatar: React.FC<{ name?: string | null; size?: number; userId?: string | number | null; employeeId?: string | number | null }> = ({ name, size = 26, userId, employeeId }) => {
  const n = String(name || "?");
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return (
    <i className="rp-ava" style={{ ["--c" as any]: AVATAR_TONES[h % AVATAR_TONES.length], width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      <PhotoFill userId={Number(userId) > 0 ? Number(userId) : null} employeeId={employeeId != null ? String(employeeId) : null}>
        {initials(n)}
      </PhotoFill>
    </i>
  );
};
const who = (name?: string | null, id?: string | null) => (name ? (id ? `${name} (${id})` : name) : "—");
const Mono: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="rp-mono">{children || "—"}</span>;
const Person: React.FC<{ name?: string | null; id?: string | null }> = ({ name, id }) =>
  name ? (
    <span className="rp-person">
      <Avatar name={name} employeeId={id} />
      {name}
      {id && <small>{id}</small>}
    </span>
  ) : (
    <span className="rp-muted">—</span>
  );

/* ── tickets ── */
const slaMinutes = (t: Row) => {
  const v = Number(t.resolve_time_value);
  if (!v) return null;
  return v * (t.resolve_time_unit === "hours" ? 60 : /^days?$/.test(t.resolve_time_unit || "") ? 1440 : 1);
};
const fixMinutes = (t: Row) => dayjs(t.ticket_updated_at).diff(dayjs(t.ticket_created_at), "minute");
const ticketResult = (t: Row) => {
  if (t.ticket_status !== "solved") return { text: `Open for ${duration(dayjs().diff(dayjs(t.ticket_created_at), "minute"))}`, ok: null as boolean | null };
  const allowed = slaMinutes(t);
  const took = fixMinutes(t);
  if (allowed == null) return { text: duration(took), ok: null };
  return took <= allowed ? { text: "Within SLA", ok: true } : { text: `Over by ${duration(took - allowed)}`, ok: false };
};
const FixCell: React.FC<{ t: Row }> = ({ t }) => {
  if (t.ticket_status !== "solved") return <span className="rp-muted">Open</span>;
  const r = ticketResult(t);
  return (
    <span className="rp-fix">
      {duration(fixMinutes(t))}
      {r.ok !== null && <i className={r.ok ? "is-ok" : "is-bad"} title={r.text} aria-label={r.text} />}
    </span>
  );
};
const open = (s: Row) => (s.unsolved || 0) + (s.inprogress || 0) + (s.forwarded || 0);

/* ── the one-page PDF's sentences: made from the figures, so they change with the period and the filters ── */
const many = (n: number | null | undefined, one: string, more = `${one}s`) => `${num(n)} ${Number(n) === 1 ? one : more}`;
const isAre = (n: number | null | undefined) => (Number(n) === 1 ? "is" : "are");
const wasWere = (n: number | null | undefined) => (Number(n) === 1 ? "was" : "were");
/** How a figure moved against the period before: "up 4.2%", "down 3.1 pt", "unchanged" (nothing when it cannot be said). */
const moved = (now: number | null | undefined, before: number | null | undefined, kind: "count" | "rate") => {
  if (now == null || before == null) return null;
  const d = now - before;
  if (Math.abs(d) < 1e-9) return "unchanged";
  if (kind === "rate") return `${d > 0 ? "up" : "down"} ${Math.abs(d).toFixed(1)} pt`;
  if (!before) return null;
  const pct = (Math.abs(d) / Math.abs(before)) * 100;
  return `${d > 0 ? "up" : "down"} ${pct >= 100 ? Math.round(pct) : pct.toFixed(1)}%`;
};
/** "Against 1 – 31 Oct 2026: tickets raised up 4.2%, the solved rate down 0.5 pt." */
const against = (prevText: string, parts: [string, string | null][]) => {
  const said = parts.filter(([, t]) => t).map(([label, t]) => `${label} ${t}`);
  return said.length ? `Against ${prevText}: ${said.join(", ")}.` : "";
};
const named = (x?: Row) => String(x?.name || "").replace(/\s+/g, " ").trim();
const toneOf = (now: number | null | undefined, before: number | null | undefined, good: "up" | "down"): Note["tone"] =>
  now == null || before == null || Math.abs(now - before) < 1e-9 ? undefined : now > before === (good === "up") ? "good" : "bad";

const ticketNotes = ({ s, p, f, prevText }: NoteCtx): Note[] => {
  const total = Number(s.total) || 0;
  if (!total) return [{ text: "No tickets were raised in this period." }];
  const out: Note[] = [];
  const left = open(s);
  const parts = ([[s.unsolved, "unsolved"], [s.inprogress, "in progress"], [s.forwarded, "forwarded"]] as [number, string][]).filter(([n]) => Number(n)).map(([n, t]) => `${num(n)} ${t}`);
  out.push({
    text: `${many(total, "ticket was", "tickets were")} raised: ${num(s.solved)} (${pctText(share(s.solved, total))}) ${isAre(s.solved)} solved and ${left ? `${num(left)} ${isAre(left)} still open (${parts.join(", ")})` : "none is still open"}.`,
    tone: left ? undefined : "good",
  });
  const measured = Number(s.sla_measured) || 0;
  if (measured) {
    const late = measured - (Number(s.sla_on_time) || 0);
    out.push({
      text: `Of ${many(measured, "solved ticket")} with an SLA, ${num(s.sla_on_time)} (${pctText(share(s.sla_on_time, measured))}) ${wasWere(s.sla_on_time)} fixed within it${late ? ` and ${num(late)} went over` : ""}.`,
      tone: late ? undefined : "good",
    });
  }
  if (s.median_fix_minutes != null) out.push({ text: `Half of the solved tickets were fixed in ${duration(s.median_fix_minutes)} or less; the average fix time was ${duration(s.avg_fix_minutes)}.` });
  const cat: Row | undefined = (s.categories || [])[0];
  const unit: Row | undefined = (s.units || [])[0];
  const top: Row | undefined = (s.solvers || [])[0];
  const tops = [
    cat && !f.category ? `the most common category was ${named(cat)} (${num(cat.total)}, ${pctText(share(cat.total, total))})` : "",
    unit && !f.unit ? `the busiest unit was ${named(unit)} (${num(unit.total)})` : "",
    top && !f.user_id ? `${named(top)} solved the most (${num(top.solved)})` : "",
  ].filter(Boolean);
  if (tops.length) out.push({ text: `${tops.join("; ").replace(/^t/, "T")}.` });
  if (p && Number(p.total) && prevText) {
    const sla = share(s.sla_on_time, s.sla_measured);
    const slaBefore = share(p.sla_on_time, p.sla_measured);
    const text = against(prevText, [
      ["tickets raised", moved(total, p.total, "count")],
      ["the solved rate", moved(share(s.solved, total), share(p.solved, p.total), "rate")],
      ["the within-SLA rate", moved(sla, slaBefore, "rate")],
    ]);
    if (text) out.push({ text, tone: toneOf(sla, slaBefore, "up") });
  }
  return out;
};

const tickets: ReportDef = {
  key: "tickets",
  label: "Tickets",
  icon: <Ticket size={16} />,
  tone: "blue",
  noun: "tickets",
  dateNote: "by the date raised",
  defaultRange: "month",
  searchHint: "Search ID, subject or person",
  filters: [
    { name: "unit", label: "Unit", options: "units" },
    { name: "user_id", label: "Solved by", options: "people", within: "unit" },
    { name: "category", label: "Category", options: "ticketCategories" },
    { name: "status", label: "Status", options: ["solved", "unsolved", "inprogress", "forward"].map((v) => ({ value: v, label: TICKET_STATUS[v].label })) },
    { name: "priority", label: "Priority", options: ["urgent", "high", "medium", "low"].map((v) => ({ value: v, label: PRIORITY[v].label })) },
  ],
  kpis: (s, p) => [
    { label: "Tickets", value: num(s.total), raw: s.total, prev: p?.total, kind: "count" },
    { label: "Solved", value: pctText(share(s.solved, s.total)), raw: share(s.solved, s.total), prev: p ? share(p.solved, p.total) : null, kind: "rate", good: "up", note: `${num(s.solved)} of ${num(s.total)}` },
    { label: "Still open", value: num(open(s)), raw: open(s), prev: p ? open(p) : null, kind: "count", good: "down", note: "unsolved, in progress, forwarded" },
    { label: "Median fix time", value: duration(s.median_fix_minutes), raw: s.median_fix_minutes, prev: p?.median_fix_minutes, kind: "duration", good: "down", note: `${duration(s.avg_fix_minutes)} average` },
    { label: "Within SLA", value: pctText(share(s.sla_on_time, s.sla_measured)), raw: share(s.sla_on_time, s.sla_measured), prev: p ? share(p.sla_on_time, p.sla_measured) : null, kind: "rate", good: "up", note: `${num(s.sla_on_time)} of ${num(s.sla_measured)} solved` },
  ],
  trend: { title: "Tickets over time", kind: "time", metrics: [{ key: "a", label: "Raised" }, { key: "b", label: "Solved" }] },
  dims: [
    { key: "category", label: "Category", title: "Top categories", filter: "category", rows: (s) => (s.categories || []).map((c: Row) => ({ id: c.id, name: c.name, value: c.total })) },
    { key: "unit", label: "Unit", title: "Busiest units", filter: "unit", rows: (s) => (s.units || []).map((c: Row) => ({ id: c.id, name: c.name, value: c.total })) },
    {
      key: "solver",
      label: "Solved by",
      title: "Top solvers",
      people: true,
      filter: "user_id",
      total: (s) => s.solved,
      rows: (s) => (s.solvers || []).slice(0, 12).map((c: Row) => ({ id: c.id, name: c.name, value: c.solved, note: `${duration(c.avg_fix_minutes)} avg · ${pctText(share(c.on_time, c.solved))} in SLA` })),
    },
    {
      key: "priority",
      label: "Priority",
      filter: "priority",
      rows: (s) => ["urgent", "high", "medium", "low"].map((k) => ({ id: k, name: PRIORITY[k].label, value: (s.priority || []).find((x: Row) => x.priority === k)?.total || 0, color: PRIORITY[k].color })).filter((r) => r.value),
    },
    {
      key: "status",
      label: "Status",
      filter: "status",
      rows: (s) =>
        [
          ["solved", s.solved],
          ["unsolved", s.unsolved],
          ["inprogress", s.inprogress],
          ["forward", s.forwarded],
        ]
          .map(([k, v]) => ({ id: k as string, name: TICKET_STATUS[k as string].label, value: Number(v) || 0, color: TICKET_STATUS[k as string].color }))
          .filter((r) => r.value),
    },
  ],
  split: "status",
  split2: "priority",
  columns: [
    { key: "id", title: "ID", width: 86, render: (t) => <Mono>#{t.ticket_id}</Mono> },
    { key: "subject", title: "Subject", render: (t) => <span className="rp-strong" title={t.subject}>{t.subject}</span> },
    { key: "category", title: "Category", hide: "md", render: (t) => t.ticket_category_title || "—" },
    { key: "status", title: "Status", sort: "status", width: 118, render: (t) => <Dot color={of(TICKET_STATUS, t.ticket_status).color}>{of(TICKET_STATUS, t.ticket_status).label}</Dot> },
    { key: "priority", title: "Priority", sort: "priority", width: 104, hide: "md", render: (t) => <Dot color={of(PRIORITY, t.priority).color}>{of(PRIORITY, t.priority).label}</Dot> },
    { key: "unit", title: "Unit", hide: "lg", render: (t) => t.asset_unit_title || "—" },
    { key: "raised_by", title: "Raised by", hide: "lg", render: (t) => <Person name={t.ticket_created_employee_name} /> },
    { key: "solved_by", title: "Solved by", hide: "md", render: (t) => <Person name={t.ticket_solved_employee_name} /> },
    { key: "raised", title: "Raised", sort: "created", width: 104, render: (t) => dateText(t.ticket_created_at) },
    { key: "fix", title: "Fix time", sort: "fix", align: "right", width: 112, render: (t) => <FixCell t={t} /> },
  ],
  defaultSort: { key: "created", dir: "desc" },
  rowKey: (t) => t.ticket_table_id,
  mobile: (t) => ({
    title: t.subject,
    right: <Dot color={of(TICKET_STATUS, t.ticket_status).color}>{of(TICKET_STATUS, t.ticket_status).label}</Dot>,
    meta: `#${t.ticket_id} · ${t.ticket_category_title || "—"} · ${dateText(t.ticket_created_at)}`,
  }),
  detail: (t) => {
    const r = ticketResult(t);
    const allowed = slaMinutes(t);
    return {
      title: t.subject,
      tag: <Dot color={of(TICKET_STATUS, t.ticket_status).color}>{of(TICKET_STATUS, t.ticket_status).label}</Dot>,
      groups: [
        {
          items: [
            ["Ticket ID", <Mono>#{t.ticket_id}</Mono>],
            ["Priority", of(PRIORITY, t.priority).label],
            ["Category", t.ticket_category_title || "—"],
            ["Unit", t.asset_unit_title || "—"],
            ["Location", [t.seating_location_name, t.complex_name].filter(Boolean).join(", ") || "—"],
            ["Asset serial", t.asset_serial_number ? <Mono>{t.asset_serial_number}</Mono> : "—"],
          ],
        },
        {
          title: "People",
          items: [
            ["Raised by", who(t.ticket_created_employee_name, t.ticket_created_employee_id)],
            ["Solved by", who(t.ticket_solved_employee_name, t.ticket_solved_employee_id)],
          ],
        },
        {
          title: "Time",
          items: [
            ["Raised", dateText(t.ticket_created_at, true)],
            ["Last update", dateText(t.ticket_updated_at, true)],
            ["Fix time", t.ticket_status === "solved" ? duration(fixMinutes(t)) : "—"],
            ["SLA target", allowed == null ? "—" : duration(allowed)],
            ["Result", <span className={r.ok === true ? "rp-good" : r.ok === false ? "rp-bad" : ""}>{r.text}</span>],
          ],
        },
        ...(t.description ? [{ title: "Description", items: [["", <span className="rp-pre">{t.description}</span>] as [string, React.ReactNode]] }] : []),
      ],
    };
  },
  exportCols: [
    { header: "Ticket ID", width: 12, value: (t) => t.ticket_id },
    { header: "Subject", width: 40, value: (t) => t.subject },
    { header: "Status", width: 13, value: (t) => of(TICKET_STATUS, t.ticket_status).label, tone: (t) => (t.ticket_status === "solved" ? "good" : t.ticket_status === "unsolved" ? "bad" : "warn") },
    { header: "Priority", width: 10, value: (t) => of(PRIORITY, t.priority).label },
    { header: "Category", width: 22, value: (t) => t.ticket_category_title },
    { header: "Unit", width: 24, value: (t) => t.asset_unit_title },
    // (the PDF has the names without the employee IDs, the day without the time, and times in words)
    { header: "Raised by", width: 28, value: (t) => who(t.ticket_created_employee_name, t.ticket_created_employee_id) },
    { header: "Solved by", width: 28, value: (t) => (t.ticket_solved_employee_name ? who(t.ticket_solved_employee_name, t.ticket_solved_employee_id) : "") },
    { header: "Raised", width: 20, value: (t) => dateText(t.ticket_created_at, true) },
    { header: "Last update", width: 20, value: (t) => dateText(t.ticket_updated_at, true) },
    { header: "Fix time (min)", width: 14, value: (t) => (t.ticket_status === "solved" ? fixMinutes(t) : null) },
    {
      header: "SLA",
      width: 18,
      value: (t) => (t.ticket_status === "solved" ? ticketResult(t).text : "Open"),
      tone: (t) => {
        const ok = t.ticket_status === "solved" ? ticketResult(t).ok : null;
        return ok == null ? null : ok ? "good" : "bad";
      },
    },
    { header: "Location", width: 30, value: (t) => [t.seating_location_name, t.complex_name].filter(Boolean).join(", ") },
  ],
  sheet: { notes: ticketNotes },
};

/* ── tasks ── */
const at = (d?: string | null, t?: string | null) => {
  if (!d) return null;
  const [h = 0, m = 0, s = 0] = String(t || "").split(":").map((n) => Number(n) || 0);
  return dayjs(d).startOf("day").add(h, "hour").add(m, "minute").add(s, "second");
};
const whenText = (d: dayjs.Dayjs | null) => (d && d.isValid() ? d.format("D MMM YYYY, h:mm A") : "—");
const target = (t: Row) => (t.total_set_time ? `${t.total_set_time} ${t.format || ""}`.trim() : "—");
const taskResult = (t: Row) =>
  t.task_status !== "complete" ? <span className="rp-muted">—</span> : Number(t.overdue) ? <span className="rp-bad">Overdue</span> : <span className="rp-good">On time</span>;

const taskNotes = ({ s, p, f, prevText }: NoteCtx): Note[] => {
  const total = Number(s.total) || 0;
  if (!total) return [{ text: "No tasks were created in this period." }];
  const out: Note[] = [];
  const rest = ([[s.inprogress, "in progress"], [s.incomplete, "not started"]] as [number, string][]).filter(([n]) => Number(n)).map(([n, t]) => `${num(n)} ${t}`);
  out.push({
    text: `${many(total, "task was", "tasks were")} created: ${num(s.complete)} (${pctText(share(s.complete, total))}) ${isAre(s.complete)} complete${rest.length ? `, ${rest.join(" and ")}` : ""}.`,
    tone: rest.length ? undefined : "good",
  });
  const late = Number(s.overdue) || 0;
  if (Number(s.complete)) {
    out.push(
      late
        ? { text: `${many(late, "task")} (${pctText(share(late, total))}) took longer than the set time; ${num(s.complete - late)} finished within it.` }
        : { text: "Every completed task finished within its set time.", tone: "good" }
    );
  }
  if (s.median_minutes != null) out.push({ text: `Half of the completed tasks took ${duration(s.median_minutes)} or less; the average was ${duration(s.avg_minutes)}.` });
  const cat: Row | undefined = (s.categories || [])[0];
  const top: Row | undefined = (s.people || [])[0];
  const tops = [
    cat && !f.category ? `the most common category was ${named(cat) || "No category"} (${num(cat.total)}, ${pctText(share(cat.total, total))})` : "",
    top && !f.user_id ? `${named(top)} had the most tasks (${num(top.total)})` : "",
  ].filter(Boolean);
  if (tops.length) out.push({ text: `${tops.join("; ").replace(/^t/, "T")}.` });
  if (p && Number(p.total) && prevText) {
    const rate = share(s.overdue, total);
    const rateBefore = share(p.overdue, p.total);
    const text = against(prevText, [
      ["tasks created", moved(total, p.total, "count")],
      ["the completed rate", moved(share(s.complete, total), share(p.complete, p.total), "rate")],
      ["the overdue rate", moved(rate, rateBefore, "rate")],
    ]);
    if (text) out.push({ text, tone: toneOf(rate, rateBefore, "down") });
  }
  return out;
};

const tasks: ReportDef = {
  key: "tasks",
  label: "Tasks",
  icon: <ClipboardList size={16} />,
  tone: "violet",
  noun: "tasks",
  dateNote: "by the date created",
  defaultRange: "month",
  searchHint: "Search ID, category, description or person",
  filters: [
    { name: "unit_id", label: "Unit", options: "units" },
    { name: "user_id", label: "Owner", options: "people", within: "unit_id" },
    { name: "category", label: "Category", options: "taskCategories" },
    { name: "task_status", label: "Status", options: ["complete", "inprogress", "incomplete"].map((v) => ({ value: v, label: TASK_STATUS[v].label })) },
    { name: "overdue", label: "Result", options: [{ value: "0", label: "On time" }, { value: "1", label: "Overdue" }] },
  ],
  kpis: (s, p) => [
    { label: "Tasks", value: num(s.total), raw: s.total, prev: p?.total, kind: "count" },
    { label: "Completed", value: pctText(share(s.complete, s.total)), raw: share(s.complete, s.total), prev: p ? share(p.complete, p.total) : null, kind: "rate", good: "up", note: `${num(s.complete)} of ${num(s.total)}` },
    { label: "Overdue", value: pctText(share(s.overdue, s.total)), raw: share(s.overdue, s.total), prev: p ? share(p.overdue, p.total) : null, kind: "rate", good: "down", note: `${num(s.overdue)} took longer than the set time` },
    { label: "Median time taken", value: duration(s.median_minutes), raw: s.median_minutes, prev: p?.median_minutes, kind: "duration", good: "down", note: `${duration(s.avg_minutes)} average` },
    { label: "People", value: num(s.people_count), raw: s.people_count, prev: p?.people_count, kind: "count" },
  ],
  trend: { title: "Tasks over time", kind: "time", metrics: [{ key: "a", label: "Created" }, { key: "b", label: "Completed" }] },
  dims: [
    { key: "category", label: "Category", title: "Top categories", filter: "category", rows: (s) => (s.categories || []).map((c: Row) => ({ id: c.id, name: c.name || "No category", value: c.total, note: c.overdue ? `${num(c.overdue)} overdue` : undefined })) },
    { key: "owner", label: "Owner", title: "Most tasks done", people: true, filter: "user_id", rows: (s) => (s.people || []).slice(0, 12).map((c: Row) => ({ id: c.id, name: c.name, value: c.total, note: `${duration(c.avg_minutes)} avg${c.overdue ? ` · ${num(c.overdue)} overdue` : ""}` })) },
    {
      key: "late",
      label: "Overdue",
      title: "Most overdue",
      filter: "category",
      total: (s) => s.overdue,
      rows: (s) => [...(s.categories || [])].filter((c: Row) => c.overdue).sort((a: Row, b: Row) => b.overdue - a.overdue).map((c: Row) => ({ id: c.id, name: c.name || "No category", value: c.overdue, note: `${pctText(share(c.overdue, c.total))} of its tasks` })),
    },
    {
      key: "status",
      label: "Status",
      filter: "task_status",
      rows: (s) =>
        [
          ["complete", s.complete],
          ["inprogress", s.inprogress],
          ["incomplete", s.incomplete],
        ]
          .map(([k, v]) => ({ id: k as string, name: TASK_STATUS[k as string].label, value: Number(v) || 0, color: TASK_STATUS[k as string].color }))
          .filter((r) => r.value),
    },
    // (the one-page PDF only: the completed tasks, within the set time or over it)
    {
      key: "result",
      label: "Completed tasks",
      rows: (s) => [{ id: "on", name: "On time", value: Math.max(0, (s.complete || 0) - (s.overdue || 0)), color: "#34d399" }, { id: "over", name: "Overdue", value: s.overdue || 0, color: "#f87171" }].filter((x) => x.value),
    },
  ],
  split: "status",
  columns: [
    { key: "id", title: "ID", width: 86, render: (t) => <Mono>#{t.task_code}</Mono> },
    { key: "category", title: "Category", sort: "category", render: (t) => <span className="rp-strong">{t.category_title || "—"}{t.quantity > 1 && <small className="rp-qty"> ×{t.quantity}</small>}</span> },
    { key: "owner", title: "Owner", sort: "person", render: (t) => <Person name={t.user_name} /> },
    { key: "status", title: "Status", sort: "status", width: 118, render: (t) => <Dot color={of(TASK_STATUS, t.task_status).color}>{of(TASK_STATUS, t.task_status).label}</Dot> },
    { key: "created", title: "Created", sort: "created", width: 104, render: (t) => dateText(t.created_at) },
    { key: "target", title: "Set time", hide: "lg", align: "right", width: 96, render: (t) => target(t) },
    { key: "minutes", title: "Time taken", sort: "duration", align: "right", width: 108, render: (t) => (t.task_status === "complete" ? duration(Number(t.minutes)) : <span className="rp-muted">—</span>) },
    { key: "result", title: "Result", sort: "overdue", width: 90, hide: "md", render: taskResult },
  ],
  defaultSort: { key: "created", dir: "desc" },
  rowKey: (t) => t.id,
  mobile: (t) => ({
    title: <>{t.category_title || "—"}{t.quantity > 1 ? ` ×${t.quantity}` : ""}</>,
    right: <Dot color={of(TASK_STATUS, t.task_status).color}>{of(TASK_STATUS, t.task_status).label}</Dot>,
    meta: `#${t.task_code} · ${t.user_name || "—"} · ${dateText(t.created_at)}`,
  }),
  detail: (t) => ({
    title: `${t.category_title || "Task"}${t.quantity > 1 ? ` ×${t.quantity}` : ""}`,
    tag: <Dot color={of(TASK_STATUS, t.task_status).color}>{of(TASK_STATUS, t.task_status).label}</Dot>,
    groups: [
      { items: [["Task ID", <Mono>#{t.task_code}</Mono>], ["Owner", who(t.user_name, t.user_employee_id)], ["Created", dateText(t.created_at, true)]] },
      {
        title: "Time",
        items: [
          ["Planned start", whenText(at(t.start_date, t.start_time))],
          ["Started", whenText(at(t.task_start_date, t.task_start_time))],
          ["Finished", whenText(at(t.task_end_date, t.task_end_time))],
          ["Time taken", t.task_status === "complete" ? duration(Number(t.minutes)) : "—"],
          ["Set time", target(t)],
          ["Result", taskResult(t)],
        ],
      },
      ...(t.description ? [{ title: "Description", items: [["", <span className="rp-pre">{t.description}</span>] as [string, React.ReactNode]] }] : []),
    ],
  }),
  exportCols: [
    { header: "Task ID", width: 12, value: (t) => t.task_code },
    { header: "Description", width: 50, value: (t) => t.description },
    { header: "Category", width: 26, value: (t) => t.category_title },
    { header: "Quantity", width: 9, value: (t) => t.quantity },
    { header: "Owner", width: 30, value: (t) => who(t.user_name, t.user_employee_id) },
    { header: "Status", width: 13, value: (t) => of(TASK_STATUS, t.task_status).label, tone: (t) => (t.task_status === "complete" ? "good" : t.task_status === "inprogress" ? "warn" : null) },
    { header: "Created", width: 20, value: (t) => dateText(t.created_at, true) },
    { header: "Started", width: 22, value: (t) => whenText(at(t.task_start_date, t.task_start_time)) },
    { header: "Finished", width: 22, value: (t) => whenText(at(t.task_end_date, t.task_end_time)) },
    { header: "Time taken (min)", width: 15, value: (t) => (t.task_status === "complete" ? Number(t.minutes) : null) },
    { header: "Set time", width: 12, value: (t) => target(t) },
    { header: "Result", width: 11, value: (t) => (t.task_status !== "complete" ? "" : Number(t.overdue) ? "Overdue" : "On time"), tone: (t) => (t.task_status !== "complete" ? null : Number(t.overdue) ? "bad" : "good") },
  ],
  sheet: { splits: ["status", "result"], notes: taskNotes },
};

/* ── Combined report: solved tickets and completed tasks together, read mainly for one person ── */
const perDay = (r: Row) => (r.days ? r.seconds / 3600 / r.days : 0);
const hrs = (h: number) => `${h >= 100 ? Math.round(h).toLocaleString("en-US") : (Math.round(h * 10) / 10).toLocaleString("en-US")} h`;
const sourceOf = (s: Row, id: string): Row => ((s.sources || []) as Row[]).find((x) => x.id === id) || { total: 0, on_time: 0, overdue: 0, seconds: 0, allowed_seconds: 0 };
const WORK: Record<string, { label: string; color: string }> = { ticket: { label: "Ticket", color: "#60a5fa" }, task: { label: "Task", color: "#a78bfa" } };
const overBy = (r: Row) => Math.max(0, (Number(r.seconds) || 0) - (Number(r.allowed_seconds) || 0));
const workResult = (r: Row) => (Number(r.is_overdue) ? { text: overBy(r) ? `Over by ${duration(overBy(r) / 60)}` : "Over the target", ok: false } : { text: "On time", ok: true });
/** A person's tickets (or tasks) as a card. */
const workPanel = (s: Row, id: "ticket" | "task"): Panel => {
  const x = sourceOf(s, id);
  const ticket = id === "ticket";
  return {
    key: id,
    title: ticket ? "Tickets" : "Tasks",
    icon: ticket ? <Ticket size={16} /> : <ClipboardCheck size={16} />,
    tone: ticket ? "blue" : "violet",
    value: num(x.total),
    caption: ticket ? "solved" : "completed",
    ring: { pct: share(x.on_time, x.total), label: "on time" },
    rows: [
      { label: "On time", value: num(x.on_time), tone: "good" },
      { label: ticket ? "Over the SLA" : "Over the set time", value: num(x.overdue), tone: x.overdue ? "bad" : undefined },
      { label: "Average time", value: x.total ? duration(x.seconds / x.total / 60) : "—" },
      { label: ticket ? "SLA allows, on average" : "Set time, on average", value: x.total ? duration(x.allowed_seconds / x.total / 60) : "—" },
    ],
  };
};
const teamNotes = ({ s, p, all, f, prevText, name }: NoteCtx): Note[] => {
  const total = Number(s.total) || 0;
  const only = f.source?.value;
  const did = only === "ticket" ? `solved ${many(s.tickets || 0, "ticket")}` : only === "task" ? `completed ${many(s.tasks || 0, "task")}` : `solved ${many(s.tickets || 0, "ticket")} and completed ${many(s.tasks || 0, "task")}`;
  const sum = only ? "" : `: ${many(total, "piece", "pieces")} of work`;
  const rate = share(s.on_time, total);
  const out: Note[] = [];
  const versus = () => {
    if (!p || !prevText) return;
    if (!Number(p.total)) return void out.push({ text: `There was no work in ${prevText} to compare with.` });
    const before = share(p.on_time, p.total);
    const text = against(prevText, [
      ["work done", moved(total, p.total, "count")],
      ["the on-time rate", moved(rate, before, "rate")],
    ]);
    if (text) out.push({ text, tone: toneOf(rate, before, "up") });
  };
  if (f.user_id) {
    const who = name || f.user_id.label;
    if (!total) return [{ text: `${who} has no solved tickets or completed tasks in this period.` }];
    out.push({ text: `${who} ${did}${sum} over ${many(s.days, "working day")}.` });
    const people: Row[] = all?.people || [];
    const at = people.findIndex((x) => String(x.id) === f.user_id.value);
    if (at >= 0 && Number(all?.total)) out.push({ text: `By work done that is number ${at + 1} of ${many(people.length, "person", "people")}, and ${pctText(share(total, all?.total))} of everyone's ${num(all?.total)} items.` });
    const everyone = all ? share(all.on_time, all.total) : null;
    out.push({
      text: `${num(s.on_time)} of ${num(total)} (${pctText(rate)}) ${wasWere(s.on_time)} finished within the target${everyone != null ? `; the rate for everyone was ${pctText(everyone)}` : ""}.`,
      tone: rate == null || everyone == null ? undefined : rate >= everyone ? "good" : "bad",
    });
    const took = s.seconds / total / 60;
    const goal = s.allowed_seconds / total / 60;
    out.push({ text: `A piece of work took ${duration(took)} on average, against a target of ${duration(goal)}.`, tone: goal ? (took <= goal ? "good" : "bad") : undefined });
    versus();
    return out;
  }
  if (!total) return [{ text: "No tickets were solved and no tasks were completed in this period." }];
  out.push({ text: `${many(s.people_count, "person", "people")} ${did}${sum}.` });
  out.push({ text: `${num(s.on_time)} (${pctText(rate)}) ${wasWere(s.on_time)} finished within the target${Number(s.overdue) ? ` and ${num(s.overdue)} went over` : ""}.`, tone: Number(s.overdue) ? undefined : "good" });
  out.push({ text: `The work took ${hours(s.seconds)} in all, against a target of ${hours(s.allowed_seconds)}.` });
  const people: Row[] = s.people || [];
  const most = people[0];
  const best = [...people].filter((c) => c.total >= 10).sort((a, b) => b.on_time / b.total - a.on_time / a.total)[0];
  const tops = [
    most ? `${named(most)} did the most work (${many(most.total, "item")})` : "",
    best ? `among people with 10 or more items, ${named(best)} had the best on-time rate (${pctText(share(best.on_time, best.total))})` : "",
  ].filter(Boolean);
  if (tops.length) out.push({ text: `${tops.join("; ").replace(/^a/, "A")}.` });
  versus();
  return out;
};
const team: ReportDef = {
  key: "team",
  label: "Combined report",
  icon: <ChartNoAxesCombined size={16} />,
  tone: "teal",
  noun: "people",
  splitNoun: "items",
  dateNote: "solved tickets and completed tasks, by date",
  defaultRange: "month",
  searchHint: "",
  filters: [
    { name: "unit", label: "Unit", options: "units", lead: true },
    { name: "user_id", label: "Person", options: "people", within: "unit", hero: true },
    { name: "source", label: "Work type", options: [{ value: "ticket", label: "Tickets" }, { value: "task", label: "Tasks" }] },
  ],
  kpis: (s, p, f) => {
    const one = !!f?.user_id;
    const onTime: Kpi = { label: "On time", value: pctText(share(s.on_time, s.total)), raw: share(s.on_time, s.total), prev: p ? share(p.on_time, p.total) : null, kind: "rate", good: "up", note: s.total ? `${num(s.overdue)} went over the target` : undefined };
    return [
      { label: "Tickets solved", value: num(s.tickets), raw: s.tickets, prev: p?.tickets, kind: "count", good: "up" },
      { label: "Tasks completed", value: num(s.tasks), raw: s.tasks, prev: p?.tasks, kind: "count", good: "up" },
      { label: "Total combined", value: num(s.total), raw: s.total, prev: p?.total, kind: "count", good: "up", note: one ? "tickets + tasks" : s.total ? `by ${num(s.people_count)} ${Number(s.people_count) === 1 ? "person" : "people"}` : "tickets + tasks" },
      onTime,
      one
        ? {
            label: "Average time",
            value: s.total ? duration(s.seconds / s.total / 60) : "—",
            raw: s.total ? s.seconds / s.total / 60 : null,
            prev: p?.total ? p.seconds / p.total / 60 : null,
            kind: "duration",
            good: "down",
            note: s.total ? `target ${duration(s.allowed_seconds / s.total / 60)}` : undefined,
          }
        : { label: "Time spent", value: hours(s.seconds), raw: s.seconds, prev: p?.seconds, kind: "count", note: s.total ? `target ${hours(s.allowed_seconds)}` : undefined },
    ];
  },
  trend: { title: "Work done over time", kind: "time", metrics: [{ key: "a", label: "Tickets" }, { key: "b", label: "Tasks" }] },
  dims: [
    {
      key: "type",
      label: "Work type",
      filter: "source",
      rows: (s) => [{ id: "ticket", name: "Tickets", value: s.tickets || 0, color: WORK.ticket.color }, { id: "task", name: "Tasks", value: s.tasks || 0, color: WORK.task.color }].filter((x) => x.value),
    },
    {
      key: "result",
      label: "Result",
      rows: (s) => [{ id: "on", name: "On time", value: s.on_time || 0, color: "#34d399" }, { id: "over", name: "Over the target", value: s.overdue || 0, color: "#f87171" }].filter((x) => x.value),
    },
    { key: "people", label: "Most work done", people: true, filter: "user_id", rows: (s) => (s.people || []).slice(0, 12).map((c: Row) => ({ id: c.id, name: c.name, value: c.total, note: `${num(c.tickets)} tickets · ${num(c.tasks)} tasks` })) },
    {
      key: "rate",
      label: "Best on-time rate",
      people: true,
      filter: "user_id",
      rows: (s) =>
        [...(s.people || [])]
          .filter((c: Row) => c.total >= 10)
          .sort((a: Row, b: Row) => b.on_time / b.total - a.on_time / a.total)
          .slice(0, 12)
          .map((c: Row) => ({ id: c.id, name: c.name, value: Math.round((c.on_time / c.total) * 1000) / 10, text: pctText(share(c.on_time, c.total)), note: `${num(c.total)} items` })),
    },
    { key: "hours", label: "Most time spent", people: true, filter: "user_id", total: (s) => s.seconds / 3600, rows: (s) => [...(s.people || [])].sort((a: Row, b: Row) => b.seconds - a.seconds).slice(0, 12).map((c: Row) => ({ id: c.id, name: c.name, value: Math.round(c.seconds / 3600), note: `${hours(c.seconds)} over ${num(c.days)} days` })) },
  ],
  split: "type",
  split2: "result",
  cards: ["people", "rate", "hours"],
  // everyone: one row per person (a click opens that person's report)
  columns: [
    { key: "name", title: "Person", sort: "name", render: (r) => <Person name={r.name} id={r.employee_id} /> },
    { key: "tickets", title: "Tickets", sort: "tickets", align: "right", width: 90, render: (r) => num(r.tickets) },
    { key: "tasks", title: "Tasks", sort: "tasks", align: "right", width: 80, render: (r) => num(r.tasks) },
    { key: "total", title: "Total", sort: "total", align: "right", width: 80, render: (r) => <span className="rp-strong">{num(r.total)}</span> },
    { key: "on_time", title: "On time", sort: "on_time", align: "right", width: 90, render: (r) => pctText(share(r.on_time, r.total)) },
    { key: "seconds", title: "Time spent", sort: "seconds", align: "right", width: 110, hide: "md", render: (r) => hours(r.seconds) },
    { key: "allowed", title: "Target time", sort: "allowed", align: "right", width: 110, hide: "lg", render: (r) => hours(r.allowed_seconds) },
    { key: "days", title: "Working days", sort: "days", align: "right", width: 110, hide: "lg", render: (r) => num(r.days) },
    { key: "per_day", title: "Hours / day", sort: "per_day", align: "right", width: 100, hide: "md", render: (r) => (r.days ? perDay(r).toFixed(1) : "—") },
  ],
  defaultSort: { key: "total", dir: "desc" },
  rowKey: (r) => r.id,
  mobile: (r) => ({ title: r.name, right: <b>{num(r.total)}</b>, meta: `${num(r.tickets)} tickets · ${num(r.tasks)} tasks · ${pctText(share(r.on_time, r.total))} on time` }),
  rowFilter: { name: "user_id", value: (r) => String(r.id), label: (r) => r.name },
  localRows: (s) => s.people || [],
  localSort: {
    name: (r) => String(r.name || "").toLowerCase(),
    tickets: (r) => r.tickets,
    tasks: (r) => r.tasks,
    total: (r) => r.total,
    on_time: (r) => (r.total ? r.on_time / r.total : 0),
    seconds: (r) => r.seconds,
    allowed: (r) => r.allowed_seconds,
    days: (r) => r.days,
    per_day: perDay,
  },
  exportCols: [
    { header: "Person", width: 30, value: (r) => r.name },
    { header: "Employee ID", width: 14, value: (r) => r.employee_id },
    { header: "Tickets solved", width: 14, value: (r) => r.tickets },
    { header: "Tasks completed", width: 15, value: (r) => r.tasks },
    { header: "Total", width: 9, value: (r) => r.total },
    { header: "On time %", width: 11, value: (r) => share(r.on_time, r.total) },
    { header: "Time spent (h)", width: 14, value: (r) => Math.round((r.seconds / 3600) * 10) / 10 },
    { header: "Target time (h)", width: 15, value: (r) => Math.round((r.allowed_seconds / 3600) * 10) / 10 },
    { header: "Working days", width: 13, value: (r) => r.days },
    { header: "Hours / day", width: 12, value: (r) => (r.days ? Math.round(perDay(r) * 10) / 10 : null) },
  ],
  sheet: { notes: teamNotes },
  // one person: their tickets, their tasks and their working day; the records are the work itself
  person: {
    filter: "user_id",
    panels: (s) => {
      const day = perDay(s);
      const allowed = s.days ? s.allowed_seconds / 3600 / s.days : 0;
      const over = Math.max(0, day - allowed);
      return [
        workPanel(s, "ticket"),
        workPanel(s, "task"),
        {
          key: "day",
          title: "Working day",
          icon: <CalendarClock size={16} />,
          tone: "amber",
          value: num(s.days),
          caption: Number(s.days) === 1 ? "working day" : "working days",
          bars: [
            { label: "Working time a day", value: day, text: hrs(day), tone: over > 0 ? "bad" : "good" },
            { label: "SLA allows a day", value: allowed, text: hrs(allowed) },
          ],
          rows: [
            { label: "SLA break time a day", value: over > 0 ? hrs(over) : "None", tone: over > 0 ? "bad" : "good" },
            { label: "Total time taken", value: hours(s.seconds) },
            { label: "Total target time", value: hours(s.allowed_seconds) },
          ],
        },
      ];
    },
    list: {
      noun: "items",
      title: "Work done",
      columns: [
        { key: "code", title: "ID", sort: "code", width: 130, render: (r) => <Mono>{r.code}</Mono> },
        { key: "type", title: "Type", sort: "type", width: 96, render: (r) => <Dot color={of(WORK, r.source).color}>{of(WORK, r.source).label}</Dot> },
        // what the work was: a ticket's subject, a task's description
        { key: "work", title: "Work", render: (r) => <span className="rp-strong" title={r.subject || ""}>{r.subject || "—"}</span> },
        { key: "category", title: "Category", hide: "lg", render: (r) => r.category || "—" },
        { key: "priority", title: "Priority", width: 104, hide: "lg", render: (r) => (r.priority ? <Dot color={of(PRIORITY, r.priority).color}>{of(PRIORITY, r.priority).label}</Dot> : <span className="rp-muted">—</span>) },
        { key: "started", title: "Started", sort: "started", width: 158, hide: "md", render: (r) => dateText(r.created_at, true) },
        { key: "finished", title: "Finished", sort: "finished", width: 158, render: (r) => dateText(r.updated_at, true) },
        { key: "taken", title: "Time taken", sort: "taken", align: "right", width: 112, render: (r) => duration(r.seconds / 60) },
        { key: "allowed", title: "Target", align: "right", width: 96, hide: "lg", render: (r) => (r.allowed_seconds ? duration(r.allowed_seconds / 60) : "—") },
        { key: "result", title: "Result", sort: "result", width: 150, render: (r) => <span className={workResult(r).ok ? "rp-good" : "rp-bad"}>{workResult(r).text}</span> },
      ],
      defaultSort: { key: "finished", dir: "desc" },
      rowKey: (r) => `${r.source}-${r.id}`,
      mobile: (r) => ({
        title: r.subject || r.code,
        right: <span className={workResult(r).ok ? "rp-good" : "rp-bad"}>{workResult(r).text}</span>,
        meta: `${of(WORK, r.source).label} ${r.code} · ${dateText(r.updated_at)} · took ${duration(r.seconds / 60)}`,
      }),
      detail: (r) => ({
        title: r.subject || r.code,
        tag: <Dot color={of(WORK, r.source).color}>{of(WORK, r.source).label}</Dot>,
        groups: [
          {
            items: [
              ["ID", <Mono>{r.code}</Mono>],
              ["Category", r.category || "—"],
              ...((r.source === "ticket"
                ? [
                    ["Priority", r.priority ? of(PRIORITY, r.priority).label : "—"],
                    ["Unit", r.unit || "—"],
                    ["Raised by", who(r.raised_by, r.raised_by_id)],
                  ]
                : [["Quantity", r.quantity ?? "—"]]) as [string, React.ReactNode][]),
              ["Done by", who(r.user_name, r.user_employee_id)],
            ],
          },
          {
            title: "Time",
            items: [
              ["Started", dateText(r.created_at, true)],
              ["Finished", dateText(r.updated_at, true)],
              ["Time taken", duration(r.seconds / 60)],
              ["Target", r.allowed_seconds ? duration(r.allowed_seconds / 60) : "—"],
              ["Result", <span className={workResult(r).ok ? "rp-good" : "rp-bad"}>{workResult(r).text}</span>],
            ],
          },
        ],
      }),
      // (the PDF leaves the person out of every line: the page is theirs; and has the times in words)
      exportCols: [
        { header: "ID", width: 16, value: (r) => r.code },
        { header: "Type", width: 9, value: (r) => of(WORK, r.source).label },
        { header: "Work", width: 46, value: (r) => r.subject },
        { header: "Category", width: 22, value: (r) => r.category },
        { header: "Unit", width: 22, value: (r) => r.unit },
        { header: "Raised by", width: 24, value: (r) => (r.raised_by ? who(r.raised_by, r.raised_by_id) : "") },
        { header: "Priority", width: 10, value: (r) => (r.priority ? of(PRIORITY, r.priority).label : "") },
        { header: "Person", width: 26, value: (r) => r.user_name },
        { header: "Employee ID", width: 13, value: (r) => r.user_employee_id },
        { header: "Started", width: 20, value: (r) => dateText(r.created_at, true) },
        { header: "Finished", width: 20, value: (r) => dateText(r.updated_at, true) },
        { header: "Time taken (min)", width: 15, value: (r) => Math.round(r.seconds / 60) },
        { header: "Target (min)", width: 12, value: (r) => (r.allowed_seconds ? Math.round(r.allowed_seconds / 60) : null) },
        { header: "Result", width: 17, value: (r) => workResult(r).text, tone: (r) => (workResult(r).ok ? "good" : "bad") },
      ],
    },
  },
};

/* ── the sentences of the Assets and Disbursements pages ── */
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** the top of a list, when it can be called "the most": a real name (not "No unit"), ahead of the next one */
const leader = (rows?: Row[]) => {
  const [x, next] = rows || [];
  return x && named(x) && !/^No (unit|category)$/i.test(named(x)) && Number(x.total) > (Number(next?.total) || 0) ? x : undefined;
};
/** the point of a trend with the most, when one stands alone */
const most = (rows: Row[]) => {
  const top = rows.reduce<Row | null>((m, x) => (!m || Number(x.a) > Number(m.a) ? x : m), null);
  return top && Number(top.a) > 0 && rows.filter((x) => Number(x.a) === Number(top.a)).length === 1 ? top : null;
};

const assetNotes = ({ s, p, f, prevText, allTime }: NoteCtx): Note[] => {
  const total = Number(s.total) || 0;
  if (!total) return [{ text: allTime ? "No assets match this report." : "No assets were added in this period." }];
  const out: Note[] = [];
  const one = total === 1;
  const lead = allTime ? `${many(total, "asset is", "assets are")} on record` : `${many(total, "asset was", "assets were")} added in this period`;
  out.push({
    text: f.remarks
      ? `${lead}, ${one ? "and it is" : "all"} ${f.remarks.value === "assigned" ? "with people" : "in stock"}.`
      : `${lead}: ${num(s.assigned)} (${pctText(share(s.assigned, total))}) ${isAre(s.assigned)} with people and ${num(s.in_stock)} ${isAre(s.in_stock)} in stock, ready to give out.`,
  });
  const value = Number(s.value) || 0;
  const cost = [
    value ? `${one ? "its purchase price is" : "their purchase prices add up to"} ${money(value)}` : "",
    s.avg_age_months != null ? `${one ? "it is" : "on average they are"} ${(s.avg_age_months / 12).toFixed(1)} years old, counted from the purchase date` : "",
  ].filter(Boolean);
  if (cost.length) out.push({ text: `${cap(cost.join("; "))}.` });
  const cats = Number(s.categories_count) || 0;
  const units = Number(s.units_count) || 0;
  const cat = !f.category && cats > 1 ? leader(s.categories) : undefined;
  const unit = !f.unit && units > 1 ? leader(s.units) : undefined;
  const spread = [!f.category && cats > 1 ? many(cats, "category", "categories") : "", !f.unit && units > 1 ? many(units, "unit") : ""].filter(Boolean).join(" and ");
  const tops = [
    spread ? `they are spread over ${spread}` : "",
    cat ? `the largest category is ${named(cat)} (${num(cat.total)}, ${pctText(share(cat.total, total))})` : "",
    unit ? `${named(unit)} has the most of any unit (${num(unit.total)})` : "",
  ].filter(Boolean);
  if (tops.length) out.push({ text: `${cap(tops.join("; "))}.` });
  // by purchase year (the chart leaves out a date that is missing or cannot be right)
  const years: Row[] = s.trend || [];
  const peak = most(years);
  const dated = years.reduce((a, y) => a + (Number(y.a) || 0), 0);
  const rest = total - dated;
  const now = String(dayjs().year());
  const thisYear = years.find((y) => y.bucket === now);
  const bought = [
    peak && years.length > 1 ? `the largest purchase year is ${peak.bucket}, with ${many(peak.a, "asset")}${Number(peak.b) ? ` costing ${money(peak.b)}` : ""}` : "",
    peak && years.length === 1 && dated > 1 ? `every one with a purchase date was bought in ${peak.bucket}` : "",
    thisYear && thisYear !== peak ? `${num(thisYear.a)} ${wasWere(thisYear.a)} bought in ${now}` : "",
    rest > 0 && dated > 0 ? `${num(rest)} ${rest === 1 ? "has" : "have"} no usable purchase date and ${isAre(rest)} not in the yearly charts` : "",
  ].filter(Boolean);
  if (bought.length) out.push({ text: `${cap(bought.join("; "))}.` });
  if (p && Number(p.total) && prevText) {
    const text = against(prevText, [
      ["assets added", moved(total, p.total, "count")],
      ["their purchase prices", moved(value, p.value, "count")],
      ["the share with people", f.remarks ? null : moved(share(s.assigned, total), share(p.assigned, p.total), "rate")],
    ]);
    if (text) out.push({ text });
  }
  return out;
};

const givenNotes = ({ s, p, f, prevText, allTime }: NoteCtx): Note[] => {
  const total = Number(s.total) || 0;
  if (!total) return [{ text: allTime ? "No handed-over items match this report." : "No items were handed over in this period." }];
  const out: Note[] = [];
  const people = Number(s.people_count) || 0;
  const each = people > 1 ? (total === people ? ", one each" : `, ${(total / people).toFixed(1)} each on average`) : "";
  out.push({ text: `${many(total, "item was", "items were")} handed over to ${many(people, "person", "people")}${each}.` });
  const mgmt = Number(s.management) || 0;
  if (!f.employee_type && !f.person)
    out.push({
      text:
        !mgmt || mgmt === total
          ? `${total === 1 ? "It" : "All of them"} went to ${mgmt ? "management" : "non-management"} staff.`
          : `Management staff received ${num(mgmt)} (${pctText(share(mgmt, total))}) and non-management staff ${num(total - mgmt)}.`,
    });
  const cat = !f.category && Number(s.categories_count) > 1 ? leader(s.categories) : undefined;
  const unit = !f.unit && Number(s.units_count) > 1 ? leader(s.units) : undefined;
  const what = [
    cat ? `the most common category was ${named(cat)} (${num(cat.total)}, ${pctText(share(cat.total, total))})` : "",
    unit ? `${named(unit)} gave out the most of any unit (${num(unit.total)})` : "",
  ].filter(Boolean);
  if (what.length) out.push({ text: `${cap(what.join("; "))}.` });
  const dept = f.department || f.person ? undefined : leader(s.departments);
  const [top, second]: (Row | undefined)[] = f.person ? [] : s.people || [];
  const who = [
    dept && Number(dept.total) < total ? `the department that received the most was ${named(dept)} (${num(dept.total)})` : "",
    top && people > 1 && Number(top.total) > (Number(second?.total) || 0) ? `the largest single receiver was ${named(top) || top.employee_id} (${many(top.total, "item")})` : "",
  ].filter(Boolean);
  if (who.length) out.push({ text: `${cap(who.join("; "))}.` });
  const days: Row[] = s.trend || [];
  const peak = most(days);
  if (peak && days.length > 1) out.push({ text: `The busiest ${s.daily ? "day" : "month"} was ${bucketText(peak.bucket, !!s.daily)}, with ${many(peak.a, "item")} handed over.` });
  if (p && Number(p.total) && prevText) {
    const text = against(prevText, [
      ["items handed over", moved(total, p.total, "count")],
      ["people who received them", moved(people, p.people_count, "count")],
      ["the share to management", f.employee_type || f.person ? null : moved(share(mgmt, total), share(p.management, p.total), "rate")],
    ]);
    if (text) out.push({ text });
  }
  return out;
};

/* ── assets ── */
const assets: ReportDef = {
  key: "assets",
  label: "Assets",
  icon: <Package size={16} />,
  tone: "amber",
  noun: "assets",
  dateNote: "by the date added",
  defaultRange: "all",
  searchHint: "Search name, serial, model or PO",
  filters: [
    { name: "unit", label: "Unit", options: "units" },
    { name: "category", label: "Category", options: "assetCategories" },
    { name: "remarks", label: "Status", options: [{ value: "assigned", label: "Assigned" }, { value: "in_stock", label: "In stock" }] },
  ],
  kpis: (s, p) => [
    { label: "Assets", value: num(s.total), raw: s.total, prev: p?.total, kind: "count" },
    { label: "Assigned", value: pctText(share(s.assigned, s.total)), raw: share(s.assigned, s.total), prev: p ? share(p.assigned, p.total) : null, kind: "rate", note: `${num(s.assigned)} with people` },
    { label: "In stock", value: num(s.in_stock), raw: s.in_stock, prev: p?.in_stock, kind: "count", note: "ready to give out" },
    { label: "Total value", value: money(s.value), raw: s.value, prev: p?.value, kind: "count", note: "purchase price" },
    { label: "Average age", value: s.avg_age_months == null ? "—" : `${(s.avg_age_months / 12).toFixed(1)} yr`, kind: "plain", note: "since purchase" },
  ],
  trend: { title: "Assets by purchase year", kind: "year", metrics: [{ key: "a", label: "Assets" }, { key: "b", label: "Value", money: true }] },
  dims: [
    { key: "category", label: "Category", title: "Largest categories", filter: "category", rows: (s) => (s.categories || []).map((c: Row) => ({ id: c.id, name: c.name || "No category", value: c.total, note: `${num(c.in_stock)} in stock · ${money(c.value)}` })) },
    { key: "unit", label: "Unit", title: "Units with the most assets", filter: "unit", rows: (s) => (s.units || []).map((c: Row) => ({ id: c.id, name: c.name, value: c.total, note: `${num(c.in_stock)} in stock · ${money(c.value)}` })) },
    {
      key: "status",
      label: "Status",
      filter: "remarks",
      rows: (s) => [["assigned", s.assigned], ["in_stock", s.in_stock]].map(([k, v]) => ({ id: k as string, name: ASSET_STATUS[k as string].label, value: Number(v) || 0, color: ASSET_STATUS[k as string].color })).filter((r) => r.value),
    },
    { key: "year", label: "Purchase year", title: "By purchase year", filter: "year", rows: (s) => [...(s.trend || [])].reverse().map((c: Row) => ({ id: c.bucket, name: c.bucket, value: c.a, note: money(c.b) })) },
  ],
  split: "status",
  cards: ["category", "unit", "year"],
  sheet: { notes: assetNotes },
  columns: [
    { key: "name", title: "Asset", sort: "name", render: (a) => <span className="rp-strong" title={a.name}>{a.name || "—"}</span> },
    { key: "category", title: "Category", sort: "category", render: (a) => a.category || "—" },
    { key: "serial", title: "Serial no.", hide: "md", render: (a) => <Mono>{a.serial_number}</Mono> },
    { key: "model", title: "Model", hide: "lg", render: (a) => a.model || "—" },
    { key: "unit", title: "Unit", sort: "unit", hide: "md", render: (a) => a.unit_name || "—" },
    { key: "location", title: "Location", hide: "lg", render: (a) => a.location_name || "—" },
    { key: "status", title: "Status", sort: "status", width: 110, render: (a) => <Dot color={of(ASSET_STATUS, a.remarks).color}>{of(ASSET_STATUS, a.remarks).label}</Dot> },
    { key: "purchased", title: "Purchased", sort: "purchased", width: 108, render: (a) => dateText(a.purchase_date) },
    { key: "price", title: "Price", sort: "price", align: "right", width: 110, render: (a) => taka(a.price) },
  ],
  defaultSort: { key: "added", dir: "desc" },
  rowKey: (a) => a.id,
  mobile: (a) => ({ title: a.name, right: <Dot color={of(ASSET_STATUS, a.remarks).color}>{of(ASSET_STATUS, a.remarks).label}</Dot>, meta: `${a.category || "—"} · ${a.serial_number || "no serial"} · ${a.unit_name || "—"}` }),
  detail: (a) => ({
    title: a.name || "Asset",
    tag: <Dot color={of(ASSET_STATUS, a.remarks).color}>{of(ASSET_STATUS, a.remarks).label}</Dot>,
    groups: [
      { items: [["Category", a.category || "—"], ["Model", a.model || "—"], ["Serial no.", <Mono>{a.serial_number}</Mono>], ["Asset no.", <Mono>{a.asset_no}</Mono>], ["PO no.", <Mono>{a.po_number}</Mono>]] },
      { title: "Where", items: [["Unit", a.unit_name || "—"], ["Location", a.location_name || "—"]] },
      { title: "Purchase", items: [["Purchased", dateText(a.purchase_date)], ["Price", taka(a.price)], ["Added to the system", dateText(a.created_at)]] },
      ...(a.specification ? [{ title: "Specification", items: [["", <span className="rp-pre">{a.specification}</span>] as [string, React.ReactNode]] }] : []),
    ],
  }),
  exportCols: [
    { header: "Asset", width: 30, value: (a) => a.name },
    { header: "Category", width: 20, value: (a) => a.category },
    { header: "Model", width: 22, value: (a) => a.model },
    { header: "Serial no.", width: 22, value: (a) => a.serial_number },
    { header: "Asset no.", width: 16, value: (a) => a.asset_no },
    { header: "PO no.", width: 16, value: (a) => a.po_number },
    { header: "Unit", width: 24, value: (a) => a.unit_name },
    { header: "Location", width: 24, value: (a) => a.location_name },
    { header: "Status", width: 12, value: (a) => of(ASSET_STATUS, a.remarks).label },
    { header: "Purchased", width: 14, value: (a) => (a.purchase_date ? dateText(a.purchase_date) : "") },
    { header: "Price", width: 12, value: (a) => (a.price ? Number(a.price) : null) },
    { header: "Specification", width: 40, value: (a) => a.specification },
  ],
};

/* ── disbursements: assets handed to people ── */
const disbursements: ReportDef = {
  key: "disbursements",
  label: "Disbursements",
  icon: <HandCoins size={16} />,
  tone: "rose",
  noun: "items",
  dateNote: "by the date handed over",
  defaultRange: "month",
  searchHint: "Search asset, serial or person",
  filters: [
    { name: "unit", label: "Unit", options: "units" },
    { name: "category", label: "Category", options: "assetCategories" },
    { name: "employee_type", label: "Staff type", options: [{ value: "management", label: "Management" }, { value: "non-management", label: "Non-management" }] },
  ],
  kpis: (s, p) => [
    { label: "Items handed over", value: num(s.total), raw: s.total, prev: p?.total, kind: "count" },
    { label: "People", value: num(s.people_count), raw: s.people_count, prev: p?.people_count, kind: "count" },
    { label: "Items per person", value: s.people_count ? (s.total / s.people_count).toFixed(1) : "—", kind: "plain" },
    { label: "To management", value: pctText(share(s.management, s.total)), raw: share(s.management, s.total), prev: p ? share(p.management, p.total) : null, kind: "rate", note: `${num(s.management)} items` },
    { label: "Categories", value: num(s.categories_count), kind: "plain", note: `across ${num(s.units_count)} units` },
  ],
  trend: { title: "Items handed over", kind: "time", metrics: [{ key: "a", label: "Items" }] },
  dims: [
    { key: "category", label: "Category", title: "Top categories", filter: "category", rows: (s) => (s.categories || []).map((c: Row) => ({ id: c.id, name: c.name || "No category", value: c.total })) },
    { key: "unit", label: "Unit", title: "Top units", filter: "unit", rows: (s) => (s.units || []).map((c: Row) => ({ id: c.id, name: c.name, value: c.total })) },
    { key: "department", label: "Department", title: "Top departments", filter: "department", rows: (s) => (s.departments || []).map((c: Row) => ({ id: c.id, name: c.name, value: c.total })) },
    { key: "person", label: "Person", title: "Most items received", people: true, filter: "person", rows: (s) => (s.people || []).map((c: Row) => ({ id: c.id, name: c.name || c.employee_id, value: c.total, note: c.employee_id, employeeId: c.employee_id || undefined })) },
    {
      key: "staff",
      label: "Staff type",
      filter: "employee_type",
      rows: (s) => [{ id: "management", name: "Management", value: s.management || 0, color: "#3b82f6" }, { id: "non-management", name: "Non-management", value: (s.total || 0) - (s.management || 0), color: "#8b5cf6" }].filter((x) => x.value),
    },
  ],
  split: "staff",
  cards: ["category", "department", "person"],
  sheet: { notes: givenNotes },
  columns: [
    { key: "asset", title: "Asset", sort: "asset", render: (d) => <span className="rp-strong" title={d.asset_name}>{d.asset_name || "—"}</span> },
    { key: "category", title: "Category", sort: "category", render: (d) => d.category || "—" },
    { key: "serial", title: "Serial no.", hide: "md", render: (d) => <Mono>{d.serial_number}</Mono> },
    { key: "person", title: "Given to", sort: "person", render: (d) => <Person name={d.user_name} id={d.user_id_no} /> },
    { key: "department", title: "Department", sort: "department", hide: "lg", render: (d) => d.department || "—" },
    { key: "unit", title: "Unit", hide: "lg", render: (d) => d.asset_unit_name || "—" },
    { key: "assigned", title: "Handed over", sort: "assigned", width: 116, render: (d) => dateText(d.assign_date) },
    { key: "by", title: "By", hide: "lg", render: (d) => d.assign_by_name || <span className="rp-muted">—</span> },
  ],
  defaultSort: { key: "assigned", dir: "desc" },
  rowKey: (d) => `${d.id}-${d.user_id_no}-${d.assign_date}`,
  mobile: (d) => ({ title: d.asset_name, right: dateText(d.assign_date), meta: `${d.category || "—"} · ${d.user_name || "—"}${d.department ? ` · ${d.department}` : ""}` }),
  detail: (d) => ({
    title: d.asset_name || "Asset",
    groups: [
      { items: [["Category", d.category || "—"], ["Model", d.model || "—"], ["Serial no.", <Mono>{d.serial_number}</Mono>], ["Asset no.", <Mono>{d.asset_no}</Mono>], ["PO no.", <Mono>{d.po_number}</Mono>]] },
      { title: "Given to", items: [["Name", d.user_name || "—"], ["Employee ID", <Mono>{d.user_id_no}</Mono>], ["Designation", d.designation || "—"], ["Department", d.department || "—"]] },
      { title: "Handover", items: [["Date", dateText(d.assign_date, true)], ["By", who(d.assign_by_name, d.assign_by_employee_id)], ["Unit", d.asset_unit_name || "—"], ["Location", d.location_name || "—"]] },
      ...(d.specification || d.device_remarks
        ? [{ title: "Notes", items: [["", <span className="rp-pre">{[d.specification, d.device_remarks].filter(Boolean).join("\n")}</span>] as [string, React.ReactNode]] }]
        : []),
    ],
  }),
  exportCols: [
    { header: "Asset", width: 30, value: (d) => d.asset_name },
    { header: "Category", width: 20, value: (d) => d.category },
    { header: "Model", width: 22, value: (d) => d.model },
    { header: "Serial no.", width: 22, value: (d) => d.serial_number },
    { header: "Given to", width: 28, value: (d) => d.user_name },
    { header: "Employee ID", width: 14, value: (d) => d.user_id_no },
    { header: "Designation", width: 22, value: (d) => d.designation },
    { header: "Department", width: 22, value: (d) => d.department },
    { header: "Unit", width: 24, value: (d) => d.asset_unit_name },
    { header: "Location", width: 24, value: (d) => d.location_name },
    { header: "Handed over", width: 20, value: (d) => (d.assign_date ? dateText(d.assign_date, true) : "") },
    { header: "By", width: 26, value: (d) => d.assign_by_name },
  ],
};

export const REPORTS: ReportDef[] = [tickets, tasks, team, assets, disbursements];
/** The breakdowns drawn as ranked lists (the report's own choice, or the first three that are not the donut's). */
export const cardsOf = (def: ReportDef): Dim[] =>
  (def.cards ? def.cards.map((k) => def.dims.find((d) => d.key === k)) : def.dims.filter((d) => d.key !== def.split && d.key !== def.split2).slice(0, 3)).filter(Boolean) as Dim[];
/** Reports the asset team's shared account may open (as before). */
export const ASSET_TEAM_REPORTS: ReportKey[] = ["assets", "disbursements"];
