import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../remote/session.js";
import { TouchSession } from "../remote/touch.js";

function edge() {
  const s = new Session();
  s.manual = true;
  s.arm(0);
  s.pressure(10,10,500);
  return s;
}
test("host owns the minimum, measured from the original edge", () => {
  const s = edge();
  assert.equal(s.minimum,10);
  for (const n of [0,61,NaN,Infinity,3.4,"5"]) s.setMinimum(n);
  s.cooldown(60);
  assert.equal(s.until,10500);
  s.setMinimum(60);
  assert.equal(s.until,60500);
  s.setMinimum(1);
  assert.equal(s.until,1500);
});
test("timer expiry and pressure recovery alone never unlock guest touch", () => {
  const s = edge();
  const epoch = s.epoch;
  s.pressure(2,10,15000);
  s.resume({epoch,stamp:10499},10501,2,10);
  s.resume({epoch,stamp:15000},15000,10,10);
  s.resume({epoch,stamp:15000},17000,2,10);
  assert.equal(s.until,10500);
  s.earlyAt = 6;
  s.resume({epoch,stamp:17000},17000,6,10);
  assert.equal(s.until,10500);
  s.resume({epoch,stamp:17000},17000,5,10);
  assert.equal(s.until,0);
  const pad = new TouchSession();
  const msg = {phase:"down",epoch,id:1,stamp:17000,x:.5,y:1};
  pad.input(msg,17000,s,40);
  assert.equal(pad.contact,null);
  pad.input({...msg,epoch:s.epoch},17000,s,40);
  assert.equal(pad.contact.speed,40);
});
test("changes and stop invalidate outstanding Resume messages", () => {
  const s = edge();
  const msg = {epoch:s.epoch,stamp:11000};
  s.setMinimum(30);
  s.resume(msg,11000,1,10);
  assert.equal(s.until,30500);
  s.setMinimum(5);
  s.resume(msg,11000,1,10);
  assert.equal(s.until,5500);
  s.stop(12000);
  s.resume({epoch:s.epoch,stamp:12001},12001,1,10);
  assert.equal(s.until,5500);
});
