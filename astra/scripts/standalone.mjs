import { build } from "vite";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pack } from "./pack.mjs";
const files = await pack();
const result = await build({
  mode: "standalone",
  publicDir: false,
  build: {
    write: false,
    rollupOptions: {
      input: "src/main.ts",
      output: { format: "iife", inlineDynamicImports: true },
    },
  },
});
const [chunk, ...extra] = result.output;
if (extra.length || chunk.type !== "chunk")
  throw new Error("Expected one JS bundle");
const template = await readFile("index.html", "utf8");
const entry = '<script type="module" src="/src/main.ts"></script>';
if (!template.includes(entry)) throw new Error("Missing HTML entry");
const html = template.replace(entry, () =>
  [
    '<link rel="icon" href="data:,">',
    '<script type="application/json" id="astra-files">' +
      JSON.stringify(files).replaceAll("<", "\\u003c") +
      "</script>",
    "<script>" + chunk.code.replace(/<\/script/gi, "<\\/script") + "</script>",
  ].join("\n"),
);
const output = process.argv.includes("--preview")
  ? "artifacts/preview"
  : "standalone";
await mkdir(output, { recursive: true });
await writeFile(output + "/standalone.html", html);
console.log(
  output + "/standalone.html",
  Object.keys(files).length,
  "resources",
  (Buffer.byteLength(html) / 1048576).toFixed(2),
  "MiB",
);
