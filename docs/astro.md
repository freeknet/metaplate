# Astro

> **Status: Locally certified.** The release gate builds the packed tarball
> into an Astro 7 static site and into an `output: "server"` app on
> `@astrojs/node` 11, serves the built `entry.mjs` on Node 24, and verifies the
> images and page tags for two slugs. Hosted Astro adapters are not certified.
> [Evidence](support.md#runtime-and-dynamic-route-safety)

Astro endpoints are Web `Request`/`Response` handlers, so a plate's `handler`
and `handlerFrom` are the endpoint's `GET` with no wrapper. A prerendered
endpoint writes a real `.png` into `dist/`; an on-demand endpoint renders per
request on the Node adapter.

## Contents

- [Requirements](#requirements)
- [1. Define the plate](#1-define-the-plate)
- [2. Serve the image](#2-serve-the-image)
- [3. Point the page at its card](#3-point-the-page-at-its-card)
- [4. Deploy and check](#4-deploy-and-check)
- [Pitfalls](#pitfalls)
- [Official references](#official-references)

## Requirements

- Astro 7 on Node 20 or newer (Node 24 in the release gate).
- For on-demand rendering, [`@astrojs/node`](https://docs.astro.build/en/guides/integrations-guide/node/) 11.
  Static output needs no adapter.
- `metaplate/node`, which loads Resvg's native binding. It does not run on an
  edge adapter.

```sh
npm install metaplate @fontsource/inter
```

## 1. Define the plate

Split the card in two. The contract decides URLs and metadata and comes from
the root `metaplate` entry, which loads no renderer, so any page can import it.
The plate adds the renderer, and only image routes import it.

```ts
// src/lib/card.ts
import { definePlate } from "metaplate";

export type Copy = { title: string };

export const titleFor = (slug: string | undefined) => (slug ?? "home").slice(0, 80);

export const card = definePlate({
  alt: (copy: Copy) => `${copy.title} social card`,
  imagePath: "og-image.png",
  origin: "https://example.com",
});
```

A `.ts` file in Astro has no JSX transform unless you add a UI integration, so
this plate uses the `{ type, props }` element form, which Satori reads directly
(see [Authoring without a JSX toolchain](rendering.md#authoring-without-a-jsx-toolchain)).
With `@astrojs/react` installed you can write the same component in a `.tsx`
file as JSX.

```ts
// src/lib/og.ts
import { fontsourceFontLoader } from "metaplate/fonts";
import { createNodeOg } from "metaplate/node";
import { card, type Copy } from "./card";

export const og = createNodeOg({
  ...card,
  fonts: fontsourceFontLoader([{ font: "inter", weight: 700 }]),
  headers: { "Cache-Control": "public, max-age=86400" },
  component: (copy: Copy) => ({
    type: "div",
    props: {
      style: {
        boxSizing: "border-box",
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        padding: 72,
        background: "#111",
        color: "#fff",
        fontFamily: "Inter",
        fontSize: 72,
      },
      children: copy.title,
    },
  }),
});
```

`imagePath` is the file name under each route, so the card for `/launch` lives
at `/launch/og-image.png`. Give it a real extension: a static host picks the
`Content-Type` from it.

## 2. Serve the image

**One card for the whole site, rendered at build time.** A prerendered
endpoint with fixed copy uses `handler`; Astro calls `GET` during the build and
writes `dist/og-image.png`:

```ts
// src/pages/og-image.png.ts
import type { APIRoute } from "astro";
import { og } from "../lib/og";

export const prerender = true;
export const GET = og.handler({ title: "An Astro site" }) satisfies APIRoute;
```

**One card per page, rendered on demand.** With
`output: "server"` and the Node adapter, `handlerFrom` receives Astro's
`APIContext`, so the resolver reads `params` directly:

```js
// astro.config.mjs
import node from "@astrojs/node";

export default { output: "server", adapter: node({ mode: "standalone" }) };
```

```ts
// src/pages/[slug]/og-image.png.ts
import type { APIContext, APIRoute } from "astro";
import { titleFor } from "../../lib/card";
import { og } from "../../lib/og";

export const GET = og.handlerFrom(({ params }: APIContext) => ({
  title: titleFor(params.slug),
})) satisfies APIRoute;
```

To prerender one card per page instead, keep the same `GET`, add
`export const prerender = true`, and export a
[`getStaticPaths`](https://docs.astro.build/en/reference/routing-reference/#getstaticpaths)
that lists the slugs. For many pages and sizes, [`metaplate render`](render-cli.md)
writes every file before `astro build` and verifies each one.

## 3. Point the page at its card

`card.metadata` describes the image for a route and copy without rendering it,
and [`socialMetaTags`](metadata.md#emitting-the-meta-tags-yourself) turns that
into `<meta>` attributes Astro escapes for you. Pass the same route and copy
the endpoint resolves, and the tag and the bytes cannot disagree:

```astro
---
// src/pages/[slug]/index.astro
import { socialMetaTags } from "metaplate";
import { card, titleFor } from "../../lib/card";

const title = titleFor(Astro.params.slug);
const social = card.metadata(`/${Astro.params.slug}`, { title });
const tags = socialMetaTags(social, { title, url: Astro.url.href });
---
<html lang="en">
  <head>
    <title>{title}</title>
    {tags.map((tag) => <meta {...tag} />)}
  </head>
  <body><h1>{title}</h1></body>
</html>
```

## 4. Deploy and check

Build and start the standalone server, then check what a crawler receives:

```sh
npx astro build
node dist/server/entry.mjs
npx metaplate verify-url --format png --size 1200x630 https://example.com/launch/og-image.png
npx metaplate verify-page https://example.com/launch
```

[`verify-url`](verification.md#verify-a-deployed-url) checks the image's status,
media type, format, and size; [`verify-page`](verify-page.md) checks that the
page's tags point at an image that exists and fits each platform.

## Pitfalls

- **Edge adapters.** `metaplate/node` needs Node. On an adapter that targets an
  edge runtime, prerender the cards instead, or see [Edge runtimes](edge.md).
- **Hosted adapters.** The Vercel and Netlify adapters deploy endpoints as Node
  functions, which is the route certified for those hosts in
  [Deployment routes](deployment.md#deployment-matrix), but the adapters
  themselves are not in the release gate. Check the deployed URL.
- **Unbounded copy.** `params.slug` is request-controlled. Bound its length, as
  `titleFor` does, and consider [signed routes](signed-routes.md) for public
  on-demand endpoints.
- **A blank card.** Without `boxSizing: "border-box"`, padding grows the box
  past the canvas and text can land outside it. Turn on
  [render guards](rendering.md#render-guards) to fail such a card instead.

## Official references

- [Static and server endpoints](https://docs.astro.build/en/guides/endpoints/)
- [On-demand rendering](https://docs.astro.build/en/guides/on-demand-rendering/)
- [`@astrojs/node` adapter](https://docs.astro.build/en/guides/integrations-guide/node/)
