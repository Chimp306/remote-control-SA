import { samplePattern } from "../solo2/patterns.js";
import { CivetLead } from "../app/civet-lead.js?v=presets-1";

export const toys = {
  opossum: "Opossum",
  lush: "Lovense Lush Mini",
  vacuglide: "VacuGlide 2.0",
};
const recipes = { Echo: "echo", Heartbeat: "heartbeat-drone", Tide: "tide" };
export const modes = ["Chase", "Alternate", "Together", ...Object.keys(recipes)];
const bound = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export class Session {
  constructor() {
    Object.assign(this, {
      armed: false,
      playedMs: 0,
      armedAt: null,
      level: 0,
      position: 0.5,
      touchX: 0.5,
      touching: false,
      mode: "Chase",
      edges: 0,
      seconds: 15,
      minimum: 10,
      manual: false,
      edgeAt: null,
      until: 0,
      latched: false,
      trend: new CivetLead(),
      earlyAt: null,
      epoch: 0,
      lastInput: -Infinity,
      cycleStart: 0,
    });
  }
  resetInput() {
    this.trend.reset();
    this.level = 0;
    this.touching = false;
    this.epoch++;
    this.lastInput = -Infinity;
  }
  elapsed(now) {
    return this.playedMs + (this.armedAt === null ? 0 : Math.max(0, now - this.armedAt));
  }
  arm(now = performance.now()) {
    if (!this.armed) this.armedAt = now;
    this.armed = true;
    this.resetInput();
  }
  stop(now = performance.now()) {
    this.playedMs = this.elapsed(now);
    this.armedAt = null;
    this.armed = false;
    this.resetInput();
  }
  setMinimum(seconds) {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) return;
    this.minimum = seconds;
    if (this.manual && this.until) {
      this.until = this.edgeAt + seconds * 1000;
      this.resetInput(); // invalidate any Resume already in flight
    }
  }
  recovered(value, cutoff, now) {
    return !!this.until && now >= this.until && value < cutoff &&
      (this.earlyAt === null || value < this.earlyAt);
  }
  resume(message, now, value, cutoff) {
    if (!this.manual || !this.armed || message.epoch !== this.epoch ||
        !Number.isFinite(message.stamp) || message.stamp < this.until ||
        message.stamp > now || now - message.stamp > 1200 ||
        !this.recovered(value, cutoff, now)) return;
    this.releaseHold();
  }
  releaseHold() {
    this.until = 0;
    this.edgeAt = this.earlyAt = null;
    this.latched = false;
    this.resetInput();
  }
  cooldown(seconds) {
    if (this.manual) return;
    if (!Number.isFinite(seconds)) return;
    const next = bound(Math.round(seconds), 10, 90);
    if (this.until) this.until += (next - this.seconds) * 1000;
    this.seconds = next;
  }
  pressure(value, cutoff, now, base, lead = 0, {startPercent, sampledAt = now} = {}) {
    if (!this.armed) return;
    if (!this.latched && !this.until &&
        (value >= cutoff || this.trend.approaching(value, sampledAt, base, cutoff, lead, startPercent))) {
      this.earlyAt = value < cutoff ? value : null;
      this.latched = true;
      this.edges++;
      this.edgeAt = now;
      this.until = now + 1000 * (this.manual ? this.minimum : this.seconds);
      this.resetInput();
      return true;
    }
    if (!this.manual && this.recovered(value, cutoff, now)) this.releaseHold();
    return false;
  }
  command(d, now) {
    if (
      !this.armed ||
      this.until ||
      d.epoch !== this.epoch ||
      !Number.isFinite(d.stamp) ||
      now - d.stamp > 1200 ||
      d.stamp > now ||
      !Number.isFinite(d.level) ||
      !Number.isFinite(d.position) ||
      !modes.includes(d.mode)
    )
      return;
    if (this.level === 0 && d.level > 0) this.cycleStart = now;
    this.level = bound(d.level, 0, 100);
    this.position = bound(d.position, 0, 1);
    this.touching = d.touching === true && Number.isFinite(d.touchX);
    if (this.touching) this.touchX = bound(d.touchX, 0, 1);
    this.mode = d.mode;
    this.lastInput = now;
  }
  channels(now, toy) {
    if (!this.armed || this.until || now - this.lastInput > 650) return [0, 0];
    let v = this.level;
    if (toy !== "opossum") return [v, 0];
    let phase = (now - this.cycleStart) / 600;
    if (this.mode === "Alternate")
      return Math.floor(phase) % 2 ? [0, v] : [v, 0];
    if (this.mode === "Chase") {
      let mix = (1 + Math.cos(phase * Math.PI)) / 2;
      return [v * mix, v * (1 - mix)];
    }
    if (this.mode === "Together") return [v, v];
    const { a, b } = samplePattern(toy, recipes[this.mode], (now - this.cycleStart) / 1000);
    return [v * a / 100, v * b / 100];
  }
}
