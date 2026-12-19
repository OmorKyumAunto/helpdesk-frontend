import { api } from "../../../app/api/api";

/* The Reports page's data: a summary and one page of rows per report; every row only for an export. */
export type ReportKey = "tickets" | "tasks" | "team" | "assets" | "disbursements";
export type Params = Record<string, string | number | undefined | null>;
export type Row = Record<string, any>;

const URLS: Record<ReportKey, { summary: string; list?: string; all?: string }> = {
  tickets: { summary: "/report/ticket-summary", list: "/report/ticket-report-list", all: "/report/ticket-report" },
  tasks: { summary: "/report/task-summary", list: "/report/task-list" },
  team: { summary: "/report/team-summary", list: "/report/team-list" },
  assets: { summary: "/report/asset-summary", list: "/report/asset-list" },
  disbursements: { summary: "/report/disbursement-summary", list: "/report/disbursement-list" },
};

const clean = (p: Params) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== ""));

export const reportsHubApi = api.injectEndpoints({
  endpoints: (build) => ({
    getReportSummary: build.query<{ data: Row }, { report: ReportKey; params: Params }>({
      query: ({ report, params }) => ({ url: URLS[report].summary, params: clean(params) }),
      keepUnusedDataFor: 120,
    }),
    getReportList: build.query<{ total: number; data: Row[] }, { report: ReportKey; params: Params }>({
      query: ({ report, params }) => ({ url: URLS[report].list as string, params: clean(params) }),
      keepUnusedDataFor: 120,
    }),
    // every row of the filter, for Excel / PDF (asked for only on a click)
    getReportExport: build.query<{ data: Row[] }, { report: ReportKey; params: Params }>({
      query: ({ report, params }) =>
        URLS[report].all
          ? { url: URLS[report].all as string, params: clean(params) }
          : { url: URLS[report].list as string, params: clean({ ...params, export: 1 }) },
      keepUnusedDataFor: 0,
    }),
    // the person filter: the admins of a unit, or of every unit the viewer looks after (whatever the dates)
    getReportPeople: build.query<{ data: Row[] }, { unit?: string }>({
      query: ({ unit }) => ({ url: "/report/people", params: clean({ unit }) }),
      keepUnusedDataFor: 300,
    }),
  }),
});

export const { useGetReportSummaryQuery, useGetReportListQuery, useLazyGetReportExportQuery, useGetReportPeopleQuery } = reportsHubApi;
