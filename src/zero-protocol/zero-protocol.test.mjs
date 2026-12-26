import assert from "node:assert/strict";
import { test } from "node:test";

import { circleBox, createPanels, firstHit, segmentBox, STATICS } from "./arena.ts";
import { COMBO_LIST, MOVES, nextMove } from "./moves.ts";
import { ALPHA_FLIGHT, BRAVO_FLIGHT, createFlight, stepFlight } from "./flight.ts";

const DT = 1 / 60;

for (const [name, config, sign] of [["alpha", ALPHA_FLIGHT, 1], ["bravo", BRAVO_FLIGHT, -1]]) {
  test(`${name} orbits, faces its velocity and banks into the turn`, () => {
    const s = createFlight(config, 0.4);
    let swept = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const before = { ...s };
      stepFlight(s, config, DT);
      const dx = s.x - before.x;
      const dz = s.z - before.z;
      const speed = Math.hypot(dx, dz) / DT;
      assert.ok(speed > config.speed * 0.8 && speed < config.speed * 1.3, `speed ${speed}`);
      /* Clockwise from above (x east, z south) means the angle increases. */
      swept += s.angle - before.angle;
      assert.ok((Math.sin(s.yaw) * dx + Math.cos(s.yaw) * dz) / Math.hypot(dx, dz) > 0.99);
      const r = Math.hypot(s.x, s.z);
      assert.ok(Math.abs(r - config.radius) <= config.radiusSway + 0.01);
      assert.ok(Math.abs(s.y - config.altitude) <= config.altitudeBob + 0.01);
      /* Up vector after roll, then yaw, must lean toward the tower. */
      const upX = -Math.sin(s.roll);
      const lean = (upX * Math.cos(s.yaw) * -s.x + upX * -Math.sin(s.yaw) * -s.z) / r;
      assert.ok(lean > 0.2, `lean ${lean}`);
    }
    assert.equal(Math.sign(swept), sign);
    assert.ok(Math.abs(swept) > Math.PI * 2, "completes a lap in a minute");
  });
}

test("flight paths never meet", () => {
  const top = ALPHA_FLIGHT.altitude + ALPHA_FLIGHT.altitudeBob;
  assert.ok(BRAVO_FLIGHT.altitude - BRAVO_FLIGHT.altitudeBob - top > 5);
});

test("config edits ease in", () => {
  const s = createFlight(ALPHA_FLIGHT, 0);
  const wide = { ...ALPHA_FLIGHT, radius: 90 };
  stepFlight(s, wide, DT);
  assert.ok(s.radius < 47);
  for (let i = 0; i < 900; i++) stepFlight(s, wide, DT);
  assert.ok(Math.abs(s.radius - 90) < 0.1);
});

test("circleBox separates from outside and from inside", () => {
  const box = { x: 0, z: 0, hx: 2, hz: 1, h: 2 };
  assert.equal(circleBox(3, 0, 0.5, box), null);
  for (const [x, z] of [[2.3, 0], [0.2, 0.4], [2.2, 1.2], [0, 0]]) {
    const c = circleBox(x, z, 0.5, box);
    assert.ok(c);
    assert.equal(circleBox(x + c.nx * (c.depth + 1e-6), z + c.nz * (c.depth + 1e-6), 0.5, box), null);
  }
});

test("machinery blocks a shot, open floor and high shots do not", () => {
  const ac = STATICS[1];
  const from = { x: ac.x - 8, y: 1.4, z: ac.z };
  const to = { x: ac.x + 8, y: 1.4, z: ac.z };
  assert.ok(Math.abs(segmentBox(from, to, ac) - (8 - ac.hx) / 16) < 1e-9);
  assert.equal(firstHit({ ...from, y: 9 }, { ...to, y: 9 }, [ac]), null);
  assert.equal(firstHit({ x: 0, y: 1.4, z: -4 }, { x: 0, y: 1.4, z: 14 }, STATICS), null);
});

test("edge glass closes the roof on all four sides", () => {
  const panels = createPanels();
  assert.equal(panels.length, 44);
  for (let a = 0; a < 360; a += 2) {
    const x = Math.cos((a * Math.PI) / 180) * 60;
    const z = Math.sin((a * Math.PI) / 180) * 60;
    const gap = firstHit({ x: 0, y: 1, z: 0 }, { x, y: 1, z }, panels.map((p) => ({ ...p, hx: p.hx + 0.1, hz: p.hz + 0.1 })));
    assert.ok(gap !== null, `gap at ${a}`);
  }
});

const run = (buttons, context = "ground") => {
  let path = "";
  return [...buttons].map((b) => {
    const step = nextMove(path, b, context);
    path = step.path;
    return step.name;
  });
};

test("ground strings branch on Strike and Heavy, then start over", () => {
  assert.deepEqual(run("LLLL"), ["jab", "cross", "kick", "launcher"]);
  assert.deepEqual(run("LLLH"), ["jab", "cross", "kick", "hurricane"]);
  assert.deepEqual(run("LLHH"), ["jab", "cross", "sweep", "axe"]);
  assert.deepEqual(run("LHL"), ["jab", "elbow", "backfist"]);
  assert.deepEqual(run("LHH"), ["jab", "elbow", "palms"]);
  assert.deepEqual(run("LLLLL").at(-1), "jab");
});

test("a launch opens a fresh air string, and landing closes it", () => {
  const launch = nextMove("LLL", "L", "ground");
  const first = nextMove(launch.path, "L", "air");
  assert.equal(first.name, "airOne");
  assert.equal(nextMove(first.path, "H", "air").name, "slam");
  assert.equal(nextMove(first.path, "L", "ground").name, "jab");
  assert.deepEqual(run("LLLL", "air"), ["airOne", "airTwo", "airThree", "slam"]);
});

test("every move is reachable, lands before it can be cancelled, and is listed if named", () => {
  const seen = new Set(["finisher"]);
  for (const context of ["ground", "air", "dodge", "sprint"]) {
    for (let n = 0; n < 16; n++) run(n.toString(2).padStart(4, "0").replace(/0/g, "L").replace(/1/g, "H"), context).forEach((m) => seen.add(m));
  }
  const listed = COMBO_LIST.map(([names]) => names).join();
  for (const [key, move] of Object.entries(MOVES)) {
    assert.ok(seen.has(key), `${key} unreachable`);
    assert.ok(move.hits.at(-1) < move.cancel, key);
    if (move.name && key !== "finisher") assert.ok(listed.includes(move.name), `${move.name} not listed`);
  }
});
