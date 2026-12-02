# Integrations

New to Metaplate? Read [Getting started](getting-started.md) first: it
explains what a plate is, where its files go, and when the image is drawn.
Then pick the framework or host you use. Every guide follows the same shape: what
it needs, the plate, the image route or build step, the page tags, and the
check after you deploy. Each states a [status level](support.md#status-levels)
at the top; the [support matrix](support.md) holds the evidence.

## Contents

- [Frameworks](#frameworks)
- [Hosts and runtimes](#hosts-and-runtimes)
- [Choosing an entry point](#choosing-an-entry-point)
- [The pattern every guide uses](#the-pattern-every-guide-uses)

## Frameworks

| Framework | Guide | Entry point | Status |
| --- | --- | --- | --- |
| Next.js, static export | [Static Next.js sites](static-next-site.md) | `metaplate render` + `definePlate` | Locally certified |
| Next.js, server or route handlers | [Next.js](nextjs.md) | `metaplate/next` or `metaplate/node` | Locally certified; hosted-certified on Vercel |
| Next.js on Cloudflare Workers (OpenNext) | [Next.js on Cloudflare Workers](cloudflare-next.md) | `metaplate render` + `definePlate` | Recipe; the Workers render path is not supported |
| Astro | [Astro](astro.md) | `metaplate/node` | Locally certified |
| SvelteKit | [SvelteKit](sveltekit.md) | `metaplate/node` | Locally certified |
| React Router (framework mode), and Remix apps moving to it | [React Router](react-router.md) | `metaplate/node` | Locally certified |
| Express | [Express](express.md) | `metaplate/node` | Locally certified |
| Hono, Fastify, `Bun.serve`, `Deno.serve` | [Other servers](other-servers.md) | `metaplate/node` | Recipe; Bun and Deno runtime-certified |
| Any static site generator | [`metaplate render`](render-cli.md) | `metaplate render` | Locally certified on Node |

Not yet covered by a guide: Nuxt, TanStack Start, Gatsby, Eleventy, and Hugo.
Static generators among them can use [`metaplate render`](render-cli.md) today;
a framework that serves Web `Response` objects on Node usually needs only the
[`handlerFrom` pattern](other-servers.md#the-pattern). Open an issue if you need
one of them documented.

## Hosts and runtimes

| Host or runtime | Guide | Status |
| --- | --- | --- |
| Static hosting, GitHub Pages, Netlify static | [Static generation](deployment.md#static-generation) | Documented recipe on certified Node rendering |
| Vercel Functions, Next.js on Vercel | [Vercel Node.js Functions](deployment.md#vercel-nodejs-functions) | Hosted-certified |
| Netlify Functions | [Netlify Functions](deployment.md#netlify-functions) | Hosted-certified |
| Netlify Edge Functions | [Edge runtimes](edge.md) | Hosted-certified (`metaplate/edge`) |
| Deno Deploy | [Deno Deploy](deployment.md#deno-deploy) | Hosted-certified |
| Railway, Render, other long-lived Node services | [Railway, Render, and generic Node services](deployment.md#railway-render-and-generic-node-services) | Recipe on locally certified Node |
| Bun and Deno | [Other servers](other-servers.md#bunserve-and-denoserve) | Runtime-certified |
| Cloudflare Workers | [Takumi renderer](takumi.md), or [static cards](cloudflare-next.md) | Not supported by `metaplate/node` or `metaplate/edge`; Takumi is experimental |
| Vercel Edge | [Deployment routes](deployment.md#edge-runtimes) | Not supported; use Vercel's Node.js runtime |

## Choosing an entry point

1. **Can the card be rendered during the build?** Use
   [`metaplate render`](render-cli.md). It works everywhere a static file
   does, and it verifies every file it writes.
2. **Does the route run on Node, Bun, or Deno?** Use `metaplate/node`, whose
   `handlerFrom` returns a Web `Response` and whose `render` returns bytes.
3. **Is it a Deno-based edge?** Use [`metaplate/edge`](edge.md).
4. **Is it Next.js and you want Next's own `next/og` pipeline?** Use
   [`metaplate/next`](nextjs.md).

A framework that speaks Web `Request` and `Response` is not, by that alone,
able to run `metaplate/node` on its edge runtime; see
[Deployment routes](deployment.md#runtime-decision-tree).

## The pattern every guide uses

Every guide splits the card into two modules and makes the same three calls:

```ts
// card.ts: the contract. Root entry, no renderer, safe in any page or browser bundle.
export const card = definePlate({ alt, imagePath: "og-image.png", origin });

// og.ts: the plate. Server only; image routes import it.
export const og = createNodeOg({ ...card, fonts, component });

// 1. The image route: framework arguments in, copy out, a Response back.
export const GET = og.handlerFrom(({ params }) => ({ title: titleFor(params.slug) }));

// 2. The page: the metadata for the same route and copy...
const social = card.metadata(`/${slug}`, { title: titleFor(slug) });

// 3. ...turned into <meta> tags the framework's head can render.
const tags = socialMetaTags(social, { title, url });
```

Only the route changes shape between frameworks: an Astro or SvelteKit `GET`,
a React Router `loader`, a Hono handler, or bytes for Express and Fastify.
`card.metadata` always equals `og.metadata` for the same route and copy (see
[A contract without a renderer](plate.md#a-contract-without-a-renderer)), so
the page's `og:image` and the route's bytes agree, and pages that ship to the
browser never pull in Satori or Resvg.
