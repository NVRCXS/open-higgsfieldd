/* Bundles the game into one self-contained page for the phone apps. */
import { mkdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: [new URL("entry.ts", import.meta.url).pathname],
  bundle: true, minify: true, format: "iife", target: "es2022", write: false, outdir: "out",
  /* Fonts travel inside the page, so the app needs no network. */
  loader: { ".woff2": "dataurl" },
});
const text = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Zero Protocol</title>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<style>html,body{margin:0;background:#000;color:#f3ede2;overscroll-behavior:none}${text(".css")}</style></head>
<body><main id="game"></main><script>${text(".js").replaceAll("</script", "<\\/script")}</script></body></html>`;
const out = new URL("www/", import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL("index.html", out), page);
console.log(`www/index.html, ${Math.round(page.length / 1024)} KB`);
