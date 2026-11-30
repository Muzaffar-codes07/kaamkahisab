// Lane A entry point: wires the real lanes into the app runtime and mounts the screen.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { formatReply } from "../speech-text";
import { formatReplyEn } from "../speech-text/en";
import { parse } from "../parser";
import { createSpeechAdapter, listEnglishVoices } from "../speech";
import { addStock, apply, exportBackup, importBackup, listBatches, listStock, loadSample, lookup, readContractors, readSampleIds, removeSample, setContractor, subscribeToExternalChanges, subscribeToSideChanges } from "../store";
import { App } from "./App";
import { createAppRuntime, type AppRuntime } from "./runtime";
import { releaseOnFocusLoss } from "./focus";
import { createCues } from "./cues";
import "./app.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element");

// The adapter reports events through onEvent from its creation, before the runtime exists;
// the runtime samples capabilities itself, so nothing is lost.
let runtime: AppRuntime | null = null;
const speech = createSpeechAdapter({ lang: "hi-IN", onEvent: (event) => runtime?.handleSpeechEvent(event) });
runtime = createAppRuntime({
  parse,
  formatReply,
  store: {
    apply, lookup, listBatches, subscribeToExternalChanges, exportBackup, importBackup, readContractors, setContractor,
    readSampleIds, loadSample: () => loadSample(), removeSample,
    listStock, addStock: (pieces, source, opId) => addStock(pieces, source, opId),
    subscribeToSideChanges,
  },
  formatReplyEn,
  englishVoices: listEnglishVoices,
  speech,
  cues: createCues(),
});
releaseOnFocusLoss(window, document, runtime.actions);

// Installable and opens offline (see public/sw.js). Only in the built app: a dev server is never cached.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const base = import.meta.env.BASE_URL; // "/" in Docker, "/kaamkahisab/" on GitHub Pages
  window.addEventListener("load", () => { navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => { /* the app works without it */ }); });
}

createRoot(rootElement).render(
  <StrictMode>
    <App runtime={runtime} />
  </StrictMode>,
);
