/* The employee dashboard's greeting card and profile card.
   The greeting is the deep indigo tile with a drawn sun or moon; the weather sits beside it.
   The profile card is a soft sky tint with a completeness ring around the photo (picked by the user from three). */
import dayjs from "dayjs";
import {
  Mail,
  MapPin,
  Moon,
  PenLine,
  Phone,
  Plus,
  UserRound,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { Weather } from "./useWeather";
import "./employee-dash-variants.css";

/* ------------------------------------------------------------------ shared ------------------------------------------------------------------ */

const greetingFor = (hour: number) =>
  hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : hour >= 17 && hour < 20 ? "Good evening" : "Good night";

const useNow = () => {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const id = window.setInterval(() => setNow(dayjs()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

export type TGreeting = {
  name?: string;
  open: number;
  solved: number;
  devices: number;
  loaded: boolean;
  itName?: string | null;
  weather: Weather | null;
  /** replaces the employee line under the greeting (other roles) */
  subText?: string;
};

/** Words people are not called by ("Md. Rahim" is greeted as Rahim). */
const NAME_PREFIX = /^(md\.?|mohd\.?|mohammad|mohammed|muhammad|mr\.?|mrs\.?|ms\.?|dr\.?|engr\.?)$/i;

const useGreetingText = ({ name, open, loaded, subText }: TGreeting) => {
  const now = useNow();
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  const first = words.find((w) => !NAME_PREFIX.test(w)) || words[0] || "there";
  const sub = subText
    ? subText
    : !loaded
    ? "Welcome back. Here is your IT at a glance."
    : open > 0
      ? `You have ${open} open ticket${open === 1 ? "" : "s"}. IT is working on ${open === 1 ? "it" : "them"}.`
      : "No open tickets. Everything is running smoothly.";
  return { now, first, greet: greetingFor(now.hour()), sub, night: now.hour() < 6 || now.hour() >= 18 };
};

const FX = () => (
  <>
    <span className="edx-tile__glow" aria-hidden="true" />
    <span className="edx-tile__glow edx-tile__glow--2" aria-hidden="true" />
    <span className="edx-tile__shine" aria-hidden="true" />
  </>
);

/** Drawn sun (slowly turning rays, a drifting cloud) or moon with twinkling stars. */
const SkyArt = ({ night, rain = false }: { night: boolean; rain?: boolean }) =>
  night ? (
    <svg className="edv-sky" width="150" height="120" viewBox="0 0 150 120" aria-hidden="true">
      <defs>
        <radialGradient id="edvMoon" cx="0.35" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#fffbeb" />
          <stop offset="1" stopColor="#fcd34d" />
        </radialGradient>
      </defs>
      <circle cx="84" cy="58" r="34" fill="url(#edvMoon)" />
      <circle cx="102" cy="46" r="30" fill="#2f2a7a" />
      {[
        [26, 26, 2.2],
        [40, 88, 1.6],
        [130, 24, 1.8],
        [138, 92, 2.4],
        [18, 60, 1.4],
      ].map(([x, y, r], i) => (
        <circle key={i} className="edv-star" style={{ animationDelay: `${i * 0.6}s` }} cx={x} cy={y} r={r} fill="#fff" />
      ))}
    </svg>
  ) : (
    <svg className="edv-sky" width="150" height="120" viewBox="0 0 150 120" aria-hidden="true">
      <defs>
        <radialGradient id="edvSun" cx="0.4" cy="0.38" r="0.7">
          <stop offset="0" stopColor="#fff7d1" />
          <stop offset="0.6" stopColor="#fcd34d" />
          <stop offset="1" stopColor="#f59e0b" />
        </radialGradient>
        <linearGradient id="edvCloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dbe4ff" />
        </linearGradient>
      </defs>
      <g className="edv-rays">
        {Array.from({ length: 12 }).map((_, i) => (
          <rect key={i} x="86" y="6" width="4" height="14" rx="2" fill="#fde68a" opacity="0.85" transform={`rotate(${i * 30} 88 52)`} />
        ))}
      </g>
      <circle cx="88" cy="52" r="26" fill="url(#edvSun)" />
      <g className="edv-cloud">
        <path d="M40 96c-10 0-17-7-17-15s7-15 16-15c3-10 12-16 22-16 12 0 22 9 23 21 8 1 14 7 14 13 0 7-6 12-14 12z" fill="url(#edvCloud)" />
        {rain &&
          [36, 52, 68, 84].map((x, i) => (
            <line
              key={x}
              className="edv-drop"
              style={{ animationDelay: `${i * 0.35}s` }}
              x1={x}
              y1={101}
              x2={x - 3}
              y2={109}
              stroke="#c7d7fe"
              strokeWidth={3}
              strokeLinecap="round"
            />
          ))}
      </g>
    </svg>
  );

/* --------------------------------------------------------------- greeting card --------------------------------------------------------------- */

const cap = (text = "") => text.charAt(0).toUpperCase() + text.slice(1);

/** Deep indigo tile: date and time over the greeting on the left; on the right a drawn sun or moon, then the
    weather next to it, read like a weather widget (rain falls from the cloud when it rains). */
export const GreetingCard = (props: TGreeting) => {
  const { now, first, greet, sub, night } = useGreetingText(props);
  const { weather } = props;
  const rain = !!weather && (weather.condition === "rain" || weather.condition === "thunder");
  const date = now.format("dddd, D MMMM YYYY");
  return (
    <div className="edv-g dfade">
      <FX />
      <div className="edv-g__body">
        <div className="edv-g__main">
          <span className="edv-g__date">
            {date} · {now.format("h:mm A")}
          </span>
          <h1 className="edv-g__title">
            {greet}, {first}
          </h1>
          <p className="edv-g__sub">{sub}</p>
        </div>
        <div className="edv-side">
          <SkyArt night={weather ? weather.isNight : night} rain={rain} />
          {weather && (
          <div className="edv-wx" title={weather.description}>
            <span className="edv-wx__t">
              {weather.temp}
              <span className="edv-wx__u">°C</span>
            </span>
            <span className="edv-wx__d">{cap(weather.description)}</span>
            {weather.city && (
              <span className="edv-wx__c">
                <MapPin size={12} />
                {weather.city}
              </span>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- profile card --------------------------------------------------------------- */

export type TDetail = { icon: React.ReactNode; k: string; v?: string | null; wide?: boolean };
export type TProfile = {
  name?: string;
  designation?: string;
  employeeId?: string;
  phone?: string;
  email?: string;
  percent: number;
  missing: string[];
  ready: boolean;
  details: TDetail[];
  onEdit: () => void;
  /** the photo with its change-photo badge, at a given size */
  renderPhoto: (size: number) => React.ReactNode;
};

/** Photo inside a completeness ring. */
const RingPhoto = ({
  size,
  percent,
  ready,
  track = "#e8eefb",
  id,
  children,
}: {
  size: number;
  percent: number;
  ready: boolean;
  track?: string;
  id: string;
  children: React.ReactNode;
}) => {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  return (
    <div className="edv-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#38BDF8" />
            <stop offset="0.5" stopColor="#2563EB" />
            <stop offset="1" stopColor="#7C3AED" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth="5" />
        <circle
          className="edv-ring__bar"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={ready ? c * (1 - percent / 100) : c}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="edv-ring__photo" style={{ inset: 11 }}>
        {children}
      </div>
    </div>
  );
};

const Missing = ({ p, light = false }: { p: TProfile; light?: boolean }) =>
  p.percent < 100 ? (
    <>
      {p.missing.map((m) => (
        <button type="button" key={m} className={`edv-add${light ? " edv-add--light" : ""}`} onClick={p.onEdit}>
          <Plus size={11} /> {m}
        </button>
      ))}
    </>
  ) : (
    <span className={`edv-add edv-add--done${light ? " edv-add--light" : ""}`}>All set</span>
  );

/** Soft sky tint: a pale blue card with dark text; the facts are plain text under a hairline, three a row. */
export const ProfileCard = (p: TProfile) => (
  <div className="edv-p edv-pA">
    <div className="edv-p__inner">
      <div className="edv-p__top">
        <span className="edv-p__label">
          <UserRound size={14} /> My Profile
        </span>
        <button type="button" className="edv-soft-btn" onClick={p.onEdit}>
          <PenLine size={13} /> Edit
        </button>
      </div>
      <div className="edv-pA__who">
        <RingPhoto size={90} percent={p.percent} ready={p.ready} track="#dbeafe" id="edvRingA">
          {p.renderPhoto(68)}
        </RingPhoto>
        <div style={{ minWidth: 0 }}>
          <div className="edv-pA__name">{p.name || "—"}</div>
          <div className="edv-pA__role">
            {p.designation || "—"}
            <span className="edv-pA__id">ID {p.employeeId || "—"}</span>
          </div>
          <div className="edv-pA__contact">
            <span>
              <Phone size={13} /> {p.phone || "No phone"}
            </span>
            <span>
              <Mail size={13} /> {p.email || "No e-mail"}
            </span>
          </div>
        </div>
      </div>
      <div className="edv-pA__progress">
        <span>
          <b>{p.percent}%</b> complete
        </span>
        <Missing p={p} />
      </div>
      <div className="edv-pA__grid">
        {p.details.map((d) => (
          <div key={d.k} className={`edv-pA__cell${d.wide ? " is-wide" : ""}`}>
            <span className="edv-pA__k">
              {d.icon} {d.k}
            </span>
            <span className={`edv-pA__v${d.v ? "" : " is-empty"}`}>{d.v || "Not added"}</span>
          </div>
        ))}
      </div>
    </div>
  </div>
);
