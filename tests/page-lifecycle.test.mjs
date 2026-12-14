import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sessionClock, deviceFetch } from '../app/session-clock.js';
import { lifecycleDecision } from '../app/page-lifecycle.js';

test('a hidden tab continues and freeze, pagehide, or a blind resume stops', () => {
  assert.equal(lifecycleDecision({ type: 'visibilitychange' }), 'continue');
  assert.equal(lifecycleDecision({ type: 'visibilitychange', stillRunning: true }), 'continue');
  assert.equal(lifecycleDecision({ type: 'resume', stillRunning: false }), 'continue');
  assert.equal(lifecycleDecision({ type: 'freeze' }), 'stop');
  assert.equal(lifecycleDecision({ type: 'pagehide' }), 'stop');
  assert.equal(lifecycleDecision({ type: 'resume', stillRunning: true }), 'stop');
});

test('SUC still stops only when the page is frozen or leaving, and the two play consoles use the shared session clock', () => {
  const suc = fs.readFileSync(new URL('../suc/index.html', import.meta.url), 'utf8');
  const solo = fs.readFileSync(new URL('../solo/app.js', import.meta.url), 'utf8');
  assert.match(suc, /lifecycleDecision/);
  assert.match(suc, /addEventListener\('freeze'/);
  assert.match(suc, /addEventListener\('pagehide'/);
  assert.doesNotMatch(suc, /Page hidden\. Resume explicitly/);
  const relay = fs.readFileSync(new URL('../remote/app.js', import.meta.url), 'utf8');
  for (const page of [solo, relay]) {
    assert.match(page, /sessionClock\(\{/);
    assert.match(page, /options\.background/);
    assert.match(page, /timer\.pulse\(\)/);
  }
});

function fixture(t) {
  const doc = new EventTarget(), win = new EventTarget();
  const events = [];
  let worker, pageTimer, now = 0, wall = 0, running = true;
  const mock = (name, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable:true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  };
  mock('document', doc);
  mock('window', win);
  mock('Worker', class { constructor() { worker = this; } });
  mock('setInterval', callback => { pageTimer = callback; });
  mock('performance', {now: () => now});
  t.mock.method(Date, 'now', () => wall);
  const timer = sessionClock({
    tick() { if (running) events.push('work'); },
    active: () => running,
    interrupt() { running = false; events.push('stop'); },
    hide: () => events.push('hide'),
    show: () => events.push('show'),
    fault: assert.fail
  });
  timer.reset();
  return {
    timer, events, worker, pageTimer, doc, win,
    advance(ms, asleep=false) { if (!asleep) now += ms; wall += ms; },
    hidden(value) { doc.hidden = value; doc.dispatchEvent(new Event('visibilitychange')); }
  };
}

test('switching apps preserves a live clock and fresh sensor pulses cover throttled timers', t => {
  const f = fixture(t);
  f.hidden(true);
  for (let i = 0; i < 100; i++) {
    f.advance(100);
    f.timer.pulse();
    f.worker.onmessage({data:Date.now()});
    f.pageTimer();
  }
  f.hidden(false);
  assert.deepEqual(f.events, ['hide',...Array(100).fill('work'),'show']);
});

test('stale worker messages are ignored and the page timer can take over', t => {
  const f = fixture(t);
  f.advance(300);
  f.worker.onmessage({data:0});
  assert.deepEqual(f.events,[]);
  f.pageTimer();
  f.advance(100);
  f.worker.onmessage({data:400});
  assert.deepEqual(f.events,['work','work']);
});

for (const event of ['freeze','pagehide','resume']) test(event + ' interrupts an active session without auto-resuming', t => {
  const f = fixture(t);
  f.hidden(true);
  (event === 'pagehide' ? f.win : f.doc).dispatchEvent(new Event(event));
  f.doc.dispatchEvent(new Event('resume'));
  f.hidden(false);
  f.advance(100);
  f.timer.pulse();
  assert.deepEqual(f.events,['hide','stop','show']);
});

for (const asleep of [true,false]) test('a blind gap is detected before the next sample, monotonic clock paused = '+asleep, t => {
  const f = fixture(t);
  f.hidden(true);
  f.advance(501,asleep);
  assert.equal(f.timer.check(),false);
  f.hidden(false);
  f.advance(100);
  f.timer.pulse();
  assert.deepEqual(f.events,['hide','stop','show']);
});

test('only VacuGlide stop and close requests can survive navigation', t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', (url,options) => sent.push(!!options.keepalive));
  deviceFetch('/vacuglide/target-speed/stop',{});
  deviceFetch('/vacuglide/valve/stroke-plus',{body:'{"valveState":false}'});
  deviceFetch('/vacuglide/valve/stroke-minus',{body:'{"valveState":true}'});
  deviceFetch('/vacuglide/target-speed',{body:'{"targetSpeed":8}'});
  assert.deepEqual(sent,[true,true,false,false]);
});
