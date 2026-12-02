# Contributing to Metaplate

Thanks for helping improve Metaplate. The project is a small TypeScript library
with framework-neutral entry points and optional adapters. Keep changes focused,
preserve that separation, and include the reason behind a change as well as the
implementation.

## Reporting issues

Use the GitHub issue forms for bugs and feature requests. A useful bug report
includes the Metaplate version, Node.js version, operating system, package
manager, framework or runtime, affected entry point, and a minimal reproduction.

Do not report vulnerabilities in a public issue. Follow [SECURITY.md](SECURITY.md)
instead.

## Development

Metaplate requires Node.js 20 or newer. The full local gate needs Node.js
22.23.4 or newer (CI runs it on Node 24) because the packed-package fixtures
build real Astro 7.4 and React Router 8 apps, which set that floor. Install the
locked dependency tree:

```sh
npm ci
```

Run the full local gate before opening a pull request:

```sh
npm run check
npm run check:package
```

`npm run check` lints, scans for duplicated code, verifies the dependency
inventory and Socket dispositions, verifies the deployment evidence manifest,
validates the release notes for the current version, type-checks the sources and
examples, tests, builds, and inspects the npm package contents. `npm run check:package` goes further: it creates the tarball, checks
that every declared export is present, and installs it into temporary
consumers. The lean consumer imports every framework-neutral entry point, proves
that no optional renderer peer was pulled in, and confirms the install guidance
a peer-less render reports. The standalone consumer installs the renderer peers
and renders real PNG bytes. It then builds and serves Next.js (static export and
`next start`), Astro (static and `@astrojs/node`), React Router, SvelteKit,
Express, and an edge fixture from the same tarball, and fetches their images.

CI also runs `scripts/package/verify-runtime.mjs` on Bun and Deno against the
packed tarball (`Runtime smoke / bun` and `Runtime smoke / deno`, both required
checks). To run it locally:

```sh
npm run build
node scripts/package/prepare-runtime-consumer.mjs <consumer-dir>
cd <consumer-dir>
bun verify-runtime.mjs --expect-runtime=bun --expect-version=<version>
deno run --allow-all --no-lock verify-runtime.mjs --expect-runtime=deno --expect-version=<version>
```

Useful individual commands are:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run check:dependencies
npm run check:deployment
npm run check:workflows
```

`npm run check:workflows` requires every GitHub Actions `uses:` reference to
be pinned to a full commit SHA with a version comment, and every `npm ci` to
run with `--ignore-scripts`.

## Repository layout

- `src/*.ts` at the top level are the public entry points, one per package
  export (`index.ts` is `metaplate`, `node.ts` is `metaplate/node`, and so
  on). They only re-export; `tsup.config.ts` builds each to `dist/<name>.js`.
- The implementation lives in domain folders under `src/`:
  - `core/`: social image descriptors, sizes and paths, peer loading, and
    shared helpers;
  - `render/`: plates, the Satori and Resvg pipelines, guards, the render
    cache, and render files;
  - `metadata/`: meta tags, page tags, X cards, JSON-LD, Adaptive Cards, and
    image URL versioning and signing;
  - `fonts/`: font, language-font, and emoji loaders;
  - `image/`: image inspection, PNG checks, and image assets;
  - `verify/`: compatibility rules, image and page verification, remote
    fetching, and crawler checks;
  - `preview/`: the `metaplate preview` server and page;
  - `cli/`: the `metaplate` command (`cli/main.ts` builds to `dist/cli.js`).
- `tests/` mirrors those folders. `tests/repo/` covers the repository tooling,
  `tests/helpers/` holds shared test code, and `tests/fixtures/` holds data.
- `scripts/` groups the tooling by purpose: `package/` (tarball and consumer
  checks), `release/` (release notes, checks, and evidence), `supply-chain/`
  (dependency inventory, Socket dispositions, and workflow policy), and
  `lib/` (shared helpers).
- `examples/api/` holds single-file API examples, and `examples/astro`,
  `examples/next-app`, `examples/next-static-site`, `examples/getting-started`, and
  `examples/hosted` are full apps. The code blocks in `docs/static-next-site.md`,
  `docs/testing.md`, `docs/recipes.md`, and `docs/getting-started.md` that start with a file's path must match that example file;
  `tests/repo/documentation.test.ts` checks them.

## Design constraints

- The root entry point stays framework-neutral. Do not make consumers load
  Next.js, React, Satori, or Resvg merely to construct metadata.
- `next` and `@resvg/resvg-wasm` are the optional peer dependencies: only
  `metaplate/next` needs Next, and only `metaplate/edge` needs the Wasm
  renderer. `react`, `satori`, and `@resvg/resvg-js` are required peers that
  the standalone renderer still imports on first use, so a lean install stays
  importable. Test behavior both with and without the renderer peers when
  changing package boundaries.
- Public APIs need type coverage, behavior tests, and documentation: a README
  summary and the relevant `docs/` guide.
- `examples/` is documentation that compiles. It type-checks against `src/`
  through `tsconfig.examples.json`, so renaming or resigning a public export
  breaks the example rather than the consumer who copied it.
- Do not commit `dist/`, coverage output, logs, `node_modules/`, or `.tgz`
  package archives.
- Keep Node.js 20 compatibility. CI also exercises current LTS lines and the
  platform-specific Resvg package on Linux, macOS, and Windows.

## Documentation conventions

`docs/` ships in the npm package, so every guide is written for someone using
Metaplate, not for someone working on it. Repository process belongs here.

### Kinds of page

| Kind | Examples | Shape |
| --- | --- | --- |
| Tutorial | `getting-started.md` | The mental model (copy, plate, contract, route), where files go, build time or request time, then one card from install to post-deploy check. Its code blocks are `examples/getting-started` |
| Integration guide | `astro.md`, `sveltekit.md`, `react-router.md`, `express.md`, `other-servers.md` | The fixed template below, enforced by `tests/repo/documentation.test.ts` |
| Walkthrough | `static-next-site.md`, `cloudflare-next.md` | Numbered steps from the first file to the post-deploy check, backed by a type-checked example |
| Topic guide | `rendering.md`, `metadata.md`, `fonts.md` | Task-ordered sections, each answering one "how do I" question |
| Reference | `plate.md`, `api.md`, `support.md` | Tables; complete rather than narrative |

`docs/integrations.md` is the index of every framework and host. A new
integration guide gets a row there, and a framework without one is named in
its "Not yet covered" line.

### The integration guide template

Each integration guide has, in this order:

1. `# <Framework>` as the only H1.
2. A status line, `> **Status: <level>.** <evidence in one or two sentences>`,
   where the level is one of the [status levels](docs/support.md#status-levels):
   Hosted-certified, Locally certified, Runtime-certified, Recipe, or Not
   supported. Claim the level `docs/support.md` and
   `deployment-evidence.json` back, never a higher one. A guide written from
   upstream documentation without a fixture in the release gate is a Recipe.
3. One paragraph on how the framework's route shape maps to a plate member.
4. `## Contents`, linking every H2.
5. `## Requirements`: versions as tested, the runtime, the entry point, and
   the install command.
6. `## 1. Define the plate`: a `definePlate` contract in `card.ts` that pages
   import, and the renderer plate in a server-only module that only image
   routes import. Use the framework's server-only convention (`$lib/server`,
   `.server` modules) where it has one.
7. `## 2. <Serve or render> the image`: the route, at the path
   `card.metadata` names.
8. `## 3. Point the page at its card`: `card.metadata` with the same route and
   copy as the image route, through `socialMetaTags` or `socialMetaHtml`.
9. `## 4. Deploy and check`: the build and start commands, then
   `metaplate verify-url` and `metaplate verify-page`.
10. `## Pitfalls`: failures specific to this framework, each a bold lead and a
    fix. Always cover edge runtimes and request-controlled copy.
11. `## Official references`: upstream links for every framework API the guide
    uses.

### Writing rules

- **Code first, then why.** Each step opens with a sentence of intent and
  shows a complete block; explain after it, not before.
- **Path comments.** A block that is a file starts with `// <path>` (or the
  language's comment). When the file exists under `examples/`, the block must
  match it exactly, and the test that checks it lists the guide.
- **One plate per guide.** Reuse the same `Copy` type, `titleFor` bound, and
  `og-image.png` image path across guides so readers moving between frameworks
  see only what changed.
- **Bound request input.** Every example that reads a route param bounds its
  length before it reaches the plate.
- **Links.** Link between guides with relative paths and heading anchors; the
  link test fails on a missing file or heading. Link upstream docs, not blog
  posts.
- **Plain voice.** Second person, present tense, active voice. Name the thing
  that fails and what to do, not that something "may cause issues".

## Hosted deployment evidence

`deployment-evidence.json` records every deployment route and its status, and
`npm run check:deployment` validates it. A route is `certified` only from a
real, dated deployment of the packed tarball: the fixture under
`examples/hosted/` must be the exact source deployed, and the raw outputs go in
`.planning/hosted-evidence/`. Check each deployed image with
`metaplate verify-url`, record the response headers, and decode the image to
confirm it is not uniform, using at least one title short enough to fit on one
line. Each fixture's README explains how to redeploy it.

## Dependencies and supply chain

Dependabot opens weekly npm and GitHub Actions updates. Production dependency
updates receive closer review because they become part of the consumer-facing
runtime. Workflow actions are pinned to immutable commit SHAs; update the SHA
and its trailing version comment together. Temporary compatibility ignores are
documented in `.github/dependabot.yml` and should be removed as soon as the
blocking peer dependency supports the newer release.

Install lifecycle scripts are disabled in CI and release verification because
this repository does not require them. A dependency that begins requiring a
script needs an explicit review before that policy changes. The dependency
inventory command classifies lockfile packages by published/runtime reachability,
native-code indicators, install scripts, and non-registry resolutions so Socket
alerts can be triaged without treating expected native rendering packages as
automatic malware findings.

## Releases

Maintainers cut releases; [RELEASING.md](RELEASING.md) is the procedure, from
the version bump and release notes through the evidence gates and the
publish workflow.

## Pull requests and commits

Explain what changed, why it changed, and what you ran. Add tests for behavior
changes, and update the README summary and the relevant `docs/` guide for
public API changes. Focused commits with
conventional subjects such as `fix:`, `feat:`, `docs:`, `test:`, `build:`, or
`ci:` keep release history readable.
