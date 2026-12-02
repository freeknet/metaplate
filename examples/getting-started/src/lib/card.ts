// src/lib/card.ts
import { definePlate } from "metaplate";

export type Copy = { title: string };

export const card = definePlate({
  alt: (copy: Copy) => `${copy.title} social card`,
  imagePath: "og-image.png",
  origin: "https://example.com",
});
