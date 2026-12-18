import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../remote/session.js';
import { TouchSession, speedFor, padLevel, TRACK_INSET, LEASE, DEFAULT, LIMIT, maxSpeed, motorTarget } from '../remote/touch.js';
import { ValveHold, valveWriter, HOLD_MS } from '../remote/valves.js';
import { DeviceManager } from '../solo2/devices.js';
import { vacuglideSpeed } from '../solo2/protocol.js';

const frame = (t,phase = 'move',y = .5, id = 1, epoch = 1) => ({
  type:'touch',stamp:t,phase,id,epoch,x:.3,y
});
function relay() {
  const state = new Session(), touch = new TouchSession();
  state.arm(0);
  const send = (packet,now = packet.stamp,limit = DEFAULT) => touch.input(packet,now,state,limit);
  return {state,touch,send};
}

test('the host maps the full speed bar linearly to the selected motor percentage', () => {
  assert.equal(DEFAULT,40);
  assert.equal(LIMIT,100);
  assert.equal(maxSpeed(DEFAULT),40);
  assert.equal(maxSpeed(100),100);
  assert.equal(maxSpeed(101),100);
  assert.equal(maxSpeed(0),0);
  assert.equal(maxSpeed(-100),0);
  assert.equal(speedFor(.9,NaN),0);
  for (let cap = 0; cap <= LIMIT; cap++) {
    const speeds = new Set();
    let last = 0;
    for(let i = 0; i <= 1000; i++) {
      const speed = speedFor(i/1000,cap);
      assert.ok(speed >= last);
      assert.equal(vacuglideSpeed(motorTarget(speed,cap),100),speed);
      assert.ok(speed >= Math.min(5,cap) && speed <= cap);
      speeds.add(speed);
      last = speed;
    }
    assert.equal(speeds.size,1+cap-Math.min(5,cap));
  }
  assert.deepEqual([0,TRACK_INSET,.5,1-TRACK_INSET,1].map(padLevel),[0,0,.5,1,1]);
  assert.deepEqual([0,.25,.5,.75,1].map(x=>speedFor(x,40)),[5,14,23,31,40]);
  assert.equal(motorTarget(90,40),40);
  assert.equal(motorTarget(41,40,true),1);
  assert.equal(motorTarget(41,0,true),0);
  assert.equal(motorTarget(NaN,50),0);
});

test('touch position sets speed from the first packet and old packets cannot restart after lift', () => {
  const {send,touch} = relay();
  send(frame(0,'move',1));
  assert.equal(touch.contact,null);
  send({...frame(5,'down',.5),level:100, speed:100});
  assert.equal(touch.contact.speed,23);
  send(frame(105,'move',0));
  assert.equal(touch.contact.speed,5);
  send(frame(205,'move',1));
  assert.equal(touch.contact.speed,40);
  send(frame(305,'end'));
  assert.equal(touch.contact,null);
  send(frame(405,'move',1));
  send(frame(505,'down',1));
  assert.equal(touch.contact,null);
  send(frame(605,'down',1,2));
  assert.equal(touch.contact.speed,40);
  send(frame(705,'end',0,1));
  assert.equal(touch.contact.id,2);
});

test('every starting point can reach the top and bottom without lifting or drifting', () => {
  for (const start of [0,.08,.25,.5,.75,.92,1]) {
    for (const cap of [1,4,5,10,27,40,50,51,75,99,100]) {
      const {send,touch,state} = relay();
      send(frame(0,'down',start),0,cap);
      const initial = touch.contact.speed;
      assert.equal(initial,speedFor(padLevel(start),cap));
      for (const [i,y] of [1,.5,0,.5,1,.05,start].entries()) {
        const now = 100*(i+1);
        send(frame(now,'move',y),now,cap);
        const expected = [cap,Math.round((Math.min(5,cap)+cap)/2),Math.min(5,cap),
          Math.round((Math.min(5,cap)+cap)/2),cap,Math.min(5,cap),initial][i];
        assert.equal(touch.update(now+10,state,cap).speed,expected);
      }
    }
  }
});

test('a low host limit takes precedence over the 5% floor and zero cancels contact', () => {
  const {send,touch,state} = relay();
  send(frame(0,'down',0));
  assert.equal(touch.contact.speed,5);
  assert.equal(touch.update(50,state,3).speed,3);
  send(frame(100,'move',1),100,3);
  assert.equal(touch.contact.speed,3);
  assert.equal(touch.update(150,state,0),null);
  send(frame(200,'move',1),200,40);
  assert.equal(touch.contact,null);
});

test('stale, invalid, backlogged and duplicated data never extend a hold indefinitely', () => {
  const {state,send,touch} = relay();
  send(frame(0,'down'),LEASE+1);
  send(frame(1000,'down'),800);
  send(frame(1000,'down',NaN));
  send(frame(1000,'down',0,1,2));
  assert.equal(touch.contact,null);
  send(frame(1100,'down',0));
  send(frame(1100,'move',.85),1450);
  assert.equal(touch.update(1100+LEASE,state,40),null);
  send(frame(1600,'move'));
  assert.equal(touch.contact,null);
  assert.equal(touch.summary().active,LEASE);
});

test('Civet cutoff, held pressure and rearm require fresh contact after cooldown', () => {
  const {state,send,touch} = relay();
  send(frame(0,'down',0));
  send(frame(150,'move',.8));
  assert.equal(state.pressure(14,13,250),true);
  touch.edge(250);
  state.cooldown(30);
  assert.equal(state.until,30250);
  send(frame(400,'down',.5,2,state.epoch));
  assert.equal(touch.contact,null);
  state.pressure(14,13,31000);
  assert.ok(state.until);
  state.pressure(3,13,32000);
  send(frame(32100,'move',1,2,state.epoch));
  send(frame(32200,'down',1,3,1));
  assert.equal(touch.contact,null);
  send(frame(32300,'down',1,4,state.epoch));
  assert.equal(touch.contact.speed,40);
  assert.equal(touch.summary().last,250);
  state.stop(32400);
  assert.equal(touch.update(32400,state,40),null);
  state.arm(32500);
  send(frame(32600,'move',1,4,state.epoch));
  assert.equal(touch.contact,null);
});

test('session summary counts contact and excludes idle time', () => {
  const {send,touch} = relay();
  send(frame(0,'down',.1));
  send(frame(300,'move',.7));
  send(frame(500,'end'));
  touch.edge(510);
  send(frame(10000,'down',.4,2));
  send(frame(10200,'move',.4,2));
  touch.edge(10300);
  assert.deepEqual(touch.summary(),{active:800,common:6,longest:500,shortest:300,average:400,last:300,previous:500});
});

test('the host controls the full motor range and reductions override a guest at the top', () => {
  const {state,send,touch} = relay();
  send({...frame(0,'down',1),powerLimit:100,speed:100});
  assert.equal(touch.contact.speed,40);
  send(frame(50,'end'));
  send(frame(100,'down',1,2),100,100);
  assert.equal(touch.contact.speed,100);
  assert.equal(touch.update(150,state,75).speed,75);
  send({...frame(200,'move',1,2),powerLimit:100,speed:100},200,51);
  assert.equal(touch.contact.speed,51);
  send(frame(250,'move',0,2),250,51);
  assert.equal(touch.contact.speed,5);
  send(frame(300,'end',0,2),300,51);
  assert.equal(touch.contact,null);
  assert.equal(motorTarget(100,100,true),1);
});

test('a zero cap cancels the current touch and raising it cannot resurrect that gesture', () => {
  const {state,send,touch} = relay();
  send(frame(0,'down',.1));
  send(frame(100,'move',1));
  assert.equal(touch.update(110,state,20).speed,20);
  assert.equal(touch.update(120,state,0),null);
  send(frame(140,'move',1));
  assert.equal(touch.contact,null);
});

function valveFixture() {
  const calls = [], faults = [], statuses = [];
  let timeout, wait;
  const hold = new ValveHold({
    report:(...event)=>statuses.push(event), fault:text=>faults.push(text),
    schedule:(callback,ms)=>{timeout=callback;wait=ms;return 37;},
    cancel:token=>assert.equal(token,37),
  });
  const write = async (direction,value) => {calls.push([direction,value]);};
  return {hold,write,calls,statuses,faults,fire:()=>{assert.equal(wait,HOLD_MS);timeout();}};
}
for (const dir of ['minus','plus']) test('host hold opens only '+dir+' until release and prevents simultaneous holds', async () => {
  const {hold,write,calls,faults,statuses} = valveFixture();
  assert.equal(hold.begin('unknown',write),false);
  assert.ok(hold.begin(dir,write));
  assert.equal(hold.begin(dir==='minus'?'plus':'minus',write),false);
  await hold.active.open;
  assert.deepEqual(calls,[[dir,true]]);
  await hold.release();
  assert.deepEqual(calls,[[dir,true],[dir,false]]);
  assert.deepEqual(statuses.map(x=>x[0]),['opening','open','closing','closed']);
  assert.equal(hold.busy,false);
  assert.deepEqual(faults,[]);
});
test('a held button times out after two seconds and cannot latch',async () => {
  const {hold,write,fire,calls} = valveFixture();
  assert.equal(HOLD_MS,2000);
  hold.begin('minus',write);
  await hold.active.open;
  fire();
  await hold.closing;
  assert.equal(hold.active,null);
  assert.deepEqual(calls,[['minus',true],['minus',false]]);
});
test('a release during a slow open sends an immediate close and another after the late response',async () => {
  const {hold,calls,faults} = valveFixture();
  let resolve;
  hold.begin('minus',async (direction,value)=>{
    calls.push(value);
    if (value) await new Promise(done=>{resolve=done;});
  });
  const close = hold.release();
  assert.deepEqual(calls,[true,false]);
  assert.equal(hold.begin('plus',()=>{}),false);
  resolve();
  await close;
  assert.deepEqual(calls,[true,false,false]);
  assert.equal(hold.busy,false);
  assert.deepEqual(faults,[]);
});
test('an unconfirmed close is retried and locks further valve operations',async () => {
  const {hold,write,calls,faults} = valveFixture();
  hold.begin('plus',async (direction,value)=>{
    calls.push(value);
    if (!value) return {strokePlusValve:true};
  });
  await hold.active.open;
  await hold.release();
  assert.deepEqual(calls,[true,false,false]);
  assert.equal(hold.blocked,true);
  assert.equal(hold.begin('minus',write),false);
  assert.match(faults[0],/closure unconfirmed/);
});
test('a failed open triggers closure and a fault without waiting for release',async () => {
  const {hold,calls,faults} = valveFixture();
  hold.begin('minus',async (dir,value) => {
    calls.push(value);
    if(value) throw Error('offline');
  });
  await hold.active.open;
  await hold.closing;
  assert.deepEqual(calls,[true,false]);
  assert.equal(faults.length,1);
});
test('simulated buttons never use the real device API',async () => {
  const dev = new DeviceManager({fetchImpl:assert.fail});
  assert.equal(valveWriter(dev),null);
  await dev.setTest(true);
  await dev.connect('vacuglide');
  const writer = valveWriter(dev);
  assert.ok((await writer('minus',true)).simulated);
  assert.ok((await writer('minus',false)).simulated);
});
test('valve commands use only the selected endpoint and never start the motor',async () => {
  const calls = [];
  const dev = new DeviceManager({fetchImpl:async (url,options)=>{
    calls.push([new URL(url).pathname,options.method,options.body && JSON.parse(options.body)]);
    return {ok:true,status:200,json:async()=>({connected:true,cluster:'eu-central-1.autoblowapi.com',deviceType:'vacuglide'})};
  }});
  await dev.connect('vacuglide',{token:'test'});
  calls.length = 0;
  const write = valveWriter(dev);
  for (const dir of ['minus','plus']) {
    await write(dir,true);
    await write(dir,false);
  }
  assert.deepEqual(calls,['minus','plus'].flatMap(dir=>[true,false].map(value=>['/vacuglide/valve/stroke-'+dir,'PUT',{valveState:value}])));
});

test('sliding to the bottom keeps the motor target at 5% until lift', () => {
  const {send,touch,state} = relay();
  send(frame(0,'down',.08));
  send(frame(100,'move',.08));
  assert.equal(touch.contact.speed,5);
  send(frame(200,'move',.5));
  assert.equal(touch.contact.speed,23);
  send(frame(300,'move',1));
  assert.equal(touch.contact.speed,40);
  assert.equal(touch.update(350,state,15).speed,15);
  send(frame(400,'move',0),400,15);
  assert.equal(touch.contact.speed,5);
  send(frame(500,'move',0),500,15);
  assert.equal(touch.contact.speed,5);
  send(frame(600,'end'));
  assert.equal(touch.contact,null);
  assert.equal(touch.summary().active,600);
});

for (const cap of [40,50,75,100]) test('mock transport gets midpoint, maximum, floor and stop for ' + cap + '%', async () => {
  const requests = [];
  const dev = new DeviceManager({fetchImpl:async (url,options)=>{
    requests.push([new URL(url).pathname,options.body && JSON.parse(options.body)]);
    return {ok:true,status:200,json:async()=>({connected:true,cluster:'eu-west-2.autoblowapi.com',deviceType:'vacuglide'})};
  }});
  await dev.connect('vacuglide',{token:'test'});
  requests.length = 0;
  const {send,touch} = relay();
  for(const packet of [frame(0,'down',.5),frame(300,'move',1),frame(600,'move',0),frame(900,'end')]) {
    send(packet,packet.stamp,cap);
    await dev.setOutput('vacuglide',{a:motorTarget(touch.contact?.speed,cap)},{speedCap:100});
  }
  assert.deepEqual(requests.filter(([url])=>url.endsWith('target-speed')).map(([,body])=>body.targetSpeed),[Math.round((cap+5)/2),cap,5]);
  assert.equal(requests[3][0],'/vacuglide/target-speed/stop');
});
