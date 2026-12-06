export const toys = {
  opossum: "Opossum",
  lush: "Lovense Lush Mini",
  vacuglide: "VacuGlide 2.0",
};
export const modes = ["Together", "Alternate", "Chase", "A only", "B only"];
export const messages = [
  "I hope this is fun for you, because that makes it better for me.",
  "Another edge. If you laugh, it’ll turn me on even more.",
  "Three already. I’m smiling over here. Are you?",
  "I wish I could see your face right now.",
  "Five. Did you do that last one just to make me wait?",
  "I like knowing there’s someone on the other end of this.",
  "If you’ve got the giggles, I’d love to hear them.",
  "I felt that little change of pace. I liked it.",
  "I keep trying to guess what you’ll do next. I keep getting it wrong.",
  "Ten. I hope you’re looking at that number with the same grin I am.",
  "You can take your time. I quite like wondering what you’re up to.",
  "That pause felt longer on my side, I bet.",
  "I’d love to know which bit you like best.",
  "I thought I’d guessed your rhythm that time. Clearly not.",
  "Fifteen. I’d pay good money to see the look on your face.",
  "If you’re sitting there thinking “one more”, I like the way you think.",
  "I love that you can make me smile from wherever you are.",
  "I had something clever to say. Give me a minute.",
  "I bet you saw that one coming before I did.",
  "Twenty. Be honest, did either of us see that happening?",
  "I’m picturing you trying to look innocent. It’s making me grin.",
  "I like it when you leave me guessing for a moment.",
  "If you’re enjoying the wait, I’m happy to wait with you.",
  "I like your cheeky side. You can let it show.",
  "Sometimes just hearing you say “no” is enough to make my day.",
  "Twenty-six. I’m wondering which of us is enjoying this more.",
  "If that one made you laugh out loud, you’ve made my evening.",
  "I love knowing that tiny movement was you.",
  "I was counting. Then you changed the pace and I lost my place.",
  "Thirty. I think we’ve found something we both like.",
  "I hope you’ve got that little grin again.",
  "I’m curious how many more we’ll get together.",
  "I wish I could hear what you said to yourself just then.",
  "Your turn to surprise me again, if you fancy it.",
  "I’m glad it’s you on the other end of this.",
  "The thought of you having fun with this is half the fun for me."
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
      mode: "Chase",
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
