import DOMPurify from "dompurify";

// Ticket and announcement text is stored as HTML from the editor and shown as HTML. Before it is shown, only
// what the editor makes is kept, the same as the server keeps (Backend/api/v1/common/clean-html.js; change both
// together): text formatting, lists, headings, links, embedded pictures, text colours and the editor's own
// formatting classes. Scripts, on… handlers, javascript: links, frames, forms and anything that could cover or
// restyle the page are removed. The server cleans new text as it is saved; this also covers older text saved
// before that.

const TAGS = [
  "p", "br", "span", "div", "strong", "b", "em", "i", "u", "s", "strike", "del", "sub", "sup",
  "h1", "h2", "h3", "h4", "h5", "h6", "ol", "ul", "li", "a", "img", "pre", "code", "blockquote", "hr",
];
const ATTRIBUTES = ["href", "target", "rel", "src", "alt", "width", "height", "spellcheck", "style", "class"];
const STYLES = new Set(["color", "background-color", "text-align", "font-family"]);
// by name: the editor's other classes (a tooltip, a drop-down) can float over the page
const CLASSES = new Set([
  "ql-align-center", "ql-align-right", "ql-align-justify", "ql-direction-rtl", "ql-syntax",
  "ql-font-serif", "ql-font-monospace", "ql-size-small", "ql-size-large", "ql-size-huge",
  ...Array.from({ length: 8 }, (_, i) => `ql-indent-${i + 1}`),
]);
const PICTURE_DATA = /^\s*data:image\/(png|jpe?g|gif|webp|bmp);/i;
const SIZED = "h1,h2,h3,h4,h5,h6,[class*='ql-size-']";

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  const el = node as HTMLElement;
  if (!el.getAttribute) return;
  // links open in a new tab and can't reach back into this page
  if (el.tagName === "A" && el.getAttribute("href")) {
    el.setAttribute("target", "_blank");
    el.setAttribute("rel", "noopener noreferrer");
  }
  // only the editor's text styles, never a picture or a position
  if (el.hasAttribute("style")) {
    for (const prop of Array.from(el.style)) {
      if (!STYLES.has(prop) || /url\(|expression|image-set/i.test(el.style.getPropertyValue(prop))) {
        el.style.removeProperty(prop);
      }
    }
    if (!el.style.length) el.removeAttribute("style");
  }
  if (el.hasAttribute("class")) {
    const kept = Array.from(el.classList).filter((c) => CLASSES.has(c));
    if (kept.length) el.setAttribute("class", kept.join(" "));
    else el.removeAttribute("class");
  }
  // sizes multiply when one sits inside another and could fill the page: only the outer one counts
  if (el.matches(SIZED) && el.parentElement?.closest(SIZED)) el.style.fontSize = "1em";
  // only a picture embedded in the text (one on another website would tell its owner who opened the ticket), and
  // never wider than its box
  if (el.tagName === "IMG") {
    if (!PICTURE_DATA.test(el.getAttribute("src") || "")) el.removeAttribute("src");
    el.style.maxWidth = "100%";
    el.style.height = "auto";
  }
});

const OPTIONS = { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRIBUTES, ALLOW_DATA_ATTR: false, RETURN_DOM: true as const };

const site = (host: string) => host.toLowerCase().replace(/^www\./, "");
const siteNamedBy = (text: string) => {
  try {
    return site(new URL(/^https?:/i.test(text) ? text : `https://${text}`).host);
  } catch {
    return "";
  }
};

/** HTML that is safe to put in dangerouslySetInnerHTML. */
export const safeHtml = (html?: string | null): string => {
  if (!html) return "";
  const body = DOMPurify.sanitize(String(html), OPTIONS);
  if (!body) return "";
  // a link that names one website and opens another shows the address it opens
  body.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    const text = (a.textContent || "").replace(/[^\x21-\x7e]/g, "");
    if (/^(https?:\/\/|www\.)/i.test(text) && siteNamedBy(text) !== site(a.host)) a.textContent = a.getAttribute("href");
  });
  return body.innerHTML;
};

/** The plain text of some HTML, for a short preview. Nothing in it is loaded or run while reading it. */
export const htmlToText = (html?: string | null): string => {
  if (!html) return "";
  return new DOMParser().parseFromString(String(html), "text/html").body.textContent || "";
};
