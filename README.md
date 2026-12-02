<p align="center">
  <img src="https://raw.githubusercontent.com/freeknet/.github/main/brand/social/metaplate.png" alt="$ metaplate: Composable, framework-neutral Open Graph image tooling for TypeScript" width="100%">
</p>

# Metaplate

[![CI](https://github.com/freeknet/metaplate/actions/workflows/ci.yml/badge.svg)](https://github.com/freeknet/metaplate/actions/workflows/ci.yml)
[![CodeQL](https://github.com/freeknet/metaplate/actions/workflows/codeql.yml/badge.svg)](https://github.com/freeknet/metaplate/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/metaplate)](https://www.npmjs.com/package/metaplate)
[![Socket Badge](https://badge.socket.dev/npm/package/metaplate/0.9.0)](https://socket.dev/npm/package/metaplate/overview/0.9.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Composable, framework-neutral Open Graph image tooling for TypeScript.

Define your social images once. Render, serve, and publish them consistently across your TypeScript app.

Metaplate turns a single branded JSX plate into the complete Open Graph image pipeline. Use the same definition to render SVG or raster images in several sizes, serve them from Node-compatible or edge routes, generate matching Open Graph and X metadata, emit the `<meta>` tags, manage fonts, produce predictable image URLs, and verify the files you ship, locally or at a deployed URL.

The same metadata also produces Open Graph video and audio tags, X player and app cards, Schema.org `ImageObject` JSON-LD, and Adaptive Cards for Teams, Slack, and Discord previews.

It works with plain Node, static build scripts, Next.js, Astro, React Router, SvelteKit, Express, Bun, and Deno, and on Deno-based edges such as Netlify Edge Functions and Deno Deploy, without tying your image design to a single framework.

## Contents

- [Install](#install)
  - [Dependency behavior](#dependency-behavior)
- [Quick start](#quick-start)
- [Where to go next](#where-to-go-next)
- [Guides](#guides)
  - [Rendering and routes](#rendering-and-routes)
  - [Static files with `metaplate render`](#static-files-with-metaplate-render)
  - [Live preview with `metaplate preview`](#live-preview-with-metaplate-preview)
  - [Signed image routes](#signed-image-routes)
  - [Framework and runtime support](#framework-and-runtime-support)
  - [Edge runtimes](#edge-runtimes)
  - [Next.js](#nextjs)
  - [Square and landscape variants](#square-and-landscape-variants)
  - [Metadata and meta tags](#metadata-and-meta-tags)
  - [X player and app cards](#x-player-and-app-cards)
  - [Social compatibility profiles](#social-compatibility-profiles)
  - [Teams, Slack, and Discord previews](#teams-slack-and-discord-previews)
  - [Schema.org image metadata](#schemaorg-image-metadata)
  - [Fonts](#fonts)
  - [Emoji](#emoji)
  - [Verifying images](#verifying-images)
  - [Deployment routes](#deployment-routes)
- [Entry points](#entry-points)
- [License](#license)

## Install

One command installs Metaplate's complete framework-neutral renderer stack:

```sh
npm install metaplate
```

Metaplate needs Node.js 20 or newer. With npm 7+ (and pnpm 8+), that also
installs compatible versions of `satori`, `@resvg/resvg-js`, and `react`
automatically, deduplicated against compatible versions already in the
application. Package managers that do not install peers, such as Yarn, need
them added explicitly:

```sh
yarn add metaplate satori @resvg/resvg-js react
```

### Dependency behavior

`next` and `@resvg/resvg-wasm` are the optional peers: Next applications
already own their framework version, non-Next applications should not download
it, and only `metaplate/edge` needs the WebAssembly renderer. The
renderer peers are bounded to the release-tested major/minor lines instead of
silently accepting unknown breaking releases.

Dependencies load only when their entry point renders, so importing metadata
helpers does not initialize Satori or Resvg's native binding. Plain
`{ type, props }` authoring also remains independent of React APIs and React
types; the React runtime is included by the install so JSX works immediately.

`metaplate/next` no longer re-exports `ImageResponse`. Import it from `next/og`
directly if a plate needs it:

```ts
import { ImageResponse } from "next/og";
```

## Quick start

A social card is two halves that must agree: an image at a URL, and `<meta>`
tags in each page that name that URL. Link previews in Slack, X, LinkedIn, and
iMessage download the page, read the tags, then download the image. Metaplate
builds both halves from one definition. New to it? [Getting started](docs/getting-started.md)
explains each piece, where it goes, and when the image is drawn.

**1. Say what each card contains and where it lives.** Pages import this file;
it loads no renderer.

```ts
// src/lib/card.ts
import { definePlate } from "metaplate";

export type Copy = { title: string };

export const card = definePlate({
  alt: (copy: Copy) => `${copy.title} social card`,
  imagePath: "og-image.png",
  origin: "https://example.com",
});
```

**2. Design the card.** The component draws the image on the server or during
the build, never in a browser. It is Satori JSX, not DOM: inline styles,
flexbox, and only the fonts you load (see
[plate constraints](docs/rendering.md#plate-constraints)).

```tsx
// src/lib/og.tsx
import { fontsourceFontLoader } from "metaplate/fonts";
import { createNodeOg } from "metaplate/node";
import { card, type Copy } from "./card";

export const og = createNodeOg({
  ...card,
  fonts: fontsourceFontLoader([{ font: "inter", weight: 700 }]),
  component: (copy: Copy) => (
    <div
      style={{
        boxSizing: "border-box",
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        padding: 72,
        background: "#111",
        color: "#fff",
        fontFamily: "Inter",
        fontWeight: 700,
        fontSize: 72,
      }}
    >
      {copy.title}
    </div>
  ),
});
```

**3. Draw the images.** During the build, list each page and its copy in a
[render module](docs/render-cli.md#a-render-module) and write real files into
`public/`; [`metaplate preview`](docs/preview.md) shows the same module live
while you design. For pages that exist only at run time, serve the plate from a
route instead, such as `export const GET = og.handlerFrom(...)`
([Integrations](docs/integrations.md)).

```sh
npx tsx scripts/render-cards.mts
```

That script is two lines that run `metaplate render --out public` on
`src/lib/cards.render.tsx` under `tsx`, because Node cannot load JSX on its own;
[Write the image files](docs/getting-started.md#5-write-the-image-files) shows
it and the render module. A plate written as plain objects in a `.mjs` file
runs directly: `npx metaplate render cards.render.mjs --out public`.

**4. Point each page at its card.** The contract gives the tags for a route and
copy, which your framework puts in the page's `<head>`:

```ts
import { socialMetaTags } from "metaplate";

const tags = socialMetaTags(card.metadata("/blog/launch", { title: "We launched" }));
// [{ property: "og:image", content: "https://example.com/blog/launch/og-image.png" }, ...]
```

**5. Check what a crawler sees** once it is deployed:

```sh
npx metaplate verify-page https://example.com/blog/launch
```

## Where to go next

- **First time?** [Getting started](docs/getting-started.md) explains copy,
  plates, and contracts, where each file goes, and whether to draw cards at
  build time or per request, then walks through a first card to deploy.
- **Using a particular framework or host?** [Integrations](docs/integrations.md)
  has one guide each for Next.js, Astro, SvelteKit, React Router, Express, Hono,
  Fastify, Bun, Deno, and the hosts, all in the same shape and each with its
  support status.
- **A static Next.js site?** [Static Next.js sites](docs/static-next-site.md) takes
  you from the first file to the post-deploy check, with a complete, type-checked
  [example](https://github.com/freeknet/metaplate/tree/main/examples/next-static-site).
- **Next.js on Cloudflare Workers?** [Next.js on Cloudflare Workers](docs/cloudflare-next.md)
  renders the cards before an OpenNext build and keeps the renderer out of the
  Worker with a `definePlate` contract.
- **A particular design?** [Card recipes](docs/recipes.md) covers text beside a
  photograph, long titles, several fonts, one card per record, and more.
- **Making sure a card never ships broken?** [Testing your cards](docs/testing.md)
  shows which check catches what, including an offline audit of a whole export.
- **On an older version?** [Upgrading](docs/upgrading.md) lists each breaking change
  and how to compare your cards before and after.
- **Looking up an option or method?** The [plate reference](docs/plate.md) lists them
  all, and the [API reference](docs/api.md) lists every export.

## Guides

Each guide below is a summary; the linked page has the full reference.

### Rendering and routes

`render` returns PNG by default, and an `output` encoder produces JPEG, WebP,
or anything else from the same raw pixels. `handler` and `handlerFrom` plug
into Fetch-based routes in Next.js, Astro, React Router, and SvelteKit, and
`render` feeds Express or a build script. `plate.cached()` renders each
distinct copy once, keyed by the plate's design and the copy, answers
`If-None-Match` with `304 Not Modified`, and keeps a signed route signed. Plates are Satori layouts, not DOM,
so read the plate constraints before designing one. Opt-in render `guards`
fail or report a card with text no font covers, text in a font family, weight,
or style that was never loaded, text laid out off the canvas or outside the
crop-safe area, overlapping text, or (Node and edge) a single-color image,
instead of shipping it; they are off
by default and unavailable through `metaplate/next`.
[Rendering guide](docs/rendering.md)

### Static files with `metaplate render`

`metaplate render` renders a whole site's cards for static hosting. It loads a
module whose default export is `{ plate, pages: [{ route, copy }] }`, writes
every page at every size to the path its metadata URL names, verifies each
file, and records them in a checksummed manifest. `--target` also fails a card
that breaks a platform's rules, such as WhatsApp's 600 KB limit. `--incremental`
re-renders only the pages whose copy, plate, installed renderer, or image files
changed: files read through `metaplate/assets` are tracked per card, and a
plate's `inputs` option lists the ones it reads with `fs`.

```sh
npx metaplate render og.render.mjs --out public
```

[Render CLI guide](docs/render-cli.md)

### Live preview with `metaplate preview`

`metaplate preview` serves a local gallery of the same render module: every
page at every size with its metadata and `--target` checks, a switch for
Satori's layout debug boxes, and 1.91:1, 2:1, and 1:1 crop overlays. Saving
the module, a local file it imports, or an image file a card draws reloads every
open gallery.

```sh
npx metaplate preview og.render.mjs
```

[Preview guide](docs/preview.md)

### Signed image routes

A dynamic image route can refuse every URL your pages did not emit.
`plate.signedMetadata(route, copy, { secret })` signs each image URL with
HMAC-SHA-256 as an extra path segment, and
`plate.handlerFrom(resolve, { signed: { secret } })` answers an unsigned or
tampered path with 403 before resolving copy or rendering. It runs on Web
Crypto in Node and on the edge, supports secret rotation, and is opt-in;
static files need none of it.
[Signed routes guide](docs/signed-routes.md)

### Framework and runtime support

Every supported framework and runtime is listed with the official reference
it follows and the release evidence behind it, from packed-tarball fixtures to
dated hosted deployments. Step-by-step guides for each one start from
[Integrations](docs/integrations.md).
[Support matrix](docs/support.md)

### Edge runtimes

`metaplate/edge` renders the same plates through `@resvg/resvg-wasm` with no
Node built-ins. It runs on Deno-based edges such as Netlify Edge Functions and
Deno Deploy, and not on Cloudflare Workers or Vercel Edge, which forbid the
run-time WebAssembly compilation Satori needs.
[Edge guide](docs/edge.md)

The experimental `metaplate/takumi` renders the same plates with Takumi instead
of Satori and Resvg. Takumi's precompiled Wasm runs on Cloudflare Workers.
[Takumi guide](docs/takumi.md)

### Next.js

`metaplate/next` renders through Next's own `next/og` pipeline and keeps the
same route and metadata pattern. The guide also covers static export with
`basePath` and JPEG or WebP cards through the Node renderer.
[Next.js guide](docs/nextjs.md)

### Square and landscape variants

One plate can declare `variants` such as a 1080x1080 square beside the
1200x630 card. The component receives `{ variant, size }` and lays out each
size itself, and `plate.variant(name)` gives the full plate API for one size.
[Variants guide](docs/variants.md)

### Metadata and meta tags

The root `metaplate` entry builds Open Graph and X metadata with no renderer
or framework, including per-channel images and Open Graph video and audio.
`socialMetaTags` and `socialMetaHtml` emit the `<meta>` tags for pages that
write their own `<head>`, including validated `og:locale`, `article:`, and
Discord accent-color and timestamp tags. An opt-in `version`, or a plate's
`version: "copy"`, adds a `?v=` token to published image URLs so crawlers that
cache images by URL fetch a changed card, while file paths stay unchanged.
[Metadata guide](docs/metadata.md)

### X player and app cards

`twitter.card` can be `"player"` or `"app"`, with the payload each one
requires checked against X's published rules. `nextTwitterMetadata` maps them
to Next.js metadata.
[X cards guide](docs/x-cards.md)

### Social compatibility profiles

`socialImageCompatibility` checks an image descriptor against each platform's
published preview rules, such as LinkedIn's minimum size, Discord's accepted
formats, or WhatsApp's 600 KB limit, without network requests. Platforms that
publish no rules, such as Instagram and Telegram, are reported as unknown.
[Profiles guide](docs/compatibility.md)

### Teams, Slack, and Discord previews

Chat clients build link previews from the same meta tags, so no app is needed.
For bots and webhooks, `socialImageAdaptiveCard` builds an Adaptive Card from
the same metadata.
[Chat previews guide](docs/adaptive-cards.md)

### Schema.org image metadata

`socialImageJsonLd` describes the same images as a schema.org `ImageObject`
in JSON-LD, and `socialImageJsonLdScript` serializes it safely for a
`<script>` tag.
[JSON-LD guide](docs/json-ld.md)

### Fonts

Satori needs the bytes of every face it renders. Loaders read them from
project files, Fontsource, other npm packages, or bytes you supply, and
memoize one copy for every render. The `languageFonts` plate option draws
Japanese, Arabic, Hebrew, and other scripts the plate's fonts lack, offline:
`fontsourceLanguageFontLoader` reads only the Noto subset files the copy needs
from installed Fontsource packages.
[Fonts guide](docs/fonts.md#other-scripts)

### Emoji

The `emoji` plate option draws emoji as images instead of missing-glyph boxes.
`packageEmojiLoader` from `metaplate/fonts` reads them offline from a set the
application installs, such as `@twemoji/svg`, and `emojiLoader` from
`metaplate/emoji` takes any source, including your own origin on an edge
runtime. Metaplate bundles no artwork; the guide covers each set's license.
[Emoji guide](docs/emoji.md)

### Verifying images

`metaplate verify` checks generated files for dimensions, format, structure,
and platform rules, and `metaplate verify-url` runs the same checks on a
deployed URL under a hardened fetch policy. `metaplate verify-page` audits a
whole page: it reads the page's `og:image`, `twitter:card`, `twitter:image`,
and JSON-LD images and verifies every image they name. `verify` takes files,
directories, and globs, and `--require-content` decodes PNG and JPEG and fails
an image whose every pixel is the same color. `--baseline DIR` compares each
card with a saved copy and fails one that changed, with a side-by-side diff
image, so a Satori or font upgrade cannot change cards unnoticed. `runCli`
from `metaplate/cli` runs any command from a script without a shell. In code,
`verifySocialImage` checks bytes against their published descriptor, and its
`checkUrl: false` skips the HTTPS rule for a local or CI build that is never
crawled.
[Verification guide](docs/verification.md) and
[page audit guide](docs/verify-page.md)

### Deployment routes

Use a real `.png` or `.jpg` file on static hosts, the provider's Node runtime
for `metaplate/node`, and `metaplate/edge` on Deno-based edges. Hosted
certifications cover Vercel Functions, Next.js on Vercel, Netlify Functions,
Netlify Edge Functions, and Deno Deploy, each from a dated deployment whose
sources are in [`examples/hosted`](https://github.com/freeknet/metaplate/tree/main/examples/hosted). The current status of
every route is in [`deployment-evidence.json`](https://github.com/freeknet/metaplate/blob/main/deployment-evidence.json).
[Deployment guide](docs/deployment.md)

## Entry points

- `metaplate` — framework-free paths, dimensions, Open Graph and X metadata
  (including video and audio, and X player and app cards), cache-busting
  image URL versions (`socialImageVersion`), renderer-free plate contracts
  (`definePlate`), `<meta>` tag serialization, Schema.org JSON-LD, Adaptive Cards, social compatibility
  profiles, and byte-level social image verification.
- `metaplate/render` — Satori-based SVG generation, with every render guard
  that reads the layout (`RenderGuardError`). Satori is
  installed automatically.
- `metaplate/node` — SVG, PNG, raw pixels, and any format a supplied encoder
  produces, plus Fetch API responses, with every render guard including
  `blank`. Satori and Resvg are installed automatically. Also the hardened
  remote fetcher behind `verify-url` and `verify-page` (`fetchRemoteImage`,
  `verifyRemoteImage`, `verifyRemotePage`, `extractPageSocialMetadata`).
- `metaplate/edge` — PNG, raw pixels, and Fetch API responses (with every
  render guard) through `@resvg/resvg-wasm` for Deno-based edges such as
  Netlify Edge Functions, and other runtimes that allow run-time Wasm
  compilation; not Cloudflare Workers. No Node built-ins. Needs
  `@resvg/resvg-wasm` and the caller-supplied
  `@resvg/resvg-wasm/index_bg.wasm` and `satori/layout.wasm` modules.
- `metaplate/takumi` (experimental) — PNG, raw pixels, and Fetch API responses
  drawn by Takumi, including on Cloudflare Workers, with every render guard
  except `avoid`. Needs `takumi-js`.
- `metaplate/next` — native Next.js `ImageResponse` adapter,
  `nextTwitterMetadata` for X player and app cards in Next metadata, and
  `nextPageMetadata`/`nextPageViewport` for page-level tags. Needs `next`.
- `metaplate/font-data` — runtime-neutral normalization and memoization for
  application/framework-provided bytes, and `languageFontLoader` for
  per-language fallback fonts from any byte source. No peers or Node
  built-ins.
- `metaplate/fonts` — project-file, Fontsource, generic npm-package, and
  application-byte font loading, per-language fallback fonts from installed
  Fontsource packages (`fontsourceLanguageFontLoader`), plus installed emoji
  packages (`packageEmojiLoader`), for Node-compatible runtimes. No peers.
- `metaplate/emoji` — runtime-neutral emoji images for the `emoji` plate
  option (`emojiLoader`, `twemojiName`). No peers or Node built-ins; the
  installed-package reader, `packageEmojiLoader`, is in `metaplate/fonts`.
- `metaplate/png` — PNG header inspection and dimension verification. No peers.
- `metaplate/image` — dimension and structural verification for SVG, PNG,
  JPEG, WebP, and GIF, `imageAsset`/`imageAssetLoader` for embedding
  checked image bytes in a plate, and `fetchImageLoader` for remote images
  fetched only from allowlisted origins on any runtime with `fetch`,
  Cloudflare Workers included. No peers or Node built-ins.
- `metaplate/assets` — Node readers for plate images: project files
  (`readImageAsset`, `fileImageLoader`) and remote images fetched only
  from allowlisted origins (`remoteImageLoader`). No renderer peers.
- `metaplate/cli` — `runCli(args)` runs any `metaplate` command in-process
  and resolves to its exit code, for build scripts that would otherwise
  spawn the binary through a shell.

[API reference](docs/api.md) lists every export by entry point, with the
guide for each and the constants no guide covers.

## License

MIT
