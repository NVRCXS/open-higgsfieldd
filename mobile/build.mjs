/* Builds the game's page.

     node build.mjs         www/index.html, one self-contained page for the phone apps
     node build.mjs site    site/, the same page with its parts beside it, to load over a network */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const site = process.argv[2] === "site";
const { outputFiles } = await build({
  entryPoints: [new URL("entry.ts", import.meta.url).pathname],
  bundle: true, minify: true, format: "iife", target: "es2022", write: false, outdir: "out",
  /* Fonts travel inside the app's page, so it needs no network. */
  loader: { ".woff2": site ? "file" : "dataurl" }, assetNames: "[name]",
});
const folder = new URL("../public/zero-protocol/cast/", import.meta.url);
const cast = {};
for (const file of await readdir(folder)) cast[file.replace(".zpc", "")] = await readFile(new URL(file, folder));
const text = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;

/* The parts travel as JSON text: an artifact's public visitors are not given
   files of unknown type, and hosts compress text on the way. */
const wrapped = Object.fromEntries(Object.entries(cast).map(([k, b]) => [k, JSON.stringify(b.toString("base64"))]));
const need = wrapped.hero.length + wrapped.motion.length;
const decode = "Uint8Array.from(atob(TEXT),(c)=>c.charCodeAt(0)).buffer";

/* ZP_GET hands the game a file by name. Over a network the two it opens with
   are asked for before the game's own code, and drive the bar. */
const inline = `const ZP_CAST={${Object.entries(wrapped).map(([k, t]) => `${k}:${t}`).join()}};
const ZP_GET=async(name)=>${decode.replace("TEXT", "ZP_CAST[name]")};`;
const fetched = `const ZP_NEED=["hero","motion"],ZP_ASKED={};
let zpGot=0;
const ZP_GET=(name)=>ZP_ASKED[name]??=(async()=>{
  for(let tries=0;;tries++){
    let mine=0;
    try{
      const r=await fetch("cast/"+name+".json");
      if(!r.ok)throw new Error(name+": "+r.status);
      const parts=[],reader=r.body.getReader();
      for(let c;!(c=await reader.read()).done;){
        parts.push(c.value);
        if(ZP_NEED.includes(name)){
          mine+=c.value.length;zpGot+=c.value.length;
          document.getElementById("bar")?.style.setProperty("--k",Math.min(1,zpGot/${need}));
        }
      }
      const text=JSON.parse(await new Blob(parts).text());
      return ${decode.replace("TEXT", "text")};
    }catch(e){
      zpGot-=mine;
      if(tries>4)throw e;
      await new Promise((done)=>setTimeout(done,800*(tries+1)));
    }
  }
})();
ZP_GET("hero");ZP_GET("motion");`;

const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Zero Protocol</title>
<meta name="claude:search" content="Zero Protocol is a playable 3D rooftop fighting game for phones and desktop. Kade Arden fights ten rounds of armoured wardens, strikers and the boss Director Voss with motion-captured martial arts, energy powers, combos, throws, wall runs, slow motion and cinematic finishers. Touch, keyboard, mouse and gamepad controls.">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
${site ? '<link rel="preload" href="game.js" as="script">' : ""}
<style>html,body{margin:0;background:#000;color:#f3ede2;overscroll-behavior:none}
#status{position:fixed;inset:0;display:grid;align-content:center;justify-items:start;gap:14px;padding:24px max(24px,8vw);margin:0;background:#000;font:600 17px/1.3 "Barlow Semi Condensed","Arial Narrow",Arial,sans-serif}
#status b{font:900 clamp(56px,17vw,150px)/.9 "Big Shoulders",Impact,"Arial Narrow",sans-serif;text-transform:uppercase}
#bar{width:min(420px,70vw);height:6px;background:#2b2a28}#bar::before{content:"";display:block;height:100%;background:#ff4a1c;transform:scaleX(var(--k,0));transform-origin:left;transition:transform .2s}
${text(".css")}</style></head>
<body><div id="status" role="status"><b>Zero<br>Protocol</b><span id="say">Loading</span><i id="bar"></i></div><main id="game"></main>
<script>${site ? fetched : inline}</script>
${site ? '<script src="game.js"></script>' : `<script>${text(".js").replaceAll("</script", "<\\/script")}</script>`}</body></html>`;

const out = new URL(site ? "site/" : "www/", import.meta.url);
if (site) await rm(out, { recursive: true, force: true });
await mkdir(new URL("cast/", out), { recursive: true });
await writeFile(new URL("index.html", out), page);
if (site) {
  await writeFile(new URL("game.js", out), text(".js"));
  for (const f of outputFiles.filter((o) => o.path.endsWith(".woff2"))) await writeFile(new URL(f.path.split("/").pop(), out), f.contents);
  for (const [name, json] of Object.entries(wrapped)) await writeFile(new URL(`cast/${name}.json`, out), json);
} else await rm(new URL("cast/", out), { recursive: true });
console.log(`${site ? "site" : "www"}/index.html, ${Math.round(page.length / 1024)} KB`);
