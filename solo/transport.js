// Single owner for writes. A cutoff invalidates pending output in DeviceManager.
// No tick can queue a restart while the zero transaction is unconfirmed.
export class Output {
  constructor(devices, fault) {
    this.devices = devices;
    this.fault = fault;
    this.active = false;
    this.stopping = null;
    this.unconfirmed = false;
    this.speedAt = -Infinity;
    this.speed = 0;
  }
  stop() {
    if (this.stopping || !this.active) return this.stopping;
    this.active = false;
    this.speed = 0;
    this.speedAt = -Infinity;
    this.stopping = this.devices.stop(this.toy).then(result => {
      if (!result?.sent && result?.reason !== 'already-zero') throw new Error('Stop unconfirmed.');
    }).catch(() => {
      this.unconfirmed = true;
      this.fault('Stop unconfirmed. Use the device controls and reconnect before restarting.');
    }).finally(() => { this.stopping = null; });
    return this.stopping;
  }
  write(toy, requested, cap, now, limit) {
    if (this.stopping || this.unconfirmed) return;
    const { a, b } = requested;
    if (!(a || b)) return this.stop();
    if (toy === 'vacuglide') {
      const speed = Math.floor(a * cap / 100);
      if (!speed) return this.stop();
      // Space cloud speed changes. A stop or a lower user cap always wins.
      if (now - this.speedAt < 1300 && this.speed <= Math.floor(limit * cap / 100)) return;
      this.speedAt = now;
      this.speed = speed;
    }
    this.toy = toy;
    this.active = true;
    const levels = toy === 'lush' ? { a: a * cap / 100, b: 0 } : { a, b };
    this.devices.setOutput(toy, levels, { hardwareCap: cap, speedCap: cap }).catch(e => this.fault(e.message));
  }
}
