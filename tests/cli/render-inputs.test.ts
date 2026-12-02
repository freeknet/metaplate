import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { fileImageLoader, readImageAsset } from "../../src/assets.js";
import { addRenderInputListener, forgetSharedRenderInputs, renderInputRecorder } from "../../src/core/render-inputs.js";
import { fontsourceFontLoader } from "../../src/fonts.js";
import { createNodeOg } from "../../src/node.js";
import {
  manifestInputPath,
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

// Reads made outside any card are kept for the life of the process, as a
// second render in one process needs; each test starts without them.
beforeEach(() => forgetSharedRenderInputs());

/** The message of a failed outcome. */
function failure(outcome: RenderOutcome | undefined): string {
  if (outcome === undefined || outcome.valid) throw new Error("expected a failed outcome");
  return outcome.issues.map((issue) => issue.message).join("; ");
}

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
    // The message names the file, why it cannot be read, and where relative paths resolve.
    expect(failure(outcome)).toBe(
      `inputs names ${path.join(dir, "photos", "none.png")}, which cannot be read (ENOENT). ` +
        `Relative paths resolve against ${dir}, the directory the command runs in`,
    );
    expect(missing.renders).toEqual([]);

    // A URL written as a string would be read as a relative path, so it is refused with the fix.
    const urlString = drawingPlate(async () => undefined, { inputs: () => [pathToFileURL(path.join(dir, "x.png")).href] });
    expect(failure((await build(dir, urlString.plate, [PAGES[0]!]))[0])).toContain(
      "which would be read as a relative path; return a path, or a URL object",
    );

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

describe("render inputs across renders in one process", () => {
  it("counts a module's top-level reads in a later render that finds the module already loaded", async () => {
    const dir = await project({ "logo.svg": square("red") });
    const { plate } = drawingPlate(async () => undefined);
    const first = new RenderInputTracker();
    let previous: Built[];
    try {
      // The first render loads the module, which reads its logo at the top level.
      await readImageAsset("logo.svg", { cwd: dir });
      previous = succeeded(await build(dir, plate, [PAGES[0]!], { tracker: first }));
      expect(previous[0]!.inputs.map((input) => input.path)).toEqual(["logo.svg"]);
    } finally {
      first.dispose();
    }
    // A second runCli in the same process imports the cached module, so the read
    // does not happen again; the logo still counts, with the bytes it drew.
    await put(dir, "logo.svg", square("blue"));
    const second = new RenderInputTracker();
    try {
      const images = succeeded(await build(dir, plate, [PAGES[0]!], { previous, tracker: second }));
      expect(images[0]!.inputs).toEqual([{ path: "logo.svg", sha256: digest(square("red")) }]);
      // The logo changed since the first render, so the card was not reused, and
      // the next fresh process, which draws the new logo, renders it again too.
      expect(images[0]!.reused).toBe(false);
    } finally {
      second.dispose();
    }
  });

  it("records the bytes a later render reads again, not the ones an earlier render read", async () => {
    const dir = await project({ "logo.svg": square("red") });
    const { plate } = drawingPlate(async () => undefined);
    // A default export that is a function runs, and reads, once per render.
    const render = async (previous?: Built[]) => {
      const tracker = new RenderInputTracker();
      try {
        await readImageAsset("logo.svg", { cwd: dir });
        return succeeded(await build(dir, plate, [PAGES[0]!], { tracker, ...(previous ? { previous } : {}) }));
      } finally {
        tracker.dispose();
      }
    };
    const first = await render();
    await put(dir, "logo.svg", square("blue"));
    const second = await render(first);
    expect(second[0]).toMatchObject({ reused: false, inputs: [{ path: "logo.svg", sha256: digest(square("blue")) }] });
    // So the next render in the same process reuses the card, rather than
    // comparing against bytes the card no longer draws.
    expect((await render(second))[0]!.reused).toBe(true);
  });

  it("does not reuse a card whose previous render lacks a file this run read at the top level", async () => {
    const dir = await project({ "logo-a.svg": square("red"), "logo-b.svg": square("blue") });
    const { plate, renders } = drawingPlate(async () => undefined);
    const run = async (logo: string, previous?: Built[]) => {
      forgetSharedRenderInputs();
      const tracker = new RenderInputTracker();
      try {
        await readImageAsset(logo, { cwd: dir });
        return succeeded(await build(dir, plate, [PAGES[0]!], { tracker, ...(previous ? { previous } : {}) }));
      } finally {
        tracker.dispose();
      }
    };
    const first = await run("logo-a.svg");
    expect(reusedBy(await run("logo-a.svg", first))).toEqual({ "a/og.png": true });
    // The module now picks the other logo (say, from an environment variable):
    // the code and copy are unchanged, and logo-a still matches, but the card drew logo-b.
    renders.length = 0;
    const switched = await run("logo-b.svg", first);
    expect(reusedBy(switched)).toEqual({ "a/og.png": false });
    expect(switched[0]!.inputs.map((input) => input.path)).toEqual(["logo-b.svg"]);
    expect(renders).toEqual(["/a"]);
  });
});

describe("manifestInputPath", () => {
  it("writes paths relative to the root with / separators on every platform", () => {
    expect(manifestInputPath("D:\\site", "D:\\site\\art\\scene.svg", path.win32)).toBe("art/scene.svg");
    expect(manifestInputPath("D:\\site\\app", "d:\\site\\shared\\logo.svg", path.win32)).toBe("../shared/logo.svg");
    expect(manifestInputPath("/srv/site", "/srv/site/art/scene.svg", path.posix)).toBe("art/scene.svg");
    expect(manifestInputPath("/srv/site/app", "/srv/site/shared/logo.svg", path.posix)).toBe("../shared/logo.svg");
  });

  it("keeps the absolute path only for a file that shares no root with it", () => {
    expect(manifestInputPath("D:\\site", "C:\\art\\scene.svg", path.win32)).toBe("C:\\art\\scene.svg");
    expect(manifestInputPath("D:\\site", "\\\\server\\share\\scene.svg", path.win32)).toBe("\\\\server\\share\\scene.svg");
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
