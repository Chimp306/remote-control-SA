import test from 'node:test';
import assert from 'node:assert/strict';
import { strokesPerMinute, validTimings, guestCadence, advancePhase } from './cadence.js';

test('estimated cadence is zero at rest and spans the nominal range',()=>{
  assert.equal(strokesPerMinute(0),0);
  assert.equal(strokesPerMinute(5),10);
  assert.equal(strokesPerMinute(100),225);
  assert.equal(strokesPerMinute(105),225);
  assert.equal(strokesPerMinute(NaN),0);
  for (let speed=1;speed<=100;speed++)
    assert.ok(strokesPerMinute(speed)>strokesPerMinute(speed-1));
});

test('timings are honoured exactly, with continuous interpolation',()=>{
  const samples=[[10,20],[40,60],[100,196]];
  assert.ok(validTimings(samples));
  assert.equal(strokesPerMinute(5,samples),10);
  assert.equal(strokesPerMinute(25,samples),40);
  assert.equal(strokesPerMinute(40,samples),60);
  assert.equal(strokesPerMinute(100,samples),196);
  assert.equal(strokesPerMinute(100,[[40,60]]),225);
  assert.equal(strokesPerMinute(100,[[40,235]]),235);
});

test('invalid, duplicate and decreasing calibration points are rejected',()=>{
  for(const points of [0,null,{},[null],[[0,2]],[[101,30]],[[1,Infinity]],[[1,NaN]],
    [[10,55],[10,60]],[[20,55],[30,50]],[[40,55],[20,60]]])
    assert.equal(validTimings(points),false);
});

test('only an accepted command matching the current contact can animate',()=>{
  const live={id:4,spm:64};
  assert.equal(guestCadence(30,live,4),64);
  assert.equal(guestCadence(40,live,4),64);
  assert.equal(guestCadence(0,live,4),0);
  assert.equal(guestCadence(30,live,5),0);
  assert.equal(guestCadence(30,{id:4,spm:0},4),0);
  assert.equal(guestCadence(30,{id:4,spm:Infinity},4),0);
  assert.equal(guestCadence(30,undefined,4,[[30,72]]),72);
});

test('ten returns in ten seconds at 60 spm, including dropped frames and a speed change',()=>{
  for (const interval of [100,50,25,10]) {
    let phase=0,cycles=0;
    for(let ms=0;ms<10020;ms+=interval) {
      const next=advancePhase(phase,60,interval);
      if(next<phase) cycles++;
      phase=next;
    }
    assert.equal(cycles,10);
  }
  const quarter=advancePhase(0,60,250);
  assert.equal(advancePhase(quarter,0,5000),quarter);
  assert.ok(Math.abs(advancePhase(quarter,120,125)-Math.PI)<1e-10);
});
