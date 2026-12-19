import { Drawer } from "antd";
import { BarChart3, Table2, X } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useGetMeQuery } from "../../../app/api/userApi";
import { ASSET_TEAM_REPORTS, REPORTS, ReportDef, cardsOf } from "../hub/defs";
import { Row } from "../hub/hubApi";
import { Preset, RANGE_PICKS, Range, num, previousOf, rangeOf, rangeText } from "../hub/ranges";
import { DataTable, DetailDrawer, DimCard, ExportMenu, FilterBar, KpiCards, PanelCard, RangeMenu, RecordSearch, ReportTabs, SplitCard, Tone, TrendCard } from "../hub/ui";
import { useReport } from "../hub/useReport";
import "../hub/reports-hub.css";

/*
 * Reports: a one-view dashboard per report (Tickets, Tasks, Combined report, Assets, Disbursements).
 *
 * The top card stays put: the title, the report tabs in the middle and the date range; changing the report only
 * changes what is under it (and the filters on the card's second line). Each report shows its key figures with
 * their change on the period before, a trend, a donut and ranked lists; clicking a part filters the whole report.
 * The Combined report is read for one person: choosing one turns the page into that person's report (their
 * card, their figures, and a card each for their tickets, tasks and working day).
 *
 * On a desktop the charts fill the window, so nothing needs scrolling. The records themselves are not on the
 * page: "View ..." opens them in a side panel (sortable, with each row's details). The search box is in that
 * panel: it finds records, and leaves the figures of the page alone. Excel / PDF export the whole filter from
 * the page, or what the panel lists (its search too) from the panel. The tab and the date range are kept in
 * the address, so a report can be bookmarked or shared.
 */

const CARD_TONES: Tone[] = ["blue", "violet", "green"];
const isDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * The height that lets the charts reach the bottom of the window (null: let them stack and scroll, on a small
 * or narrow window). Measured in layout pixels, so the site's own zoom doesn't matter.
 */
const useFit = (ref: React.RefObject<HTMLElement>) => {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const probe = document.createElement("div"); // marks the bottom of the window
    probe.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;visibility:hidden;pointer-events:none";
    document.body.appendChild(probe);
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const k = el.offsetWidth ? rect.width / el.offsetWidth : 1; // measured px per layout px (page zoom)
      const windowBottom = probe.getBoundingClientRect().bottom / (k || 1);
      let top = 0;
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      const footer = document.querySelector<HTMLElement>(".ant-layout-footer, footer");
      const room = Math.floor(windowBottom - top - (footer?.offsetHeight || 0) - 24);
      setHeight(el.offsetWidth >= 1040 && room >= 520 ? room : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.documentElement);
    if (el.parentElement) ro.observe(el.parentElement);
    if (el.previousElementSibling) ro.observe(el.previousElementSibling);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      probe.remove();
    };
  }, [ref]);
  return height;
};

/** One report: its filters and actions go on the top card's second line (slot); the rest is the page under it. */
const ReportView: React.FC<{ def: ReportDef; range: Range; slot: HTMLElement | null; onBusy: (busy: boolean) => void }> = ({ def, range, slot, onBusy }) => {
  const [records, setRecords] = useState(false);
  const r = useReport(def, range, records);
  const [row, setRow] = useState<Row | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const fit = useFit(gridRef);
  const cards = cardsOf(def);
  // one person's report: their cards take the place of the ranked lists
  const panels = r.personOn && def.person ? def.person.panels(r.summary || {}) : null;
  const person = r.personOn && def.person ? r.summary?.person?.name || r.filters[def.person.filter]?.label : "";

  const busy = r.summaryFetching || (records && r.listFetching);
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  // the records of the other view (everyone / one person) are not these ones
  useEffect(() => setRow(null), [r.personOn]);

  const openRow = (x: Row) => {
    if (r.local && def.rowFilter) {
      r.setFilter(def.rowFilter.name, { value: def.rowFilter.value(x), label: def.rowFilter.label(x) });
      setRecords(false);
    } else setRow(x);
  };
  return (
    <>
      {slot &&
        createPortal(
          <>
            <FilterBar r={r} />
            <div className="rp-top__actions">
              <button type="button" className="rp-btn" onClick={() => setRecords(true)} disabled={!r.count}>
                <Table2 size={15} aria-hidden="true" />
                View {r.personOn ? r.view.title.toLowerCase() : r.view.noun}
                {r.count > 0 && <em>{num(r.count)}</em>}
              </button>
              <ExportMenu r={r} />
            </div>
          </>,
          slot
        )}

      {r.summaryError ? (
        <div className="rp-card rp-none">
          Couldn't load this report.{" "}
          <button type="button" className="rp-link" onClick={r.retry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <KpiCards r={r} />
          <div ref={gridRef} className={`rp-grid${fit ? " is-fit" : ""}`} data-cards={panels ? panels.length : cards.length} style={fit ? { height: fit } : undefined}>
            <TrendCard r={r} />
            <SplitCard r={r} />
            {panels
              ? panels.map((p, i) => <PanelCard key={p.key} r={r} panel={r.summary ? p : undefined} title={p.title} i={i} />)
              : cards.map((d, i) => <DimCard key={d.key} r={r} dim={d} tone={CARD_TONES[i % CARD_TONES.length]} />)}
          </div>
        </>
      )}

      <Drawer
        open={records}
        onClose={() => setRecords(false)}
        // a search is a look-up in this panel: the next opening starts from the whole list again
        afterOpenChange={(open) => {
          if (!open) r.clearSearch();
        }}
        width={Math.min(1280, typeof window === "undefined" ? 1280 : window.innerWidth)}
        title={null}
        closable={false}
        className="rp-drawer rp-records"
      >
        <div className="rp rp--panel">
          <div className="rp-records__head">
            <div className="rp-records__title">
              <h2>
                {r.view.title}
                {person ? ` · ${person}` : ""}
              </h2>
              <p aria-live="polite">
                {r.searching ? (r.listFetching ? `Searching “${r.key}”…` : `${num(r.total)} of ${num(r.count)} ${r.view.noun} match “${r.key}”`) : `${num(r.count)} ${r.view.noun}`}
                {" · "}
                {rangeText(range)}
                {r.active ? ` · ${r.active} filter${r.active > 1 ? "s" : ""}` : ""}
              </p>
            </div>
            <RecordSearch r={r} />
            <ExportMenu r={r} shown />
            <button type="button" className="rp-btn rp-btn--icon" onClick={() => setRecords(false)} aria-label="Close">
              <X size={16} />
            </button>
          </div>
          <DataTable r={r} onOpen={openRow} />
        </div>
      </Drawer>
      <DetailDrawer detail={row && r.view.detail ? r.view.detail(row) : null} onClose={() => setRow(null)} />
    </>
  );
};

const ReportsHub: React.FC = () => {
  const { data: me } = useGetMeQuery();
  const assetTeam = me?.data?.employee_id === "Assetteam";
  const reports = REPORTS.filter((d) => !assetTeam || ASSET_TEAM_REPORTS.includes(d.key));
  const [sp, setSp] = useSearchParams();
  const def = reports.find((d) => d.key === sp.get("tab")) || reports[0];
  const [slot, setSlot] = useState<HTMLDivElement | null>(null); // where the report puts its filters
  const [busy, setBusy] = useState(false);

  // each report remembers its own date range while the page is open; the address carries the current one
  const [ranges, setRanges] = useState<Record<string, Range>>(() => {
    const preset = sp.get("range");
    if (preset && RANGE_PICKS.some((p) => p.key === preset)) return { [def.key]: rangeOf(preset as Preset) };
    const from = sp.get("from");
    const to = sp.get("to");
    return isDay(from) && isDay(to) && (from as string) <= (to as string) ? { [def.key]: { key: "custom", start: from as string, end: to as string } } : {};
  });
  const range = ranges[def.key] || rangeOf(def.defaultRange);
  const before = previousOf(range);

  const address = (tab: string, r: Range, replace: boolean) => {
    const next = new URLSearchParams();
    next.set("tab", tab);
    if (r.key === "custom") {
      next.set("from", r.start);
      next.set("to", r.end);
    } else next.set("range", r.key);
    setSp(next, { replace });
  };
  const onTab = (k: string) => {
    const d = reports.find((x) => x.key === k);
    if (d && k !== def.key) address(k, ranges[k] || rangeOf(d.defaultRange), false);
  };
  const onRange = (r: Range) => {
    setRanges((m) => ({ ...m, [def.key]: r }));
    address(def.key, r, true);
  };

  return (
    <div className="rp">
      <header className={`rp-top${busy ? " is-busy" : ""}`}>
        <span className="rp-progress" aria-hidden="true" />
        <div className="rp-top__row rp-top__row--main">
          <div className="rp-brand">
            <span className="rp-brand__icon" aria-hidden="true">
              <BarChart3 size={20} />
            </span>
            <div>
              <h1>Reports</h1>
              <p>{before ? `Compared with ${rangeText(before)}` : rangeText(range)}</p>
            </div>
          </div>
          <ReportTabs tabs={reports} current={def.key} onPick={onTab} />
          <div className="rp-top__range">
            <RangeMenu range={range} onChange={onRange} note={def.dateNote} />
          </div>
        </div>
        <div className="rp-top__row rp-top__row--filters" ref={setSlot} />
      </header>
      <ReportView key={def.key} def={def} range={range} slot={slot} onBusy={setBusy} />
    </div>
  );
};

export default ReportsHub;
