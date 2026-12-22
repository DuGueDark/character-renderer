/**
 * Browser bundles, built from the compiled `dist/` output.
 *
 *   character-renderer.js             IIFE, Three.js injected by the host
 *   character-renderer.module.js      ESM, same content
 *   character-renderer.standalone.js  IIFE with Three + GLTFLoader + GLBs inside
 *
 * Run after `tsc` (the npm `build` script does that).
 */
import { build } from "esbuild";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const outdir = path.join(dist, "browser");
const browserEntry = path.join(dist, "browser.js");

if (!existsSync(browserEntry)) {
  throw new Error("dist/browser.js não existe: rode `tsc` antes do bundle");
}

const common = {
  bundle: true,
  minify: true,
  sourcemap: true,
  target: ["es2020"],
  legalComments: "none",
  logLevel: "warning",
};

const outputs = [
  {
    ...common,
    entryPoints: [browserEntry],
    format: "iife",
    globalName: "DzBotCharacter",
    outfile: path.join(outdir, "character-renderer.js"),
  },
  {
    ...common,
    entryPoints: [browserEntry],
    format: "esm",
    outfile: path.join(outdir, "character-renderer.module.js"),
  },
  {
    ...common,
    entryPoints: [path.join(root, "browser", "standalone.mjs")],
    format: "iife",
    globalName: "DzBotCharacter",
    outfile: path.join(outdir, "character-renderer.standalone.js"),
    loader: { ".glb": "dataurl" },
  },
];

for (const options of outputs) {
  await build(options);
  const size = statSync(options.outfile).size;
  console.log(
    `${path.relative(root, options.outfile)}  ${(size / 1024).toFixed(1)} KiB`,
  );
}
