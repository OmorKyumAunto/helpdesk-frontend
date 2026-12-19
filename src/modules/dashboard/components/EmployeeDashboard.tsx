import { Button, Card, Col, Row, Skeleton, Tooltip } from "antd";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  CalendarDays,
  CircleCheck,
  Clock3,
  Forward,
  Timer,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Factory,
  MapPin,
  Moon,
  PenLine,
  Snowflake,
  Sun,
  Cake,
  Cpu,
  Droplet,
  HardDrive,
  Headset,
  Keyboard,
  Laptop,
  Mail,
  Megaphone,
  MessageCircle,
  Monitor,
  Mouse,
  PartyPopper,
  Phone,
  Plus,
  Printer,
  Router,
  Smartphone,
  Ticket,
  UserRound,
  Wrench,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useGetMeQuery } from "../../../app/api/userApi";
import { setCommonModal } from "../../../app/slice/modalSlice";
import notification from "../../../common/utils/Notification";
import { useGetEmployeeAllDistributedAssetQuery } from "../../assets/api/assetsEndPoint";
import {
  useOpenDirectChatMutation,
  useRemoveMyPhotoMutation,
  useSetMyPhotoMutation,
} from "../../chat/api/chatEndPoints";
import PhotoChanger from "../../chat/components/PhotoChanger";
import { openChatPanel } from "../../chat/utils/openChat";
import { PhotoFill, usePhoto } from "../../chat/utils/photos";
import UpdateEmployee from "../../employee/components/UpdateEmployee";
import { getInitials } from "../../employee/utils/avatar";
import { useGetRaiseTicketUserWiseQuery } from "../../ticket/api/ticketEndpoint";
import { useGetAllCountEmployeeQuery, useGetEmployeeHighlightsQuery } from "../api/dashboardEndPoints";
import { IHighlightPerson } from "../types/dashboardTypes";
import AnnouncementSlider from "./AnnouncementSlider";
import ApexPieChart from "./ApexPieChart";
import { DevicesArt, TicketArt } from "./EmployeeDashArt";
import { useCountUp } from "./useCountUp";
import { useWeather } from "./useWeather";
import { GreetingCard, ProfileCard, TDetail } from "./EmployeeDashVariants";
import "./employee-dash.css";

dayjs.extend(relativeTime);

/* The employee (role 3) dashboard, in the mobile Home's "deep tones" bento look (home_bento.dart), sized to
   sit between the first version (too big) and a one-screen one (too cramped): a greeting band, three deep gradient tiles with drawn art (My Tickets
   in emerald, My Devices in burnt amber, the IT contact in indigo), then recent tickets as two-line ticket
   stubs beside the profile with its completeness ring, and three small cards (announcements, the people
   around me, blood groups). Motion: a slow drifting glow inside the tiles,
   one shine sweep on load, floating art and count-up numbers; all of it stops under reduced motion.
   Every piece lives at module scope so cards don't remount (and replay their entrance) as queries land. */

type TTone = "emerald" | "amber" | "indigo" | "rose" | "sky" | "violet";

/** What /profile/me gives (only the fields used here). */
type TMe = {
  id?: number;
  name?: string;
  employee_id?: string;
  designation?: string;
  department?: string;
  email?: string;
  contact_no?: string;
  joining_date?: string;
  unit_name?: string;
  blood_group?: string | null;
  date_of_birth?: string | null;
  line_manager_name?: string | null;
  building_name?: string | null;
  seating_location_name?: string | null;
};

type TTicket = {
  id: number;
  ticket_id: string;
  subject: string;
  ticket_status: string;
  category_name?: string | null;
  asset_name?: string | null;
  created_at: string;
  updated_at?: string | null;
  resolve_time_value?: number | null;
  resolve_time_unit?: string | null;
  solved_by?: number | null;
  ticket_solved_employee_name?: string | null;
  ticket_solved_employee_id?: string | null;
  ticket_solved_designation?: string | null;
  ticket_solved_department?: string | null;
  ticket_solved_unit_name?: string | null;
  ticket_solved_contact_no?: string | null;
  ticket_solved_email?: string | null;
};

type TDevice = {
  id: number;
  asset_name?: string;
  category?: string;
  model?: string | null;
  serial_number?: string | null;
};

/** status -> label and colour class */
const TICKET_STATUS: Record<string, { label: string; cls: string }> = {
  unsolved: { label: "Open", cls: "open" },
  inprogress: { label: "In progress", cls: "progress" },
  forward: { label: "Forwarded", cls: "forward" },
  solved: { label: "Solved", cls: "solved" },
};

/* timeline: the node icon per status, and what a waiting ticket is doing */
const STATUS_ICON: Record<string, React.ReactNode> = {
  open: <Clock3 size={15} />,
  progress: <Wrench size={14} />,
  forward: <Forward size={15} />,
  solved: <Check size={16} strokeWidth={3} />,
};
const WAITING_TEXT: Record<string, string> = {
  open: "Waiting for IT to pick it up",
  progress: "IT is working on it",
  forward: "Passed to another IT team",
};
type TFilter = "all" | "open" | "solved";
const FILTERS: { key: TFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "solved", label: "Solved" },
];

/** "6 min", "3 h 10 min", "2 days" */
const span = (minutes: number) => {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  const d = Math.round(m / (60 * 24));
  return `${d} day${d === 1 ? "" : "s"}`;
};

/** The ticket's resolve target (its SLA) in minutes, or null when it has none. */
const targetMinutes = (t: { resolve_time_value?: number | null; resolve_time_unit?: string | null }) => {
  const v = Number(t.resolve_time_value);
  if (!v) return null;
  const u = String(t.resolve_time_unit || "").toLowerCase();
  return u.startsWith("day") ? v * 1440 : u.startsWith("hour") ? v * 60 : v;
};

const deviceIcon = (category = "", size = 16) => {
  const c = category.toLowerCase();
  if (c.includes("laptop") || c.includes("notebook")) return <Laptop size={size} />;
  if (c.includes("monitor")) return <Monitor size={size} />;
  if (c.includes("printer") || c.includes("scanner")) return <Printer size={size} />;
  if (c.includes("desktop") || c.includes("cpu")) return <Cpu size={size} />;
  if (c.includes("phone") || c.includes("mobile") || c.includes("tablet")) return <Smartphone size={size} />;
  if (c.includes("keyboard")) return <Keyboard size={size} />;
  if (c.includes("mouse")) return <Mouse size={size} />;
  if (c.includes("router") || c.includes("switch") || c.includes("network")) return <Router size={size} />;
  return <HardDrive size={size} />;
};

/** Tooltips here open on the page itself: the app opens pop-ups inside their parent, and the tiles clip them. */
const toBody = () => document.body;

const birthdayLabel = (inDays = 0) =>
  inDays === 0 ? "Today" : inDays === 1 ? "Tomorrow" : dayjs().add(inDays, "day").format("ddd D MMM");

/** A number that rolls up once its tile has entered. Tabular digits keep the width steady while it counts. */
const Count = ({ value, delay = 300 }: { value: number; delay?: number }) => {
  const shown = useCountUp(Number(value) || 0, 900, delay);
  return <span className="edx-num">{shown.toLocaleString()}</span>;
};

/** True a moment after mount: lets bars and rings animate from empty to their value. */
const useReady = (ms = 250) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return ready;
};

/** Deep gradient tile (the bento's big cards). */
const Tile = ({ tone, delay, className = "", children }: { tone: TTone; delay: number; className?: string; children: React.ReactNode }) => (
  <div className={`edx-tile edx-g--${tone} dfade ${className}`} style={{ animationDelay: `${delay}ms` }}>
    <span className="edx-tile__glow" aria-hidden="true" />
    <span className="edx-tile__glow edx-tile__glow--2" aria-hidden="true" />
    <span className="edx-tile__shine" aria-hidden="true" />
    <div className="edx-tile__body">{children}</div>
  </div>
);

/** White section card with a coloured icon square in its title. */
const Section = ({
  title,
  icon,
  tone,
  extra,
  delay = 0,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  tone: TTone;
  extra?: React.ReactNode;
  delay?: number;
  children: React.ReactNode;
}) => (
  <div className="dsec dfade" style={{ animationDelay: `${delay}ms` }}>
    <Card
      size="small"
      className="dash-card edx-card"
      title={
        <span className="edx-title">
          <span className={`edx-hicon edx-g--${tone}`}>{icon}</span>
          {title}
        </span>
      }
      extra={extra}
    >
      {children}
    </Card>
  </div>
);

const LinkButton = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button type="button" className="edx-link" onClick={onClick}>
    {children}
    <ArrowRight size={14} />
  </button>
);

const Empty = ({ icon, text, action }: { icon: React.ReactNode; text: string; action?: React.ReactNode }) => (
  <div className="edx-empty">
    <span className="edx-empty__icon">{icon}</span>
    <p>{text}</p>
    {action}
  </div>
);

const Avatar = ({
  person,
  size = 38,
  className = "",
}: {
  person: { id?: number; employee_id?: string | null; name?: string | null; photo?: string | null };
  size?: number;
  className?: string;
}) => (
  <span className={`edx-avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
    <PhotoFill userId={person.id} employeeId={person.employee_id || undefined} photo={person.photo}>
      {getInitials(person.name || "")}
    </PhotoFill>
  </span>
);

/** What both ticket designs show for one ticket. The solver is the last to update a solved ticket,
    so updated_at is when it was solved. */
const ticketFacts = (t: TTicket) => {
  const s = TICKET_STATUS[t.ticket_status] || { label: t.ticket_status || "Open", cls: "open" };
  const raised = dayjs(t.created_at);
  const solved = s.cls === "solved";
  const diff = solved && t.updated_at && raised.isValid() ? dayjs(t.updated_at).diff(raised, "minute", true) : null;
  const took = diff !== null && diff >= 0 ? diff : null;
  const target = targetMinutes(t);
  return {
    s,
    raised,
    solved,
    took,
    target,
    onTime: took !== null && target !== null && took <= target,
    solver: (t.ticket_solved_employee_name || "").trim().split(/\s+/)[0],
  };
};

const median = (xs: number[]) => {
  const a = [...xs].sort((p, q) => p - q);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** Who solved it and how long it took, or what a waiting ticket is doing. */
const TicketOutcome = ({ t, f, size = 22 }: { t: TTicket; f: ReturnType<typeof ticketFacts>; size?: number }) =>
  f.solved ? (
    <>
      {t.solved_by ? (
        <Avatar person={{ id: t.solved_by, employee_id: t.ticket_solved_employee_id, name: t.ticket_solved_employee_name }} size={size} />
      ) : null}
      <span className="edx-tl__by">
        {f.solver ? (
          <>
            <b>{f.solver}</b> solved it
          </>
        ) : (
          "Solved"
        )}
        {f.took !== null && <> in {span(f.took)}</>}
      </span>
      {f.onTime && (
        <span className="edx-tl__ok">
          <Timer size={11} />
          On time
        </span>
      )}
    </>
  ) : (
    <span className="edx-tl__wait">
      <i className="edx-tl__live" aria-hidden="true" />
      {WAITING_TEXT[f.s.cls] || WAITING_TEXT.open}
    </span>
  );

/** Recent Tickets: a header with how fast IT usually fixes things, filter tabs, and the last five tickets as
    ticket stubs (the date on a tinted stub in the status colour, a perforated cut, then the ticket). */
const RecentTickets = ({
  tickets,
  loading,
  delay,
  onOpen,
  onRaise,
}: {
  tickets: TTicket[];
  loading: boolean;
  delay: number;
  onOpen: () => void;
  onRaise: () => void;
}) => {
  const [filter, setFilter] = useState<TFilter>("all");
  const counts = useMemo(() => {
    const open = tickets.filter((t) => t.ticket_status !== "solved").length;
    return { all: tickets.length, open, solved: tickets.length - open } as Record<TFilter, number>;
  }, [tickets]);
  const shown = useMemo(
    () => tickets.filter((t) => filter === "all" || (filter === "solved") === (t.ticket_status === "solved")).slice(0, 5),
    [tickets, filter]
  );
  const summary = useMemo(() => {
    const timed = tickets.map(ticketFacts).filter((f) => f.took !== null);
    if (!timed.length) return null;
    const targeted = timed.filter((f) => f.target !== null);
    return { usual: median(timed.map((f) => f.took as number)), onTime: targeted.filter((f) => f.onTime).length, targeted: targeted.length };
  }, [tickets]);

  return (
    <div className="dsec dfade" style={{ animationDelay: `${delay}ms` }}>
      <Card size="small" className="dash-card edx-card edx-rt">
        <div className="edx-rt__head">
          <div className="edx-rt__titles">
            <span className="edx-hicon edx-g--emerald">
              <Ticket size={17} />
            </span>
            <div className="edx-rt__text">
              <h3 className="edx-rt__title">Recent Tickets</h3>
              <p className="edx-rt__sub">
                {summary ? (
                  <>
                    Usually fixed in <b>{span(summary.usual)}</b>
                    {summary.targeted > 0 && (
                      <>
                        {" · "}
                        <b>
                          {summary.onTime} of {summary.targeted}
                        </b>{" "}
                        on time
                      </>
                    )}
                  </>
                ) : (
                  "Your IT support tickets"
                )}
              </p>
            </div>
          </div>
          {tickets.length > 0 && (
            <div className="edx-rt__tools">
              <div
                className="edx-seg"
                role="tablist"
                aria-label="Show tickets"
                style={{ "--i": FILTERS.findIndex((x) => x.key === filter) } as React.CSSProperties}
              >
                <span className="edx-seg__pill" aria-hidden="true" />
                {FILTERS.map((x) => (
                  <button
                    key={x.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === x.key}
                    className={`edx-seg__btn${filter === x.key ? " is-on" : ""}`}
                    onClick={() => setFilter(x.key)}
                  >
                    {x.label}
                    <span className="edx-seg__n">{counts[x.key]}</span>
                  </button>
                ))}
              </div>
              <LinkButton onClick={onOpen}>View all</LinkButton>
            </div>
          )}
        </div>

        {loading ? (
          <Skeleton active paragraph={{ rows: 4 }} title={false} />
        ) : tickets.length === 0 ? (
          <Empty
            icon={<Ticket size={20} />}
            text="No tickets yet. When something stops working, raise a ticket and IT will pick it up."
            action={
              <Button type="primary" icon={<Plus size={14} />} onClick={onRaise}>
                Raise a ticket
              </Button>
            }
          />
        ) : shown.length === 0 ? (
          <div className="edx-tl__none" key={`none-${filter}`}>
            <CircleCheck size={16} />
            {filter === "open" ? "No open tickets. Everything is running smoothly." : "No solved tickets yet."}
          </div>
        ) : (
          /* keyed by the filter, so switching tabs replays the entrance */
          <ol className="edx-stubs" key={filter} aria-label="Recent tickets">
            {shown.map((t, i) => {
              const f = ticketFacts(t);
              return (
                <li key={t.id} className={`edx-stub is-${f.s.cls}`} style={{ animationDelay: `${120 + i * 70}ms` }}>
                  <button
                    type="button"
                    className="edx-stub__btn"
                    onClick={onOpen}
                    aria-label={`Ticket ${t.ticket_id}: ${t.subject || "No subject"}, ${f.s.label}`}
                  >
                    <span className="edx-stub__left" title={f.raised.isValid() ? f.raised.format("D MMM YYYY, h:mm A") : undefined}>
                      <span className="edx-stub__icon" aria-hidden="true">
                        {STATUS_ICON[f.s.cls] || STATUS_ICON.open}
                      </span>
                      <span className="edx-stub__date">
                        <span className="edx-stub__day">{f.raised.isValid() ? f.raised.format("D") : "—"}</span>
                        <span className="edx-stub__mon">
                          {f.raised.isValid() ? f.raised.format(f.raised.year() === dayjs().year() ? "MMM" : "MMM YY") : ""}
                        </span>
                      </span>
                    </span>
                    <span className="edx-stub__cut" aria-hidden="true" />
                    <span className="edx-stub__right">
                      <span className="edx-tl__top">
                        <span className="edx-tl__subject">{t.subject || "No subject"}</span>
                        <span className={`edx-pill edx-pill--${f.s.cls}`}>
                          <i className="edx-pill__dot" aria-hidden="true" />
                          {f.s.label}
                        </span>
                      </span>
                      <span className="edx-tl__row2">
                        <span className="edx-tl__meta">
                          <span className="edx-tl__id">#{t.ticket_id}</span>
                          {t.category_name && <span>{t.category_name}</span>}
                          {t.asset_name && <span>{t.asset_name}</span>}
                          {f.raised.isValid() && <span>{f.raised.fromNow()}</span>}
                        </span>
                        <span className="edx-tl__foot">
                          <TicketOutcome t={t} f={f} size={20} />
                          <ChevronRight className="edx-tl__chev" size={16} aria-hidden="true" />
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </div>
  );
};

const EmployeeDashboard = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const ready = useReady(450);
  const { data: profile } = useGetMeQuery();
  const me = (profile?.data || {}) as TMe;
  const { data: countData } = useGetAllCountEmployeeQuery();
  const { data: ticketData, isLoading: ticketsLoading } = useGetRaiseTicketUserWiseQuery({ limit: 20, offset: 0 });
  const { data: deviceData, isLoading: devicesLoading } = useGetEmployeeAllDistributedAssetQuery({});
  const { data: highlightData, isLoading: highlightsLoading } = useGetEmployeeHighlightsQuery();
  const [openDirect] = useOpenDirectChatMutation();
  const [setMyPhoto] = useSetMyPhotoMutation();
  const [removeMyPhoto] = useRemoveMyPhotoMutation();
  const myPhoto = usePhoto({ me: true });
  const { weather } = useWeather();

  const tickets = (ticketData?.data || []) as unknown as TTicket[];
  const devices = (deviceData?.data || []) as TDevice[];
  const highlights = highlightData?.data;
  const counts = countData?.data || {};
  const openCount = Number(counts.pending_ticket) || 0;
  const solvedCount = Number(counts.solved_ticket) || 0;
  const totalCount = Number(counts.total_ticket) || openCount + solvedCount;
  const deviceCount = devices.length || Number(counts.total_my_asset ?? counts.total_asset) || 0;

  const openTickets = () => navigate("/tickets/list", { state: { ticketTab: "7" } });
  const raiseTicket = (prefill?: { asset_id?: number; subject?: string }) =>
    navigate("/tickets/list", { state: { ticketTab: "6", ticketPrefill: prefill } });
  const reportDevice = (d: TDevice) =>
    raiseTicket({
      asset_id: d.id,
      subject: `Problem with my ${(d.category || "device").toLowerCase()}${d.model ? ` (${d.model})` : ""}`,
    });
  const openProfile = () =>
    dispatch(
      setCommonModal({
        title: "Update Profile",
        content: <UpdateEmployee employee={profile?.data as never} />,
        show: true,
        width: 678,
      })
    );
  const message = async (userId?: number | null) => {
    if (!userId) return;
    try {
      const res = await openDirect(userId).unwrap();
      openChatPanel(res.data?.id);
    } catch {
      notification("error", "Couldn't open the chat. Try again.");
    }
  };
  const uploadPhoto = (jpeg: Blob) => {
    const form = new FormData();
    form.append("photo", jpeg, "photo.jpg");
    return setMyPhoto(form).unwrap();
  };
  // the IT person who solved most of my recent tickets (a tie goes to whoever solved the most recent one),
  // plus everyone else who helped, most helpful first
  const { itContact, itOthers } = useMemo(() => {
    const seen = new Map<number, { count: number; t: TTicket }>();
    for (const t of tickets) {
      if (!t.solved_by || !t.ticket_solved_employee_name) continue;
      const entry = seen.get(t.solved_by);
      if (entry) entry.count += 1;
      else seen.set(t.solved_by, { count: 1, t });
    }
    const ranked = [...seen.values()].sort((x, y) => y.count - x.count); // stable: newest first among ties
    return { itContact: ranked[0] || null, itOthers: ranked.slice(1, 5) };
  }, [tickets]);

  const checks = [
    { label: "Photo", done: !!myPhoto },
    { label: "Phone", done: !!me.contact_no },
    { label: "E-mail", done: !!me.email },
    { label: "Blood group", done: !!me.blood_group },
    { label: "Date of birth", done: !!me.date_of_birth },
  ];
  const percent = Math.round((checks.filter((c) => c.done).length / checks.length) * 100);

  const firstName = (me.name || "").trim().split(/\s+/)[0];
  const birthdays = highlights?.birthdays || [];
  const joiners = highlights?.new_joiners || [];

  const greeting = {
    name: me.name,
    open: openCount,
    solved: solvedCount,
    devices: deviceCount,
    loaded: !!countData,
    itName: itContact?.t.ticket_solved_employee_name || null,
    weather,
  };
  const details: TDetail[] = [
    { icon: <Building2 size={15} />, k: "Department", v: me.department },
    { icon: <Factory size={15} />, k: "Unit", v: me.unit_name },
    { icon: <UserRound size={15} />, k: "Line manager", v: me.line_manager_name?.replace(/\s+/g, " ") },
    { icon: <CalendarDays size={15} />, k: "Joined", v: me.joining_date && dayjs(me.joining_date).isValid() ? dayjs(me.joining_date).format("D MMM YYYY") : "" },
    { icon: <Droplet size={15} />, k: "Blood group", v: me.blood_group },
    { icon: <Cake size={15} />, k: "Birthday", v: me.date_of_birth && dayjs(me.date_of_birth).isValid() ? dayjs(me.date_of_birth).format("D MMMM") : "" },
    { icon: <MapPin size={15} />, k: "Seat", v: [me.building_name, me.seating_location_name].filter(Boolean).join(" · "), wide: true },
  ];
  const profileView = {
    name: me.name,
    designation: me.designation,
    employeeId: me.employee_id,
    phone: me.contact_no,
    email: me.email,
    percent,
    missing: checks.filter((c) => !c.done).map((c) => c.label),
    ready,
    details,
    onEdit: openProfile,
    renderPhoto: (size: number) => (
      <PhotoChanger
        title="Profile photo"
        label="Change profile photo"
        hasPhoto={!!myPhoto}
        upload={uploadPhoto}
        remove={() => removeMyPhoto().unwrap()}
        badgeSize={24}
      >
        <Avatar size={size} person={{ id: me.id, employee_id: me.employee_id, name: me.name, photo: myPhoto }} />
      </PhotoChanger>
    ),
  };

  const personRow = (p: IHighlightPerson, chip: React.ReactNode, actionLabel: string) => (
    <div className="edx-row" key={`${actionLabel}-${p.id}`}>
      <Avatar person={p} size={36} />
      <div className="edx-row__body">
        <div className="edx-row__title">{p.name}</div>
        <div className="edx-row__sub">{[p.designation, p.department].filter(Boolean).join(" · ") || p.employee_id}</div>
      </div>
      {chip}
      <Tooltip getPopupContainer={toBody} title={`${actionLabel} ${p.name.split(" ")[0]}`}>
        <button type="button" className="edx-round" aria-label={`${actionLabel} ${p.name}`} onClick={() => message(p.id)}>
          <MessageCircle size={14} />
        </button>
      </Tooltip>
    </div>
  );

  return (
    <div className="edx">
      <GreetingCard {...greeting} />
      {highlights?.my_birthday_today && (
        <div className="edx-bday dfade">
          <span className="edx-bday__icon">
            <Cake size={16} />
          </span>
          <span>
            Happy birthday{firstName ? `, ${firstName}` : ""}! Wishing you a wonderful year from everyone at DBL Group.
          </span>
        </div>
      )}

      {/* ======================= bento: tickets · devices · IT contact ======================= */}
      <Row gutter={[18, 18]} style={{ marginTop: 18 }}>
        <Col xs={24} lg={10}>
          <Tile tone="emerald" delay={120} className="edx-tile--tickets">
            <div className="edx-tile__label">
              <span className="edx-tile__chip-icon">
                <Ticket size={15} />
              </span>
              My Tickets
              <span className="edx-tile__tag">IT Support</span>
            </div>
            <div className="edx-tile__big">
              <Count value={openCount} delay={420} />
              <span className="edx-tile__unit">open</span>
            </div>
            {!countData || totalCount > 0 ? (
              <div className="edx-tile__line">
                <Count value={solvedCount} delay={480} /> solved · <Count value={totalCount} delay={520} /> in total
              </div>
            ) : (
              <p className="edx-tile__hint">Computer, printer, internet or software problem? Raise a ticket and IT will pick it up.</p>
            )}
            <div className="edx-tile__actions">
              <button type="button" className="edx-cta edx-cta--emerald" onClick={() => raiseTicket()}>
                <Plus size={16} /> Raise a ticket
              </button>
              <button type="button" className="edx-ghost" onClick={openTickets}>
                View all <ArrowRight size={14} />
              </button>
            </div>
            <div className="edx-art edx-art--tickets">
              <TicketArt size={142} />
            </div>
          </Tile>
        </Col>

        <Col xs={24} md={12} lg={7}>
          <Tile tone="amber" delay={180} className="edx-tile--devices">
            <div className="edx-tile__label">
              <span className="edx-tile__chip-icon">
                <Laptop size={15} />
              </span>
              My Devices
            </div>
            <div className="edx-tile__big">
              <Count value={deviceCount} delay={460} />
              <span className="edx-tile__unit">{deviceCount === 1 ? "device" : "devices"}</span>
              {devices.length > 2 && (
                <button type="button" className="edx-tile__more" onClick={() => navigate("/employee/distributed")}>
                  +{devices.length - 2} more <ArrowRight size={13} />
                </button>
              )}
            </div>
            <div className="edx-art edx-art--devices">
              <DevicesArt size={104} />
            </div>
            <div className="edx-devs">
              {devicesLoading ? (
                <div className="edx-dev is-note">Loading…</div>
              ) : devices.length === 0 ? (
                <div className="edx-dev is-note">No devices are assigned to you yet.</div>
              ) : (
                devices.slice(0, 2).map((d) => {
                  const label = d.model || d.asset_name || d.category;
                  return (
                    <div className="edx-dev" key={d.id}>
                      <span className="edx-dev__icon">{deviceIcon(d.category, 15)}</span>
                      <span className="edx-dev__text">
                        <b>{label}</b>
                        {d.category && d.category !== label && <small>{d.category}</small>}
                      </span>
                      <Tooltip getPopupContainer={toBody} title="Report a problem with this device">
                        <button type="button" className="edx-mini" onClick={() => reportDevice(d)}>
                          <Wrench size={12} /> Report
                        </button>
                      </Tooltip>
                    </div>
                  );
                })
              )}
            </div>
          </Tile>
        </Col>

        <Col xs={24} md={12} lg={7}>
          <Tile tone="indigo" delay={240} className="edx-tile--it">
            <div className="edx-tile__label">
              <span className="edx-tile__chip-icon">
                <Headset size={15} />
              </span>
              Your IT Contact
            </div>
            <Headset className="edx-art edx-art--it" size={136} strokeWidth={1.2} aria-hidden="true" />
            {ticketsLoading ? (
              <p className="edx-tile__note">Loading…</p>
            ) : !itContact ? (
              <p className="edx-tile__note">
                The IT person who helps you shows here after your first ticket is solved.
              </p>
            ) : (
              <>
                <div className="edx-it">
                  <Avatar
                    size={54}
                    className="edx-avatar--ring"
                    person={{
                      id: itContact.t.solved_by || undefined,
                      employee_id: itContact.t.ticket_solved_employee_id,
                      name: itContact.t.ticket_solved_employee_name,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="edx-it__name">{itContact.t.ticket_solved_employee_name}</div>
                    <div className="edx-it__role">
                      {[itContact.t.ticket_solved_designation, itContact.t.ticket_solved_department].filter(Boolean).join(" · ")}
                    </div>
                    <div className="edx-it__role">
                      Helped you with {itContact.count} of your last {tickets.length} ticket{tickets.length === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
                <div className="edx-tile__actions">
                  <button type="button" className="edx-cta edx-cta--indigo" onClick={() => message(itContact.t.solved_by)}>
                    <MessageCircle size={15} /> Message
                  </button>
                  {itContact.t.ticket_solved_contact_no && (
                    <Tooltip getPopupContainer={toBody} title={`Call ${itContact.t.ticket_solved_contact_no}`}>
                      <a
                        className="edx-glass-btn"
                        aria-label="Call"
                        href={`tel:+${String(itContact.t.ticket_solved_contact_no).replace(/^\+/, "")}`}
                      >
                        <Phone size={15} />
                      </a>
                    </Tooltip>
                  )}
                  {itContact.t.ticket_solved_email && (
                    <Tooltip getPopupContainer={toBody} title={itContact.t.ticket_solved_email}>
                      <a className="edx-glass-btn" aria-label="E-mail" href={`mailto:${itContact.t.ticket_solved_email}`}>
                        <Mail size={15} />
                      </a>
                    </Tooltip>
                  )}
                  {itOthers.length > 0 && (
                    <div className="edx-others">
                      <span className="edx-others__label">Also helped you</span>
                      <span className="edx-others__faces">
                        {itOthers.map((o) => (
                          <Tooltip
                            getPopupContainer={toBody}
                            key={o.t.solved_by}
                            title={`${o.t.ticket_solved_employee_name}${o.t.ticket_solved_designation ? ` · ${o.t.ticket_solved_designation}` : ""} · ${o.count} ticket${o.count === 1 ? "" : "s"} · click to message`}
                          >
                            <button
                              type="button"
                              className="edx-others__face"
                              aria-label={`Message ${o.t.ticket_solved_employee_name}`}
                              onClick={() => message(o.t.solved_by)}
                            >
                              <Avatar
                                size={28}
                                person={{ id: o.t.solved_by || undefined, employee_id: o.t.ticket_solved_employee_id, name: o.t.ticket_solved_employee_name }}
                              />
                            </button>
                          </Tooltip>
                        ))}
                      </span>
                    </div>
                  )}
                </div>
              </>
            )}
          </Tile>
        </Col>
      </Row>

      {/* ======================= recent tickets · profile ======================= */}
      <Row gutter={[18, 18]} style={{ marginTop: 18 }}>
        <Col xs={24} lg={15}>
          <RecentTickets
            tickets={tickets}
            loading={ticketsLoading}
            delay={420}
            onOpen={openTickets}
            onRaise={() => raiseTicket()}
          />
        </Col>

        <Col xs={24} lg={9}>
          <div className="dsec dfade" style={{ animationDelay: "480ms" }}>
            <ProfileCard {...profileView} />
          </div>
        </Col>
      </Row>

      {/* ======================= announcements · people · blood group (one height; long lists scroll inside) ======================= */}
      <Row gutter={[18, 18]} style={{ marginTop: 18 }}>
        <Col xs={24} md={12} lg={8}>
          <Section title="Announcements" icon={<Megaphone size={15} />} tone="violet" delay={540}>
            <AnnouncementSlider compact />
          </Section>
        </Col>

        <Col xs={24} md={12} lg={8}>
          <Section title="Celebrations" icon={<PartyPopper size={15} />} tone="rose" delay={600}>
            <div className="edx-scroll">
              {highlightsLoading ? (
                <Skeleton active avatar paragraph={{ rows: 2 }} title={false} />
              ) : birthdays.length === 0 && joiners.length === 0 ? (
                <Empty icon={<Cake size={18} />} text="No birthdays or new faces around you this week." />
              ) : (
                <>
                  {birthdays.length > 0 && (
                    <>
                      <div className="edx-label">Birthdays this week · {highlights?.department}</div>
                      {birthdays.slice(0, 4).map((p) =>
                        personRow(
                          p,
                          <span className={`edx-chip${p.in_days === 0 ? " edx-chip--today" : ""}`}>
                            <Cake size={11} /> {birthdayLabel(p.in_days)}
                          </span>,
                          "Wish"
                        )
                      )}
                    </>
                  )}
                  {joiners.length > 0 && (
                    <>
                      <div className="edx-label">New in {highlights?.unit_name}</div>
                      {joiners.slice(0, 4).map((p) =>
                        personRow(p, <span className="edx-chip">Joined {dayjs(p.joined).format("D MMM")}</span>, "Say hi to")
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </Section>
        </Col>

        <Col xs={24} lg={8}>
          <Section title="Available Blood Group" icon={<Droplet size={15} />} tone="amber" delay={660}>
            <ApexPieChart />
          </Section>
        </Col>
      </Row>
    </div>
  );
};

export default EmployeeDashboard;
