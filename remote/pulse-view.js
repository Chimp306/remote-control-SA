import { PulseTrack } from "./pulses.js?v=edge-pulses-1";

const $ = id => document.getElementById(id);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function guestPulses() {
  const track = new PulseTrack();
  const row = $("pulseRow"), toggle = $("vibration");
  let enabled = false;
  const supported = typeof navigator.vibrate === "function" &&
    (navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches);
  toggle.hidden = !supported;

  function vibrate(ms) {
    // Do not let an unavailable phone API interrupt the control path.
    try { return navigator.vibrate(ms); } catch { return false; }
  }
  function choose(on) {
    if (enabled && !on) vibrate(0);
    enabled = on;
    toggle.setAttribute("aria-checked",String(on));
  }
  toggle.onclick = () => choose(!enabled);
  function quiet() {
    track.previous = null;
    if (enabled) vibrate(0);
  }
  document.addEventListener("visibilitychange",quiet);
  window.addEventListener("pagehide",quiet);

  function clearEdge() {
    if (enabled) vibrate(0);
    track.reset();
    for (const id of ["dialHalo","restHeart"])
      for (const animation of $(id).getAnimations()) animation.cancel();
    $("beats").removeAttribute("d");
  }
  function reset() {
    choose(false);
    clearEdge();
    row.hidden = true;
    $("guestSignal").append(row);
  }
  function render(s) {
    if (!s.armed || !s.minimum) {
      if (!row.hidden) reset();
      return;
    }
    const parent = s.held ? $("restPulses") : $("guestSignal");
    if (row.parentElement !== parent) {
      if (!s.held) clearEdge();
      parent.append(row);
    }
    row.hidden = !s.held && !supported;
    if (!toggle.disabled) {
      const label = s.held ? "Vibrate" : "Vibrate during cooldown";
      if ($("vibrationLabel").textContent !== label) $("vibrationLabel").textContent = label;
    }
    if (!s.held) return;
    const size = track.read(s,performance.now(),!document.hidden);
    const marks = track.events.map(({at,size}) => {
      const x = 156 - (s.stamp-at)*.025;
      const h = 2 + size*3;
      return 'M'+x.toFixed(1)+' '+(14-h)+'v'+(2*h);
    });
    $("beats").setAttribute("d",marks.join(" "));
    if (!size) return;
    if (enabled && !vibrate([0,20,38,62][size])) {
      choose(false);
      $("vibrationLabel").textContent = "Unavailable";
      toggle.disabled = true;
    }
    if (reducedMotion.matches) return;
    // Each flash follows one detected pressure peak. No idle pulse loop.
    for (const id of ["dialHalo","restHeart"]) {
      $(id).animate?.([{opacity:0},{opacity:.4+size*.2,offset:.12},{opacity:0}],
        {duration:230+size*45,easing:"ease-out"});
    }
  }
  return {render,reset};
}
