import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { circleBox, createPanels, firstHit, segmentBox, STATICS } from "./arena.ts";
import { COMBO_LIST, COST, MOVES, nextMove, nextPower, POWER_LIST, POWER_SINCE, POWERS } from "./moves.ts";
import { Pace } from "./pace.ts";
import { expand, open, squeeze } from "./squeeze.ts";
import { PRESETS, RUNGS, sceneRatio } from "./settings.ts";
import { bossPhase, chooseFinisher, difficulty, LADDER, MOVE_SINCE } from "./rounds.ts";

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
  assert.deepEqual(run("LLLLL"), ["jab", "cross", "hook", "kick", "launcher"]);
  assert.deepEqual(run("LLLHH"), ["jab", "cross", "hook", "hurricane", "butterfly"]);
  assert.deepEqual(run("LLHH"), ["jab", "cross", "sweep", "axe"]);
  assert.deepEqual(run("LHLLL"), ["jab", "elbow", "backfist", "bodyShots", "uppercut"]);
  assert.deepEqual(run("HLLH"), ["hammer", "lowKick", "frontKick", "highKick"]);
  assert.deepEqual(run("LLLLLL").at(-1), "jab");
});

test("a launch opens a fresh air string, and landing closes it", () => {
  const launch = nextMove("LLLL", "L", "ground");
  const first = nextMove(launch.path, "L", "air");
  assert.equal(first.name, "airOne");
  assert.equal(nextMove(first.path, "H", "air").name, "airTwist");
  assert.equal(nextMove(first.path, "L", "ground").name, "jab");
  assert.deepEqual(run("LLLL", "air"), ["airOne", "airTwo", "airThree", "slam"]);
});

test("every move is reachable, lands before it can be cancelled, and is listed if named", () => {
  const seen = new Set();
  for (const context of ["ground", "air", "jump", "dodge", "sprint", "counter", "away", "floor"]) {
    for (const round of [1, 10]) {
      for (let n = 0; n < 32; n++) {
        let path = "";
        for (const b of n.toString(2).padStart(5, "0").replace(/0/g, "L").replace(/1/g, "H")) {
          const step = nextMove(path, b, context, round);
          seen.add(step.name);
          path = step.path;
        }
      }
    }
  }
  const listed = COMBO_LIST.map(([names]) => names).join();
  for (const [key, move] of Object.entries(MOVES)) {
    assert.ok(seen.has(key), `${key} unreachable`);
    assert.ok(move.hits.at(-1) < move.cancel, key);
    if (move.name) assert.ok(listed.includes(move.name), `${move.name} not listed`);
  }
});

test("no press ever yields a locked move, and every round adds something real", () => {
  for (let round = 1; round <= 10; round++) {
    for (const context of ["ground", "air", "jump", "dodge", "sprint", "counter", "away", "floor"]) {
      for (let n = 0; n < 32; n++) {
        let path = "";
        for (const b of n.toString(2).padStart(5, "0").replace(/0/g, "L").replace(/1/g, "H")) {
          const step = nextMove(path, b, context, round);
          assert.ok((MOVE_SINCE[step.name] ?? 1) <= round, `${step.name} in round ${round}`);
          path = step.path;
        }
      }
    }
  }
  assert.deepEqual(LADDER.map((r) => r.enemies.length), [4, 6, 8, 10, 12, 14, 16, 18, 20, 1]);
});

test("elites and strikers are spread through a round, not bunched", () => {
  for (const { enemies } of LADDER.slice(4, 9)) {
    const half = enemies.length / 2;
    for (const role of ["elite", "striker"]) {
      const early = enemies.filter((r, i) => r === role && i < half).length;
      const all = enemies.filter((r) => r === role).length;
      assert.ok(Math.abs(early - all / 2) <= 1, `${role} ${early} of ${all}`);
    }
  }
});

test("enemies only get harder", () => {
  for (let r = 2; r <= 10; r++) {
    const [a, b] = [difficulty(r - 1), difficulty(r)];
    for (const k of ["hp", "damage", "speed", "attackers", "block", "dodge", "counter"]) assert.ok(b[k] >= a[k], `${k} at ${r}`);
    assert.ok(b.windup < a.windup && b.windup > 0.7);
  }
  assert.deepEqual([1, 0.67, 0.5, 0.33, 0].map(bossPhase), [1, 1, 2, 3, 3]);
});

test("the finisher fits the moment and does not repeat", () => {
  const base = { round: 9, distance: 2, airborne: false, wall: false, crowd: 1, bulletTime: false, bossOpen: false, last: null };
  const pick = (o) => chooseFinisher({ ...base, ...o });
  assert.equal(pick({}), "martial");
  assert.equal(pick({ last: "martial" }), "martial");
  assert.equal(pick({ distance: 8 }), null);
  assert.equal(pick({ wall: true }), "wall");
  assert.equal(pick({ crowd: 4 }), "crowd");
  assert.equal(pick({ airborne: true }), "aerial");
  assert.equal(pick({ bulletTime: true, distance: 9 }), "deadTime");
  assert.equal(pick({ round: 1, wall: true, crowd: 4, bulletTime: true }), "martial");
  assert.equal(pick({ distance: 15, bulletTime: true }), null);
  assert.equal(pick({ bossOpen: true, distance: 9 }), "ultimate");
});

test("every captured move has its take, with a frame for each blow", async () => {
  const bytes = await readFile(new URL("../../public/zero-protocol/cast/motion.zpc", import.meta.url));
  const { header: { bones, takes }, data: numbers } = open(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const data = new Int16Array(numbers);
  const source = await readFile(new URL("fighter.ts", import.meta.url), "utf8");
  const used = [...source.matchAll(/take\("(\w+)", ([\d.]+)(?:, \[([^\]]*)\])?\)/g)];
  assert.ok(used.length > 15);
  for (const [, name, , hits] of used) {
    assert.ok(takes[name], name);
    if (hits) assert.equal(takes[name].marks.length, hits.split(",").length, name);
  }
  /* Every capture a move may be dealt exists, and has a frame for each of its blows. */
  const clips = new Map(used.map(([, name, , hits]) => [name, hits?.split(",").length ?? 0]));
  const named = new Map([...source.matchAll(/^  (\w+): .*?take\("(\w+)"/gm)].map(([, clip, take]) => [clip, take]));
  for (const [key, move] of Object.entries({ ...MOVES, ...POWERS })) {
    assert.ok(named.has(move.clip) || !move.cast, key);
    for (const c of move.also ?? []) {
      const take = named.get(c.replace("-", ""));
      assert.ok(take, `${key} deals ${c}`);
      assert.ok(clips.get(take) >= Math.min(move.hits.length, clips.get(named.get(move.clip)) ?? 1), `${key} deals ${c}`);
    }
  }
  for (const [name, { start, frames, marks }] of Object.entries(takes)) {
    assert.ok(marks.every((m, i) => m < frames && (!i || m > marks[i - 1])), name);
    assert.ok(start + frames * (bones.length * 4 + 2) <= data.length, name);
  }
});

test("squeezed numbers come back exactly, whatever they are", () => {
  const plain = new Uint8Array(48).map((_, i) => (i * 97 + (i % 5) * 61) & 255);
  plain.set([0, 0, 255, 255, 0, 128, 255, 127]);
  const sections = [[0, 24, 2, 4], [24, 12, 1, 3], [36, 12, 2, 1]];
  assert.deepEqual(expand(squeeze(plain, sections), sections), plain);
});

test("Power finishes a string, reads the stick, and is never locked, dear or out of reach", () => {
  const at = { air: null, push: null, near: true, focus: 99 };
  const p = (path, o = {}, round = 10) => nextPower(path, { ...at, ...o }, round);
  assert.deepEqual([p("LL"), p("LH"), p(""), p("", { focus: 100 }), p("", { push: "toward" }), p("", { push: "away" })], ["eclipse", "detonate", "fissure", "dynasty", "checkmate", "ward"]);
  assert.deepEqual([p("P:detonate"), p("P:fissure"), p("^L", { air: "them" }), p("", { air: "you" })], ["checkmate", "crownfire", "fallingStar", "dropfire"]);
  assert.equal(p("", { focus: 14 }), null);
  const seen = new Set();
  for (let round = 1; round <= 10; round++) {
    for (const path of ["", "L", "H", "P:fissure", "P:detonate", "P:dynasty"]) for (const air of [null, "them", "you"]) for (const push of [null, "toward", "away"]) for (const near of [true, false]) for (const focus of [0, 20, 60, 100]) {
      const name = nextPower(path, { air, push, near, focus }, round);
      if (!name) continue;
      seen.add(name);
      assert.ok(POWER_SINCE[name] <= round && COST[name] <= focus && (near || (name !== "checkmate" && name !== "dynasty")), `${name} ${round} ${focus}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(COST).sort());
  assert.deepEqual(POWER_LIST.map((r) => r[2]).sort(), Object.keys(COST).sort());
});

/** Runs a pace against a pretend device whose frame length depends on the rung. */
const drive = (pace, seconds, frame, calm = () => true) => {
  const seen = [];
  for (let t = 0, i = 0; t < seconds; i++) {
    const dt = frame(pace.rung, t, i);
    if (pace.feed(dt, calm(t))) seen.push(pace.rung);
    t += dt;
  }
  return seen;
};

test("automatic quality settles where frames arrive on time", () => {
  const phone = [1 / 38, 1 / 45, 1 / 60, 1 / 60, 1 / 60, 1 / 60];
  const pace = new Pace(6, 0, 1 / 60);
  drive(pace, 120, (rung) => phone[rung]);
  assert.equal(pace.good, 2);
  assert.equal(pace.rung, 2);
  /* A rung that failed twice is left alone, so quality does not see-saw. */
  assert.deepEqual(drive(pace, 120, (rung) => phone[rung]), []);
});

test("automatic quality climbs only in a lull, and only as far as it holds", () => {
  const pace = new Pace(6, 3, 1 / 60);
  assert.deepEqual(drive(pace, 60, () => 1 / 60, () => false), []);
  drive(pace, 60, () => 1 / 60);
  assert.equal(pace.rung, 0);
});

test("a frame rate capped by the system does not cost picture quality", () => {
  const pace = new Pace(6, 1, 1 / 60);
  drive(pace, 40, () => 1 / 30);
  assert.ok(pace.capped);
  assert.equal(pace.rung, 1);
  /* Low Power Mode switched off again. */
  drive(pace, 40, () => 1 / 60);
  assert.ok(!pace.capped);
});

test("uneven frames count as slow even when the average is fine", () => {
  const pace = new Pace(6, 0, 1 / 60);
  drive(pace, 6, (rung, t, i) => (rung ? 1 / 60 : i % 2 ? 0.006 : 0.0273), () => false);
  assert.ok(pace.rung > 0);
  assert.ok(new Pace(6, 99, 1 / 60).rung === 5);
});

test("a single hitch does not cost picture quality", () => {
  const pace = new Pace(6, 0, 1 / 60);
  assert.deepEqual(drive(pace, 60, (rung, t, i) => (i % 400 > 390 ? 0.06 : 1 / 60)), []);
});

test("a pause or hidden tab is not mistaken for a slow device", () => {
  const pace = new Pace(6, 0, 1 / 60);
  assert.deepEqual(drive(pace, 30, (rung, t, i) => (i % 50 ? 1 / 60 : 3)), []);
});

test("a device too slow for four frames a second still gets less to draw", () => {
  const pace = new Pace(7, 0, 1 / 60);
  drive(pace, 60, (rung) => [0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05][rung]);
  assert.equal(pace.rung, 6);
});

test("every preset keeps within its pixel budget on any screen", () => {
  for (const p of Object.values(PRESETS)) for (const [w, h] of [[667, 375], [852, 393], [956, 440], [1366, 1024], [2560, 1440]]) {
    const r = sceneRatio(p, 1, w, h, 3);
    assert.ok(r <= p.ratio && (r === 0.7 || w * h * r * r <= p.budget * 1.0001e6));
  }
  for (const { rungs, start } of Object.values(RUNGS)) assert.ok(rungs[start] && rungs.every(([q]) => PRESETS[q]));
});

test("the mirror shows a point where its reflection meets the floor", async () => {
  const { sink } = await import("./mirror.ts");
  const camera = new THREE.PerspectiveCamera(55, 2, 0.1, 100);
  camera.position.set(1, 1.6, 5);
  camera.lookAt(-0.5, 1.1, -3);
  camera.rotateZ(0.05);
  camera.updateMatrixWorld();
  const find = sink(camera, new THREE.PerspectiveCamera(), new THREE.Matrix4());
  for (const p of [[0, 1.8, -2], [-1.5, 0.4, -4], [2, 1, 0]]) {
    const point = new THREE.Vector3(...p);
    const below = point.clone().setY(-point.y);
    /* Where the eye, looking at the reflection, crosses the floor. */
    const floor = camera.position.clone().lerp(below, camera.position.y / (camera.position.y + point.y));
    assert.ok(Math.abs(floor.y) < 1e-9);
    const [a, b] = [point, floor].map((v) => v.clone().applyMatrix4(find));
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
  }
});
