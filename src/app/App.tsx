// Lane A app shell: draws the runtime's view and passes the user's actions back to it.
import { useSyncExternalStore } from "react";
import type { AppActions, AppRuntime, AppView } from "./runtime";
import { Captions, ConfirmControls, Heard, PrivacyNotice, StatusBanner, TalkButton } from "./screens";
import { BatchActions, BatchList, Explanation, FigureSummary, Keypad, Readiness, Simulations } from "./panels";

export function App({ runtime }: { readonly runtime: AppRuntime }) {
  const view = useSyncExternalStore(runtime.subscribe, runtime.view, runtime.view);
  return <AppScreen view={view} actions={runtime.actions} />;
}

/** The whole screen for one view. Pure, so it renders the same in tests and in the browser. */
export function AppScreen({ view, actions }: { readonly view: AppView; readonly actions: AppActions }) {
  return (
    <main className="app">
      <header>
        <h1>KaamKaHisab</h1>
      </header>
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
      <Explanation view={view} />
      <Simulations view={view} actions={actions} />
      <PrivacyNotice />
    </main>
  );
}
