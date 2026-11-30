// Lane A app shell: draws the runtime's view and passes the user's actions back to it.
import { useSyncExternalStore } from "react";
import type { AppActions, AppRuntime, AppView } from "./runtime";
import { Captions, ConfirmControls, Heard, PrivacyNotice, StatusBanner, TalkButton } from "./screens";
import { BatchActions, BatchList, Explanation, FigureSummary, Keypad, Readiness, Simulations } from "./panels";
import { Backup, SampleHisaab, ShareBatch } from "./records-tools";

/** The save-outcome simulations are a testing aid: shown only when the address has ?demo. */
function demoRequested(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).has("demo");
}
export function App({ runtime }: { readonly runtime: AppRuntime }) {
  const view = useSyncExternalStore(runtime.subscribe, runtime.view, runtime.view);
  return <AppScreen view={view} actions={runtime.actions} demo={demoRequested()} />;
}

/** The whole screen for one view. Pure, so it renders the same in tests and in the browser. */
export function AppScreen({ view, actions, demo = false }: { readonly view: AppView; readonly actions: AppActions; readonly demo?: boolean }) {
  return (
    <main className="app">
      <header>
        <h1>काम का हिसाब <span className="brand" lang="en">KaamKaHisab</span></h1>
      </header>
      {demo ? <SampleHisaab view={view} actions={actions} /> : null}
      <StatusBanner view={view} />
      <Captions captions={view.captions} />
      <FigureSummary view={view} />
      <Heard view={view} />
      <TalkButton view={view} actions={actions} />
      <ConfirmControls view={view} actions={actions} />
      <Readiness view={view} />
      <BatchActions view={view} actions={actions} />
      <Keypad view={view} actions={actions} />
      <BatchList view={view} actions={actions} />
      <ShareBatch view={view} actions={actions} />
      <Explanation view={view} />
      <Backup actions={actions} />
      {demo ? <Simulations view={view} actions={actions} /> : null}
      <PrivacyNotice />
    </main>
  );
}
