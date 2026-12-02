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
