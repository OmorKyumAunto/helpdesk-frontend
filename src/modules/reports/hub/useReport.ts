import { useEffect, useMemo, useState } from "react";
import { Filters, ListView, ReportDef } from "./defs";
import { Params, Row, useGetReportListQuery, useGetReportSummaryQuery } from "./hubApi";
import { Range, previousOf } from "./ranges";

/*
 * One report's state on the Reports page: filters (also set by clicking a breakdown row), sort and page; its
 * summary, the same summary for the period before (for the changes), and one page of rows.
 *
 * The search belongs to the records (it is typed in the records panel and waits for a pause in typing): it
 * narrows the rows and the panel's own export, never the figures on the page.
 *
 * The Combined report has two views. Everyone: its rows are the people, which come with the summary, so they
 * are searched, sorted and paged here. One person (its person filter is set): the page is about that person,
 * the rows are their own work (asked from the server), and the summary of everyone is still kept, for the
 * person picker and the person's place among the others.
 */
const TEXT_SORTS = ["name", "category", "person", "asset", "unit", "department", "status", "code", "type"];

/** listOn: the rows are only asked for while the records panel is open */
export const useReport = (def: ReportDef, range: Range, listOn = true) => {
  const [search, setSearch] = useState("");
  const [key, setKey] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const personOn = !!def.person && !!filters[def.person.filter];
  const view: ListView = personOn && def.person ? def.person.list : { ...def, title: def.localRows ? "People" : def.label };
  const [sort, setSort] = useState(view.defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const local = !!def.localRows && !personOn;

  useEffect(() => {
    const t = window.setTimeout(() => setKey(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);
  // the two views of the Combined report sort by different columns
  useEffect(() => setSort(view.defaultSort), [personOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const base: Params = useMemo(
    () => ({ ...def.extraParams, ...Object.fromEntries(Object.entries(filters).map(([k, v]) => [k, v.value])) }),
    [def, filters]
  );
  const params: Params = useMemo(() => ({ ...base, start_date: range.start, end_date: range.end }), [base, range.start, range.end]);
  // the records' own search: the rows (and the export of those rows), not the summary
  const listParams: Params = useMemo(() => (local || !key ? params : { ...params, key }), [params, key, local]);
  const prevRange = useMemo(() => previousOf(range), [range.key, range.start, range.end]);
  const signature = JSON.stringify([listParams, sort, pageSize]);
  useEffect(() => setPage(1), [signature]);

  const summaryQ = useGetReportSummaryQuery({ report: def.key, params });
  const prevQ = useGetReportSummaryQuery(
    { report: def.key, params: { ...base, start_date: prevRange?.start, end_date: prevRange?.end } },
    { skip: !prevRange }
  );
  // one person's report: the same period for everyone (who can be picked, and where this person stands)
  const everyoneParams = useMemo(() => {
    const rest = { ...params };
    if (def.person) delete rest[def.person.filter];
    return rest;
  }, [def, params]);
  const everyoneQ = useGetReportSummaryQuery({ report: def.key, params: everyoneParams }, { skip: !personOn });
  // sorted by a column of the other view for one render, until the effect above resets it
  const sortKey = view.columns.some((c) => c.sort === sort.key) ? sort : view.defaultSort;
  const listQ = useGetReportListQuery(
    { report: def.key, params: { ...listParams, limit: pageSize, offset: (page - 1) * pageSize, sort: sortKey.key, dir: sortKey.dir } },
    { skip: local || !listOn }
  );

  const summary: Row | undefined = summaryQ.data?.data;
  const prev: Row | null = prevRange ? prevQ.data?.data || null : null;
  const everyone: Row | undefined = personOn ? everyoneQ.data?.data : summary;

  // rows that came with the summary: search, sort and page them here
  const localAll = useMemo(() => {
    if (!local || !summary) return [];
    const q = key.toLowerCase();
    const rows = (def.localRows as (s: Row) => Row[])(summary).filter(
      (r) => !q || String(r.name || "").toLowerCase().includes(q) || String(r.employee_id || "").toLowerCase().includes(q)
    );
    const by = def.localSort?.[sort.key];
    if (!by) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  }, [local, summary, key, sort, def]);

  const rows: Row[] = local ? localAll.slice((page - 1) * pageSize, page * pageSize) : listQ.data?.data || [];
  const total = local ? localAll.length : Number(listQ.data?.total || 0);

  const setFilter = (name: string, value?: { value: string; label: string } | null) =>
    setFilters((f) => {
      const next = { ...f };
      if (value && value.value !== "") next[name] = value;
      else delete next[name];
      // the person was chosen within this unit: another unit, another list of people
      if (value) def.filters.filter((d) => d.within === name).forEach((d) => delete next[d.name]);
      return next;
    });
  const clearAll = () => setFilters({});
  // at once, without the typing pause
  const clearSearch = () => {
    setSearch("");
    setKey("");
  };
  const toggleSort = (k: string) =>
    setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: TEXT_SORTS.includes(k) ? "asc" : "desc" }));

  return {
    def,
    range,
    prevRange,
    params,
    /** the filters plus the records' search: what the records panel lists */
    listParams,
    search,
    setSearch,
    clearSearch,
    /** the search the list is showing now (the typed text, after a pause) */
    key,
    searching: !!key,
    filters,
    setFilter,
    clearAll,
    /** how many filters are set (the search is not one: it only narrows the records) */
    active: Object.keys(filters).length,
    sort,
    toggleSort,
    page,
    setPage,
    pageSize,
    setPageSize,
    summary,
    prev,
    /** the Combined report with a person chosen */
    personOn,
    /** the same period for everyone (the summary itself, unless a person is chosen) */
    everyone,
    /** the records of the current view: columns, row details, export columns */
    view,
    /** the rows are the summary's own (sorted and paged here) */
    local,
    /** how many records the current view has */
    count: local ? localAll.length : Number(summary?.total) || 0,
    summaryLoading: summaryQ.isLoading || (!summary && summaryQ.isFetching),
    summaryFetching: summaryQ.isFetching,
    summaryError: summaryQ.isError,
    rows,
    total,
    allLocalRows: localAll,
    listLoading: local ? summaryQ.isLoading : listQ.isLoading || (!listQ.data && listQ.isFetching),
    listFetching: local ? summaryQ.isFetching : listQ.isFetching,
    listError: local ? summaryQ.isError : listQ.isError,
    retry: () => {
      summaryQ.refetch();
      if (!local && listOn) listQ.refetch();
    },
  };
};

export type Report = ReturnType<typeof useReport>;
