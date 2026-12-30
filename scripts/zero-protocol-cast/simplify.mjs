/* Adds lighter levels to each built character and writes the packed .zpc file
   the game loads.

     node simplify.mjs <folder of .raw/.json/.webp> <out folder>

   Layout: u32 header length, JSON header, then aligned buffers. Positions are
   16-bit within the header's box; every level shares one vertex buffer. */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { MeshoptSimplifier } from "meshoptimizer";

const [src, out] = process.argv.slice(2);
/** Triangles per level, richest first. The leads get more. */
const LEVELS = { hero: [30000, 15000, 8000], boss: [30000, 15000, 8000], crowd: [15000, 8500, 4800] };

await MeshoptSimplifier.ready;
await mkdir(out, { recursive: true });

for (const file of (await readdir(src)).filter((f) => f.endsWith(".raw"))) {
  const name = file.slice(0, -4);
  const meta = JSON.parse(await readFile(`${src}/${name}.json`, "utf8"));
  const raw = await readFile(`${src}/${file}`);
  const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const read = (key, T) => {
    const [at, n] = meta.layout[key];
    return new T(bytes.slice(at, at + n * T.BYTES_PER_ELEMENT));
  };
  const pos = read("v", Float32Array);
  const nor = read("n", Float32Array);
  const uv = read("uv", Float32Array);
  const tri = read("t", Uint32Array);
  const bones = read("bones", Uint8Array);
  const weights = read("weights", Uint8Array);
  const extra = read("extra", Float32Array);
  const looks = read("looks", Float32Array);
  const shut = read("shut", Float32Array);
  const shutN = read("shutN", Float32Array);
  const count = pos.length / 3;

  /* Keep faces and hair longer than cloth: detail there is what reads. */
  const attr = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) attr.set([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
  const levels = [];
  for (const target of LEVELS[name] ?? LEVELS.crowd) {
    if (target * 3 >= tri.length) {
      levels.push(tri);
      continue;
    }
    const [index] = MeshoptSimplifier.simplifyWithAttributes(tri, pos, 3, attr, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, target * 3, 0.05, []);
    levels.push(index);
  }

  /* Only the vertices the richest level uses. */
  const map = new Int32Array(count).fill(-1);
  const keep = [];
  for (const level of levels) for (const i of level) if (map[i] < 0) map[i] = keep.push(i) - 1;
  const n = keep.length;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const i of keep) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], pos[i * 3 + a]);
    hi[a] = Math.max(hi[a], pos[i * 3 + a]);
  }
  const P = new Uint16Array(n * 4);
  const N = new Int8Array(n * 4);
  const U = new Uint16Array(n * 2);
  const S = new Uint8Array(n * 4);
  const W = new Uint8Array(n * 4);
  const X = new Uint8Array(n * 4);
  /* Three looks, in steps of a fifth of a millimetre, for those who have them. */
  const F = looks.some((d) => Math.abs(d) > 1e-5) ? [0, 1, 2].map(() => new Int8Array(n * 4)) : [];
  /* Hands closing: up to 13 cm, and half the turn of a normal. */
  const H = new Int16Array(n * 4);
  const HN = new Int8Array(n * 4);
  keep.forEach((i, k) => {
    for (let a = 0; a < 3; a++) {
      H[k * 4 + a] = Math.round((shut[i * 3 + a] / 0.13) * 32767);
      HN[k * 4 + a] = Math.round((shutN[i * 3 + a] / 2) * 127);
    }
    F.forEach((f, l) => { for (let a = 0; a < 3; a++) f[k * 4 + a] = Math.max(-127, Math.min(127, Math.round((looks[i * 9 + l * 3 + a] / 0.0254) * 127))); });
    for (let a = 0; a < 3; a++) {
      P[k * 4 + a] = Math.round(((pos[i * 3 + a] - lo[a]) / (hi[a] - lo[a])) * 65535);
      N[k * 4 + a] = Math.round(nor[i * 3 + a] * 127);
    }
    for (let a = 0; a < 2; a++) U[k * 2 + a] = Math.round(Math.min(1, Math.max(0, uv[i * 2 + a])) * 65535);
    let sum = 0;
    for (let a = 0; a < 4; a++) {
      S[k * 4 + a] = bones[i * 4 + a];
      sum += W[k * 4 + a] = weights[i * 4 + a];
    }
    W[k * 4] += 255 - sum;
    X.set([Math.round(extra[i * 4] * 255), Math.round(Math.min(1, extra[i * 4 + 1] / 4) * 255), extra[i * 4 + 2], Math.round(extra[i * 4 + 3] * 255)], k * 4);
  });

  const chunks = [];
  let at = 0;
  const put = (buffer) => {
    const b = Buffer.from(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
    const start = at;
    const pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, Buffer.alloc(pad));
    at += b.length + pad;
    return [start, b.length];
  };
  const header = {
    count: n, lo, hi, bones: meta.bones, parent: meta.parent, at: meta.at, palm: meta.palm,
    position: put(P), normal: put(N), uv: put(U), skin: put(S), weight: put(W), extra: put(X), looks: F.map(put), shut: put(H), shutN: put(HN),
    levels: levels.map((l) => put(Uint16Array.from(l, (i) => map[i]))),
    albedo: put(await readFile(`${src}/${name}.albedo.webp`)), relief: put(await readFile(`${src}/${name}.normal.webp`)),
  };
  if (n > 65535) throw new Error(`${name} has too many vertices`);
  let json = Buffer.from(JSON.stringify(header));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  const file2 = Buffer.concat([size, json, ...chunks]);
  await writeFile(`${out}/${name}.zpc`, file2);
  console.log(`${name}: ${n} vertices, levels ${levels.map((l) => l.length / 3).join(" / ")}, ${Math.round(file2.length / 1024)} KB`);
}
