import React, { useEffect, useState } from "react";
import { imageURLNew } from "../../../app/slice/baseQuery";
import { store, useAppSelector } from "../../../app/store/store";
import { chatEndPoint } from "../api/chatEndPoints";

/* Profile and group photos on the web. The server names a photo by its address ("/api/v1/photos/u12-….jpg");
   the chat answers fill the shared photo maps (store/chatSlice.ts), and avatars that only know a user id or
   an employee code (tasks, the address book, call history) ask for theirs here, a screenful at a time. */

/** The full address of a photo the server named, or null. */
export const photoSrc = (path?: string | null): string | null => {
  if (!path) return null;
  return /^https?:\/\//.test(path) ? path : `${imageURLNew}${path}`;
};

const MAX_BATCH = 200;
const wantIds = new Set<number>();
const wantCodes = new Set<string>();
const askedIds = new Set<number>();
const askedCodes = new Set<string>();
let timer: number | null = null;

const flush = () => {
  timer = null;
  const ids = [...wantIds].slice(0, MAX_BATCH);
  const employees = [...wantCodes].slice(0, MAX_BATCH);
  ids.forEach((id) => wantIds.delete(id));
  employees.forEach((c) => wantCodes.delete(c));
  if (wantIds.size || wantCodes.size) timer = window.setTimeout(flush, 0);
  if (!ids.length && !employees.length) return;
  store
    .dispatch(chatEndPoint.endpoints.lookupPhotos.initiate({ ids, employees }, { subscribe: false, forceRefetch: true }))
    .unwrap()
    .catch(() => {
      // offline or signed out: these faces are asked about again a little later
      window.setTimeout(() => {
        ids.forEach((id) => askedIds.delete(id));
        employees.forEach((c) => askedCodes.delete(c));
      }, 30000);
    });
};

/** Looks up the photo of a person known only by user id or employee code (once per sign-in). */
export const wantPhoto = (userId?: number | null, employeeId?: string | null) => {
  let added = false;
  const state = store.getState().chat;
  if (userId && userId > 0 && !(userId in state.photoMap) && !askedIds.has(userId)) {
    askedIds.add(userId);
    wantIds.add(userId);
    added = true;
  }
  const code = String(employeeId ?? "").trim();
  if (code && code.length <= 50 && !(code in state.employeePhotoMap) && !askedCodes.has(code)) {
    askedCodes.add(code);
    wantCodes.add(code);
    added = true;
  }
  if (added && timer === null) timer = window.setTimeout(flush, 80);
};

/** Sign-out: the next person's faces are looked up afresh. */
export const resetPhotoLookups = () => {
  wantIds.clear();
  wantCodes.clear();
  askedIds.clear();
  askedCodes.clear();
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
};

export type PhotoFor = {
  /** a person */
  userId?: number | null;
  /** a person known only by their employee code */
  employeeId?: string | null;
  /** a group chat (with group) */
  conversationId?: number | null;
  group?: boolean;
  /** the signed-in person */
  me?: boolean;
  /** an address given directly; the shared maps (kept live) win when they know the person */
  photo?: string | null;
};

/** The photo address to show for a person or group (null: initials), looked up when not known yet. */
export const usePhoto = ({ userId, employeeId, conversationId, group, me, photo }: PhotoFor): string | null => {
  const code = String(employeeId ?? "").trim();
  const path = useAppSelector((s) => {
    const c = s.chat;
    if (me) return (c.myId ? c.photoMap[c.myId] : undefined) ?? photo ?? null;
    if (group) return (conversationId ? c.groupPhotoMap[conversationId] : undefined) ?? photo ?? null;
    const byId = userId ? c.photoMap[userId] : undefined;
    if (byId) return byId;
    const byCode = code ? c.employeePhotoMap[code] : undefined;
    if (byCode) return byCode;
    if (byId === null || byCode === null) return null; // known: no photo
    return photo ?? null;
  });
  useEffect(() => {
    if (!path && !me && !group && (userId || code)) wantPhoto(userId, code);
  }, [path, me, group, userId, code]);
  return path;
};

type ImgProps = {
  path: string | null;
  size: number;
  /** corner radius (default: round) */
  radius?: number | string;
  /** what shows without a photo, or when it can't be loaded */
  fallback: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /** told when the photo can't be loaded (removed meanwhile, offline) */
  onFail?: () => void;
};

/** A photo filling a [size] square, or [fallback] (the initials) when there is none or it fails to load. */
export const PhotoImg: React.FC<ImgProps> = ({ path, size, radius = "50%", fallback, className, style, onFail }) => {
  const src = photoSrc(path);
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        setFailed(src);
        onFail?.();
      }}
      className={className}
      style={{ width: size, height: size, borderRadius: radius, objectFit: "cover", display: "block", flexShrink: 0, ...style }}
    />
  );
};

/** Inside an avatar shape that is already drawn (it keeps its colour, size, border and corners): the
 *  person's photo, or [children] (their initials) without one. */
export const PhotoFill: React.FC<PhotoFor & { children: React.ReactNode }> = ({ children, ...who }) => {
  const src = photoSrc(usePhoto(who));
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <>{children}</>;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(src)}
      style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit", display: "block" }}
    />
  );
};
