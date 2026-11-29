/**
 * Not an entry point: how Metaplate's file readers tell `metaplate render`
 * which files a card read, so `--incremental` renders the card again when one
 * of them changes.
 *
 * The CLI and a render module's `metaplate/assets` import are separate
 * bundles, and can come from separate installed copies, so the recorder is
 * found on `globalThis` under a registered symbol rather than in a module
 * both would have to share. Outside `metaplate render` no recorder is
 * installed and recording does nothing.
 */

/** The registered symbol `metaplate render` installs its recorder under. */
export const RENDER_INPUT_RECORDER = Symbol.for("metaplate.render-input-recorder/1");

/**
 * Called with the absolute path of a file a render read and the lowercase hex
 * SHA-256 of the bytes it read.
 */
export type RenderInputRecorder = (file: string, sha256: string) => void;

type RecorderHost = Record<symbol, unknown>;

/** The installed recorder, or `undefined` outside `metaplate render`. */
export function renderInputRecorder(): RenderInputRecorder | undefined {
  const recorder = (globalThis as unknown as RecorderHost)[RENDER_INPUT_RECORDER];
  return typeof recorder === "function" ? (recorder as RenderInputRecorder) : undefined;
}

/**
 * Installs `recorder` and returns a function that removes it again, restoring
 * whatever was installed before.
 */
export function installRenderInputRecorder(recorder: RenderInputRecorder): () => void {
  const host = globalThis as unknown as RecorderHost;
  const previous = host[RENDER_INPUT_RECORDER];
  host[RENDER_INPUT_RECORDER] = recorder;
  return () => {
    if (previous === undefined) delete host[RENDER_INPUT_RECORDER];
    else host[RENDER_INPUT_RECORDER] = previous;
  };
}
