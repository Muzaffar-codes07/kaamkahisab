// The design's keypad sheet: one figure at a time, typed, then read back before any save.
// Rupees convert exactly to paise (no floating point); pieces must be whole.
import { useEffect } from "react";
import { rupeesToPaise, wholeCount } from "./keypad";
import { useL } from "./ui-kit";

export type KeyField = "pieces" | "rate" | "recv" | "rej" | "stock";
export interface KeypadState {
  readonly field: KeyField;
  readonly label: string;
  readonly val: string;
  /** Fixing one line of a read-back (the rest of the draft stays). */
  readonly edit?: boolean;
}
export const unitOf = (f: KeyField): "₹" | "pcs" => (f === "rate" || f === "recv" ? "₹" : "pcs");

/** The typed value in its stored unit (paise or pieces), or null when it isn't acceptable. */
export function keypadValue(k: KeypadState): number | null {
  if (k.val === "" || k.val === ".") return null;
  const n = unitOf(k.field) === "₹" ? rupeesToPaise(k.val) : wholeCount(k.val);
  if (n === null || !Number.isSafeInteger(n)) return null;
  return k.field === "recv" || k.field === "rej" ? n : n > 0 ? n : null; // only received and rejected may be zero
}

/** One key press; returns the next state (the sheet never accepts more than 7 digits or 2 decimals). */
export function pressKey(k: KeypadState, key: string): KeypadState {
  if (key === "⌫") return { ...k, val: k.val.slice(0, -1) };
  if (key === ".") return unitOf(k.field) === "₹" && !k.val.includes(".") ? { ...k, val: `${k.val || "0"}.` } : k;
  if (!/^\d$/.test(key)) return k;
  const decimals = k.val.split(".")[1];
  if ((decimals !== undefined && decimals.length >= 2) || k.val.length >= 7) return k;
  return { ...k, val: k.val + key };
}

export function KeypadSheet({ k, onChange, onOk, onClose }: {
  readonly k: KeypadState | null;
  readonly onChange: (next: KeypadState) => void;
  readonly onOk: (value: number) => void;
  readonly onClose: () => void;
}) {
  const { L } = useL();
  useEffect(() => {
    if (!k) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key) || (e.key === "." && unitOf(k.field) === "₹") || e.key === "Backspace") {
        e.preventDefault(); onChange(pressKey(k, e.key === "Backspace" ? "⌫" : e.key));
      } else if (e.key === "Enter") { e.preventDefault(); const v = keypadValue(k); if (v !== null) onOk(v); }
      else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [k, onChange, onOk, onClose]);
  const on = k !== null, unit = k ? unitOf(k.field) : "pcs";
  return <>
    <div className={`scrim${on ? " on" : ""}`} onClick={onClose} />
    <div className={`kps${on ? " on" : ""}`} role="dialog" aria-modal="true" aria-label={L("कीपैड", "Keypad")}>
      {k ? <>
        <div className="grab" aria-hidden="true" />
        <button type="button" className="kpx" aria-label={L("बंद करें", "Close")} onClick={onClose}>×</button>
        <div className="q">{k.label}</div>
        <div className="disp num" aria-live="polite">{unit === "₹" ? "₹" : ""}{k.val || "0"}{unit === "pcs" ? <> <small>{L("पीस", "pcs")}</small></> : null}</div>
        <div className="knote">{L("टाइप किया गया — सेव से पहले पढ़कर सुनाया जाएगा", "Typed — it will be read back before saving")}</div>
        <div className="kp">{["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((d) =>
          <button type="button" key={d} disabled={d === "." && unit !== "₹"} onClick={() => onChange(pressKey(k, d))}
            aria-label={d === "⌫" ? L("मिटाएँ", "Delete") : d === "." ? L("दशमलव", "Decimal") : d}>{d}</button>)}</div>
        <button type="button" className="kpok" onClick={() => { const v = keypadValue(k); if (v !== null) onOk(v); }}>{L("ठीक है", "OK")}</button>
      </> : null}
    </div>
  </>;
}
