import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../remote/session.js';
import { TouchSession, speedFor, travel, LEASE, DEFAULT, LIMIT, maxSpeed, motorTarget } from '../remote/touch.js';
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
  assert.equal(LIMIT,50);
  assert.equal(maxSpeed(DEFAULT),40);
  assert.equal(maxSpeed(100),50);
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
      assert.ok(speed <= cap);
      speeds.add(speed);
      last = speed;
    }
    assert.equal(speeds.size,1+cap);
  }
  assert.equal(travel(0,.1,.77),0);
  assert.equal(travel(0,1,.14),1);
  assert.deepEqual([0,.25,.5,.75,1].map(x=>speedFor(x,40)),[0,10,20,30,40]);
  assert.equal(motorTarget(90,40),40);
  assert.equal(motorTarget(41,40,true),1);
  assert.equal(motorTarget(41,0,true),0);
  assert.equal(motorTarget(NaN,50),0);
});

test('touch anywhere begins at one, release ends contact, continued or old packets cannot restart', () => {
  const {send,touch} = relay();
  send(frame(0,'move',1));
  assert.equal(touch.contact,null);
  send({...frame(5,'down',1),level:100, speed:100});
  assert.equal(touch.contact.speed,1);
  send(frame(105,'move',0));
  send(frame(205,'move',1));
  assert.equal(touch.contact.speed,40);
  send(frame(305,'end'));
  assert.equal(touch.contact,null);
  send(frame(405,'move',1));
  send(frame(505,'down',1));
  assert.equal(touch.contact,null);
  send(frame(605,'down',.9,2));
  assert.equal(touch.contact.speed,1);
  send(frame(705,'end',0,1));
  assert.equal(touch.contact.id,2);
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
  assert.equal(touch.contact.speed,1);
  assert.equal(touch.summary().last,250);
  state.stop(32400);
  assert.equal(touch.update(32400,state,40),null);
  state.arm(32500);
  send(frame(32600,'move',1,4,state.epoch));
  assert.equal(touch.contact,null);
});

test('Perfect stores finger and pace, summary counts contact and excludes idle time', () => {
  const {send,touch} = relay();
  assert.equal(touch.pin(),false);
  send(frame(0,'down',.1));
  send(frame(300,'move',.7));
  assert.ok(touch.pin());
  const marker = {...touch.marker};
  send(frame(500,'end'));
  assert.deepEqual(touch.marker, marker);
  touch.edge(510);
  send(frame(10000,'down',.4,2));
  send(frame(10200,'move',.4,2));
  touch.edge(10300);
  assert.deepEqual(touch.summary(),{active:800,common:1,longest:500,shortest:300,average:400,last:300,previous:500});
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

test('slide back to zero without lifting, then move again within a lower cap', () => {
  const {send,touch,state} = relay();
  send(frame(0,'down',.08));
  send(frame(100,'move',.08));
  assert.equal(touch.contact.speed,1);
  send(frame(200,'move',.49));
  assert.equal(touch.contact.speed,20);
  send(frame(300,'move',.91));
  assert.equal(touch.contact.speed,40);
  assert.equal(touch.update(350,state,15).speed,15);
  send(frame(400,'move',0),400,15);
  assert.equal(touch.contact.speed,0);
  send(frame(500,'move',1),500,15);
  assert.equal(touch.contact.speed,15);
  send(frame(600,'end'));
  assert.equal(touch.contact,null);
  assert.equal(touch.summary().active,500);
});

test('mock VacuGlide transport gets direct 1%, 20%, 40% and 50% targets then a stop', async () => {
  const requests = [];
  const dev = new DeviceManager({fetchImpl:async (url,options)=>{
    requests.push([new URL(url).pathname,options.body && JSON.parse(options.body)]);
    return {ok:true,status:200,json:async()=>({connected:true,cluster:'eu-west-2.autoblowapi.com',deviceType:'vacuglide'})};
  }});
  await dev.connect('vacuglide',{token:'test'});
  requests.length = 0;
  for(const [travel,cap,first] of [[1,40,true],[.5,40],[1,40],[1,50],[0,50]]) {
    await dev.setOutput('vacuglide',{a:motorTarget(speedFor(travel,cap),cap,first)},{speedCap:100});
  }
  assert.deepEqual(requests.filter(([url])=>url.endsWith('target-speed')).map(([,body])=>body.targetSpeed),[1,20,40,50]);
  assert.equal(requests[4][0],'/vacuglide/target-speed/stop');
});
