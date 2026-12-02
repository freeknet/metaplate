import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createEdgeOg } from "../../src/edge.js";
import { createNextOg } from "../../src/next.js";
import { createNodeOg } from "../../src/node.js";
import { createSvgOg } from "../../src/render.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = async (file: string) => (await readFile(path.join(root, file), "utf8")).replaceAll("\r\n", "\n");

const readme = await read("docs/rendering.md");

describe("rendering guide build-script example", () => {
  it("defines copy before passing it to render", () => {
    const start = readme.indexOf("### Authoring without a JSX toolchain");
    const end = readme.indexOf("### SVG-only rendering", start);
    const section = readme.slice(start, end);
    const copyDeclaration = section.indexOf("const copy = {");
    const renderCall = section.indexOf("await og.render(copy)");

    expect(copyDeclaration).toBeGreaterThanOrEqual(0);
    expect(renderCall).toBeGreaterThan(copyDeclaration);
  });
});

/**
 * A fenced block whose first line is `// <path>` quotes that file. The path is
 * relative to `base`, so a guide can show readers the path they will use.
 */
function quotedFiles(markdown: string, base: string) {
  return [...markdown.matchAll(/```[a-z]+\n\/\/ ([^\n ]+\.[a-z]+)\n([\s\S]*?)\n```/g)]
    .map((match) => ({ file: path.posix.join(base, match[1]!), block: `// ${match[1]}\n${match[2]}` }))
    .filter(({ file }) => file.startsWith("examples/") && existsSync(path.join(root, file)));
}

describe("code quoted from the type-checked examples", () => {
  it.each([
    ["docs/static-next-site.md", "examples/next-static-site", 10],
    ["docs/testing.md", "examples/next-static-site", 2],
    ["docs/recipes.md", "", 5],
    ["docs/getting-started.md", "examples/getting-started", 5],
  ])("%s matches its example files", async (doc, base, count) => {
    const quoted = quotedFiles(await read(doc), base);
    expect(quoted).toHaveLength(count);
    for (const { file, block } of quoted) {
      expect(block, file).toBe((await read(file)).trimEnd());
    }
  });
});

describe("plate reference", () => {
  const definition = {
    alt: () => "",
    fonts: () => [],
    component: () => null,
    variants: { square: { size: { width: 10, height: 10 } } },
  };

  it.each([
    ["createSvgOg", createSvgOg],
    ["createNodeOg", createNodeOg],
    ["createEdgeOg", createEdgeOg],
    ["createNextOg", createNextOg],
  ] as const)("lists every member %s returns", async (name, factory) => {
    const reference = await read("docs/plate.md");
    const header = reference.split("\n").find((line) => line.startsWith("| Member |"))!;
    const column = header.split("|").findIndex((cell) => cell.includes(`\`${name}\``));
    const rows = reference.split("\n").filter((line) => line.startsWith("| `"));
    const table = rows.filter((row) => /\| (Yes)? *\|/.test(row) && row.split("|").length === header.split("|").length);

    const documented = table
      .filter((row) => row.split("|")[column]!.trim() === "Yes")
      .flatMap((row) => [...row.split("|")[1]!.matchAll(/`(\w+)`/g)].map((match) => match[1]!));

    const plate = (factory as (value: typeof definition) => object)(definition);
    expect(documented.sort()).toEqual(Object.keys(plate).sort());
  });
});

describe("links between guides", () => {
  const slug = (heading: string) =>
    heading
      .toLowerCase()
      .replace(/[`*]/g, "")
      .replace(/[^\w\- ]/g, "")
      .replace(/ /g, "-");

  it("resolve to a file and a heading that exist", async () => {
    const docs = (await readdir(path.join(root, "docs"))).map((name) => `docs/${name}`);
    const broken: string[] = [];

    for (const doc of ["README.md", ...docs]) {
      const prose = (await read(doc)).replace(/```[\s\S]*?```/g, "");
      for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^[a-z]+:/.test(target!)) continue;
        const [file, anchor] = target!.split("#");
        const resolved = file ? path.posix.join(path.posix.dirname(doc), file) : doc;
        if (!existsSync(path.join(root, resolved))) {
          broken.push(`${doc}: ${target}`);
          continue;
        }
        if (!anchor || !resolved.endsWith(".md")) continue;
        const headings = (await read(resolved)).replace(/```[\s\S]*?```/g, "").match(/^#{1,6} .+$/gm) ?? [];
        if (!headings.some((heading) => slug(heading.replace(/^#+ /, "")) === anchor)) {
          broken.push(`${doc}: ${target}`);
        }
      }
    }

    expect(broken).toEqual([]);
  });
});

describe("integration guides", () => {
  const guides = ["astro.md", "sveltekit.md", "react-router.md", "express.md", "other-servers.md"];
  const levels = ["Hosted-certified", "Locally certified", "Runtime-certified", "Recipe", "Not supported"];
  const sections = [
    /^Contents$/,
    /^Requirements$/,
    /^1\. Define the plate$/,
    /^2\. (Serve|Render) the image$/,
    /^3\. Point the page at its card$/,
    /^4\. Deploy and check$/,
    /^Pitfalls$/,
    /^Official references$/,
  ];

  it.each(guides)("docs/%s follows the template in CONTRIBUTING.md", async (guide) => {
    const markdown = (await read(`docs/${guide}`)).replace(/```[\s\S]*?```/g, "");
    const lines = markdown.split("\n");

    expect(lines.filter((line) => line.startsWith("# ")), "one H1, first").toHaveLength(1);
    expect(lines[0]).toMatch(/^# /);

    const status = lines.find((line) => line.startsWith("> **Status:"));
    expect(status, "status line").toBeDefined();
    expect(levels.some((level) => status!.startsWith(`> **Status: ${level}.**`)), status).toBe(true);

    const h2 = lines.filter((line) => line.startsWith("## ")).map((line) => line.slice(3));
    expect(h2).toHaveLength(sections.length);
    h2.forEach((heading, index) => expect(heading).toMatch(sections[index]!));

    const contents = markdown.slice(markdown.indexOf("## Contents"), markdown.indexOf("## Requirements"));
    for (const heading of h2.slice(1)) {
      const anchor = heading.toLowerCase().replace(/[`*]/g, "").replace(/[^\w\- ]/g, "").replace(/ /g, "-");
      expect(contents).toContain(`(#${anchor})`);
    }

    const source = await read(`docs/${guide}`);
    expect(source, "pages import the renderer-free contract").toContain('import { definePlate } from "metaplate";');
    expect(source, "post-deploy check").toContain("metaplate verify-url");
  });

  it("are each listed in docs/integrations.md", async () => {
    const index = await read("docs/integrations.md");
    for (const guide of guides) expect(index).toContain(`](${guide})`);
  });
});
