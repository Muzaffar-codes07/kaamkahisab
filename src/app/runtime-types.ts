// Lane A app runtime: the shapes the runtime takes (ports) and gives (view, actions). Types only,
// so the screens and tests can share them without loading the runtime itself.
import type {
  ApplyOptions, ApplyResult, BatchId, DraftFields, ExternalStorageChange, FrozenChange, ListBatchesResult, LookupResult,
  ParseContext, ParseResult, ReplyId, ReplyValues, SaveSimulation, SpeechAdapter, SpeechCapabilities, SpeechEvent, SpeechVoice,
  Unsubscribe, WorkflowEvent,
} from "../contract";
import type { BackupResult, RestoreSummary } from "../store/backup";
import type { Contractors, SetContractorResult } from "../store/contractors";
import type { SampleResult } from "../store/sample";
import type { AddStockResult, StockRecord } from "../store/stock";
import type { Cues } from "./cues";
import type { ControllerModel, WorkflowDeps } from "../workflow";

/** The lanes the runtime calls. main.tsx passes the real modules; tests pass stand-ins. */
export interface AppPorts {
  readonly parse: (words: string, context: ParseContext) => ParseResult;
  readonly formatReply: (replyId: ReplyId, values: ReplyValues) => string;
  readonly store: {
    readonly apply: (change: FrozenChange, options?: ApplyOptions) => ApplyResult;
    readonly lookup: (change: FrozenChange) => LookupResult;
    readonly listBatches: () => ListBatchesResult;
    readonly subscribeToExternalChanges: (listener: (change: ExternalStorageChange) => void) => Unsubscribe;
    /** Optional: a backup file of every readable batch, and restoring one (see src/store/backup.ts). */
    readonly exportBackup?: () => BackupResult;
    readonly importBackup?: (text: string) => RestoreSummary;
    /** Optional: the contractor's name for each saved batch, kept beside it (see src/store/contractors.ts). */
    readonly readContractors?: () => Contractors;
    readonly setContractor?: (batchId: BatchId, name: string) => SetContractorResult;
    /** Optional, for the demo link: a clearly marked sample hisaab (see src/store/sample.ts). */
    readonly readSampleIds?: () => readonly string[];
    readonly loadSample?: () => SampleResult;
    readonly removeSample?: () => SampleResult;
    /** Optional: stock (माल), pieces that came in, kept apart from money (see src/store/stock.ts). */
    readonly listStock?: () => readonly StockRecord[];
    readonly addStock?: (pieces: number, source: "voice" | "typed", opId: string) => AddStockResult;
    /** Optional: names, sample ids or stock changed in another tab (batches have their own listener). */
    readonly subscribeToSideChanges?: (listener: () => void) => Unsubscribe;
  };
  /** Optional English replies and voices for the English screen language. Recognition stays hi-IN. */
  readonly formatReplyEn?: (replyId: ReplyId, values: ReplyValues) => string;
  readonly englishVoices?: () => readonly SpeechVoice[];
  readonly speech: SpeechAdapter;
  readonly workflowDeps?: WorkflowDeps;
  /** Optional sound/vibration when the mic opens and closes (see cues.ts). */
  readonly cues?: Cues;
}

/** A part whose code still throws "not implemented". */
export type Lane = "parser" | "speech-text" | "money" | "store";

export interface Caption {
  readonly replyId: ReplyId;
  /** Structured values from the controller; display never reparses the spoken text. */
  readonly values: ReplyValues;
  /** Exactly the text spoken, or for a developer fallback the marked text that is never spoken.
   * The opening intro on an empty start (#78) is shown, not spoken. */
  readonly text: string;
  readonly developerFallback: boolean;
}

export interface AppView {
  readonly model: ControllerModel;
  /** The latest batch list read for display; null until first loaded. */
  readonly batches: ListBatchesResult | null;
  /** Captions for the replies of the most recent turn, in speaking order. */
  readonly captions: readonly Caption[];
  readonly interim: string;
  readonly lastFinal: string;
  readonly notReady: readonly Lane[];
  readonly simulation: SaveSimulation;
  readonly listening: boolean;
  readonly speaking: boolean;
  readonly capabilities: SpeechCapabilities;
  readonly voiceURI: string | null;
  readonly reducedFunction: boolean;
  /** The last press ended with nothing heard: released before listening began, or silence. */
  readonly heardNothing: boolean;
  /** Set when a step failed for a reason other than an unbuilt lane. */
  readonly lastError: string | null;
  /** Batch id → the contractor's name she gave it. Never part of a figure. */
  readonly contractors: Contractors;
  /** Ids of the demo's sample batches, shown as "नमूना"; empty for her own hisaab. */
  readonly sampleIds: readonly string[];
  /** Screen and reply language. */
  readonly lang: Lang;
  /** A summary a screen asked to read aloud (not a workflow reply). */
  readonly notice: { readonly head: string; readonly text: string } | null;
  /** The open stock entry, if any: read back, then an explicit "हाँ", then a verified write. */
  readonly stock: StockFlow;
  readonly stockRecords: readonly StockRecord[];
}

export type Lang = "hi" | "en";
export type StockFlow =
  | { readonly status: "idle" }
  | { readonly status: "readback" | "confirm" | "saving" | "saved" | "failed"; readonly pieces: number;
      readonly source: "voice" | "typed"; readonly opId: string; readonly reduced: boolean };

export interface AppRuntime {
  readonly view: () => AppView;
  readonly subscribe: (listener: (view: AppView) => void) => Unsubscribe;
  readonly dispatch: (event: WorkflowEvent) => void;
  readonly handleSpeechEvent: (event: SpeechEvent) => void;
  readonly actions: AppActions;
  /** Resolves when queued speech and its follow-up events have settled (tests, shutdown). */
  readonly idle: () => Promise<void>;
  readonly dispose: () => void;
}

/** Every command is an explicit user action; none is an automatic confirmation. */
export interface AppActions {
  readonly pressTalk: () => void;
  readonly releaseTalk: () => void;
  readonly selectBatch: (id: BatchId) => void;
  readonly typedFields: (fields: DraftFields) => void;
  readonly setSimulation: (simulation: SaveSimulation) => void;
  readonly confirm: () => void;
  readonly cancel: () => void;
  readonly replay: () => void;
  readonly queryBalance: () => void;
  /** The total owed across every saved batch (#66); selects nothing. */
  readonly queryTotal: () => void;
  readonly explain: () => void;
  readonly retry: () => void;
  /** Every readable saved batch as one JSON file's text. */
  readonly exportBackup: () => BackupResult;
  /** Restores a backup file; the batch list is re-read when anything was added. */
  readonly importBackup: (text: string) => RestoreSummary;
  /** Names who gave the work for one saved batch; an empty name removes it. */
  readonly setContractor: (batchId: BatchId, name: string) => SetContractorResult;
  /** Demo link only: fills an empty hisaab with the marked sample, or removes exactly that sample. */
  readonly loadSample: () => SampleResult;
  readonly removeSample: () => SampleResult;
  readonly setLang: (lang: Lang) => void;
  /** Clears the last voice error once she has seen it. */
  readonly clearError: () => void;
  /** Reads a screen's summary aloud and shows it in the voice panel. */
  readonly announce: (head: string, text: string) => void;
  readonly clearNotice: () => void;
  /** Stock: start an entry (read back first), confirm it, discard it, or close a saved one. */
  readonly startStock: (pieces: number, source: "voice" | "typed") => void;
  readonly confirmStock: () => void;
  /** After a failed save: read the entry back again before a new "हाँ". */
  readonly retryStock: () => void;
  readonly cancelStock: () => void;
  readonly closeStock: () => void;
  /** Answers "दिए या आए?" with "दिए": the open pieces become a handed-over batch, as if spoken. */
  readonly answerHandedOver: () => void;
}
