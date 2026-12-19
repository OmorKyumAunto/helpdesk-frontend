import { CheckCircleFilled, ClockCircleOutlined, SearchOutlined } from "@ant-design/icons";
import { Badge, Card, Col, Descriptions, Empty, Input, Pagination, Row, Select, Skeleton, Tag } from "antd";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import styled from "styled-components";
import { setCommonModal } from "../../../app/slice/modalSlice";
import { useGetTaskCategoryQuery } from "../../taskConfiguration/api/taskCategoryEndPoint";
import { useGetArchivedTasksQuery, useGetTaskArchiveYearsQuery } from "../api/taskEndpoint";
import { IArchivedTask, IArchivedTaskParams } from "../types/taskTypes";

/*
 * Archived tasks: finished tasks move here each 31 December (open ones stay in the task lists until done).
 * Read-only. Super Admin sees everyone's; Admins and Unit Super Admins see the tasks they did or assigned.
 * Same look as the task lists: cards, category chips, search, plus a Year filter.
 */

const HeaderWrapper = styled.header`
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  padding: 12px 16px;
`;
const HeaderInner = styled.div`display:flex;flex-direction:column;gap:10px;`;
const BrandRow = styled.div`
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;
  h1{margin:0;font-size:18px;font-weight:700;color:#111827;white-space:nowrap;}
  p{margin:0;font-size:12.5px;color:#6b7280;}
`;
const FilterBar = styled.div`
  display:flex;flex-wrap:wrap;gap:8px;align-items:center;
  &>*{flex:1 1 160px;min-width:0;max-width:100%;}
  @media(max-width:480px){ &>*{flex:1 1 100%;} }
  .ant-input-affix-wrapper,.ant-select{width:100%;}
`;
const Sidebar = styled.div`
  background:#fff;border-radius:14px;border:1px solid #e5e7eb;overflow:hidden;
`;
const SidebarSection = styled.div`padding:12px 14px;`;
const SectionLabel = styled.div`
  font-size:10px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:0.7px;margin-bottom:10px;
`;
const ChipGrid = styled.div`display:flex;flex-wrap:wrap;gap:6px;`;
const Chip = styled.button<{ active: boolean }>`
  padding:4px 10px;border-radius:20px;font-size:12px;font-weight:500;white-space:nowrap;cursor:pointer;
  border:1px solid ${({ active }) => (active ? "#2563eb" : "#e2e8f0")};
  background:${({ active }) => (active ? "#2563eb" : "#f8fafc")};
  color:${({ active }) => (active ? "#fff" : "#475569")};
  transition:background 0.15s,border-color 0.15s,color 0.15s;
  &:hover{border-color:#2563eb;background:${({ active }) => (active ? "#1d4ed8" : "#eff6ff")};color:${({ active }) => (active ? "#fff" : "#1d4ed8")};}
  &:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}
`;
const TaskCard = styled(Card)`
  background:#f7f9fc !important;border-radius:16px !important;height:100%;cursor:pointer;
  box-shadow:0 12px 24px rgba(0,0,0,0.08);transition:transform 0.2s ease;
  &:hover{transform:scale(1.02);}
  &:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}
  @media (prefers-reduced-motion: reduce){ transition:none; &:hover{transform:none;} }
`;

/** A task's date (a DATE column, sent as an ISO day) and time ("HH:mm:ss") as one moment. */
const at = (date?: string | null, time?: string | null) => {
  if (!date) return null;
  const day = dayjs(date).startOf("day");
  const [h = 0, m = 0, s = 0] = String(time || "").split(":").map((n) => Number(n) || 0);
  return day.add(h, "hour").add(m, "minute").add(s, "second");
};
const when = (d: dayjs.Dayjs | null) => (d && d.isValid() ? d.format("DD MMM YYYY, hh:mm A") : "—");
const took = (task: IArchivedTask) => {
  const a = at(task.task_start_date, task.task_start_time);
  const b = at(task.task_end_date, task.task_end_time);
  if (!a || !b || !a.isValid() || !b.isValid() || b.isBefore(a)) return null;
  const mins = b.diff(a, "minute");
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
};
const setTime = (task: IArchivedTask) =>
  task.total_set_time ? `${task.total_set_time} ${task.format || ""}`.trim() : null;

const ArchivedTaskDetails = ({ task }: { task: IArchivedTask }) => (
  <Descriptions bordered size="small" column={{ xs: 1, sm: 1, md: 2 }}>
    <Descriptions.Item label="Task ID">#{task.task_code}</Descriptions.Item>
    <Descriptions.Item label="Category">
      {task.category_title} {task.quantity > 1 ? `x${task.quantity}` : ""}
    </Descriptions.Item>
    <Descriptions.Item label="Owner">{task.user_name ? `${task.user_name} (${task.user_employee_id})` : "—"}</Descriptions.Item>
    <Descriptions.Item label="Assigned by">
      {task.assign_from_name ? `${task.assign_from_name} (${task.assign_from_employee_id})` : "Self"}
    </Descriptions.Item>
    <Descriptions.Item label="Created">{when(dayjs(task.created_at))}</Descriptions.Item>
    <Descriptions.Item label="Status">
      <Tag color="green">Complete</Tag>
    </Descriptions.Item>
    <Descriptions.Item label="Started">{when(at(task.task_start_date, task.task_start_time))}</Descriptions.Item>
    <Descriptions.Item label="Finished">{when(at(task.task_end_date, task.task_end_time))}</Descriptions.Item>
    <Descriptions.Item label="Time taken">{took(task) || "—"}</Descriptions.Item>
    <Descriptions.Item label="Set time">{setTime(task) || "—"}</Descriptions.Item>
    <Descriptions.Item label="Description" span={2}>
      <span style={{ whiteSpace: "pre-wrap" }}>{task.description || "—"}</span>
    </Descriptions.Item>
    {task.sub_list_details?.length ? (
      <Descriptions.Item label="Checklist" span={2}>
        <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none" }}>
          {task.sub_list_details.map((s) => (
            <li key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "2px 0" }}>
              {s.is_checked ? (
                <CheckCircleFilled style={{ color: "#16a34a" }} aria-label="done" />
              ) : (
                <span aria-label="not done" style={{ width: 14, height: 14, border: "1.5px solid #cbd5e1", borderRadius: 7, display: "inline-block" }} />
              )}
              {s.title}
            </li>
          ))}
        </ul>
      </Descriptions.Item>
    ) : null}
  </Descriptions>
);

const ArchivedTaskList = ({ roleID }: { roleID?: number }) => {
  const dispatch = useDispatch();
  const { data: catRes } = useGetTaskCategoryQuery();
  const categories = catRes?.data || [];
  const { data: yearsRes } = useGetTaskArchiveYearsQuery();
  const years = yearsRes?.data || [];

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [search, setSearch] = useState("");
  const [key, setKey] = useState(""); // the search, once typing pauses
  const [year, setYear] = useState("");
  const [listIds, setListIds] = useState<number[]>([]);

  useEffect(() => {
    const t = window.setTimeout(() => setKey(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  // a new search, year or category starts again from the first page
  useEffect(() => setPage(1), [key, year, listIds]);

  const params: IArchivedTaskParams = {
    limit: pageSize,
    offset: (page - 1) * pageSize,
    ...(key ? { key } : {}),
    ...(year ? { year } : {}),
    category: listIds,
  };
  const { data, isLoading, isFetching } = useGetArchivedTasksQuery(params);
  const tasks = data?.data || [];
  const total = data?.count || 0;

  const toggleCat = (id: number) =>
    setListIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));

  const open = (task: IArchivedTask) =>
    dispatch(
      setCommonModal({
        content: <ArchivedTaskDetails task={task} />,
        title: `Archived task #${task.task_code}`,
        width: "72%",
        show: true,
      })
    );

  return (
    <div>
      <HeaderWrapper>
        <HeaderInner>
          <BrandRow>
            <h1>Archived Tasks</h1>
            <p>
              {roleID === 1 ? "Everyone's finished tasks" : "Finished tasks you did or assigned"} from past years. Finished
              tasks move here on 31 December.
            </p>
          </BrandRow>
          <FilterBar>
            <Input
              placeholder="Search task ID, description, category, owner..."
              prefix={<SearchOutlined />}
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search archived tasks"
            />
            <Select
              value={year}
              onChange={setYear}
              aria-label="Year"
              options={[{ value: "", label: "All years" }, ...years.map((y) => ({ value: String(y), label: String(y) }))]}
            />
          </FilterBar>
        </HeaderInner>
      </HeaderWrapper>

      <Row gutter={[16, 16]} style={{ padding: 12 }}>
        <Col xs={24} lg={18}>
          {isLoading ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : !tasks.length ? (
            <Empty
              style={{ padding: "48px 0" }}
              description={
                key || year || listIds.length
                  ? "No archived tasks match these filters"
                  : "No archived tasks yet. Finished tasks move here on 31 December each year."
              }
            />
          ) : (
            <Row gutter={[14, 14]} style={{ opacity: isFetching ? 0.6 : 1, transition: "opacity 0.15s" }}>
              {tasks.map((task) => (
                <Col key={task.id} xs={24} md={12} xl={8}>
                  <TaskCard
                    bordered={false}
                    role="button"
                    tabIndex={0}
                    aria-label={`Archived task ${task.task_code}, ${task.category_title}`}
                    onClick={() => open(task)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(task)}
                  >
                    <Badge.Ribbon text="Complete" color="green" style={{ top: 4 }} />
                    <h2 className="text-base font-semibold text-gray-800" style={{ margin: 0 }}>
                      Task ID #{task.task_code}
                    </h2>
                    <div className="text-lg font-semibold text-indigo-700">
                      {task.category_title}{" "}
                      {task.quantity > 1 && <span className="text-sm font-bold text-indigo-500">x{task.quantity}</span>}
                    </div>
                    <p className="text-sm font-medium text-blue-600" style={{ margin: 0 }}>
                      Owner: {task.user_name ? `${task.user_name} (${task.user_employee_id})` : "—"}
                    </p>
                    {task.assign_from_name && (
                      <p className="text-xs text-gray-500" style={{ margin: "2px 0 0" }}>
                        Assigned by {task.assign_from_name}
                      </p>
                    )}
                    <div className="mt-2 text-sm text-gray-600" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <ClockCircleOutlined aria-hidden="true" />
                      Finished {when(at(task.task_end_date, task.task_end_time))}
                      {took(task) ? ` · took ${took(task)}` : ""}
                    </div>
                  </TaskCard>
                </Col>
              ))}
            </Row>
          )}
          {total > pageSize && (
            <Pagination
              className="mt-8"
              size="small"
              align="end"
              pageSizeOptions={["12", "24", "48", "96"]}
              current={page}
              pageSize={pageSize}
              total={total}
              showTotal={(t) => `Total ${t}`}
              onChange={(current, size) => {
                setPage(size !== pageSize ? 1 : current);
                setPageSize(size);
              }}
              showSizeChanger
            />
          )}
        </Col>
        <Col xs={24} lg={6}>
          <Sidebar>
            <SidebarSection>
              <SectionLabel>Categories</SectionLabel>
              <ChipGrid>
                {categories.map((c) => (
                  <Chip key={c.id} type="button" active={listIds.includes(c.id)} aria-pressed={listIds.includes(c.id)} onClick={() => toggleCat(c.id)}>
                    {c.title}
                  </Chip>
                ))}
              </ChipGrid>
            </SidebarSection>
          </Sidebar>
        </Col>
      </Row>
    </div>
  );
};

export default ArchivedTaskList;
