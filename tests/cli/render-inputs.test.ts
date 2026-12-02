import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { fileImageLoader, readImageAsset } from "../../src/assets.js";
import { addRenderInputListener, renderInputRecorder } from "../../src/core/render-inputs.js";
import { fontsourceFontLoader } from "../../src/fonts.js";
import { createNodeOg } from "../../src/node.js";
import {
  planImages,
  renderFiles,
  RenderInputTracker,
  type ManifestImage,
  type RenderablePlate,
  type RenderOutcome,
} from "../../src/render/files.js";
import { completePng } from "../helpers/image-fixtures.js";

type Copy = { photo?: string };
type Page = { route: string; copy: Copy };
type Built = ManifestImage & { reused: boolean };

const square = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${fill}"/></svg>`;

function digest(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A project directory holding `files`, with nested directories created. */
async function project(files: Record<string, string | Uint8Array>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "metaplate-inputs-"));
  for (const [name, contents] of Object.entries(files)) await put(dir, name, contents);
  return dir;
}

async function put(dir: string, name: string, contents: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
  await writeFile(path.join(dir, name), contents);
}

/**
 * A plate with no renderer: `artifact` runs `draw` for the copy, as an async
 * component would before layout, and returns a fixed PNG. `renders` lists the
 * routes it rendered.
 */
function drawingPlate(draw: (copy: Copy) => Promise<unknown>, extra: Partial<RenderablePlate<Copy>> = {}) {
  const renders: string[] = [];
  const sitePath = (route: string) => `${route.replace(/^\/+/, "") || "home"}/og.png`;
  const plate: RenderablePlate<Copy> = {
    variantName: undefined,
    variants: [],
    variant: () => plate,
    sitePath,
    artifact: async (route, copy) => {
      renders.push(route);
      await draw(copy);
      return {
        bytes: completePng(1200, 630),
        contentType: "image/png",
        format: "png",
        size: { width: 1200, height: 630 },
        metadata: { openGraph: { images: [{ url: `/${sitePath(route)}` }] } },
      };
    },
    image: (route) => ({ url: `/${sitePath(route)}` }),
    fingerprint: async () => "v1",
    ...extra,
  };
  return { plate: plate as RenderablePlate<unknown>, renders };
}

/** Renders `pages` into `dir/public`, reusing from `previous` when given. */
async function build(
  dir: string,
  plate: RenderablePlate<unknown>,
  pages: readonly Page[],
  options: { previous?: readonly Built[]; tracker?: RenderInputTracker } = {},
): Promise<RenderOutcome[]> {
  const out = path.join(dir, "public");
  return renderFiles(planImages([{ plate, pages }], out), {
    outDir: out,
    concurrency: 4,
    root: dir,
    ...(options.previous ? { previous: new Map(options.previous.map((image) => [image.path, image])) } : {}),
    ...(options.tracker ? { tracker: options.tracker } : {}),
  });
}

function succeeded(outcomes: RenderOutcome[]): Built[] {
  for (const outcome of outcomes) {
    if (!outcome.valid) throw new Error(`${outcome.path}: ${outcome.issues.map((issue) => issue.message).join("; ")}`);
  }
  return outcomes as Built[];
}

const reusedBy = (images: readonly Built[]) => Object.fromEntries(images.map((image) => [image.path, image.reused]));

const PAGES: readonly Page[] = [
  { route: "/a", copy: { photo: "photos/a.png" } },
  { route: "/b", copy: { photo: "photos/b.png" } },
];

describe("render inputs", () => {
  it("re-renders every card that drew a fileImageLoader file whose contents changed", async () => {
    const dir = await project({ "art/scene.svg": square("red") });
    const art = fileImageLoader(path.join(dir, "art", "scene.svg"));
    const { plate, renders } = drawingPlate(() => art());

    const first = succeeded(await build(dir, plate, PAGES));
    // The loader reads once, but every card that calls it records the file.
    for (const image of first) {
      expect(image.inputs).toEqual([{ path: "art/scene.svg", sha256: digest(square("red")) }]);
    }

    const second = succeeded(await build(dir, plate, PAGES, { previous: first }));
    expect(reusedBy(second)).toEqual({ "a/og.png": true, "b/og.png": true });
    expect(second[0]!.inputs).toEqual(first[0]!.inputs);

    // Same path, new contents: the memoized loader still holds the old bytes,
    // which is why the file is hashed afresh rather than trusted.
    await put(dir, "art/scene.svg", square("blue"));
    renders.length = 0;
    const third = succeeded(await build(dir, plate, PAGES, { previous: second }));
    expect(reusedBy(third)).toEqual({ "a/og.png": false, "b/og.png": false });
    expect(renders.sort()).toEqual(["/a", "/b"]);
  });

  it("re-renders only the card whose readImageAsset photo changed", async () => {
    const dir = await project({ "photos/a.png": completePng(20, 10), "photos/b.png": completePng(20, 10) });
    const { plate, renders } = drawingPlate((copy) => readImageAsset(copy.photo!, { cwd: dir }));
    const first = succeeded(await build(dir, plate, PAGES));
    expect(first.map((image) => image.inputs.map((input) => input.path))).toEqual([["photos/a.png"], ["photos/b.png"]]);

    await put(dir, "photos/a.png", completePng(30, 10));
    renders.length = 0;
    const second = succeeded(await build(dir, plate, PAGES, { previous: first }));
    expect(reusedBy(second)).toEqual({ "a/og.png": false, "b/og.png": true });
    expect(renders).toEqual(["/a"]);

    // A recorded file that is gone is never treated as unchanged.
    await rm(path.join(dir, "photos", "b.png"));
    const third = await build(dir, plate, PAGES, { previous: second });
    expect(third[1]).toMatchObject({ valid: false });
    expect(JSON.stringify(third[1])).toContain("ENOENT");
  });

  it("hashes the files a plate's inputs names, for files read with plain fs", async () => {
    const dir = await project({ "photos/a.png": completePng(20, 10), "photos/b.png": completePng(20, 10) });
    const { plate, renders } = drawingPlate((copy) => readFile(path.join(dir, copy.photo!)), {
      inputs: (copy) => [copy.photo!, pathToFileURL(path.join(dir, "photos", "b.png"))],
    });
    const first = succeeded(await build(dir, plate, PAGES));
    expect(first[0]!.inputs).toEqual([
      { path: "photos/a.png", sha256: digest(completePng(20, 10)) },
      { path: "photos/b.png", sha256: digest(completePng(20, 10)) },
    ]);
    expect(first[1]!.inputs).toEqual([{ path: "photos/b.png", sha256: digest(completePng(20, 10)) }]);

    await put(dir, "photos/a.png", completePng(30, 10));
    renders.length = 0;
    expect(reusedBy(succeeded(await build(dir, plate, PAGES, { previous: first })))).toEqual({
      "a/og.png": false,
      "b/og.png": true,
    });
    expect(renders).toEqual(["/a"]);
  });

  it("fails a card whose inputs cannot be read or are not file paths, without rendering it", async () => {
    const dir = await project({});
    const missing = drawingPlate(async () => undefined, { inputs: () => ["photos/none.png"] });
    const [outcome] = await build(dir, missing.plate, [PAGES[0]!]);
    expect(outcome).toMatchObject({ valid: false });
    expect(JSON.stringify(outcome)).toContain(`inputs names ${JSON.stringify(path.join(dir, "photos", "none.png")).slice(1, -1)}, which cannot be read`);
    expect(missing.renders).toEqual([]);

    const notArray = drawingPlate(async () => undefined, { inputs: (() => "photo.png") as never });
    expect(JSON.stringify((await build(dir, notArray.plate, [PAGES[0]!]))[0])).toContain("inputs must return an array of file paths");
    const notPath = drawingPlate(async () => undefined, { inputs: (() => [42]) as never });
    expect(JSON.stringify((await build(dir, notPath.plate, [PAGES[0]!]))[0])).toContain("inputs must return file paths or file: URLs; received 42");
    // A value JSON cannot write is still named, not replaced by JSON's own error.
    const bigint = drawingPlate(async () => undefined, { inputs: (() => [10n]) as never });
    expect(JSON.stringify((await build(dir, bigint.plate, [PAGES[0]!]))[0])).toContain("inputs must return file paths or file: URLs; received 10");
  });

  it("records a file read before rendering, as at a module's top level, for every card", async () => {
    const dir = await project({ "logo.svg": square("red"), "art/scene.svg": square("red") });
    const outside = await project({ "shared.svg": square("green") });
    const tracker = new RenderInputTracker();
    try {
      await readImageAsset("logo.svg", { cwd: dir });
      const { plate } = drawingPlate(async (copy) => {
        if (copy.photo === "photos/a.png") await readImageAsset(path.join(dir, "art", "scene.svg"));
        await readImageAsset(path.join(outside, "shared.svg"));
      });
      const images = succeeded(await build(dir, plate, PAGES, { tracker }));
      // A file outside the project is written relative to it, never as this
      // machine's absolute path.
      const shared = path.relative(dir, path.join(outside, "shared.svg")).split(path.sep).join("/");
      expect(shared).toMatch(/^\.\.\//);
      expect(images.map((image) => image.inputs.map((input) => input.path))).toEqual([
        [shared, "art/scene.svg", "logo.svg"],
        [shared, "logo.svg"],
      ]);
      expect(JSON.stringify(images)).not.toContain(outside);
    } finally {
      tracker.dispose();
    }
    expect(renderInputRecorder()).toBeUndefined();
  });

  it("keeps the reads of renders running at once in one process apart", async () => {
    const dir = await project({ "a.svg": square("red"), "b.svg": square("blue"), "logo.svg": square("green") });
    const first = new RenderInputTracker();
    const second = new RenderInputTracker();
    try {
      // Read outside any card: shared by both renders.
      await readImageAsset("logo.svg", { cwd: dir });
      const reads = (name: string) => drawingPlate(() => readImageAsset(name, { cwd: dir })).plate;
      const [one, two] = await Promise.all([
        build(dir, reads("a.svg"), [{ route: "/one", copy: {} }], { tracker: first }),
        build(dir, reads("b.svg"), [{ route: "/two", copy: {} }], { tracker: second }),
      ]);
      expect(succeeded(one)[0]!.inputs.map((input) => input.path)).toEqual(["a.svg", "logo.svg"]);
      expect(succeeded(two)[0]!.inputs.map((input) => input.path)).toEqual(["b.svg", "logo.svg"]);

      // One render finishing leaves the other one listening.
      first.dispose();
      expect(renderInputRecorder()).toBeDefined();
      const three = await build(dir, reads("a.svg"), [{ route: "/three", copy: {} }], { tracker: second });
      expect(succeeded(three)[0]!.inputs.map((input) => input.path)).toEqual(["a.svg", "logo.svg"]);
    } finally {
      first.dispose();
      second.dispose();
    }
    expect(renderInputRecorder()).toBeUndefined();
  });

  it("listens only while rendering, beside any other listener", async () => {
    expect(renderInputRecorder()).toBeUndefined();
    const shared: string[] = [];
    const stop = addRenderInputListener({
      claim: () => false,
      shared: (file) => shared.push(file),
    });
    try {
      const dir = await project({ "logo.svg": square("red") });
      const { plate } = drawingPlate(() => readImageAsset("logo.svg", { cwd: dir }));
      const [image] = succeeded(await build(dir, plate, [PAGES[0]!]));
      // The render claimed its card's read, so it was not shared.
      expect(image!.inputs.map((input) => input.path)).toEqual(["logo.svg"]);
      expect(shared).toEqual([]);
      await readImageAsset("logo.svg", { cwd: dir });
      expect(shared).toEqual([path.join(dir, "logo.svg")]);
    } finally {
      stop();
    }
    expect(renderInputRecorder()).toBeUndefined();
  });
});

describe("render inputs with a real plate", { timeout: 30_000 }, () => {
  const inter = fontsourceFontLoader([{ font: "inter", weight: 700 }]);

  it("re-renders a createNodeOg card whose component draws a changed fileImageLoader SVG", async () => {
    const dir = await project({ "art/scene.svg": square("red") });
    const art = fileImageLoader(path.join(dir, "art", "scene.svg"));
    const og = createNodeOg<Copy>({
      alt: () => "Scene",
      fonts: inter,
      imagePath: "og.png",
      component: async () => {
        const asset = await art();
        return { type: "img", props: { src: asset.src, width: 1200, height: 630 } };
      },
    }) as RenderablePlate<Copy> as RenderablePlate<unknown>;
    const pages = [{ route: "/", copy: {} }];

    const first = succeeded(await build(dir, og, pages));
    expect(first[0]!.inputs).toEqual([{ path: "art/scene.svg", sha256: digest(square("red")) }]);
    expect(reusedBy(succeeded(await build(dir, og, pages, { previous: first })))).toEqual({ "og.png": true });

    await put(dir, "art/scene.svg", square("blue"));
    const third = succeeded(await build(dir, og, pages, { previous: first }));
    expect(reusedBy(third)).toEqual({ "og.png": false });
    // The memoized loader drew the old bytes in this process; a fresh process
    // draws the new ones. What matters here is that the card was not reused.
    expect(third[0]!.inputs).toEqual([{ path: "art/scene.svg", sha256: digest(square("red")) }]);
  });

  it("validates inputs and folds its source into the fingerprint", async () => {
    const plate = (inputs?: (copy: Copy) => string[]) =>
      createNodeOg<Copy>({
        alt: () => "Card",
        fonts: inter,
        component: () => ({ type: "div", props: { style: { display: "flex" } } }),
        ...(inputs ? { inputs } : {}),
      });
    expect(() => plate("photo.png" as never)).toThrow(
      "inputs must be a function returning the file paths a card reads: (copy) => paths",
    );
    const withInputs = plate((copy) => [copy.photo!]);
    expect(withInputs.inputs({ photo: "photos/a.png" })).toEqual(["photos/a.png"]);
    expect(plate().inputs({ photo: "photos/a.png" })).toEqual([]);
    expect(await withInputs.fingerprint()).not.toBe(await plate().fingerprint());
  });
});
