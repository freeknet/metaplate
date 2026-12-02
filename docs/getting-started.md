# Getting started

When someone shares a link to your site in Slack, on X, LinkedIn, or
iMessage, the app shows a preview with an image: the *social card*. This guide
explains what Metaplate needs from you to make those cards, where each piece
goes in a project, and when the image is actually drawn. It ends with a first
card you can see in a browser and deploy.

## Contents

- [How a card reaches a preview](#how-a-card-reaches-a-preview)
- [The words this documentation uses](#the-words-this-documentation-uses)
- [Where the files go](#where-the-files-go)
- [When the image is drawn](#when-the-image-is-drawn)
- [Your first card](#your-first-card)
  - [1. Install](#1-install)
  - [2. Say what each card contains](#2-say-what-each-card-contains)
  - [3. Design the card](#3-design-the-card)
  - [4. Look at it](#4-look-at-it)
  - [5. Write the image files](#5-write-the-image-files)
  - [6. Point each page at its card](#6-point-each-page-at-its-card)
  - [7. Check it after you deploy](#7-check-it-after-you-deploy)
- [Where to go next](#where-to-go-next)

## How a card reaches a preview

A social card is two things that must agree: an image at a URL, and `<meta>`
tags in the page's HTML that name that URL. Nothing in your site ever displays
the image. A crawler does this:

1. Someone pastes `https://example.com/blog/launch` into a chat.
2. The chat app's crawler downloads that page's HTML and reads its `<meta>`
   tags, such as `og:image` = `https://example.com/blog/launch/og-image.png`.
3. The crawler downloads that image URL and shows it in the preview.

Most broken previews are the two halves disagreeing: the tag names a file that
was never written, or an image at the wrong size or format. Metaplate builds
both halves from one definition, so the URL in the tag and the file at that
URL come from the same code.

## The words this documentation uses

| Word | What it is | You write it |
| --- | --- | --- |
| **Copy** | The data that changes from card to card: a title, perhaps a description or an author. A TypeScript type you choose, such as `{ title: string }`. | Once per page, usually from data you already have |
| **Component** | A function from copy to a layout: `(copy) => <div>...</div>`. It draws the card. It runs only on a server or during a build, never in a browser, and it is not a React component: no hooks, no state, no stylesheet, only inline styles. | Once per design |
| **Plate** | One card design: the component plus the fonts, size, and URL rule it needs. `createNodeOg({ ... })` makes one. A site usually has one plate, or one per kind of page. | Once per design |
| **Contract** | The part of a plate that decides URLs and tags, without the drawing. `definePlate({ ... })` makes one. Pages import it; it loads no renderer. | Once per design, shared by the plate |
| **Route** | A page's path, such as `/blog/launch`. The card for it lives at the route plus the plate's `imagePath`: `/blog/launch/og-image.png`. | Already in your site |
| **Render module** | A list of every page and its copy, for the `metaplate render` and `metaplate preview` commands. | Once per site |

## Where the files go

Metaplate has no required folder, but every guide uses this layout, and each
file exists for a reason:

```text
src/lib/
  card.ts            the contract: copy type, alt text, image URL rule
  og.tsx             the plate: the component and its fonts
  cards.render.tsx   the render module: every page and its copy
scripts/
  render-cards.mts   runs `metaplate render` on the render module
  preview-cards.mts  runs `metaplate preview` on the render module
```

- **`card.ts` is separate from `og.tsx`** because they reach different places.
  Your pages need the URL and tags, and in many frameworks page code is also
  sent to the browser. The drawing needs Satori, Resvg, and font files, which
  must stay on the server or in the build. Pages import `card.ts` only.
- **`cards.render.tsx` is separate from both** because it lists your content,
  which changes far more often than the design.
- **The scripts exist** only because Node cannot load `.tsx` on its own; they
  run the command under [`tsx`](https://www.npmjs.com/package/tsx). A plate
  written as plain objects needs none (see
  [Loading TypeScript and JSX](render-cli.md#loading-typescript-and-jsx)).

## When the image is drawn

The component runs at one of two moments. Choose by when you know the pages:

| Choose | When | How the image is served |
| --- | --- | --- |
| **During the build** (recommended) | You know every page when you build: a blog, docs, a marketing site, anything static. | `metaplate render` writes real `.png` files into `public/`, and any host serves them like other images. No server draws anything. |
| **On each request** | Pages are created after the build, or there are too many to draw ahead: user profiles, products from a live database. | An image route in your framework calls the plate when the crawler asks. You need a server that runs Node, Bun, or Deno. |

Build-time cards are faster, cheaper, cannot fail in production, and work on
every host, including static ones. Start there unless you know you need
request time; the plate is the same either way, so switching later means only
adding a route.

## Your first card

This builds a card at build time for two pages. Every framework can use it: the
only framework-specific part is step 6.

### 1. Install

```sh
npm install metaplate @fontsource/inter
npm install --save-dev tsx
```

The plate below is written in JSX, so `tsconfig.json` needs
`"jsx": "react-jsx"`; without it every render fails with
`React is not defined`. `metaplate` brings Satori, which lays out the card,
and Resvg, which turns it into a PNG. `@fontsource/inter` is the font file the card is drawn with: a
card can only use fonts you give it, because there is no browser to supply
one.

### 2. Say what each card contains

The contract names the copy type and decides each image's URL and alt text.
It imports only the root `metaplate` entry, so any page may import it:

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

- `alt` is the image's alternative text, read aloud by screen readers in the
  preview. It is derived from the copy so it always matches the picture.
- `imagePath` is the image's file name under each route. Give it a real
  extension: static hosts pick the `Content-Type` from it.
- `origin` makes the URLs absolute. Crawlers need `https://example.com/...`,
  not `/...`.

### 3. Design the card

The plate adds the drawing to the contract:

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

What each part is for:

- `...card` carries over the URL rule and alt text, so the plate and the pages
  can never disagree about where an image lives.
- `fonts` loads Inter Bold. `fontFamily` and `fontWeight` in the style must
  name a face you loaded, or the text falls back to another face silently.
- The root fills the card (1200x630 by default) with `width` and `height` of
  `100%`. `boxSizing: "border-box"` keeps the padding inside it; without it the
  box grows past the edges and the title can be drawn off the image.
- `display: "flex"` is required on any element with more than one child.
  Satori implements flexbox, not the whole of CSS; the
  [plate constraints](rendering.md#plate-constraints) list the differences.

For photos, logos, long titles, and brand colors, see
[Card recipes](recipes.md).

### 4. Look at it

The render module lists each page's route and copy:

```tsx
// src/lib/cards.render.tsx
import type { RenderJob, RenderModule } from "metaplate/node";
import type { Copy } from "./card";
import { og } from "./og";

const job = {
  plate: og,
  pages: [
    { route: "/", copy: { title: "Example" } },
    { route: "/blog/launch", copy: { title: "We launched" } },
  ],
} satisfies RenderJob<Copy>;

export default [job] satisfies RenderModule;
```

On a real site, build `pages` from the data your pages already use (posts,
products, a CMS) so a new page gets a card without anyone remembering to add
one. The module may export an async function for that.

Then a script runs the preview gallery under `tsx`:

```ts
// scripts/preview-cards.mts
import { runCli } from "metaplate/cli";

process.exit(await runCli(["preview", "src/lib/cards.render.tsx"]));
```

```sh
npx tsx scripts/preview-cards.mts
```

Open the printed address. Each card is shown at its real size with its URL and
alt text, and saving any file reloads it. See [`metaplate preview`](preview.md) for crop overlays
and layout debug boxes.

### 5. Write the image files

The same module, rendered into the folder your site publishes as-is
(`public/` in most frameworks):

```ts
// scripts/render-cards.mts
import { runCli } from "metaplate/cli";

process.exit(await runCli(["render", "--out", "public", "src/lib/cards.render.tsx"]));
```

```json
{ "scripts": { "cards": "tsx scripts/render-cards.mts", "prebuild": "npm run cards" } }
```

`prebuild` runs it before every `npm run build`. It writes
`public/og-image.png` and `public/blog/launch/og-image.png`, checks that each
file is a real PNG at the advertised size, and fails the build if not. See
[`metaplate render`](render-cli.md) for incremental builds and platform checks.

### 6. Point each page at its card

Each page asks the contract for its metadata, with the same route and copy as
the render module, and puts the resulting tags in its `<head>`. How a page
adds tags is the one part that depends on your framework:

```ts
import { socialMetaTags } from "metaplate";
import { card } from "../lib/card";

const title = "We launched";
const tags = socialMetaTags(card.metadata("/blog/launch", { title }), {
  title,
  url: "https://example.com/blog/launch",
});
// [{ property: "og:image", content: "https://example.com/blog/launch/og-image.png" }, ...]
```

| Framework | Where the tags go |
| --- | --- |
| Next.js | Return `card.metadata(...)` from `generateMetadata` as `openGraph` and `twitter`; see [Static Next.js sites](static-next-site.md#5-point-each-page-at-its-card) |
| Astro | `{tags.map((tag) => <meta {...tag} />)}` in the page's `<head>`; see [Astro](astro.md#3-point-the-page-at-its-card) |
| SvelteKit | `{#each tags as tag}<meta {...tag} />{/each}` in `<svelte:head>`; see [SvelteKit](sveltekit.md#3-point-the-page-at-its-card) |
| React Router | Return `tags` from the route's `meta` export; see [React Router](react-router.md#3-point-the-page-at-its-card) |
| Plain HTML or a string template | `socialMetaHtml(...)` returns escaped `<meta>` elements; `metaplate render` can also [write them into the HTML file](render-cli.md#writing-tags-into-static-html) |

### 7. Check it after you deploy

```sh
npx metaplate verify-page https://example.com/blog/launch
```

[`verify-page`](verify-page.md) reads the page the way a crawler does, follows
its `og:image`, and reports a missing tag, a missing image, or one that breaks
a platform's limits. The chat apps cache previews for days, so check before
you share the link.

## Where to go next

- **Cards drawn on each request, or a specific framework or host:**
  [Integrations](integrations.md).
- **A particular design:** [Card recipes](recipes.md).
- **Square and other sizes for other platforms:** [Variants](variants.md).
- **Fonts for other languages, and emoji:** [Fonts](fonts.md) and [Emoji](emoji.md).
- **Tests that fail on a broken card:** [Testing your cards](testing.md).
- **Every option and method:** the [plate reference](plate.md).
