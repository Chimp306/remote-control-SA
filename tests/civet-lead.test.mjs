import test from 'node:test';
import assert from 'node:assert/strict';
import { CivetLead, defaultLead } from '../app/civet-lead.js';
import { Conductor } from '../solo/conductor.js';
import { Session } from '../remote/session.js';
import { TouchSession } from '../remote/touch.js';

const calibration = {zero:0,baseline:2,half:8,full:18};
const config = {toy:'vacuglide',power:40,mode:'steady',minutes:5,min:1,max:1,
  auto:true,civet:true,calibration,cutoff:12};

function solo(patch) {
  const s = new Conductor();
  s.configure({...config,...patch},0);
  s.pressure(2,0);
  assert.ok(s.start(0));
  return s;
}

for (const auto of [true,false]) test('early cutoff is synchronous, counts once and keeps the recovery checks, auto = '+auto, () => {
  const s = solo({auto});
  // A steady rise of 1 kPa per second should reach 12 at t = 1000.
  for (let t = 50; t < 650; t += 50) {
    s.pressure(11 + t / 1000,t);
    assert.ok(s.tick(t).a > 0);
  }
  s.pressure(11.65,650);
  assert.equal(s.phase,'resting');
  assert.ok(s.early);
  assert.equal(s.lastRound,650);
  assert.equal(s.output.a,0);
  for (let t=700;t<=2000;t+=100) {
    s.pressure(12.5,t);
    assert.equal(s.tick(t).a,0);
  }
  assert.equal(s.edges,1);
  for (let t=2100;t<=2900;t+=100) {
    s.pressure(3,t);
    assert.equal(s.tick(t).a,0);
  }
  s.pressure(3,3000);
  assert.ok(s.tick(3000).a>0);
});

test('turning early stops off, or lacking a trend, never delays the hard cutoff', () => {
  for (const lead of [0, defaultLead]) {
    const s = solo({lead});
    for (const [i,reading] of (lead ? [4,4,11.95] : [11.6,11.7,11.8]).entries()) {
      s.pressure(reading,(i+1)*100);
      assert.ok(s.tick((i+1)*100).a>0);
    }
    s.pressure(12,310);
    assert.equal(s.output.a,0);
    assert.equal(s.edges,1);
    assert.equal(s.early,false);
  }
});

test('manual play without Civet ignores pressure for both early and hard trips', () => {
  const s = solo({auto:false,civet:false});
  for (let t=100;t<2000;t+=100) {
    s.pressure(11+t/1000,t);
    assert.ok(s.tick(t).a>0);
  }
  assert.equal(s.edges,0);
});

test('flat, falling, isolated, interrupted or distant measurements cannot trigger early', () => {
  for (const series of [[11.6,11.6,11.95],[11.4,11.8,11.7],[11.5,11.8,11.8],[2,6,10],[11.8,11.6,11.9],[6,11.6,11.61]]) {
    const lead = new CivetLead();
    series.forEach((v,i)=>assert.equal(lead.approaching(v,100*i,2,12,750),false));
  }
  const lead = new CivetLead();
  for (const [value,time] of [[11.6,0],[11.7,100],[11.8,600],[11.9,700]])
    assert.equal(lead.approaching(value,time,2,12,750),false);
});

test('the selected lead changes the decision on hundredth-kPa readings', () => {
  for (const ms of [0,200,350,500,750]) {
    const lead = new CivetLead();
    let predicted = false;
    for (const [i,v] of [20.34,20.35,20.36].entries())
      predicted = lead.approaching(v,100*i,20.05,20.39,ms);
    assert.equal(predicted,ms >= 350);
  }
});

test('a prior trend cannot trigger on the first reading after a pause or calibration edit', () => {
  const s = solo();
  s.pressure(11.4,100);
  s.pressure(11.5,200);
  s.pause();
  assert.ok(s.start(220));
  s.pressure(11.8,300);
  s.pressure(11.85,400);
  s.configure({...config,cutoff:11.99},420);
  s.pressure(11.9,500);
  assert.equal(s.edges,0);
});

test('Relay cancels the previous contact on prediction and waits for a fresh touch after release', () => {
  const s = new Session(), touch = new TouchSession();
  s.arm(0);
  const down = {epoch:s.epoch,id:1,phase:'down',stamp:0,x:.5,y:.5};
  touch.input(down,0,s,40);
  assert.ok(touch.contact);
  assert.equal(s.pressure(11.5,12,100,2,350),false);
  assert.equal(s.pressure(11.6,12,200,2,350),false);
  assert.ok(s.pressure(11.7,12,300,2,350));
  assert.equal(touch.update(300,s,40),null);
  s.pressure(12.1,12,600,2,350);
  s.pressure(11.9,12,16000,2,350);
  assert.ok(s.until);
  s.pressure(4,12,16100,2,350);
  assert.equal(s.until,0);
  assert.equal(s.edges,1);
  touch.input({...down,phase:'move',stamp:16100},16100,s,40);
  assert.equal(touch.contact,null);
  touch.input({...down,epoch:s.epoch,id:2,stamp:16200},16200,s,40);
  assert.ok(touch.contact);
});

test('slightly uneven notification times can still establish a rising trend', () => {
  for (const mid of [95,105]) {
    const lead = new CivetLead();
    assert.equal(lead.approaching(11.5,0,2,12,350),false);
    assert.equal(lead.approaching(11.6,mid,2,12,350),false);
    assert.equal(lead.approaching(11.7,200,2,12,350),true);
  }
});
