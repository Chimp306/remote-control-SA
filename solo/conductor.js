// Session time runs only during play and recovery. Only tick() may authorise
// positive output. Samples and control changes can cut it synchronously.
import { patternsFor } from './patterns.js';
import { CivetLead, defaultLead } from '../app/civet-lead.js';

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const zero = () => ({ a: 0, b: 0 });
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const wave = (ms, period) => (1 - Math.cos(2 * Math.PI * ms / period)) / 2;
const speed = (id, label, level) => ({ id, label, sample: ms => ({ a: level(ms), b: 0 }) });
const speeds = [
  speed('steady', 'Steady', () => 1),
  speed('swell', 'Swell', t => .4 + .6 * wave(t, 18000)),
  speed('steps', 'Staircase', t => [.35, .6, .85, .55, .95, .5][Math.floor(t / 3800) % 6]),
  speed('undertow', 'Undertow', t => .32 + .32 * wave(t, 13000) + .36 * wave(t, 24000)),
  speed('crest', 'Crest', t => .36 + .64 * ((t % 21000) / 21000)),
];
export const catalogue = toy => toy === 'vacuglide' ? speeds : patternsFor(toy);
export const styles = {
  silk: { ramp: 26000, span: 33000, swing: .16, period: 18800, tip: 'Long, slow rises with gentle changes of rhythm.' },
  tease: { ramp: 15000, span: 19000, swing: .42, period: 11500, tip: 'Builds in waves, then backs off as you get close.' },
  wild: { ramp: 10000, span: 10000, swing: .57, period: 7400, tip: 'Shorter bursts, surprise dips and frequent pattern changes.' },
};
export function calibrated({ zero, baseline, half, full }, cutoff) {
  return [zero, baseline, half, full, cutoff].every(Number.isFinite) &&
    baseline < half && half < full && cutoff > baseline && cutoff <= full;
}
export function recovery(ms, previous, min, max) {
  // React mostly to the latest active interval, smoothing across recent rounds.
  const average = previous == null ? ms : .7 * ms + .3 * previous;
  const quick = 1 - smooth((average - 8000) / 62000);
  return { average, quick, seconds: Math.round(min + (max - min) * quick) };
}
export class Conductor {
  constructor(random = Math.random) {
    this.random = random;
    this.trend = new CivetLead();
    this.cfg = {};
    this.sampleAt = -Infinity;
    this.kpa = null;
    this.reset();
  }
  reset() {
    this.trend.reset();
    this.early = false;
    this.phase = 'idle';
    this.finished = this.recovering = false;
    this.reason = '';
    this.elapsed = this.round = this.edges = this.rest = this.lastRound = this.restLength = 0;
    this.average = this.pattern = this.lowSince = null;
    this.quick = 0;
    this.output = zero();
  }
  get live() { return this.phase === 'playing' || this.phase === 'resting'; }
  get sensed() { return this.cfg.auto || this.cfg.civet; }
  get pool() {
    const list = catalogue(this.cfg.toy);
    if (!this.cfg.auto && this.cfg.mode !== 'random') return list.filter(p => p.id === this.cfg.mode);
    return list.filter(p => !this.cfg.include || this.cfg.include.includes(p.id));
  }
  get style() { return styles[this.cfg.style] || styles.tease; }
  get level() {
    if (this.kpa == null || !this.sensed || !calibrated(this.cfg.calibration, this.cfg.cutoff)) return null;
    const base = this.cfg.calibration.baseline;
    return clamp((this.kpa - base) / (this.cfg.cutoff - base));
  }
  fresh(now) { return now >= this.sampleAt && now - this.sampleAt <= 1500; }
  configure(config, now) {
    const was = this.cfg;
    this.cfg = { ...config, power: clamp(Number(config.power) || 0, 0, 100) };
    if (config.lead !== was.lead || config.cutoff !== was.cutoff ||
        config.calibration?.baseline !== was.calibration?.baseline) this.trend.reset();
    if (!this.live && this.phase !== 'paused') return;
    if (['toy', 'auto', 'civet'].some(k => was[k] !== config[k])) return this.end('Setup changed.');
    if (!this.pool.length) return this.end('Choose at least one pattern.');
    if (this.sensed && !calibrated(config.calibration, config.cutoff)) return this.end('Check Civet calibration.');
    if (!this.cfg.power) return this.pause('Power limit is zero.');
    if (!this.pool.includes(this.pattern) || (config.auto && was.style !== config.style)) this.pick();
    if (was.cutoff !== config.cutoff) {
      this.lowSince = null;
      if (this.sensed && this.phase === 'playing' && this.kpa >= config.cutoff) this.trip(now);
    }
    for (const key of ['a', 'b']) this.output[key] = Math.min(this.output[key], this.cfg.power);
  }
  pick() {
    const pool = this.pool;
    const others = pool.filter(p => p !== this.pattern);
    const choices = others.length ? others : pool;
    this.pattern = choices[Math.floor(this.random() * choices.length)];
    this.patternAt = this.round;
    this.span = Math.max(this.cfg.toy === 'vacuglide' ? 16000 : 0, this.style.span * (.7 + .65 * this.random()));
    this.depth = .73 + .27 * this.random();
    this.period = this.style.period * (.75 + this.random() * .55);
  }
  start(now) {
    if (this.live) return false;
    const c = this.cfg;
    if (!this.pool.length) this.reason = 'Select at least one pattern.';
    else if (!c.power) this.reason = 'Raise the power limit before starting.';
    else if (this.sensed && !calibrated(c.calibration, c.cutoff)) this.reason = 'Calibrate Civet and check your cutoff in Devices.';
    else if (this.sensed && !this.fresh(now)) this.reason = 'Waiting for a fresh Civet reading.';
    else if (this.sensed && this.kpa >= c.cutoff) this.reason = 'Wait until Civet falls below the cutoff.';
    else {
      if (this.phase !== 'paused') {
        this.reset();
        this.pick();
      }
      this.phase = this.recovering ? 'resting' : 'playing';
      this.trend.reset();
      this.lastTick = this.at = now;
      this.lowSince = null;
      this.reason = '';
      this.riseFrom = this.round;
      return true;
    }
    return false;
  }
  pause(reason = '') {
    if (this.live) {
      this.recovering = this.phase === 'resting';
      this.phase = 'paused';
    }
    this.reason = reason;
    this.output = zero();
  }
  end(reason = '') {
    this.phase = 'idle';
    this.recovering = false;
    this.finished = true;
    this.output = zero();
    this.reason = reason;
  }
  loseSignal() {
    this.kpa = null;
    this.sampleAt = -Infinity;
    this.lowSince = null;
    if (this.sensed && this.live) this.pause('Civet signal lost. Check the sensor before resuming.');
  }
  advance(now) {
    if (!this.live) return;
    if (now < this.at || now - this.lastTick > 500) return this.pause('Timing interrupted. Check your devices before resuming.');
    if (this.sensed && !this.fresh(now)) return this.loseSignal();
    const delta = now - this.at;
    this.at = now;
    this.elapsed += delta;
    if (this.elapsed >= this.cfg.minutes * 60000) return this.end('Session complete.');
    if (this.phase === 'playing') this.round += delta;
    else this.rest = Math.max(0, this.rest - delta);
  }
  pressure(value, now) {
    if (!Number.isFinite(value) || now < this.sampleAt) return;
    this.advance(now);
    this.kpa = value;
    this.sampleAt = now;
    if (!this.sensed || !this.live) return;
    if (this.phase === 'playing') {
      const { cutoff, calibration, lead = defaultLead } = this.cfg;
      if (value >= cutoff) this.trip(now);
      else if (this.trend.approaching(value, now, calibration.baseline, cutoff, lead)) this.trip(now, true);
    }
    if (this.phase === 'resting') {
      if (this.level <= .78) this.lowSince ??= now;
      else this.lowSince = null;
    }
  }
  trip(now, early = false) {
    if (this.phase !== 'playing') return;
    this.advance(now);
    if (!this.live) return;
    const { min, max, auto, mode } = this.cfg;
    this.trend.reset();
    this.early = early;
    this.edges++;
    this.lastRound = this.round;
    const next = recovery(this.round, this.average, min, max);
    this.average = next.average;
    this.quick = next.quick;
    this.restLength = auto ? next.seconds : min + Math.floor(this.random() * (max - min + 1));
    this.rest = this.restLength * 1000;
    this.phase = 'resting';
    this.lowSince = null;
    this.round = this.riseFrom = 0;
    this.output = zero();
    if (auto || mode === 'random') this.pick();
    else this.patternAt = 0;
  }
  tick(now) {
    this.advance(now);
    if (!this.live) return this.output;
    this.lastTick = now;
    if (this.phase === 'resting') {
      // Require a sustained release, including a new low sample, after every edge.
      if (this.rest || this.lowSince == null || this.sampleAt - this.lowSince < 900) return this.output;
      this.phase = 'playing';
    }
    const c = this.cfg;
    if (this.sensed && this.kpa >= c.cutoff) {
      this.trip(now);
      return this.output;
    }
    if (c.auto && this.round - this.patternAt >= this.span) this.pick();
    const t = this.round - this.patternAt;
    const sample = this.pattern.sample(t);
    let power = c.power;
    if (c.auto) {
      const s = this.style;
      const ramp = smooth((this.round - this.riseFrom) / (s.ramp * (1 + .6 * this.quick)));
      const sway = 1 - s.swing * wave(this.round, this.period);
      const ease = smooth((this.level - .65) / .35);
      const fade = .68 + .32 * smooth(t / 1800);
      power *= (.18 + .82 * ramp) * (1 - this.quick * .2) * sway * this.depth * fade * (1 - .62 * ease);
    }
    this.output = { a: clamp(sample.a * power, 0, c.power), b: clamp(sample.b * power, 0, c.power) };
    return this.output;
  }
}
