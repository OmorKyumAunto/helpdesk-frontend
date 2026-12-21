import { Drawer, Dropdown, Input, Pagination, Popover, Select, message } from "antd";
import dayjs from "dayjs";
import {
  AlarmClock,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Banknote,
  Briefcase,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChartPie,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Hourglass,
  Layers,
  LoaderCircle,
  Package,
  RotateCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  Ticket,
  Timer,
  TrendingUp,
  UserCheck,
  UserRoundSearch,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useGetMeQuery } from "../../../app/api/userApi";
import { useGetCategoryListQuery } from "../../Category/api/categoryEndPoint";
import { useGetTaskCategoryQuery } from "../../taskConfiguration/api/taskCategoryEndPoint";
import { useGetUnitsQuery } from "../../Unit/api/unitEndPoint";
import { Avatar, Detail, Dim, DimRow, FilterDef, FilterValue, Kpi, OptionSource, Panel, ReportDef, Tone, cardsOf } from "./defs";
import { ExportInfo, SheetInfo, toExcel, toSheet } from "./exporting";
import { Row, useGetReportPeopleQuery, useLazyGetReportExportQuery } from "./hubApi";
import { Range, RANGE_PICKS, bucketText, bucketsOf, duration, matchRange, money, num, pctText, rangeLabel, rangeOf, rangeText, share, stepRange } from "./ranges";
import { Report } from "./useReport";

/* The parts of a report on the Reports page: tabs, date menu, filters, figures, trend, breakdown, a person's cards, table, details, export. */
export type { Tone } from "./defs";

/* ───────────── report tabs: a pill that slides to the chosen report ───────────── */
export const ReportTabs: React.FC<{ tabs: ReportDef[]; current: string; onPick: (key: string) => void }> = ({ tabs, current, onPick }) => {
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (on) setPill((p) => (p && p.left === on.offsetLeft && p.width === on.offsetWidth ? p : { left: on.offsetLeft, width: on.offsetWidth }));
    };
    place();
    if (el.scrollWidth > el.clientWidth) el.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "center" });
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [current, tabs.length]);
  const step = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (to < 0 || to >= tabs.length) return;
    e.preventDefault();
    onPick(tabs[to].key);
    window.requestAnimationFrame(() => nav.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };
  return (
    <nav ref={nav} className="rp-tabs" role="tablist" aria-label="Report">
      {pill && <span className="rp-tabs__pill" style={{ width: pill.width, transform: `translate3d(${pill.left}px, 0, 0)` }} aria-hidden="true" />}
      {tabs.map((t, i) => (
        <button key={t.key} type="button" role="tab" className={`rp-tone-${t.tone}`} aria-selected={t.key === current} tabIndex={t.key === current ? 0 : -1} onClick={() => onPick(t.key)} onKeyDown={(e) => step(e, i)}>
          <i className="rp-tabs__icon" aria-hidden="true">
            {t.icon}
          </i>
          {t.label}
        </button>
      ))}
    </nav>
  );
};

/* ───────────── date range: a bar (period before, the dates, period after) and a chooser with a calendar ───────────── */
const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const iso = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");
const useWide = (query: string) => {
  const [on, setOn] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : true));
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(query);
    const set = () => setOn(m.matches);
    set();
    m.addEventListener?.("change", set);
    return () => m.removeEventListener?.("change", set);
  }, [query]);
  return on;
};

/** One month of days; a and b are the ends of the range it paints. */
const MonthGrid: React.FC<{ month: dayjs.Dayjs; a: string; b: string; onPick: (d: string) => void; onHover: (d: string) => void }> = ({ month, a, b, onPick, onHover }) => {
  const today = iso(dayjs());
  const first = month.startOf("month");
  const cells: (dayjs.Dayjs | null)[] = [...Array.from({ length: first.day() }, () => null), ...Array.from({ length: first.daysInMonth() }, (_, i) => first.add(i, "day"))];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="rp-cal__month" role="group" aria-label={first.format("MMMM YYYY")}>
      <div className="rp-cal__title">{first.format("MMMM YYYY")}</div>
      <div className="rp-cal__week" aria-hidden="true">
        {WEEK.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="rp-cal__days">
        {cells.map((d, i) => {
          if (!d) return <span key={`gap-${i}`} />;
          const k = iso(d);
          const on = !!a && (k === a || k === b);
          const span = !!a && !!b && a !== b;
          const cls = `${on ? "is-on" : ""}${span && k > a && k < b ? " is-in" : ""}${span && k === a ? " is-a" : ""}${span && k === b ? " is-b" : ""}${k === today ? " is-today" : ""}`.trim();
          return (
            <button key={k} type="button" data-day={k} className={cls || undefined} disabled={k > today} aria-pressed={on} aria-label={d.format("D MMMM YYYY")} onClick={() => onPick(k)} onMouseEnter={() => onHover(k)} onFocus={() => onHover(k)}>
              <i>{d.date()}</i>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** The chooser: quick ranges on one side, a calendar to pick a start and an end on the other. */
const RangePanel: React.FC<{ range: Range; note: string; onPick: (r: Range) => void }> = ({ range, note, onPick }) => {
  const [a, setA] = useState(range.start);
  const [b, setB] = useState(range.end);
  const [hover, setHover] = useState("");
  const [peek, setPeek] = useState<Range | null>(null); // the quick range under the pointer, shown on the calendar
  const now = dayjs().startOf("month");
  const [view, setView] = useState(() => (range.end ? dayjs(range.end) : dayjs()).startOf("month")); // the last month shown
  const two = useWide("(min-width: 900px)");
  const box = useRef<HTMLDivElement>(null);
  const months = two ? [view.subtract(1, "month"), view] : [view];
  const show = (m: dayjs.Dayjs) => setView(m.isAfter(now) ? now : m.startOf("month"));
  const pick = (d: string) => {
    if (!a || b) {
      setA(d);
      setB("");
    } else if (d < a) {
      setB(a);
      setA(d);
    } else setB(d);
  };
  // painted: the quick range under the pointer, else the choice (while only the start is chosen, up to the day under the pointer)
  const [pa, pb] = peek ? [peek.start, peek.end] : a && !b && hover ? (hover < a ? [hover, a] : [a, hover]) : [a, b];
  const days = a && b ? dayjs(b).diff(dayjs(a), "day") + 1 : 0;
  // arrow keys walk the days, into the month before or after when needed
  const walk = (e: React.KeyboardEvent) => {
    const by = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    const from = (e.target as HTMLElement).getAttribute?.("data-day");
    if (!by || !from) return;
    e.preventDefault();
    const to = dayjs(from).add(by, "day");
    if (to.isAfter(dayjs(), "day")) return;
    if (to.isBefore(months[0], "month")) show(two ? to.add(1, "month") : to);
    else if (to.isAfter(view, "month")) show(to);
    window.requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-day="${iso(to)}"]`)?.focus());
  };
  return (
    <div className="rp-cal" ref={box} onKeyDown={walk}>
      <ul className="rp-cal__quick" aria-label="Quick ranges">
        {RANGE_PICKS.map((q) => {
          const r = rangeOf(q.key);
          return (
            <li key={q.key}>
              <button type="button" className={range.key === q.key ? "is-on" : undefined} aria-pressed={range.key === q.key} onClick={() => onPick(r)} onMouseEnter={() => setPeek(r)} onMouseLeave={() => setPeek(null)} onFocus={() => setPeek(r)} onBlur={() => setPeek(null)}>
                {q.label}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="rp-cal__main">
        <div className="rp-cal__grid" onMouseLeave={() => setHover("")}>
          <div className="rp-cal__nav">
            <span>
              <button type="button" onClick={() => show(view.subtract(1, "year"))} aria-label="A year back" title="A year back">
                <ChevronsLeft size={16} />
              </button>
              <button type="button" onClick={() => show(view.subtract(1, "month"))} aria-label="A month back" title="A month back">
                <ChevronLeft size={16} />
              </button>
            </span>
            <span>
              <button type="button" onClick={() => show(view.add(1, "month"))} disabled={!view.isBefore(now)} aria-label="A month on" title="A month on">
                <ChevronRight size={16} />
              </button>
              <button type="button" onClick={() => show(view.add(1, "year"))} disabled={!view.isBefore(now)} aria-label="A year on" title="A year on">
                <ChevronsRight size={16} />
              </button>
            </span>
          </div>
          <div className="rp-cal__months">
            {months.map((m) => (
              <MonthGrid key={m.format("YYYY-MM")} month={m} a={pa} b={pb} onPick={pick} onHover={setHover} />
            ))}
          </div>
        </div>
        <div className="rp-cal__foot">
          <div className="rp-cal__picked" aria-live="polite">
            <span className={a ? undefined : "is-empty"}>
              <small>From</small>
              {a ? dayjs(a).format("D MMM YYYY") : "Pick a day"}
            </span>
            <ArrowRight size={14} aria-hidden="true" />
            <span className={b ? undefined : "is-empty"}>
              <small>To</small>
              {b ? dayjs(b).format("D MMM YYYY") : a ? "Pick the last day" : "—"}
            </span>
            {days > 0 && (
              <em>
                {num(days)} {days === 1 ? "day" : "days"}
              </em>
            )}
          </div>
          <button type="button" className="rp-btn rp-btn--primary" disabled={!a || !b} onClick={() => onPick(matchRange(a, b))}>
            Apply
          </button>
        </div>
        <p className="rp-cal__note">Dates are counted {note}.</p>
      </div>
    </div>
  );
};

export const RangeMenu: React.FC<{ range: Range; onChange: (r: Range) => void; note: string }> = ({ range, onChange, note }) => {
  const [open, setOpen] = useState(false);
  const before = stepRange(range, -1);
  const after = stepRange(range, 1);
  const name = range.key === "all" ? "" : rangeLabel(range);
  return (
    <div className={`rp-date${open ? " is-open" : ""}`}>
      <button type="button" className="rp-date__step" disabled={!before} onClick={() => before && onChange(before)} aria-label="The period before" title={before ? `Before: ${rangeText(before)}` : undefined}>
        <ChevronLeft size={17} />
      </button>
      <Popover
        open={open}
        onOpenChange={setOpen}
        trigger="click"
        placement="bottomRight"
        arrow={false}
        overlayClassName="rp-pop rp-pop--cal"
        destroyTooltipOnHide
        content={
          <RangePanel
            range={range}
            note={note}
            onPick={(r) => {
              onChange(r);
              setOpen(false);
            }}
          />
        }
      >
        <button type="button" className="rp-date__main" aria-haspopup="dialog" aria-expanded={open} aria-label={`Dates: ${rangeText(range)}${name ? `, ${name}` : ""}. Change`}>
          <CalendarDays size={17} aria-hidden="true" />
          <b>{rangeText(range)}</b>
          {name && <em>{name}</em>}
          <ChevronDown size={15} aria-hidden="true" className="rp-date__caret" />
        </button>
      </Popover>
      <button type="button" className="rp-date__step" disabled={!after} onClick={() => after && onChange(after)} aria-label="The period after" title={after ? `After: ${rangeText(after)}` : undefined}>
        <ChevronRight size={17} />
      </button>
    </div>
  );
};

/* ───────────── filters ───────────── */
/** The choices of each filter (units follow the person's role, as the old reports did). */
const useOptions = (r: Report) => {
  const { def, filters, summary, everyone } = r;
  const uses = (src: OptionSource) => def.filters.some((f) => f.options === src);
  const { data: me } = useGetMeQuery();
  const { data: units } = useGetUnitsQuery({ status: "active" }, { skip: !uses("units") });
  const { data: ticketCats } = useGetCategoryListQuery({ status: "active" }, { skip: !uses("ticketCategories") });
  const { data: taskCats } = useGetTaskCategoryQuery(undefined, { skip: !uses("taskCategories") });
  // people: the admins of the chosen unit, or of every unit (the old report pages' "Admin" list); the dates do not matter
  const within = def.filters.find((f) => f.options === "people")?.within;
  const unit = within ? filters[within]?.value : undefined;
  const peopleQ = useGetReportPeopleQuery({ unit }, { skip: !uses("people") });
  const people = useMemo(() => {
    const list: FilterValue[] = ((peopleQ.data?.data || []) as Row[]).map((u) => ({ value: String(u.id), label: u.name, sub: u.employee_id || undefined }));
    if (unit) return list;
    // no unit chosen: whoever has work in these dates is offered too (someone who is no longer an admin)
    const seen = new Set(list.map((o) => o.value));
    ((everyone?.people || summary?.people || summary?.solvers || []) as Row[]).forEach((w) => {
      if (w.id == null || seen.has(String(w.id))) return;
      seen.add(String(w.id));
      list.push({ value: String(w.id), label: w.name || "Unknown", sub: w.employee_id || undefined });
    });
    return list;
  }, [peopleQ.data, unit, everyone, summary]);
  const optionsOf = (f: FilterDef): FilterValue[] => {
    if (Array.isArray(f.options)) return f.options;
    switch (f.options) {
      case "units": {
        const role = me?.data?.role_id;
        const mine = (u: any) => !(role === 2 || role === 4) || (me?.data as any)?.searchAccess?.some((a: any) => a?.unit_id === u?.id);
        return ((units?.data || []) as any[]).filter(mine).map((u) => ({ value: String(u.id), label: u.title }));
      }
      case "ticketCategories":
        return ((ticketCats?.data || []) as any[]).map((c) => ({ value: String(c.id), label: c.title }));
      case "taskCategories":
        return ((taskCats?.data || []) as any[]).map((c) => ({ value: String(c.id), label: c.title }));
      case "assetCategories":
        return ((summary?.category_options || []) as string[]).map((c) => ({ value: c, label: c }));
      case "people":
        return people;
      default:
        return [];
    }
  };
  return { optionsOf, peopleLoading: peopleQ.isLoading || (peopleQ.isFetching && !peopleQ.data) };
};

export const FilterBar: React.FC<{ r: Report }> = ({ r }) => {
  const { optionsOf, peopleLoading } = useOptions(r);
  const [open, setOpen] = useState(false); // phones: the filters fold behind a button
  const { def, filters } = r;
  const lead = def.filters.filter((f) => f.lead || f.hero);
  const rest = def.filters.filter((f) => !f.lead && !f.hero);
  const extra = Object.entries(filters).filter(([name]) => !def.filters.some((f) => f.name === name));
  const on = Object.keys(filters).filter((name) => !lead.some((f) => f.name === name)).length;
  const change = (f: FilterDef, v: any) =>
    r.setFilter(f.name, v ? { value: String(v.value), label: optionsOf(f).find((o) => o.value === String(v.value))?.label || String(v.label) } : null);
  // a person: found by name or employee ID, shown with the ID (the old report pages' "[ID] name")
  const person = (f: FilterDef) => {
    const set = filters[f.name];
    const unit = f.within ? filters[f.within] : undefined;
    return (
      <span key={f.name} className={`rp-pick${f.hero ? " rp-pick--hero" : ""}${set ? " is-set" : ""}`}>
        {!set && <UserRoundSearch size={f.hero ? 16 : 15} aria-hidden="true" />}
        <Select
          className="rp-select rp-select--pick"
          allowClear
          showSearch
          labelInValue
          placeholder={f.hero ? "Search a person by name or ID" : f.label}
          aria-label={`${f.label}: search by name or employee ID`}
          value={set ? { value: set.value, label: set.label } : undefined}
          onChange={(v: any) => change(f, v)}
          options={optionsOf(f)}
          filterOption={(text, o: any) => `${o?.label || ""} ${o?.sub || ""}`.toLowerCase().includes(text.replace(/[[\]]/g, "").trim().toLowerCase())}
          labelRender={(o) => (
            <span className="rp-pick__on" title={`${f.label}: ${String(o.label || "")}`}>
              <Avatar name={String(o.label || "")} userId={o.value} size={f.hero ? 26 : 22} />
              <span className="rp-pick__name">{o.label}</span>
            </span>
          )}
          optionRender={(o) => (
            <span className="rp-pick__opt">
              <Avatar name={String(o.label || "")} userId={o.value} employeeId={(o.data as any)?.sub} size={30} />
              <span>
                <b>{o.label}</b>
                {(o.data as any)?.sub && <small>ID {(o.data as any).sub}</small>}
              </span>
            </span>
          )}
          notFoundContent={peopleLoading ? "Loading people…" : unit ? `No one found in ${unit.label}` : "No one found"}
          popupMatchSelectWidth={300}
        />
      </span>
    );
  };
  const field = (f: FilterDef) =>
    f.options === "people" ? (
      person(f)
    ) : (
      <Select
        key={f.name}
        className={`rp-select${filters[f.name] ? " is-set" : ""}`}
        allowClear
        showSearch
        optionFilterProp="label"
        labelInValue
        placeholder={f.label}
        aria-label={f.label}
        value={filters[f.name] ? { value: filters[f.name].value, label: filters[f.name].label } : undefined}
        labelRender={(o) => `${f.label}: ${String(o.label ?? "")}`}
        onChange={(v: any) => change(f, v)}
        options={optionsOf(f)}
        popupMatchSelectWidth={false}
      />
    );
  return (
    <div className={`rp-filters${open ? " is-open" : ""}`}>
      <div className={`rp-filters__main${lead.length ? "" : " is-bare"}`}>
        {lead.map(field)}
        {(rest.length > 0 || extra.length > 0) && (
          <button type="button" className="rp-btn rp-filters__toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <SlidersHorizontal size={14} aria-hidden="true" />
            Filters{on ? ` (${on})` : ""}
          </button>
        )}
      </div>
      <div className="rp-filters__more">
        {rest.map(field)}
        {extra.map(([name, v]) => (
          <span key={name} className="rp-chip">
            {dimLabel(def, name)}: {v.label}
            <button type="button" onClick={() => r.setFilter(name, null)} aria-label={`Remove the ${dimLabel(def, name)} filter`}>
              <X size={12} />
            </button>
          </span>
        ))}
        {r.active > 0 && (
          <button type="button" className="rp-link" onClick={r.clearAll} title="Clear every filter">
            Clear
          </button>
        )}
      </div>
    </div>
  );
};
/* ───────────── the records' own search (in the records panel): it narrows the list, not the figures ───────────── */
export const RecordSearch: React.FC<{ r: Report }> = ({ r }) =>
  r.view.searchHint ? (
    <Input
      className={`rp-search${r.search ? " is-set" : ""}`}
      allowClear
      prefix={<Search size={15} aria-hidden="true" />}
      placeholder={r.view.searchHint}
      value={r.search}
      onChange={(e) => r.setSearch(e.target.value)}
      aria-label={r.view.searchHint}
    />
  ) : null;
const dimLabel = (def: ReportDef, filter: string) => def.dims.find((d) => d.filter === filter)?.label || def.filters.find((f) => f.name === filter)?.label || filter;

/* ───────────── key figures: a card each (icon, number that counts up, change, a small trend or meter) ───────────── */
const KPI_LOOK: Record<string, { icon: React.ReactNode; tone: Tone; spark?: "a" | "b" }> = {
  Tickets: { icon: <Ticket size={18} />, tone: "blue", spark: "a" },
  Solved: { icon: <CheckCircle2 size={18} />, tone: "green", spark: "b" },
  "Still open": { icon: <Hourglass size={18} />, tone: "amber" },
  "Median fix time": { icon: <Timer size={18} />, tone: "violet" },
  "Within SLA": { icon: <ShieldCheck size={18} />, tone: "sky" },
  Tasks: { icon: <ClipboardList size={18} />, tone: "blue", spark: "a" },
  Completed: { icon: <ClipboardCheck size={18} />, tone: "green", spark: "b" },
  Overdue: { icon: <AlarmClock size={18} />, tone: "rose" },
  "Median time taken": { icon: <Timer size={18} />, tone: "violet" },
  People: { icon: <Users size={18} />, tone: "sky" },
  "Tickets solved": { icon: <Ticket size={18} />, tone: "blue", spark: "a" },
  "Tasks completed": { icon: <ClipboardCheck size={18} />, tone: "violet", spark: "b" },
  "On time": { icon: <ShieldCheck size={18} />, tone: "green" },
  "Time spent": { icon: <Clock3 size={18} />, tone: "amber" },
  "Average time": { icon: <Timer size={18} />, tone: "amber" },
  "Total combined": { icon: <Layers size={18} />, tone: "sky" },
  Assets: { icon: <Package size={18} />, tone: "blue" },
  Assigned: { icon: <UserCheck size={18} />, tone: "green" },
  "In stock": { icon: <Warehouse size={18} />, tone: "amber" },
  "Total value": { icon: <Banknote size={18} />, tone: "violet" },
  "Average age": { icon: <CalendarClock size={18} />, tone: "sky" },
  "Items handed over": { icon: <HandCoins size={18} />, tone: "blue", spark: "a" },
  "Items per person": { icon: <Layers size={18} />, tone: "violet" },
  "To management": { icon: <Briefcase size={18} />, tone: "green" },
  Categories: { icon: <Tags size={18} />, tone: "amber" },
};

const change = (k: Kpi) => {
  if (k.kind === "plain" || k.raw == null || k.prev == null) return null;
  const d = k.raw - k.prev;
  if (k.kind === "count" && !k.prev) return k.raw ? { text: "new", dir: 1, tone: "flat" } : null;
  const size = Math.abs(d);
  const pct = k.prev ? (size / Math.abs(k.prev)) * 100 : 0;
  const text = k.kind === "count" ? `${pct >= 100 ? Math.round(pct) : pct.toFixed(1)}%` : k.kind === "rate" ? `${size.toFixed(1)} pt` : duration(size);
  const dir = Math.abs(d) < 1e-9 ? 0 : Math.sign(d);
  const tone = !k.good || dir === 0 ? "flat" : dir > 0 === (k.good === "up") ? "good" : "bad";
  return { text, dir, tone };
};

/** A number easing from where it was to where it is now (still when the person asks for less motion). */
const useTween = (target: number | null, ms = 750) => {
  const [v, setV] = useState<number | null>(target == null ? null : 0);
  const from = useRef(0);
  useEffect(() => {
    if (target == null) return setV(null);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      from.current = target;
      return setV(target);
    }
    const a = from.current;
    let raf = 0;
    let t0 = 0;
    const step = (now: number) => {
      if (!t0) t0 = now;
      const t = Math.min(1, (now - t0) / ms);
      setV(a + (target - a) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from.current = target;
    };
  }, [target, ms]);
  return v;
};

/** The report's trend, with every day (or month) of the range present. */
const useSeries = (r: Report) =>
  useMemo(() => {
    const s = r.summary;
    if (!s) return [] as Row[];
    const points: Row[] = s.trend || [];
    if (r.def.trend.kind === "year") return points;
    const at = new Map(points.map((p) => [p.bucket, p]));
    if (r.range.start) return bucketsOf(r.range, !!s.daily).map((b) => at.get(b) || { bucket: b, a: 0, b: 0 });
    // all time: every month from the first to the last (left as it came when a date in it cannot be right)
    const first = dayjs(points[0]?.bucket);
    const last = dayjs(points[points.length - 1]?.bucket);
    const months = first.isValid() && last.isValid() ? last.diff(first, "month") : -1;
    if (points.length < 2 || months < 1 || months > 600) return points;
    return bucketsOf({ ...r.range, start: points[0].bucket, end: points[points.length - 1].bucket }, false).map((b) => at.get(b) || { bucket: b, a: 0, b: 0 });
  }, [r.summary, r.range, r.def]);

const Spark: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 26 - (v / max) * 22] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  return (
    <svg className="rp-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${line} L100 28 L0 28 Z`} className="rp-spark__area" />
      <path d={line} className="rp-spark__line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

const KpiCard: React.FC<{ k: Kpi; series: Row[]; i: number }> = ({ k, series, i }) => {
  const look = KPI_LOOK[k.label] || { icon: <Layers size={18} />, tone: "slate" as Tone };
  const c = change(k);
  const fmt = k.kind === "rate" ? (n: number) => pctText(Math.round(n * 10) / 10) : k.kind === "duration" ? duration : k.kind === "count" && k.value === num(k.raw) ? num : null;
  const live = useTween(fmt && k.raw != null ? k.raw : null);
  const spark = look.spark && series.length > 1 ? series.map((p) => Number(p[look.spark as "a" | "b"]) || 0) : null;
  return (
    <article className={`rp-kpi rp-tone-${look.tone}`} style={{ animationDelay: `${i * 50}ms` }}>
      <div className="rp-kpi__top">
        <span className="rp-kpi__label">{k.label}</span>
        <span className="rp-kpi__icon" aria-hidden="true">
          {look.icon}
        </span>
      </div>
      <div className="rp-kpi__value">{fmt && live != null ? fmt(live) : k.value}</div>
      <div className="rp-kpi__foot">
        {c &&
          (c.dir === 0 ? (
            <em className="is-flat">No change</em>
          ) : (
            <em className={`is-${c.tone}`} aria-label={`${c.dir > 0 ? "up" : "down"} ${c.text} on the period before`}>
              {c.dir > 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
              {c.text}
            </em>
          ))}
        {k.note && <small title={k.note}>{k.note}</small>}
      </div>
      {spark ? (
        <Spark values={spark} />
      ) : k.kind === "rate" && k.raw != null ? (
        <span className="rp-meter" aria-hidden="true">
          <i style={{ width: `${Math.max(0, Math.min(100, k.raw))}%` }} />
        </span>
      ) : null}
    </article>
  );
};

/** Whose report this is (the Combined report with a person chosen): the first card of the row. */
const PersonCard: React.FC<{ r: Report }> = ({ r }) => {
  const { def, filters, summary: s, everyone } = r;
  const f = def.person ? filters[def.person.filter] : undefined;
  if (!def.person || !f) return null;
  const who: Row | null = s?.person || null;
  const name: string = who?.name || f.label;
  const place = [who?.department, who?.units].filter(Boolean).join(" · ");
  const people: Row[] = everyone?.people || [];
  const at = people.findIndex((p) => String(p.id) === f.value);
  const part = s && everyone ? share(s.total, everyone.total) : null;
  return (
    <article className="rp-kpi rp-who">
      <button type="button" className="rp-who__close" onClick={() => r.setFilter(def.person!.filter, null)} title="Back to everyone" aria-label="Back to everyone">
        <X size={14} />
      </button>
      <div className="rp-who__top">
        <Avatar name={name} userId={f.value} employeeId={who?.employee_id} size={46} />
        <div>
          <b title={name}>{name}</b>
          <small title={[who?.employee_id && `ID ${who.employee_id}`, who?.designation].filter(Boolean).join(" · ")}>{[who?.employee_id && `ID ${who.employee_id}`, who?.designation].filter(Boolean).join(" · ") || "Combined report"}</small>
          {place && (
            <small className="rp-who__place" title={place}>
              <Building2 size={12} aria-hidden="true" />
              {place}
            </small>
          )}
        </div>
      </div>
      <div className="rp-who__chips">
        {!everyone ? (
          <span className="rp-skel" style={{ width: 150, height: 22, borderRadius: 99 }} />
        ) : at >= 0 ? (
          <>
            <span title="By tickets solved and tasks completed in this period">
              <Award size={13} aria-hidden="true" />#{at + 1} of {people.length}
            </span>
            {part != null && <span>{pctText(part)} of all work</span>}
          </>
        ) : (
          <span>No work in this period</span>
        )}
      </div>
    </article>
  );
};

export const KpiCards: React.FC<{ r: Report }> = ({ r }) => {
  const s = r.summary;
  const series = useSeries(r);
  const kpis = s ? r.def.kpis(s, r.prev, r.filters) : null;
  return (
    <section className={`rp-kpis${r.personOn ? " has-who" : ""}${r.summaryFetching && s ? " is-stale" : ""}`} aria-label="Key figures" aria-busy={!kpis}>
      {r.personOn && <PersonCard r={r} />}
      {!kpis
        ? Array.from({ length: 5 }, (_, i) => (
            <div className="rp-kpi is-skel" key={i} style={{ animationDelay: `${i * 50}ms` }}>
              <div className="rp-kpi__top">
                <span className="rp-skel" style={{ width: 84, height: 13 }} />
                <span className="rp-skel" style={{ width: 34, height: 34, borderRadius: 10 }} />
              </div>
              <span className="rp-skel" style={{ width: 112, height: 30, marginTop: 4 }} />
              <span className="rp-skel" style={{ width: 140, height: 16, marginTop: 12, borderRadius: 99 }} />
            </div>
          ))
        : kpis.map((k, i) => <KpiCard key={`${r.def.key}-${k.label}`} k={k} series={series} i={i + (r.personOn ? 1 : 0)} />)}
    </section>
  );
};

/* ───────────── while a report loads: shapes of what is coming, and a small "loading" mark ───────────── */
const Busy: React.FC<{ text?: string }> = ({ text = "Loading" }) => (
  <span className="rp-busy" role="status">
    <LoaderCircle size={14} aria-hidden="true" />
    {text}
  </span>
);
const BARS = [38, 62, 46, 78, 55, 90, 64, 48, 72, 58, 84, 44, 68, 52];
const ChartSkeleton: React.FC = () => (
  <div className="rp-chart__fill rp-load" aria-busy="true">
    <div className="rp-load__bars" aria-hidden="true">
      {BARS.map((h, i) => (
        <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 70}ms` }} />
      ))}
    </div>
    <Busy text="Loading the report" />
  </div>
);
const SplitSkeleton: React.FC = () => (
  <div className="rp-load rp-load--split" aria-busy="true">
    <span className="rp-load__ring" aria-hidden="true" />
    <div aria-hidden="true">
      {[86, 70, 78, 60].map((w, i) => (
        <span key={i} className="rp-skel" style={{ width: `${w}%`, height: 12 }} />
      ))}
    </div>
  </div>
);
const RowsSkeleton: React.FC<{ people?: boolean }> = ({ people }) => (
  <div className="rp-load rp-load--rows" aria-busy="true" aria-hidden="true">
    {[92, 74, 60, 48, 38].map((w, i) => (
      <div key={i}>
        <span className="rp-skel" style={{ width: 28, height: 28, borderRadius: people ? "50%" : 8 }} />
        <span>
          <span className="rp-skel" style={{ width: `${40 + ((i * 17) % 30)}%`, height: 12 }} />
          <span className="rp-skel" style={{ width: `${w}%`, height: 5, borderRadius: 99 }} />
        </span>
      </div>
    ))}
  </div>
);

/* ───────────── trend: this period's two series, and the period before as a dashed line ───────────── */
const TrendTip: React.FC<any> = ({ active, payload, labels, isMoney }) => {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const f = (v: number | null | undefined) => (v == null ? "—" : isMoney ? money(v) : num(v));
  return (
    <div className="rp-tip">
      <strong>{p.name}</strong>
      <div>
        <i style={{ background: "#60a5fa" }} />
        {labels[0]}
        <b>{f(p.a)}</b>
      </div>
      {labels[1] && (
        <div>
          <i style={{ background: "#34d399" }} />
          {labels[1]}
          <b>{f(p.b)}</b>
        </div>
      )}
      {p.prevName && (
        <div className="is-prev">
          <i />
          {labels[0]}, {p.prevName}
          <b>{f(p.prev)}</b>
        </div>
      )}
    </div>
  );
};

export const TrendCard: React.FC<{ r: Report }> = ({ r }) => {
  const { def, summary: s, prev: ps, range, prevRange } = r;
  const byYear = def.trend.kind === "year";
  const [mk, setMk] = useState<"a" | "b">("a"); // by year: which figure the bars show
  const series = useSeries(r);
  const data = useMemo(() => {
    if (!s) return [];
    const daily = !!s.daily;
    if (byYear || !range.start) return series.map((p) => ({ name: bucketText(p.bucket, daily), a: p.a ?? 0, b: p.b ?? 0, prev: null as number | null, prevName: "" }));
    const prevAt = new Map(((ps?.trend || []) as Row[]).map((p) => [p.bucket, p]));
    const prevBuckets = prevRange && ps ? bucketsOf(prevRange, daily) : [];
    return series.map((p, i) => ({
      name: bucketText(p.bucket, daily),
      a: p.a ?? 0,
      b: p.b ?? 0,
      prev: prevBuckets[i] ? Number(prevAt.get(prevBuckets[i])?.a) || 0 : null,
      prevName: prevBuckets[i] ? bucketText(prevBuckets[i], daily) : "",
    }));
  }, [s, ps, series, range, prevRange, byYear]);
  const metrics = def.trend.metrics;
  const yearMetric = metrics.find((m) => m.key === mk) || metrics[0];
  const axis = { stroke: "#e6ebf3", tick: { fill: "#64748b", fontSize: 12 }, tickLine: false };
  const short = (v: number) => (v >= 1e7 ? `${Math.round(v / 1e6) / 10}Cr` : v >= 1e5 ? `${Math.round(v / 1e4) / 10}L` : v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v));
  const hasPrev = data.some((d) => d.prev != null);
  const empty = !data.length || data.every((d) => !d.a && !d.b && !d.prev);
  return (
    <section className="rp-card rp-trend" aria-label={def.trend.title}>
      <header className="rp-card__head">
        <span className="rp-card__icon rp-tone-blue" aria-hidden="true">
          <TrendingUp size={15} />
        </span>
        <h2>{def.trend.title}</h2>
        {r.summaryFetching && s && <Busy text="Updating" />}
        {byYear ? (
          metrics.length > 1 && (
            <div className="rp-seg" role="group" aria-label="Show">
              {metrics.map((m) => (
                <button key={m.key} type="button" className={m.key === yearMetric.key ? "is-on" : ""} aria-pressed={m.key === yearMetric.key} onClick={() => setMk(m.key)}>
                  {m.label}
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="rp-legend" aria-hidden="true">
            <span>
              <i style={{ background: "#3b82f6" }} />
              {metrics[0].label}
            </span>
            {metrics[1] && (
              <span>
                <i style={{ background: "#34d399" }} />
                {metrics[1].label}
              </span>
            )}
            {hasPrev && prevRange && (
              <span>
                <i className="is-prev" />
                {metrics[0].label}, {rangeText(prevRange)}
              </span>
            )}
          </div>
        )}
      </header>
      <div className={`rp-chart${r.summaryFetching && s ? " is-stale" : ""}`}>
        {!s ? (
          <ChartSkeleton />
        ) : empty ? (
          <div className="rp-none rp-chart__fill">Nothing in this period</div>
        ) : (
          <div className="rp-chart__fill">
            <ResponsiveContainer width="100%" height="100%">
              {byYear ? (
                <BarChart data={data} margin={{ top: 8, right: 18, bottom: 0, left: -8 }}>
                  <defs>
                    <linearGradient id="rpBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#60a5fa" />
                      <stop offset="100%" stopColor="#93c5fd" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#eef2f9" />
                  <XAxis dataKey="name" {...axis} minTickGap={8} />
                  <YAxis {...axis} axisLine={false} allowDecimals={false} tickFormatter={short} width={48} />
                  <Tooltip cursor={{ fill: "rgba(59,130,246,0.07)" }} content={<TrendTip labels={[yearMetric.label]} isMoney={yearMetric.money} />} />
                  <Bar dataKey={yearMetric.key} name={yearMetric.label} fill="url(#rpBar)" radius={[6, 6, 0, 0]} maxBarSize={30} animationDuration={700} />
                </BarChart>
              ) : (
                <ComposedChart data={data} margin={{ top: 8, right: 30, bottom: 0, left: -8 }}>
                  <defs>
                    <linearGradient id="rpArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.34} />
                      <stop offset="100%" stopColor="#60a5fa" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="rpArea2" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34d399" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="#34d399" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#eef2f9" />
                  <XAxis dataKey="name" {...axis} minTickGap={24} />
                  <YAxis {...axis} axisLine={false} allowDecimals={false} tickFormatter={short} width={48} />
                  <Tooltip cursor={{ stroke: "#cbd5e1", strokeDasharray: "3 3" }} content={<TrendTip labels={metrics.map((m) => m.label)} />} />
                  {hasPrev && <Line type="monotone" dataKey="prev" stroke="#b6c2d4" strokeWidth={1.5} strokeDasharray="5 4" dot={false} animationDuration={700} />}
                  <Area type="monotone" dataKey="a" stroke="#3b82f6" strokeWidth={2.5} fill="url(#rpArea)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} animationDuration={700} />
                  {metrics[1] && <Area type="monotone" dataKey="b" stroke="#34d399" strokeWidth={2.25} fill="url(#rpArea2)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} animationDuration={700} />}
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
};

/* ───────────── the split: a donut, and a second split as one bar under it (click a part to filter) ───────────── */
const SPLIT_COLORS = ["#60a5fa", "#34d399", "#fbbf24", "#a78bfa", "#f87171", "#38bdf8"];
export const SplitCard: React.FC<{ r: Report }> = ({ r }) => {
  const { def, summary: s, filters } = r;
  const dim = def.dims.find((d) => d.key === def.split);
  const dim2 = def.split2 ? def.dims.find((d) => d.key === def.split2) : undefined;
  if (!dim) return null;
  const rows = s ? dim.rows(s).map((x, i) => ({ ...x, color: x.color || SPLIT_COLORS[i % SPLIT_COLORS.length] })) : [];
  const total = rows.reduce((a, b) => a + b.value, 0);
  const rows2 = s && dim2 ? dim2.rows(s).map((x, i) => ({ ...x, color: x.color || SPLIT_COLORS[i % SPLIT_COLORS.length] })) : [];
  const total2 = rows2.reduce((a, b) => a + b.value, 0);
  const pick = (d: Dim, x: DimRow) => {
    if (!d.filter) return;
    const on = filters[d.filter]?.value === String(x.id);
    r.setFilter(d.filter, on ? null : { value: String(x.id), label: x.name });
  };
  const part = (d: Dim, x: DimRow & { color: string }, whole: number) => {
    const on = !!d.filter && filters[d.filter]?.value === String(x.id);
    const inner = (
      <>
        <i style={{ background: x.color }} aria-hidden="true" />
        <span>{x.name}</span>
        <b>{num(x.value)}</b>
        <small>{pctText(share(x.value, whole))}</small>
      </>
    );
    return (
      <li key={String(x.id)} style={{ ["--c" as any]: x.color }}>
        {d.filter ? (
          <button type="button" className={on ? "is-on" : ""} aria-pressed={on} title={on ? "Remove this filter" : `Show only ${x.name}`} onClick={() => pick(d, x)}>
            {inner}
          </button>
        ) : (
          <div>{inner}</div>
        )}
      </li>
    );
  };
  return (
    <section className="rp-card rp-split" aria-label={dim.label}>
      <header className="rp-card__head">
        <span className="rp-card__icon rp-tone-violet" aria-hidden="true">
          <ChartPie size={15} />
        </span>
        <h2>By {dim.label.toLowerCase()}</h2>
      </header>
      {!s ? (
        <SplitSkeleton />
      ) : !total ? (
        <div className="rp-none">Nothing in this period</div>
      ) : (
        <div className={`rp-split__body${r.summaryFetching ? " is-stale" : ""}`}>
          <div className="rp-split__main">
          <div className="rp-donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={rows} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="96%" paddingAngle={rows.length > 1 ? 2 : 0} cornerRadius={4} stroke="none" startAngle={90} endAngle={-270} animationDuration={700}>
                  {rows.map((x) => (
                    <Cell key={String(x.id)} fill={x.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="rp-donut__mid">
              <b>{num(total)}</b>
              <span>{def.splitNoun || def.noun}</span>
            </div>
          </div>
          <ul className="rp-parts">{rows.map((x) => part(dim, x, total))}</ul>
          </div>
          {dim2 && total2 > 0 && (
            <div className="rp-split__second">
              <h3>By {dim2.label.toLowerCase()}</h3>
              <div className="rp-stack" role="img" aria-label={rows2.map((x) => `${x.name} ${x.value}`).join(", ")}>
                {rows2.map((x) => (
                  <i key={String(x.id)} style={{ flexGrow: x.value, background: x.color }} />
                ))}
              </div>
              <ul className="rp-parts rp-parts--inline">{rows2.map((x) => part(dim2, x, total2))}</ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

/* ───────────── a ranked list (click a row to filter the report by it) ───────────── */
export const DimCard: React.FC<{ r: Report; dim: Dim; tone: Tone }> = ({ r, dim, tone }) => {
  const { summary: s, filters } = r;
  const rows = s ? dim.rows(s) : [];
  const whole = s ? (dim.total ? dim.total(s) : Number(s.total) || 0) : 0;
  const max = Math.max(1, ...rows.map((x) => x.value));
  const current = dim.filter ? filters[dim.filter]?.value : undefined;
  return (
    <section className={`rp-card rp-dim rp-tone-${tone}`} aria-label={dim.title || dim.label}>
      <header className="rp-card__head">
        <span className="rp-card__icon" aria-hidden="true">
          {dim.people ? <Users size={15} /> : <ChartColumn size={15} />}
        </span>
        <h2>{dim.title || (dim.people ? dim.label : `Top ${dim.label.toLowerCase()}`)}</h2>
        {s && rows.length > 0 && dim.filter && <span className="rp-card__hint">{dim.filter === r.def.person?.filter ? "Click a person for their report" : "Click to filter"}</span>}
      </header>
      {!s ? (
        <RowsSkeleton people={dim.people} />
      ) : !rows.length ? (
        <div className="rp-none">Nothing in this period</div>
      ) : (
        <ol className={`rp-rows${r.summaryFetching ? " is-stale" : ""}`}>
          {rows.map((x, i) => {
            const on = current !== undefined && String(current) === String(x.id);
            const body = (
              <>
                {dim.people ? <Avatar name={x.name} userId={dim.filter === "user_id" ? x.id : undefined} employeeId={x.employeeId} size={30} /> : <span className="rp-rows__rank">{i + 1}</span>}
                <span className="rp-rows__name">
                  <b title={x.name}>{x.name}</b>
                  {x.note && <small>{x.note}</small>}
                </span>
                <span className="rp-rows__num">
                  {x.text || num(x.value)}
                  {!x.text && <small>{pctText(share(x.value, whole))}</small>}
                </span>
                <span className="rp-rows__track" aria-hidden="true">
                  <i style={{ width: `${(x.value / max) * 100}%`, animationDelay: `${Math.min(i, 10) * 40}ms` }} />
                </span>
              </>
            );
            return (
              <li key={String(x.id)}>
                {dim.filter ? (
                  <button type="button" className={on ? "is-on" : ""} aria-pressed={on} title={on ? "Remove this filter" : `Show only ${x.name}`} onClick={() => r.setFilter(dim.filter as string, on ? null : { value: String(x.id), label: x.name })}>
                    {body}
                  </button>
                ) : (
                  <div>{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

/* ───────────── one person's figures (the Combined report): tickets, tasks, working day ───────────── */
const Ring: React.FC<{ pct: number | null; label: string }> = ({ pct, label }) => {
  const R = 27;
  const C = 2 * Math.PI * R;
  const v = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <div className="rp-ring" role="img" aria-label={`${pct == null ? "No" : pctText(pct)} ${label}`}>
      <svg viewBox="0 0 68 68" aria-hidden="true">
        <circle cx="34" cy="34" r={R} className="rp-ring__track" />
        {pct != null && <circle cx="34" cy="34" r={R} className="rp-ring__fill" strokeDasharray={C} style={{ ["--to" as any]: C * (1 - v / 100), ["--from" as any]: C }} />}
      </svg>
      <span>
        <b>{pct == null ? "—" : pctText(Math.round(v))}</b>
        {label}
      </span>
    </div>
  );
};
export const PanelCard: React.FC<{ r: Report; panel?: Panel; title: string; i: number }> = ({ r, panel, title, i }) => {
  const max = Math.max(0.0001, ...(panel?.bars || []).map((b) => b.value));
  return (
    <section className={`rp-card rp-panel rp-tone-${panel?.tone || "slate"}`} style={{ animationDelay: `${200 + i * 60}ms` }} aria-label={panel?.title || title}>
      <header className="rp-card__head">
        <span className="rp-card__icon" aria-hidden="true">
          {panel?.icon || <Layers size={15} />}
        </span>
        <h2>{panel?.title || title}</h2>
      </header>
      {!panel ? (
        <RowsSkeleton />
      ) : (
        <div className={`rp-panel__body${r.summaryFetching ? " is-stale" : ""}`}>
          <div className="rp-panel__top">
            <div className="rp-panel__big">
              <b>{panel.value}</b>
              <span>{panel.caption}</span>
            </div>
            {panel.ring && <Ring pct={panel.ring.pct} label={panel.ring.label} />}
            {panel.bars && (
              <div className="rp-panel__bars">
                {panel.bars.map((b) => (
                  <div key={b.label} className={b.tone ? `is-${b.tone}` : ""}>
                    <span>{b.label}</span>
                    <b>{b.text}</b>
                    <i aria-hidden="true">
                      <i style={{ width: `${Math.max(2, (b.value / max) * 100)}%` }} />
                    </i>
                  </div>
                ))}
              </div>
            )}
          </div>
          <dl className="rp-panel__rows">
            {panel.rows.map((x) => (
              <div key={x.label}>
                <dt>{x.label}</dt>
                <dd className={x.tone ? `is-${x.tone}` : ""}>{x.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
};

/* ───────────── the table (a list on phones) ───────────── */
export const DataTable: React.FC<{ r: Report; onOpen: (row: Row) => void }> = ({ r, onOpen }) => {
  const { def, rows, total, sort, view } = r;
  const first = (r.page - 1) * r.pageSize + 1;
  const clickable = !!view.detail || (r.local && !!def.rowFilter);
  const open = (row: Row) => clickable && onOpen(row);
  return (
    <section className="rp-list" aria-label={`${view.title} list`}>
      {r.listError ? (
        <div className="rp-none">
          Couldn't load the list.{" "}
          <button type="button" className="rp-link" onClick={r.retry}>
            <RotateCw size={13} /> Try again
          </button>
        </div>
      ) : (
        <>
          <div className={`rp-tablewrap${r.listFetching && rows.length ? " is-stale" : ""}`}>
            <table className="rp-table">
              <thead>
                <tr>
                  {view.columns.map((c) => {
                    const on = c.sort && sort.key === c.sort;
                    return (
                      <th
                        key={c.key}
                        className={`${c.align === "right" ? "is-right" : ""}${c.hide ? ` rp-hide-${c.hide}` : ""}`}
                        style={c.width ? { width: c.width } : undefined}
                        aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                      >
                        {c.sort ? (
                          <button type="button" className={on ? "is-on" : ""} onClick={() => r.toggleSort(c.sort as string)}>
                            {c.title}
                            {on ? sort.dir === "asc" ? <ChevronUp size={13} /> : <ChevronDown size={13} /> : <ChevronsUpDown size={12} className="rp-sorticon" />}
                          </button>
                        ) : (
                          c.title
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {r.listLoading
                  ? Array.from({ length: 8 }, (_, i) => (
                      <tr key={i} className="is-skel">
                        {view.columns.map((c) => (
                          <td key={c.key} className={c.hide ? `rp-hide-${c.hide}` : ""}>
                            <span className="rp-skel" style={{ width: `${55 + ((i * 13 + c.key.length * 7) % 40)}%`, height: 12 }} />
                          </td>
                        ))}
                      </tr>
                    ))
                  : rows.map((row) => (
                      <tr
                        key={view.rowKey(row)}
                        tabIndex={clickable ? 0 : undefined}
                        className={clickable ? "is-click" : ""}
                        onClick={() => open(row)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            open(row);
                          }
                        }}
                      >
                        {view.columns.map((c) => (
                          <td key={c.key} className={`${c.align === "right" ? "is-right" : ""}${c.hide ? ` rp-hide-${c.hide}` : ""}`}>
                            {c.render(row)}
                          </td>
                        ))}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          <ul className={`rp-cards${r.listFetching && rows.length ? " is-stale" : ""}`}>
            {rows.map((row) => {
              const m = view.mobile(row);
              return (
                <li key={view.rowKey(row)}>
                  <button type="button" onClick={() => open(row)} disabled={!clickable}>
                    <span className="rp-cards__top">
                      <b>{m.title}</b>
                      {m.right && <span>{m.right}</span>}
                    </span>
                    <span className="rp-cards__meta">{m.meta}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!r.listLoading && !rows.length && (
            <div className="rp-none">
              {r.searching ? (
                <>
                  No {view.noun} match “{r.key}”.{" "}
                  <button type="button" className="rp-link" onClick={r.clearSearch}>
                    Clear the search
                  </button>
                </>
              ) : (
                <>
                  No {view.noun} match this report.
                  {r.active > 0 && (
                    <>
                      {" "}
                      <button type="button" className="rp-link" onClick={r.clearAll}>
                        Clear the filters
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      {total > 0 && (
        <footer className="rp-foot">
          <span>
            {num(first)}–{num(Math.min(first + r.pageSize - 1, total))} of {num(total)} {view.noun}
          </span>
          <Pagination
            size="small"
            current={r.page}
            pageSize={r.pageSize}
            total={total}
            showSizeChanger
            pageSizeOptions={["25", "50", "100"]}
            showLessItems
            onChange={(p, size) => {
              if (size !== r.pageSize) r.setPageSize(size);
              else r.setPage(p);
            }}
          />
        </footer>
      )}
    </section>
  );
};

/* ───────────── a row's details, in a side panel ───────────── */
export const DetailDrawer: React.FC<{ detail: Detail | null; onClose: () => void }> = ({ detail, onClose }) => (
  <Drawer open={!!detail} onClose={onClose} width={Math.min(460, typeof window === "undefined" ? 460 : window.innerWidth)} title={null} closable={false} className="rp-drawer" destroyOnClose>
    {detail && (
      <div className="rp-detail">
        <header>
          <div>
            <h2>{detail.title}</h2>
            {detail.tag}
          </div>
          <button type="button" className="rp-btn rp-btn--icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        {detail.groups.map((g, i) => (
          <section key={i}>
            {g.title && <h3>{g.title}</h3>}
            <dl>
              {g.items.map(([label, value], j) =>
                label ? (
                  <div key={j}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : (
                  <div key={j} className="is-wide">
                    <dd>{value}</dd>
                  </div>
                )
              )}
            </dl>
          </section>
        ))}
      </div>
    )}
  </Drawer>
);

/* ───────────── export ───────────── */
/**
 * The page's Export, and (shown) the button of the records panel, which exports what the panel lists (its search
 * too). The PDF of every report is one page of figures with no list, made from what the page already has; the
 * records themselves go to Excel, so the panel offers Excel alone.
 */
export const ExportMenu: React.FC<{ r: Report; shown?: boolean }> = ({ r, shown }) => {
  const { def, view } = r;
  const { data: me } = useGetMeQuery();
  const [fetchAll] = useLazyGetReportExportQuery();
  const [busy, setBusy] = useState(false);
  const series = useSeries(r);
  const title = def.label.toLowerCase().endsWith("report") ? def.label : `${def.label} report`;
  const by = me?.data ? `${(me.data as any).name || ""} (${(me.data as any).employee_id || ""})` : "";
  const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const person = r.personOn && def.person ? r.filters[def.person.filter] : null;
  const filterChips = () =>
    Object.entries(r.filters)
      .filter(([name]) => !(person && name === def.person?.filter))
      .map(([name, v]) => `${dimLabel(def, name)}: ${v.label}`);
  /** one person's cards, line by line */
  const sectionsOf = (s: Row) =>
    (person && def.person ? def.person.panels(s) : []).map((p) => ({
      title: p.title,
      rows: [
        { label: upper(p.caption), value: p.value },
        ...(p.ring ? [{ label: "On-time rate", value: pctText(p.ring.pct) }] : []),
        ...(p.bars || []).map((x) => ({ label: x.label, value: x.text, tone: x.tone })),
        ...p.rows.map((x) => ({ label: x.label, value: x.value, tone: x.tone })),
      ],
    }));
  const whoOf = (s: Row) =>
    person ? { name: s.person?.name || person.label, employeeId: s.person?.employee_id, designation: s.person?.designation, department: s.person?.department, units: s.person?.units } : undefined;
  /** the sentences made from the figures (the one-page PDF, and the Excel file's Summary sheet) */
  const notesOf = (s: Row) =>
    def.sheet.notes({ s, p: r.prev, all: r.everyone || null, f: r.filters, prevText: r.prev && r.prevRange ? rangeText(r.prevRange) : "", name: s.person?.name || person?.label, allTime: !r.range.start });
  const notesTitle = person ? "Evaluation" : "Highlights";

  /** The one-page PDF: everything on it comes from what the page already shows. */
  const sheetOf = (s: Row): SheetInfo => {
    const daily = !!s.daily;
    const people: Row[] = r.everyone?.people || [];
    const at = person ? people.findIndex((x) => String(x.id) === person.value) : -1;
    const part = person && r.everyone ? share(s.total, r.everyone.total) : null;
    const who = whoOf(s);
    const splits = (def.sheet.splits || [def.split, def.split2]).map((k) => def.dims.find((d) => d.key === k)).filter(Boolean) as Dim[];
    const [ma, mb] = def.trend.metrics;
    // by year: every year from the first to the last, so the bars keep their place in time
    const y0 = Number(series[0]?.bucket);
    const y1 = Number(series[series.length - 1]?.bucket);
    const yearAt = new Map(series.map((p) => [String(p.bucket), p]));
    const points: Row[] =
      def.trend.kind === "year" && y1 > y0 && y1 - y0 < 60 ? Array.from({ length: y1 - y0 + 1 }, (_, i) => yearAt.get(String(y0 + i)) || { bucket: String(y0 + i), a: 0, b: 0 }) : series;
    return {
      title,
      fileTitle: who ? `${title} · ${who.name}` : undefined,
      range: rangeText(r.range),
      dateNote: def.dateNote,
      compared: r.prev && r.prevRange ? rangeText(r.prevRange) : undefined,
      filters: filterChips(),
      by,
      person: who ? { ...who, chips: at >= 0 ? [`#${at + 1} of ${people.length} by work done`, ...(part != null ? [`${pctText(part)} of all work`] : [])] : [] } : undefined,
      figures: def.kpis(s, r.prev, r.filters).map((k) => ({ label: k.label, value: k.value, note: k.note, change: change(k), meter: k.kind === "rate" ? k.raw : null })),
      trend: {
        title: def.trend.title,
        a: ma.label,
        b: mb?.label,
        points: points.map((p) => ({ name: bucketText(p.bucket, daily), a: Number(p.a) || 0, b: Number(p.b) || 0 })),
        // by year: a chart for each figure ("Assets by purchase year", "Value by purchase year")
        years:
          def.trend.kind === "year"
            ? def.trend.metrics.map((m, i) => ({
                title: !i ? def.trend.title : def.trend.title.startsWith(ma.label) ? `${m.label}${def.trend.title.slice(ma.label.length)}` : `${def.trend.title}: ${m.label}`,
                key: m.key,
                money: m.money,
              }))
            : undefined,
      },
      splits: splits.map((d) => ({ title: d.label, unit: def.splitNoun || def.noun, rows: d.rows(s).map((x, i) => ({ name: x.name, value: x.value, color: x.color || SPLIT_COLORS[i % SPLIT_COLORS.length] })) })),
      lists: person ? [] : cardsOf(def).map((d) => ({ title: d.title || d.label, rows: d.rows(s).map((x) => ({ name: x.name, value: x.value, text: x.text || num(x.value), note: x.note })) })),
      sections: person ? sectionsOf(s) : undefined,
      notesTitle,
      notes: notesOf(s),
    };
  };

  const run = async (kind: "excel" | "pdf") => {
    if (busy) return;
    const s = r.summary;
    if (kind === "pdf" && (!s || r.summaryFetching)) {
      message.info("The report is still loading. Try again in a moment.");
      return;
    }
    setBusy(true);
    const hide = message.loading(`Preparing the ${kind === "excel" ? "Excel file" : "PDF"}…`, 0);
    try {
      if (kind === "pdf") {
        if (s) await toSheet(sheetOf(s));
        if (s) message.success("PDF made: one page");
        return;
      }
      const found = shown && !r.local ? r.key : ""; // the records panel's search
      const rows: Row[] = r.local ? r.allLocalRows : (await fetchAll({ report: def.key, params: found ? r.listParams : r.params }).unwrap()).data || [];
      if (!rows.length && (found || !person)) {
        message.info(found ? `No ${view.noun} match “${found}”.` : `No ${view.noun} in this report to export.`);
        return;
      }
      // one person's file: who they are, their key figures, each of their cards line by line, then their work
      const info: ExportInfo = {
        title: person ? `${title} · ${s?.person?.name || person.label}` : title,
        range: rangeText(r.range),
        filters: [...filterChips(), ...(found ? [`Search: ${found}`] : [])],
        // the key figures are the whole report's: a searched list carries its own count instead
        figures: found ? [{ label: `Matching ${view.noun}`, value: num(rows.length) }] : s ? def.kpis(s, null, r.filters).map((k) => ({ label: k.label, value: k.value, note: k.note })) : [],
        person: s ? whoOf(s) : undefined,
        sections: s ? sectionsOf(s) : [],
        notesTitle,
        notes: s && !found ? notesOf(s) : [],
        list: view.title,
        noun: view.noun,
        by,
      };
      await toExcel(info, view.exportCols, rows);
      message.success(`Exported ${num(rows.length)} ${view.noun}`);
    } catch {
      message.error("Couldn't make the file. Try again.");
    } finally {
      hide();
      setBusy(false);
    }
  };

  // the records go to Excel alone: one button, no menu
  if (shown)
    return (
      <button type="button" className="rp-btn rp-btn--export" aria-busy={busy} disabled={busy} onClick={() => run("excel")} title={`Export these ${view.noun} to Excel`} aria-label={`Export these ${view.noun} to Excel`}>
        <FileSpreadsheet size={15} aria-hidden="true" />
        Excel
      </button>
    );
  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        items: [
          { key: "pdf", icon: <FileText size={15} />, label: "PDF summary (one page)" },
          { key: "excel", icon: <FileSpreadsheet size={15} />, label: `Excel (all ${view.noun})` },
        ],
        onClick: ({ key }) => run(key as "excel" | "pdf"),
      }}
    >
      <button type="button" className="rp-btn rp-btn--export" aria-busy={busy} disabled={busy}>
        <Download size={15} aria-hidden="true" />
        Export
        <ChevronDown size={14} aria-hidden="true" />
      </button>
    </Dropdown>
  );
};
