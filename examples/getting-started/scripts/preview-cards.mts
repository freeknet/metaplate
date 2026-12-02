// scripts/preview-cards.mts
import { runCli } from "metaplate/cli";

process.exit(await runCli(["preview", "src/lib/cards.render.tsx"]));
