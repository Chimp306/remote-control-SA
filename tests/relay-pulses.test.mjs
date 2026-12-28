import test from "node:test";
import assert from "node:assert/strict";
import { PulseDetector, PulseTrack, previewRecovery } from "../remote/pulses.js";

function detect(values,base=0,cutoff=10) {
  const detector = new PulseDetector();
  const events = [];
  values.forEach((v,index) => {
    const at = index * 100;
    detector.sample(v,base,cutoff,at);
    if (detector.latest(at)?.at === at) events.push(detector.latest(at));
  });
  return events;
}

test("quiet at rest, during noise, slow drift, constant pressure and a sustained hold", () => {
  assert.deepEqual(detect([2,2,2.1,1.97,2,2.05,1.92,2]),[]);
  assert.deepEqual(detect(Array.from({length:100},(_,i)=>i*.08)),[]);
  assert.deepEqual(detect([2,8,8,8,8,8,8,8,8,8,8,8,2]),[]);
});

test("multiple short pressure peaks above the display ceiling still register", () => {
  assert.deepEqual(detect([11,14,13,12,11,12.5,12,11,11,11.8,11]),[
    {at:200,size:3}, {at:600,size:2}, {at:1000,size:1}
  ]);
  assert.deepEqual(detect([-1,-.3,-1],-1,9),[{at:200,size:1}]);
});

test("never interpret cutoff edits, new sessions or gaps as a pulse", () => {
  const d = new PulseDetector();
  d.sample(4,0,10,10);
  d.sample(8,0,10,50);
  d.sample(4,0,9,130);
  assert.equal(d.latest(130),null);
  d.sample(7,0,9,200);
  d.sample(3,0,9,600);
  assert.equal(d.latest(600),null);
  d.sample(7,0,9,700);
  d.reset();
  d.sample(3,0,9,800);
  assert.equal(d.latest(800),null);
  d.sample(6,0,9,900);
  d.sample(3,0,9,990);
  assert.deepEqual(d.latest(1040),{at:990,size:3});
  assert.equal(d.latest(1300),null);
});

test("rapid fluctuations cannot repeatedly trigger the guest", () => {
  const events = detect([1,4,1,4,1,4,1,4,1,4,1,4]);
  assert.deepEqual(events.map(p=>p.at),[200,600,1000]);
  assert.ok(events[1].at-events[0].at>=320);
});

test("only one alert per fresh event, no replay on resume or delayed bursts", () => {
  const t = new PulseTrack();
  const update = (stamp,at,now=stamp,visible=true,size=2) =>
    t.read({stamp,held:true,edgeAt:0,pulse:{at,size}},now,visible);
  assert.equal(update(100,90),undefined);
  assert.equal(update(200,190),2);
  assert.equal(update(300,190),undefined);
  assert.equal(update(400,190),undefined);
  assert.equal(update(500,190),undefined);
  assert.equal(update(600,590,600,false),undefined);
  assert.equal(update(700,590),undefined);
  assert.equal(update(800,790),2);
  assert.equal(update(1200,1190,875),undefined);
  assert.equal(update(1500,1450,1500),undefined);
  assert.equal(update(1600,1580,1600,true,10000),undefined);
  assert.equal(update(1700,1750),undefined);
  assert.equal(update(1800,1300),undefined);
  assert.equal(t.events.length,2);
  t.reset();
  assert.deepEqual(t.events,[]);
});

test("preview peaks subside and never loop during a long cooldown", () => {
  const values = Array.from({length:600},(_,i)=>previewRecovery(i*100)*75);
  const events = detect(values,0,75);
  assert.ok(events.length>=6);
  assert.equal(events[0].size,3);
  assert.equal(events.at(-1).size,1);
  assert.ok(events.at(-1).at<15000);
  assert.ok(values.at(-1)<.1);
});

test("a distinct pressure pulse during a steady build works at any sample offset", () => {
  for (let position=8; position<=24; position++) {
    const v = Array.from({length:32},(_,i)=>2+i*.21+(i===position ? 1.4 : 0));
    const events = detect(v);
    assert.equal(events.length,1);
    assert.equal(events[0].at,(position+1)*100);
  }
});

test("guest accepts pulses only in the current edge cooldown", () => {
  const t = new PulseTrack();
  const read = (stamp,held,edgeAt,at) =>
    t.read({stamp,held,edgeAt,pulse:{at,size:2}},stamp,true);
  assert.equal(read(100,false,null,90),undefined);
  assert.equal(read(200,false,null,190),undefined);
  assert.equal(read(300,true,260,210),undefined);
  assert.equal(read(400,true,260,250),undefined);
  assert.equal(read(500,true,260,460),2);
  assert.equal(t.events.length,1);
  assert.equal(read(800,false,null,780),undefined);
  assert.equal(t.events.length,0);
  assert.equal(read(900,true,890,780),undefined);
  assert.equal(read(1000,true,890,970),2);
  assert.equal(t.events.length,1);
});
