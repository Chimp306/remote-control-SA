export const toys = {
  opossum: "Opossum",
  lush: "Lovense Lush Mini",
  vacuglide: "VacuGlide 2.0",
};
export const modes = ["Together", "Alternate", "Chase", "A only", "B only"];
export const messages = [
  "There’s the first one. Did that little smile give you away?",
  "Two already. Getting the hang of him?",
  "That’s edge number 3. Nice one.",
  "Four. How many do you think you can get?",
  "Five. Bet you’ve got a favourite move already.",
  "Six. Was that last one on purpose? 😉",
  "Seven. He knows what that smile means now.",
  "Eight. Go on, take the credit for that one.",
  "Nine. Think he knows you’re aiming for ten?",
  "Double digits. You can look smug now.",
  "Eleven. You could be nice this round. Could.",
  "Twelve. Who’s enjoying that counter more?",
  "Thirteen. Unlucky for whom, exactly?",
  "Fourteen. That innocent face isn’t fooling anyone.",
  "Fifteen. Take a bow. A very slow one.",
  "Sixteen. Funny how long a little pause can feel.",
  "Seventeen. Think he can guess your next move?",
  "Eighteen. You’ve a wicked sense of timing.",
  "Nineteen. One away. Do you make him wait for it?",
  "Twenty. How high did you say you could get?",
  "Twenty-one. That smirk suits you.",
  "Twenty-two. There’s no rush to say yes.",
  "Twenty-three. What if you kept him guessing?",
  "Twenty-four. Don’t feel you have to be nice about this.",
  "Twenty-five. Sometimes ‘no’ is the most exciting word.",
  "26 edges. He must be leaking by now. 😈",
  "Twenty-seven. Are you counting, or is he?",
  "Twenty-eight. That pause was a choice, wasn’t it?",
  "Twenty-nine. Bet he knows exactly what comes next. Or does he?",
  "Thirty. Still wearing that innocent smile?",
  "He thought you were nearly done, didn’t he?",
  "How many more do you think you can get?",
  "You can let him wonder a little longer.",
  "That was almost generous. Almost.",
  "There’s that devilish grin again.",
  "What’s more fun, the next edge or making him wait for it?"
];

export function edgeMessage(count) {
  return count <= 30 ? messages[count - 1] : messages[30 + (count - 31) % (messages.length - 30)];
}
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
      this.message = edgeMessage(this.edges);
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
