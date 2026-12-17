import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../remote/session.js";
import { initialPreset, presets, stepPreset, hostPresets } from "../remote/stop-presets.js";

const [standard, cautious, extra] = presets;
const sample = (session, value, time, preset, sampledAt = time) =>
  session.pressure(value, 12, time, 2, preset.lead, {startPercent: preset.startPercent, sampledAt});

test("VacuGlide settings have independent timing and start points", () => {
  assert.deepEqual(presets.map(p => [p.startPercent, p.lead]), [[88,350],[75,500],[60,750]]);
  for (const p of presets) {
    const s = new Session();
    s.arm(0);
    const threshold = 2 + p.startPercent / 10;
    for (const [i,offset] of [3,2,.01].entries())
      assert.equal(sample(s, threshold - offset, i * 100, p),false);
    assert.ok(sample(s,threshold,300,p));
    assert.equal(s.earlyAt,threshold);
  }
});

test("a steady rise reaches each look-ahead window at its own time", () => {
  for (const p of presets) {
    const s = new Session();
    s.arm(0);
    let time = 0;
    while (time < 1000 && !sample(s,11 + time / 1000,time,p)) time += 50;
    assert.equal(time,1000 - p.lead);
  }
});

test("a live change reuses the trend without inventing a sample or backdating cooldown", () => {
  const s = new Session();
  s.arm(0);
  for (const [i,v] of [6,7,8].entries()) assert.equal(sample(s,v,i*100,standard),false);
  assert.equal(sample(s,8,240,cautious,200),false);
  assert.equal(s.trend.samples.length,3);
  assert.ok(sample(s,8,270,extra,200));
  assert.equal(s.until,15270);
  assert.equal(s.earlyAt,8);
  sample(s,11,300,standard);
  sample(s,7,15269,standard);
  sample(s,8,15270,standard);
  assert.equal(s.until,15270);
  assert.equal(s.edges,1);
  sample(s,7.99,15300,standard);
  assert.equal(s.until,0);
  assert.equal(s.trend.samples.length,0);
});

test("a high flat reading, a single spike or a falling signal cannot predict a stop", () => {
  for (const p of presets) {
    for (const series of [[9,9,9],[4,4,11.9],[11.9,11.8,11.7]]) {
      const s = new Session();
      s.arm(0);
      for (const [i,v] of series.entries()) assert.equal(sample(s,v,i*100,p),false);
      assert.ok(sample(s,12,300,p));
      assert.equal(s.earlyAt,null);
      assert.equal(s.edges,1);
    }
    const fresh = new Session();
    fresh.arm(0);
    assert.ok(sample(fresh,13,0,p));
    assert.equal(fresh.earlyAt,null);
  }
});

test("saved host choices take precedence and feedback never wraps", () => {
  assert.equal(initialPreset(null,0),standard);
  assert.equal(initialPreset("missing",350),standard);
  assert.equal(initialPreset(null,500),cautious);
  assert.equal(initialPreset(null,750),extra);
  assert.equal(initialPreset("default",750),standard);
  assert.equal(initialPreset("extra",350),extra);
  assert.equal(stepPreset(standard,-1),standard);
  assert.equal(stepPreset(extra,1),extra);
  assert.equal(stepPreset(cautious,0),cautious);
  assert.equal(stepPreset(extra,-1),cautious);
  assert.equal(stepPreset(standard,1),cautious);
});

test("ratings are host-only, apply once per cooldown and persist only the chosen preset", t => {
  const elements = {};
  const button = () => ({setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}});
  const ratings = [-1,0,1].map(step=>({...button(),dataset:{step}}));
  const choices = [];
  const storage = new Map();
  const stub = (name, value) => {
    const d = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>d ? Object.defineProperty(globalThis,name,d) : delete globalThis[name]);
  };
  stub("document",{
    getElementById: id => elements[id] ??= {append:b=>choices.push(b),querySelectorAll:()=>ratings},
    createElement: () => ({...button(),dataset:{}}),
  });
  stub("localStorage",{getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)});
  let host = false, cooldown = false;
  const init = demo => hostPresets({demo,previousLead:350,enabled:()=>host,canRate:()=>cooldown,onChange(){}});
  const live = init(false);
  choices[2].onclick();
  assert.equal(live.current,standard);
  host = true;
  ratings[2].onclick();
  assert.equal(live.current,standard);
  cooldown = true;
  live.beginCooldown();
  ratings[2].onclick();
  ratings[2].onclick();
  assert.equal(live.current,cautious);
  assert.equal(choices[1]["aria-pressed"],"true");
  live.beginCooldown();
  ratings[1].onclick();
  assert.equal(live.current,cautious);
  live.beginCooldown();
  ratings[0].onclick();
  assert.equal(live.current,standard);
  choices[2].onclick();
  assert.deepEqual([...storage.values()],["extra"]);
  const demo = init(true);
  assert.equal(demo.current,standard);
  choices[4].onclick();
  assert.equal(demo.current,cautious);
  assert.equal(init(false).current,extra);
});
