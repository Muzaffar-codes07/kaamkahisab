// The design's voice sphere: a dotted globe on the emerald button, calm when idle, rippling while
// listening, livelier while speaking. Drawing only; the button itself carries the action.
import { useEffect, useRef } from "react";

export type OrbMode = "idle" | "listen" | "speak";

const N = 2000;
const POINTS: readonly (readonly [number, number, number])[] = (() => {
  const ga = Math.PI * (3 - Math.sqrt(5)), out: [number, number, number][] = [];
  for (let i = 0; i < N; i++) { const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = ga * i; out.push([Math.cos(t) * r, y, Math.sin(t) * r]); }
  return out;
})();

export function OrbCanvas({ mode }: { readonly mode: OrbMode }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<OrbMode>(mode);
  modeRef.current = mode;
  useEffect(() => {
    const cv = ref.current, cx = cv?.getContext?.("2d");
    if (!cv || !cx) return;
    let lvl = 0.25, t = 0, raf = 0, onScreen = true;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const size = () => { const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); cv.width = Math.max(1, r.width * dpr); cv.height = Math.max(1, r.height * dpr); };
    const frame = () => {
      const W = cv.width, H = cv.height, R0 = W * 0.46, ox = W / 2, oy = H / 2, m = modeRef.current;
      cx.clearRect(0, 0, W, H);
      lvl += ((m === "speak" ? 0.5 : 0.25) - lvl) * 0.06;
      const amp = m === "listen" ? 0.7 + 0.6 * Math.abs(Math.sin(t * 2.3) * Math.sin(t * 0.9 + 1)) : lvl;
      const a = t * 0.25, ca = Math.cos(a), sa = Math.sin(a), tl = -0.45, ct = Math.cos(tl), st = Math.sin(tl);
      for (const p of POINTS) {
        const x = p[0] * ca - p[2] * sa, z0 = p[0] * sa + p[2] * ca;
        const y = p[1] * ct - z0 * st, z = p[1] * st + z0 * ct;
        if (z < -0.05) continue;
        const w = Math.max(0, x * 0.42 + -y * 0.5 + z * 0.76), wk = w * w * w;
        const bump = wk * amp * (0.16 + 0.12 * Math.sin(9 * p[0] + 7 * p[1] + t * 2.2) * Math.cos(8 * p[2] - t * 1.6));
        const rr = R0 * (1 + bump), px = ox + x * rr, py = oy + y * rr, patch = Math.min(1, wk * 2.2);
        const al = Math.min(0.9, 0.04 + z * 0.1 + patch * (0.5 + z * 0.35)), s = (W / 300) * (0.6 + z * 0.5 + patch * 1.2);
        cx.fillStyle = `rgba(${(127 + 80 * patch) | 0},${(224 + 21 * patch) | 0},${(199 + 35 * patch) | 0},${al})`;
        cx.fillRect(px - s / 2, py - s / 2, s, s);
      }
      if (!reduce) { t += m === "listen" ? 0.03 : 0.012; raf = requestAnimationFrame(frame); }
    };
    const go = () => { cancelAnimationFrame(raf); if (!document.hidden && onScreen && !reduce) raf = requestAnimationFrame(frame); };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { size(); if (reduce) frame(); }) : null;
    ro?.observe(cv);
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { onScreen = es[0]?.isIntersecting ?? true; go(); }) : null;
    io?.observe(cv);
    document.addEventListener("visibilitychange", go);
    size(); if (reduce) frame(); else raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); io?.disconnect(); document.removeEventListener("visibilitychange", go); };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}
