# Express

> **Status: Locally certified.** The release gate serves the packed tarball
> from an Express 5 server and verifies the image route's status, headers,
> bytes, and dimensions. Railway, Render, and other hosts that run the same
> server are recipes. [Evidence](support.md#runtime-and-dynamic-route-safety)

Express does not use Web `Response` objects, so an Express route sends the
bytes `og.render` returns, with the plate's media type and Express's own error
handling. The same server pattern runs on any long-lived Node host.

## Contents

- [Requirements](#requirements)
- [1. Define the plate](#1-define-the-plate)
- [2. Serve the image](#2-serve-the-image)
- [3. Point the page at its card](#3-point-the-page-at-its-card)
- [4. Deploy and check](#4-deploy-and-check)
- [Pitfalls](#pitfalls)
- [Official references](#official-references)

## Requirements

- Express 5 on Node 20 or newer.
- `metaplate/node`, which loads Resvg's native binding.

```sh
npm install metaplate @fontsource/inter express
```

## 1. Define the plate

The contract decides URLs and metadata and loads no renderer; the plate adds
the renderer. Keeping them apart costs nothing on a server and lets templates,
build scripts, and other services import the contract alone:

```ts
// src/card.ts
import { definePlate } from "metaplate";

export type Copy = { title: string };

export const titleFor = (slug: string | undefined) => (slug ?? "home").slice(0, 80);

export const card = definePlate({
  alt: (copy: Copy) => `${copy.title} social card`,
  imagePath: "og-image.png",
  origin: "https://example.com",
});
```

```ts
// src/og.ts
import { fontsourceFontLoader } from "metaplate/fonts";
import { createNodeOg } from "metaplate/node";
import { card, type Copy } from "./card.js";

export const og = createNodeOg({
  ...card,
  fonts: fontsourceFontLoader([{ font: "inter", weight: 700 }]),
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
        background: "#111827",
        color: "#ffffff",
        fontFamily: "Inter",
        fontSize: 64,
      },
      children: copy.title,
    },
  }),
});
```

## 2. Serve the image

Convert the `Uint8Array` to a `Buffer`, set the plate's exact media type with
[`res.type`](https://expressjs.com/en/5x/api/#res.type), and pass failures to
`next` so Express's error handler answers them:

```ts
// src/server.ts
import express from "express";
import { titleFor } from "./card.js";
import { og } from "./og.js";

const app = express();

app.get("/:slug/og-image.png", async (request, response, next) => {
  try {
    response.type(og.contentType);
    response.set("Cache-Control", "public, max-age=86400");
    response.send(Buffer.from(await og.render({ title: titleFor(request.params.slug) })));
  } catch (error) {
    next(error);
  }
});

app.listen(Number(process.env.PORT ?? 3000));
```

Every request renders. Keep the `Cache-Control` header so a CDN in front of
the server answers repeats; [Caching renders](rendering.md#caching-renders)
describes the in-process cache for Fetch-based routes.

## 3. Point the page at its card

[`socialMetaHtml`](metadata.md#emitting-the-meta-tags-yourself) renders the
tags as escaped `<meta>` elements for a hand-written or string template:

```ts
import { socialMetaHtml } from "metaplate";
import { card, titleFor } from "./card.js";

app.get("/:slug", (request, response) => {
  const title = titleFor(request.params.slug);
  const url = `https://example.com/${encodeURIComponent(request.params.slug)}`;
  const head = socialMetaHtml(card.metadata(`/${request.params.slug}`, { title }), { title, url });
  response.send(`<!doctype html><html><head>\n${head}\n</head><body></body></html>`);
});
```

With a view engine, pass `socialMetaTags(...)` to the template and loop over
it instead; the engine escapes each attribute. Escape the page's own `<title>`
text yourself: `socialMetaHtml` emits only `<meta>` elements.

## 4. Deploy and check

```sh
node dist/server.js
npx metaplate verify-url --format png --size 1200x630 https://example.com/launch/og-image.png
npx metaplate verify-page https://example.com/launch
```

For Railway, Render, and similar hosts, see
[Railway, Render, and generic Node services](deployment.md#railway-render-and-generic-node-services)
for the health endpoint and graceful shutdown.

## Pitfalls

- **Sending a `Uint8Array`.** Express sends a typed array as JSON. Wrap it in
  `Buffer.from`.
- **A guessed media type.** Use `og.contentType`; a plate with a JPEG or WebP
  `output` encoder does not serve `image/png`.
- **Headers before the render.** `response.type` and `response.set` only stage
  headers; nothing is sent until `send`, so a failed render still reaches
  `next(error)` with a clean response.
- **Unbounded copy.** Route params are request-controlled; bound them, and see
  [Signed image routes](signed-routes.md).

## Official references

- [Express 5 API: `res.send`](https://expressjs.com/en/5x/api/#res.send)
- [Express 5 API: `res.type`](https://expressjs.com/en/5x/api/#res.type)
- [Error handling](https://expressjs.com/en/guide/error-handling.html)
