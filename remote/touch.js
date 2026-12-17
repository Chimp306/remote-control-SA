// All VacuGlide speeds are whole motor percentages. Only the host sets the cap.
export const VG = "vacuglide";
export const LIMIT = 50;
export const DEFAULT = 40;
export const MINIMUM = 5;
// Leave enough room for a thumb to reach both ends of the marked scale.
export const TRACK_INSET = .08;
export const LEASE = 450;
export const cues = Object.freeze({
  perfect: "Perfect · keep that pace",
  slower: "A little slower",
  close: "Getting close",
  pause: "Paused by host",
});
const unit = n => Math.min(1, Math.max(0, n));
export const maxSpeed = limit => Number.isFinite(limit)
  ? Math.floor(Math.max(0, Math.min(LIMIT, limit))) : 0;

// y is measured from the bottom of the pad. Both screens use the same
// fixed scale, independent of the starting point and previous packets.
export function padLevel(y) {
  return unit((y - TRACK_INSET) / (1 - 2 * TRACK_INSET));
}
export function speedFor(level, limit) {
  if (!Number.isFinite(level)) return 0;
  const max = maxSpeed(limit);
  const min = Math.min(MINIMUM, max);
  return Math.round(min + (max - min) * unit(level));
}
export function motorTarget(speed, limit, minimumOnly = false) {
  return Math.min(maxSpeed(speed), maxSpeed(limit), minimumOnly ? 1 : LIMIT);
}
export function paceName(level) {
  return level < .18 ? "Slow" : level < .48 ? "Gentle" : level < .71 ? "Steady" : "Brisk";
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
    if (!ms || !c.speed) return;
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
    c.speed = speedFor(padLevel(c.y),limit);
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
    const speed = speedFor(padLevel(y),limit);
    if (msg.phase === "down" && msg.id > this.highest) {
      this.release(now);
      this.highest = msg.id;
      this.contact = {id:msg.id,x,y,speed,stamp:msg.stamp,at:now,accounted:now};
    } else if (msg.phase === "move" && c && c.id === msg.id && msg.stamp >= c.stamp) {
      // A frozen state echo must not keep output alive.
      if (msg.stamp > c.stamp) c.at = now;
      Object.assign(c,{stamp:msg.stamp, x, y, speed});
    }
  }
  pin() {
    if (!this.contact) return false;
    const {x,y} = this.contact;
    this.marker = {x,y,distance:padLevel(y)};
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
