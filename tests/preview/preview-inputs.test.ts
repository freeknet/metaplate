import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readImageAsset } from "../../src/assets.js";
import { forgetSharedRenderInputs, renderInputRecorder } from "../../src/core/render-inputs.js";
import { startPreviewServer, type PreviewServer } from "../../src/preview/server.js";
import type { RenderablePlate } from "../../src/render/files.js";
import { bundleCli } from "../helpers/cli-bundle.js";
import { completePng } from "../helpers/image-fixtures.js";

const svg = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${fill}"/></svg>`;

/** A plate with no renderer and no variants: `artifact` runs `draw` first, as an async component would. */
function drawingPlate(draw: (copy: unknown) => Promise<unknown>, inputs?: (copy: unknown) => unknown): RenderablePlate<unknown> {
  const plate: RenderablePlate<unknown> = {
    variantName: undefined,
    variants: [],
    variant: () => plate,
    sitePath: (route) => `${route.replace(/^\/+/, "") || "home"}/og.png`,
    artifact: async (route, copy) => {
      await draw(copy);
      return {
        bytes: completePng(1200, 630),
        contentType: "image/png",
        format: "png",
        size: { width: 1200, height: 630 },
        metadata: { openGraph: { images: [{ url: `/${route}/og.png` }] } },
      };
    },
    ...(inputs ? { inputs: inputs as (copy: unknown) => readonly string[] } : {}),
  };
  return plate;
}

/** Records every file the server asks to watch, and lets a test report a change to one. */
function fakeWatch() {
  const watched = new Set<string>();
  const listeners: { files: Set<string>; onChange: (file: string) => void }[] = [];
  return {
    watched,
    watch(files: Iterable<string>, onChange: (file: string) => void) {
      const entry = { files: new Set(files), onChange };
      for (const file of entry.files) watched.add(file);
      listeners.push(entry);
      return () => {
        listeners.splice(listeners.indexOf(entry), 1);
        for (const file of entry.files) watched.delete(file);
      };
    },
    change(file: string) {
      for (const entry of [...listeners]) if (entry.files.has(file)) entry.onChange(file);
    },
    /** The active watches covering a file in `directory`. */
    watchesIn(directory: string) {
      return listeners.filter((entry) => [...entry.files].some((file) => path.dirname(file) === directory)).length;
    },
  };
}

const servers: PreviewServer[] = [];
beforeEach(() => forgetSharedRenderInputs());
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function serve(load: () => Promise<unknown>, watch: ReturnType<typeof fakeWatch>) {
  const server = await startPreviewServer({
    module: "og.render.mjs",
    entry: path.resolve("og.render.mjs"),
    host: "127.0.0.1",
    port: 0,
    load,
    watch: (files, onChange) => watch.watch(files, onChange),
  });
  servers.push(server);
  return server;
}

async function untilGeneration(server: PreviewServer, generation: number) {
  for (let attempt = 0; attempt < 100 && server.generation() < generation; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(server.generation()).toBe(generation);
}

describe("preview watches the files cards read", () => {
  it("watches a file a card reads once the card renders, and reloads when it changes", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "metaplate-preview-inputs-"));
    await writeFile(path.join(dir, "scene.svg"), svg("red"));
    const watch = fakeWatch();
    const plate = drawingPlate(() => readImageAsset(path.join(dir, "scene.svg")));
    const server = await serve(async () => ({ plate, pages: [{ copy: {} }] }), watch);
    // Cards render on request, so the file is not known until one does.
    expect(watch.watched.has(path.join(dir, "scene.svg"))).toBe(false);
    expect((await fetch(server.url)).status).toBe(200);
    expect(watch.watched.has(path.join(dir, "scene.svg"))).toBe(true);

    watch.change(path.join(dir, "scene.svg"));
    await untilGeneration(server, 2);
    // A reload watches only what the new generation reads; the card renders again on request.
    expect(watch.watched.has(path.join(dir, "scene.svg"))).toBe(false);
    await fetch(server.url);
    expect(watch.watched.has(path.join(dir, "scene.svg"))).toBe(true);
  });

  it("watches a file the module reads at the top level as soon as it loads", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "metaplate-preview-inputs-"));
    await writeFile(path.join(dir, "logo.svg"), svg("red"));
    const watch = fakeWatch();
    const server = await serve(async () => {
      await readImageAsset("logo.svg", { cwd: dir });
      return { plate: drawingPlate(async () => undefined), pages: [{ copy: {} }] };
    }, watch);
    expect(watch.watched.has(path.join(dir, "logo.svg"))).toBe(true);
    watch.change(path.join(dir, "logo.svg"));
    await untilGeneration(server, 2);
    expect(watch.watched.has(path.join(dir, "logo.svg"))).toBe(true);
  });

  it("watches a file the plate's inputs names, even before it exists", async () => {
    const watch = fakeWatch();
    const plate = drawingPlate(async () => undefined, () => ["photos/later.png"]);
    const server = await serve(async () => ({ plate, pages: [{ copy: {} }] }), watch);
    await fetch(server.url);
    const later = path.resolve("photos", "later.png");
    expect(watch.watched.has(later)).toBe(true);
    watch.change(later);
    await untilGeneration(server, 2);
  });

  it("fails a card whose inputs is invalid with the message metaplate render gives", async () => {
    const watch = fakeWatch();
    const plate = drawingPlate(async () => undefined, () => "photo.png");
    const server = await serve(async () => ({ plate, pages: [{ copy: {} }] }), watch);
    const html = await (await fetch(server.url)).text();
    expect(html).toContain('<pre class="error" role="alert">inputs must return an array of file paths</pre>');
  });

  it("keeps one watch per directory however many cards read files in it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "metaplate-preview-inputs-"));
    const pages = ["a", "b", "c", "d", "e", "f"].map((slug) => ({ route: `/${slug}`, copy: { slug } }));
    for (const { copy } of pages) await writeFile(path.join(dir, `${copy.slug}.svg`), svg("red"));
    const watch = fakeWatch();
    const plate = drawingPlate((copy) => readImageAsset(`${(copy as { slug: string }).slug}.svg`, { cwd: dir }));
    const server = await serve(async () => ({ plate, pages }), watch);
    await fetch(server.url);
    for (const { copy } of pages) expect(watch.watched.has(path.join(dir, `${copy.slug}.svg`))).toBe(true);
    expect(watch.watchesIn(dir)).toBe(1);
  });

  it("stops watching a file the module no longer reads at the top level", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "metaplate-preview-inputs-"));
    await writeFile(path.join(dir, "old.svg"), svg("red"));
    await writeFile(path.join(dir, "new.svg"), svg("blue"));
    let logo = "old.svg";
    const watch = fakeWatch();
    const server = await serve(async () => {
      await readImageAsset(logo, { cwd: dir });
      return { plate: drawingPlate(async () => undefined), pages: [{ copy: {} }] };
    }, watch);
    expect(watch.watched.has(path.join(dir, "old.svg"))).toBe(true);
    logo = "new.svg";
    await server.reload();
    expect(watch.watched.has(path.join(dir, "new.svg"))).toBe(true);
    expect(watch.watched.has(path.join(dir, "old.svg"))).toBe(false);
  });

  it("keeps a card still rendering from the previous generation out of the new watch", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "metaplate-preview-inputs-"));
    await writeFile(path.join(dir, "slow.svg"), svg("red"));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let first = true;
    const watch = fakeWatch();
    const server = await serve(async () => {
      const slow = first;
      first = false;
      // Only the first generation's card is slow, and only it reads slow.svg.
      const plate = drawingPlate(async () => {
        if (!slow) return;
        await gate;
        await readImageAsset(path.join(dir, "slow.svg"));
      });
      return { plate, pages: [{ copy: {} }] };
    }, watch);
    const firstGallery = fetch(server.url);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await server.reload();
    release();
    await firstGallery;
    await fetch(server.url);
    expect(watch.watched.has(path.join(dir, "slow.svg"))).toBe(false);
  });

  it("stops recording reads once the server closes", async () => {
    const server = await serve(async () => ({ plate: drawingPlate(async () => undefined), pages: [{ copy: {} }] }), fakeWatch());
    await server.reload();
    expect(renderInputRecorder()).toBeDefined();
    await server.close();
    servers.splice(servers.indexOf(server), 1);
    // Neither the first generation's tracker nor the second is left listening.
    expect(renderInputRecorder()).toBeUndefined();
  });
});

describe("metaplate preview CLI and image files", { timeout: 60_000 }, async () => {
  const bundlePath = await bundleCli();

  it("redraws a card when an image file it reads changes", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "metaplate-preview-cli-inputs-"));
    await writeFile(path.join(cwd, "caption.txt"), "first");
    // What metaplate/assets does inside a render: read the file and report it
    // through the recorder the CLI bundle installs. The card's alt shows the bytes.
    await writeFile(path.join(cwd, "og.render.mjs"), `
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
const png = Buffer.from(${JSON.stringify(Buffer.from(completePng(1200, 630)).toString("base64"))}, "base64");
function read(file) {
  const bytes = readFileSync(file);
  globalThis[Symbol.for("metaplate.render-input-recorder/1")]?.(path.resolve(file), createHash("sha256").update(bytes).digest("hex"));
  return bytes.toString("utf8");
}
export const plate = {
  variantName: undefined,
  variants: [],
  variant() { throw new Error("no variants"); },
  sitePath: () => "og-image.png",
  artifact: async () => ({
    bytes: png,
    contentType: "image/png",
    format: "png",
    size: { width: 1200, height: 630 },
    metadata: { openGraph: { images: [{ url: "/og-image.png", alt: read("caption.txt") }] } },
  }),
};
export default { plate, pages: [{ copy: {} }] };
`);
    const child = spawn(process.execPath, [bundlePath, "preview", "--port", "0", "og.render.mjs"], { cwd });
    try {
      let stdout = "";
      const url = await new Promise<string>((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
          stdout += chunk;
          const match = /at (http:\/\/\S+)/.exec(stdout);
          if (match) resolve(match[1]!);
        });
        child.on("exit", (code) => reject(new Error(`preview exited ${code}`)));
      });
      const page = async () => (await fetch(url)).text();
      expect(await page()).toContain('alt="first"');
      await writeFile(path.join(cwd, "caption.txt"), "second");
      for (let attempt = 0; attempt < 100 && !(await page()).includes('alt="second"'); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(await page()).toContain('alt="second"');
    } finally {
      await new Promise<void>((resolve) => {
        child.on("exit", () => resolve());
        child.kill();
      });
    }
  });
});
