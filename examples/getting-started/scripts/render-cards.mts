// scripts/render-cards.mts
import { runCli } from "metaplate/cli";

process.exit(await runCli(["render", "--out", "public", "src/lib/cards.render.tsx"]));
