// Predict only the last part of a rising signal. The absolute cutoff remains
// a separate, unconditional check on every sample, including the first one.
export const leadTimes = [0, 200, 350, 500, 750];
export const defaultLead = 350;

export class CivetLead {
  constructor() { this.reset(); }
  reset() { this.samples = []; }

  approaching(value, at, base, cutoff, lead, startPercent = 88) {
    if (!leadTimes.includes(lead) || !lead || ![value,at,base,cutoff].every(Number.isFinite) ||
        cutoff <= base || value >= cutoff) {
      this.reset();
      return false;
    }
    const points = this.samples;
    const last = points.at(-1);
    if (last && (at < last.at || at - last.at > 350)) points.length = 0;
    if (points.length && at === last.at) points.pop();
    points.push({value,at});
    while (points[0].at < at - 500 || points.length > 64) points.shift();
    // Ignore isolated spikes, plateaux, falling signals and changes far
    // from cutoff. Require a rise in both halves of the recent window.
    const span = at - points[0].at;
    const threshold = cutoff - (100 - startPercent) / 100 * (cutoff - base);
    if (points.length < 3 || span < 120 || value < threshold ||
        value <= points.at(-2).value) return false;
    // Pick the closest interior sample. A small amount of Bluetooth
    // jitter can put the second of three readings just before halfway.
    const mid = at - span / 2;
    let middle = points[1];
    for (let i = 2; i < points.length - 1; i++) {
      if (Math.abs(points[i].at - mid) < Math.abs(middle.at - mid)) middle = points[i];
    }
    if (middle.value <= points[0].value || value <= middle.value) return false;
    // A large jump at the start of the window must not dominate a
    // subsequent slow rise. Use the more conservative of the two rates.
    const rate = Math.min((value - points[0].value) / span, (value - middle.value) / (at - middle.at));
    return value + lead * rate >= cutoff - 1e-10;
  }
}
