import { assessSamples, CIVET_CALIBRATION as C, fromCents, toCents } from "../app/civet-calibration.js";

// Relay and Solo share raw calibration values. Convert only at the UI boundary
// so moving the display zero never changes a trip point or a recovery check.
export const relativeKpa = (raw, zero = 0) => fromCents(toCents(raw) - toCents(zero));
export const sensorKpa = (shown, zero = 0) => fromCents(toCents(shown) + toCents(zero));

// Bluetooth write completion is not a pressure reading. Wait for a settled
// window of notifications from the same connection after the reset.
export class ZeroCheck {
  constructor(now, finish) {
    this.now = now;
    this.finish = finish;
    this.pending = null;
  }
  get active() { return !!this.pending; }
  async start(device) {
    if (this.active) return;
    const run = this.pending = {after: Infinity, samples: []};
    run.timer = setTimeout(() => this.cancel("Civet reset timed out. Try again."), 8000);
    try {
      await device.zeroCivet();
      if (this.pending !== run) return;
      run.after = this.now() + C.discardAfterZeroMs;
      clearTimeout(run.timer);
      run.timer = setTimeout(() => this.cancel("No stable reading. Remove pressure and try again."),
        C.discardAfterZeroMs + C.maxWindowMs);
    } catch (e) {
      if (this.pending === run) this.cancel(e.message);
    }
  }
  sample(kpa, at) {
    const run = this.pending;
    if (!run || at < run.after) return;
    if (at > run.after + C.maxWindowMs) return this.cancel("Readings timed out. Try again.");
    run.samples.push({kpa,at});
    if (run.samples.length > C.sampleCount) run.samples.shift();
    const measured = assessSamples(run.samples, this.now());
    if (measured.ok) this.end({zero:measured.mean});
  }
  cancel(error) { if (this.active) this.end({error}); }
  end(result) {
    clearTimeout(this.pending.timer);
    this.pending = null;
    this.finish(result);
  }
}
