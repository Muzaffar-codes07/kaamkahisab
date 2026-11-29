import type { AppActions } from "./runtime";

/** Window focus loss need not blur the focused DOM button. Release the held mic
 * at the page boundary too; no permission prompts or browser settings are touched.
 */
export function releaseOnFocusLoss(page: EventTarget, document: EventTarget & { readonly hidden: boolean }, actions: Pick<AppActions, "releaseTalk">): () => void {
  const release = () => actions.releaseTalk();
  const visibility = () => { if (document.hidden) release(); };
  page.addEventListener("blur", release);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    page.removeEventListener("blur", release);
    document.removeEventListener("visibilitychange", visibility);
  };
}
