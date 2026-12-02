# SvelteKit

> **Status: Locally certified.** The release gate syncs, typechecks, and builds
> the packed tarball in a SvelteKit 3 app with `adapter-node` 6, serves it on
> Node, and verifies a dynamic `+server` image route and a page's social tags
> for two slugs. No hosted SvelteKit deployment is certified.
> [Evidence](support.md#runtime-and-dynamic-route-safety)

A SvelteKit [`+server`](https://svelte.dev/docs/kit/routing#server) route
exports request handlers that take a `RequestEvent` and return a Web
`Response`. A plate's `handlerFrom` is such a handler, and SvelteKit's
generated `RequestHandler` type gives the resolver typed `params`.

## Contents

- [Requirements](#requirements)
- [1. Define the plate](#1-define-the-plate)
- [2. Serve the image](#2-serve-the-image)
- [3. Point the page at its card](#3-point-the-page-at-its-card)
- [4. Deploy and check](#4-deploy-and-check)
- [Pitfalls](#pitfalls)
- [Official references](#official-references)

## Requirements

- SvelteKit 3 on Node 22.17 or newer.
- [`@sveltejs/adapter-node`](https://svelte.dev/docs/kit/adapter-node) 6, or
  another adapter that deploys server routes to Node.
- `metaplate/node`, which loads Resvg's native binding.

```sh
npm install metaplate @fontsource/inter
```

SvelteKit 3 configures the adapter through the `sveltekit()` Vite plugin and
resolves `#lib` through the `imports` field of `package.json`:

```js
// vite.config.js
import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [sveltekit({ adapter: adapter() })] });
```

```json
{ "imports": { "#lib": "./src/lib/index.js", "#lib/*": "./src/lib/*" } }
```

Keep `metaplate` in `dependencies`, not `devDependencies`: `adapter-node`
bundles everything else, and the native renderer must stay an external import.

## 1. Define the plate

Split the card in two. Svelte pages also run in the browser, so they must
never import the renderer. The contract decides URLs and metadata and comes
from the root `metaplate` entry, which loads no renderer:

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

The plate adds the renderer. Under `src/lib/server/`, SvelteKit refuses to
import it into code that reaches the browser:

```ts
// src/lib/server/og.ts
import { fontsourceFontLoader } from "metaplate/fonts";
import { createNodeOg } from "metaplate/node";
import { card, type Copy } from "../card.js";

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
        fontFamily: "Inter",
        fontSize: 64,
      },
      children: copy.title,
    },
  }),
});
```

Svelte components are not Satori input, so a plate uses the `{ type, props }`
element form (see
[Authoring without a JSX toolchain](rendering.md#authoring-without-a-jsx-toolchain)).

## 2. Serve the image

The route directory is the image's URL, so `src/routes/[slug]/og-image.png/`
serves `/launch/og-image.png`, the URL `card.metadata("/launch", copy)` names:

```ts
// src/routes/[slug]/og-image.png/+server.ts
import type { RequestHandler } from "./$types";
import { titleFor } from "#lib/card.js";
import { og } from "#lib/server/og.js";

export const GET: RequestHandler = og.handlerFrom(({ params }) => ({
  title: titleFor(params.slug),
}));
```

To write the cards at build time instead, add `export const prerender = true`
to the route and list the slugs in
[`entries`](https://svelte.dev/docs/kit/page-options#entries), or render them
with [`metaplate render`](render-cli.md) into `static/` before `vite build`.

## 3. Point the page at its card

`card.metadata` describes the image without rendering it, and
[`socialMetaTags`](metadata.md#emitting-the-meta-tags-yourself) turns it into
attributes that `<svelte:head>` renders and escapes:

```svelte
<!-- src/routes/[slug]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { socialMetaTags } from "metaplate";
  import { card, titleFor } from "#lib/card.js";

  const title = $derived(titleFor(page.params.slug));
  const tags = $derived(
    socialMetaTags(card.metadata(`/${page.params.slug}`, { title }), { title, url: page.url.href }),
  );
</script>

<svelte:head>
  <title>{title}</title>
  {#each tags as tag}
    <meta {...tag} />
  {/each}
</svelte:head>

<h1>{title}</h1>
```

Server-side rendering emits the tags in the HTML a crawler reads; a page that
sets `ssr = false` does not.

## 4. Deploy and check

```sh
npx vite build
node build
npx metaplate verify-url --format png --size 1200x630 https://example.com/launch/og-image.png
npx metaplate verify-page https://example.com/launch
```

[`verify-url`](verification.md#verify-a-deployed-url) checks the image response;
[`verify-page`](verify-page.md) checks the page's tags against it.

## Pitfalls

- **The plate imported by a page.** A `+page.svelte` or universal `+page.ts`
  that imports `metaplate/node` pulls the renderer toward the browser bundle.
  Pages import the contract; only `+server.ts` routes import the plate.
- **`metaplate` in `devDependencies`.** `adapter-node` then bundles it, and the
  native Resvg binding fails to load at run time.
- **Edge adapters.** `adapter-cloudflare` and edge settings of other adapters
  cannot run `metaplate/node`. Prerender the cards instead.
- **Client-only pages.** With `ssr = false`, crawlers never see the tags.
- **Unbounded copy.** `params.slug` is request-controlled; bound it, and see
  [Signed image routes](signed-routes.md) for public routes.

## Official references

- [`+server` routes](https://svelte.dev/docs/kit/routing#server)
- [`adapter-node`](https://svelte.dev/docs/kit/adapter-node)
- [Page options: `prerender` and `entries`](https://svelte.dev/docs/kit/page-options)
