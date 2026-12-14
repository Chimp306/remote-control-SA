// A Worker, the page timer and live sensor notifications can all wake the
// same control loop. None of them carry output or authorise a restart.
import { lifecycleDecision } from './page-lifecycle.js';

export function sessionClock({ tick, active, interrupt, fault, hide, show, maxGap = 500 }) {
  let last = -Infinity, wall = -Infinity, busy = false;
  function reset() {
    last = performance.now();
    wall = Date.now();
  }
  function check() {
    // Some phones pause the monotonic clock while asleep. Check both clocks
    // before a newly delivered reading or reply can cover up a blind gap.
    if (active() && (performance.now() - last > maxGap || Date.now() - wall > maxGap)) {
      interrupt('Timing interrupted. Try split screen if Android pauses the page.');
      return false;
    }
    return true;
  }
  function pulse() {
    const elapsed = performance.now() - last;
    if (busy || elapsed < 80) return;
    busy = true;
    try {
      check();
      reset();
      tick(elapsed);
    } catch (error) { fault(error); }
    finally { busy = false; }
  }
  function lifecycle({ type }) {
    if (lifecycleDecision({type, stillRunning: active()}) === 'stop') {
      interrupt('The browser suspended or closed this page. Check the device before continuing.');
    } else if (type === 'visibilitychange') {
      check();
      if (document.hidden) hide();
      else show();
    }
  }
  document.addEventListener('visibilitychange', lifecycle);
  document.addEventListener('freeze', lifecycle);
  document.addEventListener('resume', lifecycle);
  window.addEventListener('pagehide', lifecycle);
  try {
    const timer = new Worker(new URL('../solo/clock.worker.js?v=14a', import.meta.url));
    timer.onmessage = ({data}) => { if (Math.abs(Date.now() - data) < 250) pulse(); };
    timer.onerror = () => timer.terminate();
  } catch { /* Page timer and sensor notifications still run when available. */ }
  setInterval(() => { if (performance.now() - last >= 145) pulse(); }, 85);
  return { reset, pulse, check };
}

// Let a priority stop/close outlive page navigation where fetch permits it.
// A speed increase or valve open must never use keepalive.
export function deviceFetch(url, options) {
  const ending = url.endsWith('/target-speed/stop') ||
    (url.includes('/valve/') && options.body === '{"valveState":false}');
  return fetch(url, ending ? {...options, keepalive:true} : options);
}
