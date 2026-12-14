// Relay Touch uses the existing 20% VacuGlide range. The host can allow a
// fraction of it. No guest message supplies a motor speed or valve operation.
export const VG = "vacuglide";
export const LIMIT = 50;
export const DEFAULT = 40;
export const LEASE = 450;
export const cues = Object.freeze({
  perfect: "Perfect · keep that pace",
  slower: "A little slower",
  close: "Getting close",
  pause: "Paused by host",
});
const unit = n => Math.min(1, Math.max(0, n));
export const maxSpeed = limit => Number.isFinite(limit)
  ? Math.floor(Math.max(0, Math.min(LIMIT, limit)) / 5) : 0;

// Relative travel means touching the top never jumps to maximum. Sliding
// down to the floor re-anchors the gesture without requiring a new touch.
export function travel(previous, y, lastY) {
  return unit(previous + (unit(y) - unit(lastY)) / .82);
}
export function speedFor(distance, limit) {
  const max = maxSpeed(limit);
  if (!max || !Number.isFinite(distance)) return 0;
  const t = unit(distance);
  const curve = t <= .7 ? .5 * t / .7 : .5 + .5 * (t - .7) / .3;
  return 1 + Math.round((max - 1) * curve);
}
export function paceName(distance) {
  return distance < .18 ? "Slow" : distance < .48 ? "Gentle" : distance < .71 ? "Steady" : "Brisk";
}
export const hue = bar => bar >= .92 ? "#ff495c" : bar >= .73 ? "#ff9e66" : bar >= .4 ? "#ff78a9" : "#bf92ff";

export class TouchSession {
  constructor() {
    this.total = 0;
    this.round = 0;
    this.builds = [];
    this.times = new Map();
    this.marker = null;
    this.reset();
  }
  reset() {
    this.contact = null;
    this.highest = 0;
    this.epoch = null;
  }
  account(now) {
    const c = this.contact;
    if (!c) return;
    const end = Math.min(now,c.at + LEASE);
    const ms = Math.max(0, end - c.accounted);
    c.accounted = Math.max(end,c.accounted);
    this.total += ms;
    this.round += ms;
    this.times.set(c.speed,(this.times.get(c.speed) || 0) + ms);
  }
  release(now) {
    this.account(now);
    this.contact = null;
  }
  edge(now) {
    this.release(now);
    if (this.round > 0) this.builds.push(Math.round(this.round));
    this.round = 0;
  }
  update(now, state, limit) {
    this.account(now);
    if (this.epoch !== state.epoch) {
      this.reset();
      this.epoch = state.epoch;
    }
    const c = this.contact;
    if (!c) return null;
    if (!state.armed || state.until || now - c.at >= LEASE || !maxSpeed(limit)) {
      this.release(now);
      return null;
    }
    c.speed = speedFor(c.distance,limit);
    return c;
  }
  input(msg, now, state, limit) {
    const c = this.update(now, state, limit);
    if (!state.armed || state.until || msg.epoch !== state.epoch ||
        !Number.isSafeInteger(msg.id) || msg.id < 1) return;
    if (msg.phase === "end") {
      if (msg.id >= this.highest) {
        this.highest = msg.id;
        this.release(now);
      }
      return;
    }
    if (!maxSpeed(limit) || !Number.isFinite(msg.stamp) || msg.stamp > now ||
        now - msg.stamp > LEASE || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
    const x = unit(msg.x), y = unit(msg.y);
    if (msg.phase === "down" && msg.id > this.highest) {
      this.release(now);
      this.highest = msg.id;
      this.contact = {id:msg.id,x,y,distance:0,speed:1,stamp:msg.stamp,at:now,accounted:now};
    } else if (msg.phase === "move" && c && c.id === msg.id && msg.stamp >= c.stamp) {
      // A frozen state echo must not keep output alive.
      if (msg.stamp > c.stamp) c.at = now;
      c.distance = travel(c.distance,y,c.y);
      Object.assign(c,{stamp:msg.stamp, x, y, speed:speedFor(c.distance,limit)});
    }
  }
  pin() {
    if (!this.contact) return false;
    const {x,y,distance} = this.contact;
    this.marker = {x,y,distance};
    return true;
  }
  summary() {
    const counted = this.builds.length;
    let best = 0, common = 0, sum = 0, longest = 0, shortest = Infinity;
    for (const duration of this.builds) {
      sum += duration;
      longest = Math.max(longest, duration);
      shortest = Math.min(shortest, duration);
    }
    for (const [speed,ms] of this.times) {
      if (ms > best) { best = ms; common = speed; }
    }
    return {
      active:Math.floor(this.total), common, longest, shortest:counted ? shortest : 0,
      average:counted ? Math.round(sum / counted) : 0,
      last:this.builds.at(-1) || 0, previous:this.builds.at(-2) || 0,
    };
  }
}
