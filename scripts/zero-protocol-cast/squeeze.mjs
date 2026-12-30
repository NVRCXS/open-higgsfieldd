/* Last step for every packed file: compresses its numbers in place.

     node squeeze.mjs ../../public/zero-protocol/cast/*.zpc

   Files already compressed are left alone. */
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

import { squeeze } from "../../src/zero-protocol/squeeze.ts";

for (const path of process.argv.slice(2)) {
  const file = await readFile(path);
  const size = file.readUInt32LE(0);
  const header = JSON.parse(file.subarray(4, 4 + size));
  if (header.squeezed) continue;
  const body = Uint8Array.from(file.subarray(4 + size));
  const keep = [];
  let plain = body;
  if (header.takes) header.sections = [[0, body.length, 2, header.bones.length * 4 + 2]];
  else {
    header.sections = [
      [...header.position, 2, 4], [...header.normal, 1, 4], [...header.uv, 2, 2], [...header.skin, 1, 4], [...header.weight, 1, 4], [...header.extra, 1, 4], ...header.looks.map((l) => [...l, 1, 4]), [...header.shut, 2, 4], [...header.shutN, 1, 4],
      ...header.levels.map((l) => [...l, 2, 1]),
    ];
    plain = body.slice(0, header.albedo[0]);
    /* Pictures are compressed already. They come first in the new file. */
    let at = 0;
    for (const key of ["albedo", "relief"]) {
      const [o, n] = header[key];
      keep.push(body.subarray(o, o + n));
      header[key] = [at, n];
      at += n;
    }
  }
  const small = gzipSync(squeeze(plain, header.sections), { level: 9 });
  header.squeezed = [keep.reduce((n, b) => n + b.length, 0), small.length];
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(json.length);
  await writeFile(path, Buffer.concat([length, json, ...keep, small]));
  console.log(`${path.split("/").pop()}: ${Math.round(file.length / 1024)} KB to ${Math.round((4 + json.length + header.squeezed[0] + small.length) / 1024)} KB`);
}
