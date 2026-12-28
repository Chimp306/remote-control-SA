// Read-only display feedback. Neither detection nor playback is a control input.
// Use host sample times throughout. 100% on the guest meter is a display
// ceiling; changes above it can still be felt without sharing raw readings.
const MAX_AGE = 280;
const SEPARATION = 320;

export class PulseDetector {
  constructor() { this.reset(); }
  reset() {
    this.window = [];
    this.last = null;
    this.event = null;
  }

  sample(value, base, cutoff, at) {
    if (![value,base,cutoff,at].every(Number.isFinite) || cutoff <= base) {
      this.reset();
      return;
    }
    if (this.last && at <= this.last.at) return;
    if (this.last && (at - this.last.at > 350 ||
        this.last.base !== base || this.last.cutoff !== cutoff)) this.reset();
    this.last = {at,base,cutoff};
    // Ignore drift and small quantisation noise. Confirm a quick rise only
    // when it turns back down. One sustained squeeze mustn't become a rhythm.
    const span = Math.max(1,cutoff - base);
    const level = (value-base)/span;
    this.window.push({at,level});
    while (at-this.window[0].at > 480 || this.window.length > 64) this.window.shift();
    // Slide continuously so a slow build cannot hide the start of a peak.
    let low = Infinity, high = -Infinity, rise = 0;
    for (const point of this.window) {
      low = Math.min(low,point.level);
      if (point.level >= .05 && point.level-low > rise) {
        high = point.level;
        rise = high-low;
      }
    }
    if (rise < .05 || high-level < Math.min(.035,rise*.28)) return;
    if (!this.event || at-this.event.at >= SEPARATION)
      this.event = {at,size:rise >= .22 ? 3 : rise >= .11 ? 2 : 1};
    this.window = [{at,level}];
  }
  latest(now) {
    return this.event && now >= this.event.at && now-this.event.at <= MAX_AGE
      ? this.event : null;
  }
}

// Packets can repeat the same event. Reject duplicates, old packets and
// bursts of delayed notifications, including immediately after a tab wakes.
export class PulseTrack {
  constructor() { this.reset(); }
  reset() {
    this.edgeAt = null;
    this.events = [];
    this.lastAt = -Infinity;
    this.lastLocal = -Infinity;
    this.previous = null;
  }
  read({stamp,pulse,held,edgeAt},now,visible) {
    if (!held || !Number.isFinite(edgeAt) || edgeAt > stamp) {
      this.reset();
      return;
    }
    if (this.edgeAt !== edgeAt) {
      this.reset();
      this.edgeAt = edgeAt;
    }
    if (!Number.isFinite(stamp) || (this.previous && stamp <= this.previous.stamp)) return;
    const continuous = this.previous && this.previous.visible && visible &&
      now-this.previous.now < 500 && stamp-this.previous.stamp < 500;
    this.previous = {now,stamp,visible};
    this.events = this.events.filter(p => stamp-p.at < 6000);
    if (!pulse || !Number.isFinite(pulse.at) || ![1,2,3].includes(pulse.size) ||
        pulse.at < edgeAt || pulse.at <= this.lastAt || pulse.at > stamp || stamp-pulse.at > MAX_AGE) return;
    this.lastAt = pulse.at;
    if (!continuous || now-this.lastLocal < 250) return;
    this.lastLocal = now;
    this.events.push(pulse);
    return pulse.size;
  }
}

// Simulated readings for Guest preview only. These use the same detector
// as live pressure. The crest sizes gradually subside without looping.
export function previewRecovery(ms) {
  const t = Math.max(0,ms/1000);
  let level = .72*Math.exp(-t/3.9) + .28*Math.exp(-t/.2);
  for (const [centre,height] of [[.85,.33],[1.72,.39],[2.68,.29],[3.82,.32],
      [5.16,.18],[6.9,.21],[8.34,.12],[10.65,.09],[13.2,.065]]) {
    const d = (t-centre)/.16;
    if (Math.abs(d)<3) level += height*Math.exp(-d*d);
  }
  return Math.min(1,level);
}
