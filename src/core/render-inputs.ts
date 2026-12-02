/**
 * Not an entry point: how Metaplate's file readers tell `metaplate render`
 * which files a card read, so `--incremental` renders the card again when one
 * of them changes.
 *
 * The CLI and a render module's `metaplate/assets` import are separate
 * bundles, and can come from separate installed copies, so the recorder is
 * found on `globalThis` under a registered symbol rather than in a module
 * both would have to share. It dispatches each read to every listening
 * render: a read made while one render's card renders goes to that render
 * alone, and a read made outside any card goes to every render listening, and
 * is kept for renders that start later in the same process, which find the
 * render module already loaded and its top-level reads already made. With no
 * render listening, readers skip recording altogether.
 */

/** The registered symbol the recorder is kept under. */
export const RENDER_INPUT_RECORDER = Symbol.for("metaplate.render-input-recorder/1");

/**
 * Called with the absolute path of a file a render read and the lowercase hex
 * SHA-256 of the bytes it read.
 */
export type RenderInputRecorder = (file: string, sha256: string) => void;

/** One render's view of the reads made in the process. */
export type RenderInputListener = {
  /**
   * Records a read made while one of this render's cards renders (in its
   * async context), and returns true; returns false for any other read.
   */
  claim(file: string, sha256: string): boolean;
  /** Records a read no render claimed, such as one made while a module loads. */
  shared(file: string, sha256: string): void;
};

type Dispatcher = RenderInputRecorder & {
  readonly listeners: Set<RenderInputListener>;
  /**
   * Reads no render claimed, for the life of the process: the latest digest per
   * file, since a file read again was read for a render that draws its new bytes.
   */
  readonly sharedReads?: Map<string, string>;
};

type RecorderHost = Record<symbol, unknown>;

function dispatcher(create: true): Dispatcher;
function dispatcher(create: false): Dispatcher | undefined;
function dispatcher(create: boolean): Dispatcher | undefined {
  const host = globalThis as unknown as RecorderHost;
  const existing = host[RENDER_INPUT_RECORDER];
  if (typeof existing === "function" && (existing as Partial<Dispatcher>).listeners instanceof Set) {
    return existing as Dispatcher;
  }
  if (!create) return undefined;
  const listeners = new Set<RenderInputListener>();
  const sharedReads = new Map<string, string>();
  const record = Object.assign((file: string, sha256: string) => {
    for (const listener of listeners) if (listener.claim(file, sha256)) return;
    sharedReads.set(file, sha256);
    for (const listener of listeners) listener.shared(file, sha256);
  }, { listeners, sharedReads });
  host[RENDER_INPUT_RECORDER] = record;
  return record;
}

/** The recorder, or `undefined` when no render is listening. */
export function renderInputRecorder(): RenderInputRecorder | undefined {
  const record = dispatcher(false);
  return record !== undefined && record.listeners.size > 0 ? record : undefined;
}

/**
 * The reads made outside any card since the first render in this process
 * began, latest digest per file. A render that starts later counts them for
 * every card, as it would had it loaded the render module itself.
 */
export function sharedRenderInputs(): ReadonlyMap<string, string> {
  return dispatcher(false)?.sharedReads ?? new Map();
}

/** Forgets the reads `sharedRenderInputs` holds; for tests that need a clean process. */
export function forgetSharedRenderInputs(): void {
  dispatcher(false)?.sharedReads?.clear();
}

/** Starts delivering reads to `listener`; the returned function stops it. */
export function addRenderInputListener(listener: RenderInputListener): () => void {
  const { listeners } = dispatcher(true);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
