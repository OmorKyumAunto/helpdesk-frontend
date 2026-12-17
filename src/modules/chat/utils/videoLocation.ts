/**
 * Takes the location out of a video before it is sent (user decision 2026-12-17: "strip location from videos
 * too", like photos). MP4 / MOV / M4V / 3GP videos keep where they were filmed in small metadata boxes:
 *   ©xyz                 Android and iPhone ("+23.8103+090.4125/")
 *   loci                 3GPP location
 *   meta › keys / ilst   iPhone "com.apple.quicktime.location.*" (and ©xyz in iTunes-style lists)
 *   XMP_ / uuid (XMP)    Adobe metadata, which can hold GPS
 * Those boxes are turned into "free" boxes of the same size and their contents blanked, so the file keeps its
 * length and every offset in it: the video plays exactly as before. Changes [bytes] in place; returns how many
 * boxes it emptied (0 = nothing to remove, or not an MP4-family file). The same rules as the phone app's
 * lib/chat/video_location.dart.
 */

const XMP_UUID = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];
const FREE = [0x66, 0x72, 0x65, 0x65]; // "free"
const LOCATION_BOXES = new Set(["©xyz", "loci", "XMP_"]);
const CONTAINERS = new Set(["moov", "trak", "udta"]);
const FIRST_BOXES = new Set(["ftyp", "moov", "mdat", "free", "wide", "skip", "pnot"]);

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const typeAt = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Blanks a box: type "free", contents zero (its size stays). */
const empty = (b: Uint8Array, at: number, end: number, header: number) => {
  b.set(FREE, at + 4);
  b.fill(0, at + header, end);
};

/** Each box in b[start, end): calls visit(at, end, type, headerSize); stops at the first malformed one. */
const eachBox = (b: Uint8Array, start: number, end: number, visit: (at: number, boxEnd: number, type: string, header: number) => void) => {
  let at = start;
  while (at + 8 <= end) {
    let size = u32(b, at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) return;
      const high = u32(b, at + 8);
      size = high * 2 ** 32 + u32(b, at + 12);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) return;
    visit(at, at + size, typeAt(b, at + 4), header);
    at += size;
  }
};

const isXmpUuid = (b: Uint8Array, at: number, end: number) => at + 16 <= end && XMP_UUID.every((v, i) => b[at + i] === v);

/** A "meta" box: QuickTime style (children right away) or ISO style (4 bytes of version/flags first). */
const stripMeta = (b: Uint8Array, start: number, end: number): number => {
  const quickTime = start + 8 <= end && typeAt(b, start + 4) === "hdlr";
  const first = quickTime ? start : start + 4;
  // keys (iPhone): index → name, so the list items that hold a location can be found
  const names: string[] = [""];
  eachBox(b, first, end, (at, boxEnd, type, header) => {
    if (type !== "keys") return;
    let p = at + header + 8; // version/flags, entry count
    while (p + 8 <= boxEnd) {
      const size = u32(b, p);
      if (size < 8 || p + size > boxEnd) break;
      names.push(size <= 520 ? String.fromCharCode(...b.subarray(p + 8, p + size)) : "");
      p += size;
    }
  });
  let count = 0;
  eachBox(b, first, end, (at, boxEnd, type, header) => {
    if (LOCATION_BOXES.has(type) || (type === "uuid" && isXmpUuid(b, at + header, boxEnd))) {
      empty(b, at, boxEnd, header);
      count++;
    } else if (type === "ilst") {
      eachBox(b, at + header, boxEnd, (item, itemEnd, itemType, itemHeader) => {
        const name = names[u32(b, item + 4)] || "";
        if (itemType === "©xyz" || /location/i.test(name)) {
          empty(b, item, itemEnd, itemHeader);
          count++;
        }
      });
    }
  });
  return count;
};

const stripIn = (b: Uint8Array, start: number, end: number): number => {
  let count = 0;
  eachBox(b, start, end, (at, boxEnd, type, header) => {
    if (LOCATION_BOXES.has(type) || (type === "uuid" && isXmpUuid(b, at + header, boxEnd))) {
      empty(b, at, boxEnd, header);
      count++;
    } else if (type === "meta") {
      count += stripMeta(b, at + header, boxEnd);
    } else if (CONTAINERS.has(type)) {
      count += stripIn(b, at + header, boxEnd);
    }
  });
  return count;
};

/** True for the MP4 family (MP4, MOV, M4V, 3GP): the file starts with one of their boxes. */
export const isMp4Family = (b: Uint8Array) => b.length >= 8 && FIRST_BOXES.has(typeAt(b, 4));

export const stripVideoLocation = (bytes: Uint8Array): number => (isMp4Family(bytes) ? stripIn(bytes, 0, bytes.length) : 0);
