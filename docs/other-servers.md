# Other servers

> **Status: Recipe.** Hono and Fastify are written from their official
> documentation and Metaplate's public API; the release gate does not run them.
> The runtime underneath is certified: `metaplate/node` is
> [runtime-certified](support.md#status-levels) on Bun 1.x and Deno 2.x, and
> locally certified on Node. Check a deployment with
> [`metaplate verify-url`](verification.md#verify-a-deployed-url).

Any server that runs on Node, Bun, or Deno can serve a card. Which call you
use depends only on what the server's handlers return: a Web `Response`, or
bytes.

## Contents

- [Requirements](#requirements)
- [1. Define the plate](#1-define-the-plate)
- [2. Serve the image](#2-serve-the-image)
  - [The pattern](#the-pattern)
  - [Hono](#hono)
  - [Fastify](#fastify)
  - [`Bun.serve` and `Deno.serve`](#bunserve-and-denoserve)
- [3. Point the page at its card](#3-point-the-page-at-its-card)
- [4. Deploy and check](#4-deploy-and-check)
- [Pitfalls](#pitfalls)
- [Official references](#official-references)

## Requirements

- Node 20 or newer, Bun 1.x, or Deno 2.x with a `package.json` and a
  `node_modules` directory.
- `metaplate/node`, which loads Resvg's native binding. On a Deno-based edge,
  use [`metaplate/edge`](edge.md) instead.

```sh
npm install metaplate @fontsource/inter
```

## 1. Define the plate

The contract decides URLs and metadata and loads no renderer; the plate adds
the renderer. Pages and templates import the contract, image routes import the
plate:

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

## 2. Serve the image

### The pattern

| The server's handler returns | Use | It gives you |
| --- | --- | --- |
| A Web `Response`, and takes framework arguments | `og.handlerFrom(resolve)` | A handler that passes every argument to `resolve` and returns the `Response` |
| A Web `Response`, from an object with a `fetch` method | `og.fetchableFrom(resolve)` | `{ fetch(request, ...rest) }` |
| Bytes or a Node stream | `og.render(copy)` | A `Uint8Array`; send `Buffer.from(bytes)` with `og.contentType` |

`resolve` returns the copy, sync or async. The `Response` carries
`Content-Type`, `Content-Length`, and the plate's `headers`. See the
[plate reference](plate.md#serving) for every serving member.

### Hono

A Hono handler takes a `Context` and may return a `Response`, so `handlerFrom`
is the handler:

```ts
// src/server.ts
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { titleFor } from "./card.js";
import { og } from "./og.js";

const app = new Hono();

app.get(
  "/:slug/og-image.png",
  og.handlerFrom((c: Context) => ({ title: titleFor(c.req.param("slug")) })),
);

serve({ fetch: app.fetch, port: 3000 });
```

On Bun or Deno, export or serve `app.fetch` as those runtimes document instead
of `@hono/node-server`. Hono's Cloudflare Workers and Vercel Edge targets
cannot run `metaplate/node`; see [Deployment routes](deployment.md#edge-runtimes).

### Fastify

Fastify sends a returned `Buffer` as the body, so the route renders bytes:

```ts
// src/server.ts
import Fastify from "fastify";
import { titleFor } from "./card.js";
import { og } from "./og.js";

const app = Fastify();

app.get<{ Params: { slug: string } }>("/:slug/og-image.png", async (request, reply) => {
  reply.type(og.contentType).header("Cache-Control", "public, max-age=86400");
  return Buffer.from(await og.render({ title: titleFor(request.params.slug) }));
});

await app.listen({ port: Number(process.env.PORT ?? 3000) });
```

A thrown render error reaches Fastify's error handler.

### `Bun.serve` and `Deno.serve`

Both take a `fetch`-style function, so `fetchableFrom` serves the cards with
no framework:

```ts
// src/server.ts
import { titleFor } from "./card.js";
import { og } from "./og.js";

// "/launch/og-image.png" → "launch"; "/og-image.png" → undefined, the home card.
const slugOf = (request: Request) => {
  const route = new URL(request.url).pathname.slice(0, -"/og-image.png".length);
  return route ? decodeURIComponent(route.slice(1)) : undefined;
};

const cards = og.fetchableFrom((request: Request) => ({ title: titleFor(slugOf(request)) }));

const fetch = (request: Request) =>
  new URL(request.url).pathname.endsWith("/og-image.png")
    ? cards.fetch(request)
    : new Response("Not found", { status: 404 });

// Bun
Bun.serve({ port: 3000, fetch });

// Deno
Deno.serve({ port: 3000 }, fetch);
```

The [Deno Deploy fixture](https://github.com/freeknet/metaplate/tree/main/examples/hosted/deno-deploy)
is a complete, hosted-certified example of this shape.

## 3. Point the page at its card

Wherever the page's `<head>` is built, describe the image with the contract
and turn it into tags:

```ts
import { socialMetaHtml, socialMetaTags } from "metaplate";
import { card, titleFor } from "./card.js";

const title = titleFor("launch");
const social = card.metadata("/launch", { title });
const page = { title, url: "https://example.com/launch" };

// A JSX or template renderer: attribute objects the renderer escapes.
const tags = socialMetaTags(social, page);

// A string template: escaped <meta> elements, one per line.
const head = socialMetaHtml(social, page);
```

See [Emitting the meta tags yourself](metadata.md#emitting-the-meta-tags-yourself)
for the order and escaping rules.

## 4. Deploy and check

```sh
npx metaplate verify-url --format png --size 1200x630 https://example.com/launch/og-image.png
npx metaplate verify-page https://example.com/launch
```

Because these servers are recipes, run both checks against every new
deployment target rather than trusting a local run.

## Pitfalls

- **An edge target.** A framework that speaks Web `Response` does not make its
  edge runtime able to load Resvg's native binding. Use the Node target, a
  Deno-based edge with [`metaplate/edge`](edge.md), or static cards.
- **Sending a `Uint8Array` where a `Buffer` is expected.** Node frameworks may
  serialize a typed array as JSON. Wrap it in `Buffer.from`.
- **Unbounded copy.** Path segments are request-controlled; bound them, and see
  [Signed image routes](signed-routes.md).

## Official references

- [Hono: Node.js](https://hono.dev/docs/getting-started/nodejs) and [Context](https://hono.dev/docs/api/context)
- [Fastify: Reply](https://fastify.dev/docs/latest/Reference/Reply/)
- [Bun: HTTP server](https://bun.com/docs/api/http)
- [Deno: HTTP server](https://docs.deno.com/runtime/fundamentals/http_server/)
