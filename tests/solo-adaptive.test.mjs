import test from 'node:test';
import assert from 'node:assert/strict';
import { Conductor, catalogue, recovery } from '../solo/conductor.js';
import { Output } from '../solo/transport.js';
import { mapRequestPath } from '../scripts/site-paths.mjs';
import { menuMarkup } from '../app/gate.js';

const config = {
  toy:'opossum', calibration:{zero:0,baseline:2,half:8,full:18}, cutoff:13,
  auto:true, civet:true, power:43, style:'tease', mode:'random', minutes:15,
  min:2, max:10, include:null,
};
function session(patch = {}) {
  const engine = new Conductor(() => .25);
  engine.configure({...config, ...patch},0);
  engine.pressure(2,0);
  assert.ok(engine.start(0));
  return engine;
}
function play(e, from, to, pressure = 3) {
  for (let t=from; t<=to; t+=100) {
    e.pressure(pressure,t);
    e.tick(t);
  }
}
function silent(e) { assert.deepEqual(e.output,{a:0,b:0}); }

test('menu and development routes expose both consoles', () => {
  assert.match(menuMarkup(),/href="\/remote\/"/);
  assert.equal(mapRequestPath('/remote').redirect,'/remote/');
  assert.equal(mapRequestPath('/remote/').file,'/remote/index.html');
});

test('adaptive start requires a calibrated, fresh reading below cutoff even when manual Civet is off', () => {
  const e = new Conductor();
  e.configure({...config,civet:false},0);
  assert.equal(e.start(0),false);
  e.pressure(14,50);
  assert.equal(e.start(100),false);
  e.pressure(5,100);
  assert.equal(e.start(1700),false);
  e.pressure(3,1800);
  e.configure({...config,calibration:{...config.calibration, half:20}},1800);
  assert.equal(e.start(1800),false);
  silent(e);
});

test('quicker builds get longer rests, history is smoothed and all rests respect limits', () => {
  assert.equal(recovery(5000,null,10,30).seconds,30);
  assert.equal(recovery(90000,null,10,30).seconds,10);
  assert.ok(recovery(40000,10000,10,30).seconds > recovery(40000,65000,10,30).seconds);
  let prior = 31;
  for (let t=0; t<120000; t+=100) {
    const s = recovery(t,null,10,30).seconds;
    assert.ok(s<=prior && s>=10 && s<=30);
    prior = s;
  }
});

test('cutoff cuts both channels synchronously, held pressure cannot retrigger or resume', () => {
  const e = session();
  play(e,100,6000);
  const before = e.pattern;
  e.pressure(13,6050);
  assert.equal(e.restLength,10);
  assert.notEqual(before,e.pattern);
  silent(e);
  play(e,6100,18000,17);
  assert.equal(e.edges,1);
  assert.equal(e.phase,'resting');
  silent(e);
  play(e,18100,18900,3);
  assert.equal(e.phase,'resting');
  e.pressure(12.9,19000);
  play(e,19100,19900,3);
  assert.equal(e.phase,'resting');
  play(e,20000,20100,3);
  assert.equal(e.phase,'playing');
  e.pressure(14,20200);
  assert.equal(e.edges,2);
  assert.equal(e.lastRound,200);
});

test('manual pause during recovery freezes duration, build and remaining rest until explicit resume', () => {
  const e = session();
  play(e,100,1100);
  e.pressure(15,1200);
  play(e,1300,1500);
  e.pause();
  const left = e.rest;
  play(e,1600,15100);
  assert.equal(e.elapsed,1500);
  assert.ok(e.start(15100));
  assert.equal(e.phase,'resting');
  assert.equal(e.rest,left);
  play(e,15200,17000);
  assert.equal(e.phase,'resting');
  silent(e);
  e.end();
  play(e,17100,20300);
  silent(e);
  assert.equal(e.edges,1);
  assert.ok(e.start(20300));
  assert.equal(e.edges,0);
  assert.equal(e.elapsed,0);
});

test('sensor dropout, stale samples and clock stalls always require a new start', () => {
  const e = session();
  for (let t=100; t<=1600; t+=100) e.tick(t);
  silent(e);
  assert.equal(e.phase,'paused');
  e.pressure(2,1700);
  e.tick(1800);
  silent(e);
  assert.ok(e.start(1800));
  e.pressure(2,100);
  assert.equal(e.sampleAt,1700);
  e.tick(2400);
  assert.equal(e.phase,'paused');
  silent(e);
  e.loseSignal();
  assert.equal(e.start(2410),false);
});

test('mid-session cutoff and power edits apply immediately, zero needs a deliberate resume', () => {
  const e = session();
  play(e,100,10000,10);
  e.configure({...config,cutoff:9},10010);
  assert.equal(e.edges,1);
  silent(e);
  const f = session();
  play(f,100,12000);
  f.configure({...config,power:0},12001);
  silent(f);
  assert.equal(f.phase,'paused');
  f.configure(config,12002);
  play(f,12100,15000);
  silent(f);
});

test('a change in pressure modifies the envelope before a trip', () => {
  const low = session({toy:'lush',include:['steady']});
  const high = session({toy:'lush',include:['steady']});
  play(low,100,8000,2);
  play(high,100,8000,12.8);
  assert.ok(low.output.a > high.output.a * 2);
  assert.equal(high.edges,0);
});

for (const toy of ['opossum','lush','vacuglide']) {
  test(toy + ' respects pattern exclusions, rotates before the first edge and stays under the cap', () => {
    const ids = catalogue(toy).slice(0,2).map(p => p.id);
    for (const style of ['silk','tease','wild']) {
      const e = session({toy,style,include:ids});
      const used = new Set(), levels = new Set();
      for (let t=100;t<60000;t+=100) {
        e.pressure(5,t);
        const {a,b} = e.tick(t);
        assert.ok(a>=0 && a<=43 && b>=0 && b<=43);
        if (toy !== 'opossum') assert.equal(b,0);
        used.add(e.pattern.id);
        levels.add(Math.round(a));
      }
      assert.deepEqual(used,new Set(ids));
      assert.ok(levels.size>4);
    }
  });
  test(toy + ' manual mode works without Civet and respects the session end time', () => {
    const e = session({toy, mode:catalogue(toy)[0].id, auto:false, civet:false, minutes:5});
    for (let t=100;t<300000;t+=100) e.tick(t);
    assert.equal(e.phase,'playing');
    e.tick(300000);
    silent(e);
    assert.equal(e.finished,true);
  });
}
test('no new output passes an outstanding or failed priority stop',async () => {
  let resolve;
  const sent = [], faults = [];
  const dev = { setOutput:async (...params) => sent.push(params), stop:() => new Promise(done => { resolve=done; }) };
  const out = new Output(dev, reason => faults.push(reason));
  const write = () => out.write('lush',{a:40,b:0},65,0,50);
  write();
  assert.equal(sent[0][1].a,26);
  const stopped = out.stop();
  write();
  assert.equal(sent.length,1);
  resolve({ sent:false,reason:'disconnected' });
  await stopped;
  write();
  assert.equal(sent.length,1);
  assert.equal(faults.length,1);
  assert.equal(out.unconfirmed,true);
});
test('cloud modulation is paced, cap reductions and zero bypass the rate gate', async () => {
  const sent = [];
  const out = new Output({
    setOutput:async (type,{a}) => sent.push(a),
    stop:async () => {sent.push(0); return {sent:true};},
  },assert.fail);
  const write = (a,t,limit=80) => out.write('vacuglide',{a,b:0},35,t,limit);
  write(60,0);
  write(70,500);
  write(30,600,30);
  write(0,700);
  await out.stopping;
  assert.deepEqual(sent,[60,30,0]);
});
