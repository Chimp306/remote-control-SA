import test from 'node:test';
import assert from 'node:assert/strict';
import { ZeroCheck, relativeKpa, sensorKpa } from '../remote/civet-zero.js';
import { Session } from '../remote/session.js';
import { DeviceManager } from '../solo2/devices.js';

function fixture() {
  const completed = [];
  let t = 0;
  const check = new ZeroCheck(()=>t,result=>completed.push(result));
  const push = (at,value)=>{ t=at; check.sample(value,at); };
  return {completed,check,push};
}
const device = {zeroCivet:async()=>{}};

test('zero waits for 12 settled notifications after the reset, including a stable negative residual', async () => {
  const {check,completed,push} = fixture();
  let release;
  const pending = check.start({zeroCivet:()=>new Promise(resolve=>{release=resolve;})});
  for (let i=0;i<13;i++) push(100*i,4);
  release();
  await pending;
  push(1699,9);
  for (let i=0;i<11;i++) push(1700+i*100,-2);
  assert.equal(completed.length,0);
  push(2800,-2);
  assert.deepEqual(completed,[{zero:-2}]);
  assert.equal(check.active,false);
  assert.equal(relativeKpa(-2,-2),0);
  assert.equal(relativeKpa(-1.9,-2),.1);
  assert.equal(relativeKpa(0,-2),2);
  assert.equal(relativeKpa(-2.11,-2),-.11);
});

test('display, entered cutoff and raw sensor trip are consistent across signed references', () => {
  for (const offset of [-2,-.01,0,1.15,2]) {
    const cutoff=sensorKpa(9.64,offset);
    assert.equal(relativeKpa(cutoff,offset),9.64);
    const s=new Session();
    s.arm(0);
    assert.equal(s.pressure(sensorKpa(9.63,offset),cutoff,100,offset),false);
    assert.equal(s.pressure(sensorKpa(9.64,offset),cutoff,200,offset),true);
  }
  assert.ok(Number.isNaN(sensorKpa(NaN,1)));
});

test('an unstable, interrupted or timed out zero cannot be used', async () => {
  const {check,completed,push}=fixture();
  await check.start(device);
  for(let i=0;i<30;i++) push(500+i*100, i%2 ? -2 : 1);
  assert.deepEqual(completed,[]);
  push(5501,0);
  assert.match(completed[0].error,/timed out/);
  await check.start(device);
  check.cancel('Disconnected');
  push(6500,0);
  assert.deepEqual(completed[1],{error:'Disconnected'});
  await check.start({zeroCivet:async()=>{throw Error('Write rejected');}});
  assert.deepEqual(completed[2],{error:'Write rejected'});
});

test('reset is restricted to a connected sensor and writes the pressure-only command',async()=>{
  const writes=[];
  const dev = new DeviceManager({fetchImpl:assert.fail});
  await assert.rejects(dev.zeroCivet(),/Connect/);
  const slot = dev.slots.civet;
  slot.desired = true;
  slot.state='connected';
  slot.write={writeValueWithResponse:async bytes=>{writes.push(Buffer.from(bytes).toString('hex'));}};
  await dev.zeroCivet();
  assert.deepEqual(writes,['66000000000000000000000002']);
  slot.closing=true;
  await assert.rejects(dev.zeroCivet(),/Connect/);
  assert.equal(writes.length,1);
});

test('simulation resets the fake input without writing Bluetooth or calling the cloud',async()=>{
  const dev = new DeviceManager({fetchImpl:assert.fail});
  await dev.setTest(true);
  await dev.connect('civet');
  dev.setFakePressure(-2);
  await dev.zeroCivet();
  assert.equal(dev.fakePressure,0);
});
