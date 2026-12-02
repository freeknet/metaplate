# React Router

> **Status: Locally certified.** The release gate type-generates, typechecks,
> builds, and serves the packed tarball in a React Router 8 framework-mode app
> on Node 22.22 or newer, and fetches a dynamic resource route.
> [Evidence](support.md#runtime-and-dynamic-route-safety)

In React Router framework mode, an image is a
[resource route](https://reactrouter.com/how-to/resource-routes): a route
module with a `loader` and no component. A plate's `handlerFrom` is that
`loader`, and the generated `Route.LoaderArgs` type gives it typed `params`.
Remix v2 apps follow the same pattern once they move to React Router.

## Contents

- [Requirements](#requirements)
- [1. Define the plate](#1-define-the-plate)
- [2. Serve the image](#2-serve-the-image)
- [3. Point the page at its card](#3-point-the-page-at-its-card)
- [4. Deploy and check](#4-deploy-and-check)
- [Pitfalls](#pitfalls)
- [Official references](#official-references)

## Requirements

- React Router 8 in framework mode with server rendering (`ssr: true`), on
  Node 22.22 or newer.
- A Node server: `@react-router/serve`, or `@react-router/express` in your own
  Express app.
- `metaplate/node`, which loads Resvg's native binding.

```sh
npm install metaplate @fontsource/inter
```

## 1. Define the plate

Split the card in two. A route's `meta` export ships to the browser, so it must
never import the renderer. The contract decides URLs and metadata and comes
from the root `metaplate` entry, which loads no renderer:

```ts
// app/lib/card.ts
import { definePlate } from "metaplate";

export type Copy = { title: string };

export const titleFor = (slug: string | undefined) => (slug ?? "home").slice(0, 80);

export const card = definePlate({
  alt: (copy: Copy) => `${copy.title} social card`,
  imagePath: "og-image.png",
  origin: "https://example.com",
});
```

The plate adds the renderer. A `.server` module never reaches the client
bundle, and the app already compiles JSX, so it can be a `.tsx` file:

```tsx
// app/lib/og.server.tsx
import { fontsourceFontLoader } from "metaplate/fonts";
import { createNodeOg } from "metaplate/node";
import { card, type Copy } from "./card";

export const og = createNodeOg<Copy>({
  ...card,
  fonts: fontsourceFontLoader([{ font: "inter", weight: 700 }]),
  headers: { "Cache-Control": "public, max-age=86400" },
  component: (copy) => (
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
        fontSize: 72,
      }}
    >
      {copy.title}
    </div>
  ),
});
```

The component is Satori input, not a React tree that renders in the browser;
read the [plate constraints](rendering.md#plate-constraints) before designing one.

## 2. Serve the image

Register the resource route at the path `card.metadata` names, the route plus
`imagePath`:

```ts
// app/routes.ts
import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route(":slug", "routes/post.tsx"),
  route(":slug/og-image.png", "routes/og-image.ts"),
] satisfies RouteConfig;
```

```ts
// app/routes/og-image.ts
import type { Route } from "./+types/og-image";
import { titleFor } from "../lib/card";
import { og } from "../lib/og.server";

export const loader = og.handlerFrom(({ params }: Route.LoaderArgs) => ({
  title: titleFor(params.slug),
}));
```

Use `loader`, not a `GET` export: framework mode calls `loader` for `GET`
requests to a resource route.

## 3. Point the page at its card

A route's `meta` export takes descriptor objects, and
[`socialMetaTags`](metadata.md#emitting-the-meta-tags-yourself) returns them in
that shape already:

```tsx
// app/routes/post.tsx
import { socialMetaTags } from "metaplate";
import type { Route } from "./+types/post";
import { card, titleFor } from "../lib/card";

export const meta = ({ params, location }: Route.MetaArgs) => {
  const title = titleFor(params.slug);
  const social = card.metadata(`/${params.slug}`, { title });
  return [
    { title },
    ...socialMetaTags(social, { title, url: `https://example.com${location.pathname}` }),
  ];
};

export default function Post({ params }: Route.ComponentProps) {
  return <h1>{titleFor(params.slug)}</h1>;
}
```

The root layout must render `<Meta />` inside `<head>` for the tags to appear.

## 4. Deploy and check

```sh
npx react-router build
npx react-router-serve ./build/server/index.js
npx metaplate verify-url --format png --size 1200x630 https://example.com/launch/og-image.png
npx metaplate verify-page https://example.com/launch
```

## Pitfalls

- **The plate imported by `meta` or a component.** Those run in the browser
  too. Import the contract there; only the resource route imports
  `og.server`.
- **A `GET` export.** Framework-mode resource routes use `loader`; a `GET`
  export is never called.
- **SPA mode.** With `ssr: false`, resource routes do not run on a server and
  crawlers see no tags. Render the cards at build time with
  [`metaplate render`](render-cli.md) and prerender the pages.
- **Edge deployments.** A Cloudflare Workers or other edge template cannot run
  `metaplate/node`; see [Deployment routes](deployment.md#runtime-decision-tree).
- **Unbounded copy.** `params.slug` is request-controlled; bound it, and see
  [Signed image routes](signed-routes.md).

## Official references

- [Resource routes](https://reactrouter.com/how-to/resource-routes)
- [Route module `meta`](https://reactrouter.com/start/framework/route-module#meta)
- [Upgrading from Remix](https://reactrouter.com/upgrading/remix)
