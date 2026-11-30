// Lane A entry point: wires the real lanes into the app runtime and mounts the screen.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { formatReply } from "../speech-text";
import { parse } from "../parser";
import { createSpeechAdapter } from "../speech";
import { apply, exportBackup, importBackup, listBatches, lookup, subscribeToExternalChanges } from "../store";
import { App } from "./App";
import { createAppRuntime, type AppRuntime } from "./runtime";
import { releaseOnFocusLoss } from "./focus";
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
  store: { apply, lookup, listBatches, subscribeToExternalChanges, exportBackup, importBackup },
  speech,
});
releaseOnFocusLoss(window, document, runtime.actions);

createRoot(rootElement).render(
  <StrictMode>
    <App runtime={runtime} />
  </StrictMode>,
);
