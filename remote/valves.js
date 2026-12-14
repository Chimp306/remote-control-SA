import { vacuglideUrl } from "../solo2/protocol.js";

export const HOLD_MS = 2000;

// Each press is paired with its own close on the same connection. No guest
// input, pressure reading or timer can start a valve. Timers only close it.
export class ValveHold {
  constructor({ report, fault, schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id) }) {
    Object.assign(this, { report, fault, schedule, cancel });
    this.active = null;
    this.closing = null;
    this.blocked = false;
  }
  get busy() { return !!(this.active || this.closing); }
  begin(direction, write) {
    if (this.busy || this.blocked || !["minus","plus"].includes(direction)) return false;
    const run = {direction, write, pending:true};
    this.active = run;
    run.timeout = this.schedule(() => this.release("Time limit reached"), HOLD_MS);
    this.report("opening", direction);
    run.open = this.call(run,true).then(ok => {
      run.pending = false;
      if (!ok) {
        run.failed = true;
        if (this.active === run) this.release();
      } else if (this.active === run) this.report("open",direction);
    });
    return true;
  }
  async call(run, open) {
    try {
      const result = await run.write(run.direction,open);
      const flag = run.direction === "minus" ? result?.strokeMinusValve : result?.strokePlusValve;
      return typeof flag !== "boolean" || flag === open;
    } catch { return false; }
  }
  release(reason = "") {
    if (!this.active) return this.closing;
    const run = this.active;
    this.active = null;
    this.cancel(run.timeout);
    this.report("closing",run.direction);
    // Do not wait for an in-flight open before sending the first close.
    // Repeat after a delayed open so an out-of-order reply cannot win.
    const pending = run.pending;
    const immediate = this.call(run,false);
    this.closing = (async () => {
      await run.open;
      let closed = pending ? await this.call(run,false) : await immediate;
      if (!closed) closed = await this.call(run,false);
      await immediate;
      if (!closed || run.failed) {
        this.blocked = true;
        this.fault(closed ? "Valve command failed. Check the unit and reconnect." :
          "Valve closure unconfirmed. Use the device controls and check the unit.");
      } else this.report("closed",run.direction,reason);
    })().finally(() => { this.closing = null; });
    return this.closing;
  }
}

// Capture the original endpoint for all closes, including a late one after
// a disconnect. Reuse the existing allowlist, token handling and timeout.
export function valveWriter(dev) {
  if (!dev.connected("vacuglide")) return null;
  if (dev.test) return async () => ({ simulated:true });
  const slot = dev.slots.vacuglide;
  if (slot.closing || slot.stopping || !slot.desired || !slot.token || !slot.cluster) return null;
  const {cluster,token} = slot;
  return (direction, open) => {
    if (open) slot.zeroConfirmed = false;
    const path = "/vacuglide/valve/stroke-" + direction;
    return dev._request(vacuglideUrl(cluster,path),token,{method:"PUT",body:{valveState:open}});
  };
}
