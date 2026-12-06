import { test } from "node:test";
import assert from "node:assert/strict";
import { Session } from "./session.js";
const input = (s, t, overrides = {}) =>
  s.command(
    {
      epoch: s.epoch,
      stamp: t,
      level: 80,
      position: 0.7,
      mode: "Together",
      ...overrides,
    },
    t,
  );
test("host grant, fresh command and current epoch are all required", () => {
  const s = new Session();
  input(s, 0);
  assert.deepEqual(s.channels(0, "lush"), [0, 0]);
  s.arm();
  input(s, 3000, { stamp: 0 });
  assert.equal(s.level, 0);
  input(s, 3100);
  assert.deepEqual(s.channels(3100, "lush"), [80, 0]);
  assert.deepEqual(s.channels(3800, "lush"), [0, 0]);
  let epoch = s.epoch;
  s.stop();
  s.arm();
  input(s, 3801, { epoch });
  assert.equal(s.level, 0);
});
test("edge zeroes both channels, holds while high and needs fresh input", () => {
  const s = new Session();
  s.arm();
  input(s, 1);
  s.pressure(22, 22, 2);
  assert.equal(s.edges, 1);
  assert.deepEqual(s.channels(2, "opossum"), [0, 0]);
  assert.equal(s.seconds, 15);
  s.cooldown(16);
  assert.equal(s.until, 16002);
  s.cooldown(3);
  assert.equal(s.seconds, 10);
  assert.equal(s.until, 10002);
  s.pressure(23, 22, 10003);
  assert.equal(s.edges, 1);
  assert.ok(s.until);
  s.pressure(20, 22, 10004);
  assert.equal(s.until, 0);
  assert.equal(s.level, 0);
  s.pressure(22, 22, 10100);
  assert.equal(s.edges, 2);

});
test("Opossum drives independent channels in alternate and chase modes", () => {
  const s = new Session();
  s.arm();
  input(s, 0, { mode: "Alternate" });
  assert.deepEqual(s.channels(0, "opossum"), [80, 0]);
  assert.deepEqual(s.channels(601, "opossum"), [0, 80]);
  input(s, 602, { mode: "Chase" });
  const [a, b] = s.channels(900, "opossum");
  assert.ok(Math.abs(a - 40) < 0.01 && Math.abs(b - 40) < 0.01);
});

test("six distinct Opossum patterns stay within the held level and release to zero", () => {
  const traces = new Set();
  for (const mode of ["Chase", "Alternate", "Together", "Echo", "Heartbeat", "Tide"]) {
    const session = new Session();
    session.arm();
    const samples = [];
    for (let t = 0; t <= 12000; t += 100) {
      input(session, t, { mode, level: 45 });
      const pair = session.channels(t, "opossum");
      assert.ok(pair.every(value => value >= 0 && value <= 45));
      samples.push(pair.map(Math.round));
    }
    assert.equal(session.mode, mode);
    traces.add(JSON.stringify(samples));
    input(session, 12100, { mode, level: 0 });
    assert.deepEqual(session.channels(12100, "opossum"), [0, 0]);
  }
  assert.equal(traces.size, 6);
});

test("time played includes cooldown and excludes pauses between grants", () => {
  const s = new Session();
  s.arm(1000);
  s.pressure(20, 15, 3000);
  assert.equal(s.elapsed(8000), 7000);
  s.stop(9000);
  assert.equal(s.elapsed(16000), 8000);
  s.arm(20000);
  assert.equal(s.elapsed(21000), 9000);
});
