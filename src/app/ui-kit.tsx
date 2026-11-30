// Lane A shared UI pieces for the final design: icons, money and date text, and the हिं / EN
// language (screen text). Pure helpers plus one React context; no workflow logic here.
import { createContext, useContext, type KeyboardEvent, type PointerEvent } from "react";
import { formatPaise } from "./keypad";
import type { AppActions, Lang } from "./runtime-types";

const I: Readonly<Record<string, string>> = {
  mic: '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" stroke="none"/>',
  list: '<rect x="4" y="3.5" width="16" height="17" rx="4"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  home: '<path d="M4 11.5 12 5l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-5H9v5H5.5A1.5 1.5 0 0 1 4 19z"/>',
  chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx="1"/><rect x="10.5" y="6" width="3" height="11" rx="1"/><rect x="15.5" y="9" width="3" height="8" rx="1"/>',
  box: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  key: '<rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="M7 9.5h.01M10.5 9.5h.01M14 9.5h.01M17.5 9.5h.01M8 14.5h8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.4M12 17h.01"/>',
  back: '<path d="M14.5 6 8.5 12l6 6"/>',
  spk: '<path d="M4 10v4h3.5L12 18V6L7.5 10z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 7.5h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
  got: '<rect x="3" y="7" width="18" height="11" rx="2.5"/><circle cx="12" cy="12.5" r="2.4"/><path d="M6 7V5.5h12V7"/>',
  rej: '<path d="M12 4 3 19h18z"/><path d="M12 10v4M12 16.5h.01"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  down: '<path d="M12 4v13M6.5 11.5 12 17l5.5-5.5M5 20h14"/>',
  up: '<path d="M12 20V7M6.5 12.5 12 7l5.5 5.5M5 4h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
};

/** The design's line icons (static paths only). */
export function Ic({ n, s = 24 }: { readonly n: keyof typeof I | string; readonly s?: number }) {
  return <svg className="i" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[n] ?? "" }} />;
}

/** ₹1,200 · ₹6.50 · −₹40 — the design's R(), on the app's one exact formatter (no floating point).
 * Missing or unsafe figures show "—", never a guess. */
export function R(p: number | null | undefined): string {
  return formatPaise(p);
}

/**
 * Push-to-talk: hold to speak, let go to stop. Pointer (mouse, touch, pen) and keyboard (hold
 * Space or Enter). Losing the pointer or focus always stops listening, so the mic can never stay
 * open. `onStart` runs just before listening starts (for example, choosing the batch to update).
 */
export function pttProps(actions: Pick<AppActions, "pressTalk" | "releaseTalk">, onStart?: () => void) {
  const start = () => { onStart?.(); actions.pressTalk(); };
  const stop = () => actions.releaseTalk();
  const isTalkKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
  return {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return; // primary button or touch only
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      start();
    },
    onPointerUp: stop, onPointerCancel: stop, onLostPointerCapture: stop, onBlur: stop,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(), // a long press must not open a menu
    onKeyDown: (e: KeyboardEvent) => { if (!isTalkKey(e)) return; e.preventDefault(); if (!e.repeat) start(); },
    onKeyUp: (e: KeyboardEvent) => { if (!isTalkKey(e)) return; e.preventDefault(); stop(); },
  };
}

export const LangContext = createContext<Lang>("hi");
/** L("हिंदी", "English"): the screen text in the chosen language. */
export function useL(): { readonly lang: Lang; readonly L: (hi: string, en: string) => string } {
  const lang = useContext(LangContext);
  return { lang, L: (hi, en) => (lang === "en" ? en : hi) };
}

const MON_HI = ["जन", "फ़र", "मार्च", "अप्रै", "मई", "जून", "जुला", "अग", "सितं", "अक्टू", "नवं", "दिसं"];
const MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_HI = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
const DAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_HI = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The phone's own calendar day for a timestamp, as "YYYY-MM-DD". */
export function dayKey(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** "28 नवं" / "28 Nov". */
export function dl(key: string, lang: Lang): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
  return `${+key.slice(8)} ${(lang === "en" ? MON_EN : MON_HI)[+key.slice(5, 7) - 1]}`;
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
}
export function addDays(key: string, n: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
}
/** "नवंबर" / "November" for a "YYYY-MM-DD" day. */
export function monthName(key: string, lang: Lang): string {
  const m = +key.slice(5, 7) - 1;
  return (lang === "en" ? MONTH_EN : MONTH_HI)[m] ?? "";
}
/** "सोमवार, 30 नवंबर" / "Monday, 30 November". */
export function dateLine(now: Date, lang: Lang): string {
  return lang === "en" ? `${DAY_EN[now.getDay()]}, ${now.getDate()} ${MONTH_EN[now.getMonth()]}` : `${DAY_HI[now.getDay()]}, ${now.getDate()} ${MONTH_HI[now.getMonth()]}`;
}
export function greet(now: Date, lang: Lang): string {
  const h = now.getHours();
  return h < 12 ? (lang === "en" ? "Good morning!" : "सुप्रभात!") : h < 17 ? (lang === "en" ? "Good afternoon!" : "नमस्ते!") : (lang === "en" ? "Good evening!" : "शुभ संध्या!");
}
