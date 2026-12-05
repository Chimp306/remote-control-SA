export const toys = {
  opossum: "Opossum",
  lush: "Lovense Lush Mini",
  vacuglide: "VacuGlide 2.0",
};
export const modes = ["Together", "Alternate", "Chase", "A only", "B only"];
export const messages = [
  "Lovely timing. Take a breath together.",
  "There it is. You found the rhythm.",
  "Beautifully paced. Enjoy the pause.",
  "That was a good read of the bar.",
  "Nice touch. Let the moment settle.",
  "Another edge together. Well played.",
  "You brought it right to the line.",
  "That rhythm worked beautifully.",
  "Good timing. There’s room to breathe now.",
  "A lovely finish to that round.",
  "Edge caught. You’re getting the feel for this.",
  "Smooth work. Enjoy that little rest.",
  "You followed the rise beautifully.",
  "Right on cue. Take your time.",
  "That was a lovely build.",
  "One more together. Breathe easy.",
  "Nice pacing all the way through.",
  "You found a rhythm worth revisiting.",
  "That was a well-earned pause.",
  "Edge reached. Nicely done, you two.",
  "A little patience paid off.",
  "You caught that rise just right.",
  "Great rhythm. Let it ease back down.",
  "A lovely moment to savour.",
  "That was beautifully measured.",
  "Take a breath. That one counted.",
  "Nicely held. Enjoy the quiet beat.",
  "You read that moment well.",
  "Great touch. Let the bar settle.",
  "Another one on the board. Lovely work.",
];
const bound = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export class Session {
  constructor() {
    Object.assign(this, {
      armed: false,
      level: 0,
      position: 0.5,
      mode: "Together",
      edges: 0,
      seconds: 15,
      until: 0,
      latched: false,
      message: "",
      epoch: 0,
      lastInput: -Infinity,
      cycleStart: 0,
    });
    this.offset = Math.floor(Math.random() * messages.length);
  }
  resetInput() {
    this.level = 0;
    this.epoch++;
    this.lastInput = -Infinity;
  }
  arm() {
    this.armed = true;
    this.resetInput();
  }
  stop() {
    this.armed = false;
    this.resetInput();
  }
  cooldown(seconds) {
    let next = bound(seconds, 3, 90);
    if (this.until) this.until += (next - this.seconds) * 1000;
    this.seconds = next;
  }
  pressure(value, cutoff, now) {
    if (!this.armed) return;
    if (value >= cutoff && !this.latched && !this.until) {
      this.latched = true;
      this.edges++;
      this.message = messages[(this.offset + this.edges - 1) % messages.length];
      this.until = now + 1000 * this.seconds;
      this.resetInput();
      return true;
    }
    if (this.until && now >= this.until && value < cutoff) {
      this.until = 0;
      this.latched = false;
      this.resetInput();
    }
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
    return [this.mode === "B only" ? 0 : v, this.mode === "A only" ? 0 : v];
  }
}
