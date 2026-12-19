import dayjs, { Dayjs } from "dayjs";

/* Date ranges and number formats for the Reports page (dates are YYYY-MM-DD; an empty range means all time). */
export type RangeKey = "today" | "week" | "month" | "lastMonth" | "last30" | "last90" | "year" | "lastYear" | "all" | "custom";
export type Range = { key: RangeKey; start: string; end: string };
export type Preset = Exclude<RangeKey, "custom">;

const fmt = (d: Dayjs) => d.format("YYYY-MM-DD");

export const RANGE_PICKS: { key: Preset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "last30", label: "Last 30 days" },
  { key: "last90", label: "Last 90 days" },
  { key: "year", label: "This year" },
  { key: "lastYear", label: "Last year" },
  { key: "all", label: "All time" },
];
/** "Last month" for a quick range; "October 2026" or "2025" for a whole month or year chosen by hand; else "Custom". */
export const rangeLabel = (r: Range) => {
  if (r.key !== "custom") return RANGE_PICKS.find((p) => p.key === r.key)?.label || "";
  const a = dayjs(r.start);
  const b = dayjs(r.end);
  if (a.isSame(a.startOf("year"), "day") && b.isSame(a.endOf("year"), "day")) return a.format("YYYY");
  if (a.date() === 1 && b.isSame(a.endOf("month"), "day")) return a.format("MMMM YYYY");
  return "Custom";
};

export const rangeOf = (key: Preset): Range => {
  const now = dayjs();
  switch (key) {
    case "today":
      return { key, start: fmt(now), end: fmt(now) };
    case "week":
      return { key, start: fmt(now.startOf("week")), end: fmt(now) };
    case "month":
      return { key, start: fmt(now.startOf("month")), end: fmt(now) };
    case "lastMonth": {
      const m = now.subtract(1, "month");
      return { key, start: fmt(m.startOf("month")), end: fmt(m.endOf("month")) };
    }
    case "last30":
      return { key, start: fmt(now.subtract(29, "day")), end: fmt(now) };
    case "last90":
      return { key, start: fmt(now.subtract(89, "day")), end: fmt(now) };
    case "year":
      return { key, start: fmt(now.startOf("year")), end: fmt(now) };
    case "lastYear": {
      const y = now.subtract(1, "year");
      return { key, start: fmt(y.startOf("year")), end: fmt(y.endOf("year")) };
    }
    default:
      return { key: "all", start: "", end: "" };
  }
};

/** The quick range with exactly these dates (so it keeps its name), else a custom range. */
export const matchRange = (start: string, end: string): Range => {
  const hit = RANGE_PICKS.find((p) => p.key !== "all" && rangeOf(p.key).start === start && rangeOf(p.key).end === end);
  return { key: hit ? hit.key : "custom", start, end };
};

/**
 * The period just before (-1) or just after (1) a range. Whole months and years stay whole ("this month so far"
 * steps back to the whole of last month); anything else moves by its own number of days. Nothing after today.
 */
export const stepRange = (r: Range, dir: 1 | -1): Range | null => {
  if (!r.start || !r.end) return null;
  const a = dayjs(r.start);
  const b = dayjs(r.end);
  const today = dayjs().startOf("day");
  const toDate = b.isSame(today, "day");
  let na: Dayjs;
  let nb: Dayjs;
  if (a.isSame(a.startOf("year"), "day") && (b.isSame(b.endOf("year"), "day") || (toDate && a.isSame(b, "year")))) {
    const n = b.year() - a.year() + 1;
    na = a.add(dir * n, "year");
    nb = na.add(n, "year").subtract(1, "day");
  } else if (a.date() === 1 && (b.isSame(b.endOf("month"), "day") || (toDate && a.isSame(b, "month")))) {
    const n = b.diff(a, "month") + 1;
    na = a.add(dir * n, "month");
    nb = na.add(n, "month").subtract(1, "day");
  } else {
    const n = b.diff(a, "day") + 1;
    na = a.add(dir * n, "day");
    nb = b.add(dir * n, "day");
  }
  if (na.isAfter(today)) return null;
  if (nb.isAfter(today)) nb = today;
  return matchRange(fmt(na), fmt(nb));
};

/**
 * The period a range is compared with: the same days of the month (or year) before for "this month / year",
 * the whole month or year before for "last month / year", otherwise the same number of days just before.
 * All time has nothing to compare with.
 */
export const previousOf = (r: Range): Range | null => {
  if (!r.start || !r.end) return null;
  const a = dayjs(r.start);
  const b = dayjs(r.end);
  const days = b.diff(a, "day") + 1;
  if (r.key === "month") {
    const pa = a.subtract(1, "month").startOf("month");
    const pb = pa.add(days - 1, "day");
    return { key: "custom", start: fmt(pa), end: fmt(pb.isAfter(pa.endOf("month")) ? pa.endOf("month") : pb) };
  }
  if (r.key === "lastMonth") {
    const m = a.subtract(1, "month");
    return { key: "custom", start: fmt(m.startOf("month")), end: fmt(m.endOf("month")) };
  }
  if (r.key === "year") return { key: "custom", start: fmt(a.subtract(1, "year")), end: fmt(b.subtract(1, "year")) };
  if (r.key === "lastYear") {
    const y = a.subtract(1, "year");
    return { key: "custom", start: fmt(y.startOf("year")), end: fmt(y.endOf("year")) };
  }
  const pb = a.subtract(1, "day");
  return { key: "custom", start: fmt(pb.subtract(days - 1, "day")), end: fmt(pb) };
};

/** "1 – 30 Nov 2026", "1 Jan – 19 Dec 2026", "All time" */
export const rangeText = (r: Range | null) => {
  if (!r || !r.start || !r.end) return "All time";
  const a = dayjs(r.start);
  const b = dayjs(r.end);
  if (a.isSame(b, "day")) return b.format("D MMM YYYY");
  if (a.isSame(b, "month")) return `${a.format("D")} – ${b.format("D MMM YYYY")}`;
  if (a.isSame(b, "year")) return `${a.format("D MMM")} – ${b.format("D MMM YYYY")}`;
  return `${a.format("D MMM YYYY")} – ${b.format("D MMM YYYY")}`;
};

/** Every day (or month) of a range, so a chart shows the quiet days too. */
export const bucketsOf = (r: Range, daily: boolean): string[] => {
  if (!r.start || !r.end) return [];
  const out: string[] = [];
  let d = daily ? dayjs(r.start) : dayjs(r.start).startOf("month");
  const end = dayjs(r.end);
  for (let i = 0; i < 800 && !d.isAfter(end); i++) {
    out.push(daily ? fmt(d) : d.format("YYYY-MM-01"));
    d = d.add(1, daily ? "day" : "month");
  }
  return out;
};
export const bucketText = (b: string, daily: boolean) => (/^\d{4}$/.test(b) ? b : dayjs(b).format(daily ? "D MMM" : "MMM YYYY"));

/* ── numbers ── */
export const num = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US"));
/** A share as a number 0..100 (one decimal), or null when there is nothing to share. */
export const share = (part: number | null | undefined, whole: number | null | undefined) =>
  !whole || part == null ? null : Math.round((part / whole) * 1000) / 10;
export const pctText = (v: number | null | undefined) => (v == null ? "—" : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
/** "16 min", "3 hr 5 min", "2 d 4 hr" */
export const duration = (mins: number | null | undefined) => {
  if (mins == null || !Number.isFinite(mins)) return "—";
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} min`;
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const r = m % 60;
  if (d) return h ? `${d} d ${h} hr` : `${d} d`;
  return r ? `${h} hr ${r} min` : `${h} hr`;
};
/** Hours from seconds: "1,234 h", "45.5 h" */
export const hours = (seconds: number | null | undefined) => {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const h = seconds / 3600;
  return `${h >= 100 ? Math.round(h).toLocaleString("en-US") : (Math.round(h * 10) / 10).toLocaleString("en-US")} h`;
};
/** Taka, short: "৳42.62 Cr", "৳3.5 Lakh", "৳12,500" */
export const money = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1e7) return `৳${(v / 1e7).toFixed(2)} Cr`;
  if (v >= 1e5) return `৳${(v / 1e5).toFixed(1)} Lakh`;
  return `৳${Math.round(v).toLocaleString("en-IN")}`;
};
export const taka = (v: number | null | undefined) => (v == null || !Number.isFinite(Number(v)) || !Number(v) ? "—" : `৳${Number(v).toLocaleString("en-IN")}`);
export const dateText = (v?: string | null, withTime = false) => (v && dayjs(v).isValid() ? dayjs(v).format(withTime ? "D MMM YYYY, h:mm A" : "D MMM YYYY") : "—");
