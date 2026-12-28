import { receiverTiming, strokesPerMinute, guestCadence } from "./cadence.js?v=tempo-1";
import { createDeck } from "./deck.js?v=tempo-1";
import { Insights } from "./insights.js";
import { PulseDetector, previewRecovery } from "./pulses.js?v=edge-pulses-1";
import { guestPulses } from "./pulse-view.js?v=steady-1";
import { decorate, silk } from "../app/studio.js?v=14a";
import { deviceFetch, sessionClock } from "../app/session-clock.js";
import { playOptions } from "./play-options.js";
import { VG, DEFAULT, LIMIT, LEASE, TRACK_INSET, TouchSession, padLevel, speedFor, maxSpeed, motorTarget } from "./touch.js?v=range-1";
import { History, renderPad, guestDisplay, mirror, edgeDetails } from "./touch-view.js?v=steady-1";
import { ValveHold, valveWriter } from "./valves.js?v=1";
import { Session, toys, modes } from "./session.js?v=resume-1";
import { hostPresets } from "./stop-presets.js?v=presets-1";
import { DeviceManager } from "../solo2/devices.js?v=direct-1";
import { ZeroCheck, relativeKpa, sensorKpa } from "./civet-zero.js?v=1";
const $ = (id) => document.getElementById(id),
  clock = () => performance.now();
const inviteCode = location.hash.slice(1);
const shortInvite = /^[a-z]{4}$/i.test(inviteCode);
const inviteId = "ctmp-studio-" + (shortInvite ? inviteCode.toUpperCase() : inviteCode.toLowerCase());
const isGuest = Boolean(inviteCode);
const demo = new URLSearchParams(location.search).get("preview"),
  preview = Object.hasOwn(toys, demo) && !isGuest;
const receiverDemo = !isGuest && !preview && new URLSearchParams(location.search).get("demo") === "receiver";
decorate();
const padArt = silk($("padArt"));
$("pad").style.setProperty("--track-inset", TRACK_INSET * 100 + "%");
const mirrorArt = silk($("mirrorArt"));
const timeText = seconds => [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2,"0")).join(":");
const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const setup = $("setupDialog");
const visitor = isGuest || preview;
document.body.classList.toggle("visitor", visitor);
$("nav").hidden = $("hostTools").hidden = visitor;
$("guestTools").hidden = !visitor;
if (visitor) $("home").removeAttribute("href");
const initialToy = new URLSearchParams(location.search).get("toy");
let toy = preview ? demo : !isGuest && Object.hasOwn(toys,initialToy) ? initialToy : VG,
  owner = preview ? "preview" : "",
  peer = null,
  conn = null;
let pressure = 0,
  sensorTime = -Infinity,
  activeOutput = false,
  lastTick = clock(),
  snapshot = null,
  lastSnapshot = 0;
let briefTestUntil = 0;
let calibration = {},
  cutoff = null,
  lastReply = 0,
  stopFailure = false;
let pointer = null,
  keyDown = false,
  pos = 0.5,
  touchX = 0.5,
  level = 0,
  lastMove = 0,
  lastY = 0,
  previousMotion = 0;
$("toy").value = toy;
const powerLimits = { opossum: 100, lush: 100, vacuglide: DEFAULT };
const touch = new TouchSession();
const responseHistory = new History();
const insights = new Insights();
// Real guests only receive the current cadence, never the host’s saved table.
const timings = isGuest ? [] : receiverTiming({host:!visitor,demo:receiverDemo});
const deck = visitor ? createDeck(preview,release) : null;
let cue = "", cueUntil = 0, startX = 0, fineAnchor = null;
for (const button of document.querySelectorAll("[data-cue]")) {
  button.onclick = () => {
    if (!hostTouch() || !state.armed || owner !== "remote") return;
    if (button.dataset.cue === "pause") {
      halt("Paused by you. Enable guest when ready.");
      return;
    }
    cue = button.dataset.cue;
    cueUntil = clock()+5500;
    put("sentCue",(receiverDemo ? "Demo · " : "Sent · ") + button.textContent);
  };
}
const pressurePulses = new PulseDetector();
const feedbackPulses = visitor ? guestPulses() : null;
let gestureId = 0, demoGesture = -1, press = null, airNote = "";
let stopping = null, speedSent = 0, sentAt = -Infinity, activeTarget = null;
let acceptedSpeed = 0;
let pendingSpeed, switchingToy = false, sentLevel = 0, drivingContact = null;
const hostTouch = () => !visitor && toy === VG;
const privatePanel = $("privatePanel");
const hostSignal = $("hostSignal");
const hostMeters = document.querySelector(".meters");
const sensorFresh = () => dev.connected("civet") && clock()-sensorTime <= 1500;
for (const pattern of modes) $("mode").add(new Option(pattern, pattern));
$("mode").value = "Chase";
const state = new Session(),
  keys = ["Zero", "Base", "Half", "Full"];
const recovery = $("recovery");
recovery.oncancel = e => e.preventDefault();
$("resumeControl").onclick = () => {
  if (!snapshot?.ready || !snapshot.held || !snapshot.armed) return;
  action({type:"resume", epoch:snapshot.epoch, stamp:snapshot.stamp});
};
function setDelay(seconds) {
  state.setMinimum(seconds);
  for (const id of ["delayHost","delayEdge"]) {
    $(id).value = state.minimum;
    $(id+"Value").value = state.minimum + "s";
    $(id).setAttribute("aria-valuetext",state.minimum + " seconds");
  }
}
if (!visitor) {
  const storageKey = "ctmp.studio.vg.minimum";
  if (!receiverDemo) {
    try { setDelay(Number(localStorage.getItem(storageKey))); } catch {}
  }
  for (const id of ["delayHost","delayEdge"]) $(id).oninput = e => {
    setDelay(e.target.valueAsNumber);
    if (!receiverDemo) {
      try { localStorage.setItem(storageKey,String(state.minimum)); } catch {}
    }
  };
}
const options = visitor ? null : playOptions($("play-options"), receiverDemo, () => {
  if (!hostTouch()) state.trend.reset();
  if (state.armed && owner === "remote" && !receiverDemo)
    status(options.background ? "Guest enabled · background play on" : "Guest enabled · background play off");
});
const prediction = visitor ? null : hostPresets({
  demo: receiverDemo,
  previousLead: options.lead,
  enabled: hostTouch,
  canRate: () => owner === "remote" && state.armed && state.until > clock() && $("reward").open,
  onChange() {
    // Recheck the same sample, never invent a new reading or release a cooldown.
    if (activeOutput && !briefTestUntil && !state.until && clock() - sensorTime <= 350)
      handlePressure();
  },
});
const status = (s) => {
  put("status", s);
  if (setup.open) put("setupStatus",s);
};
const net = (s) => {
  $("network").textContent = s;
  if (isGuest) status(s);
};
const zeroCheck = new ZeroCheck(clock, ({zero, error}) => {
  if (Number.isFinite(zero)) {
    calibration.Zero = zero;
    save();
    status("Zero set. Capture Base, Half and Full.");
  } else {
    status(error || "Zero could not be verified. Try again.");
  }
  updateSetup();
});
const dev = new DeviceManager({
  fetchImpl: deviceFetch,
  onPressure(v) {
    if (state.armed && !receiverDemo) {
      timer.check();
      if (state.armed && !briefTestUntil && clock() - sensorTime > 1500)
        halt("Civet signal interrupted. Enable control again when ready.");
    }
    pressure = v;
    sensorTime = clock();
    zeroCheck.sample(v, sensorTime);
    handlePressure();
    if (state.armed && state.manual && state.until && owner === "remote")
      pressurePulses.sample(v,calibration.Base,cutoff,sensorTime);
    if (!receiverDemo && document.hidden && state.armed) timer.pulse();
  },
  onStatus(k, s) {
    if (k === "civet" && s !== "connected") {
      sensorTime = -Infinity;
      zeroCheck.cancel("Civet disconnected. Reconnect and zero again.");
      closeValve();
    }
    if (k === VG && s !== "connected") {
      closeValve();
      if (!stopFailure) airNote = "";
    }
    updateSetup();
    if (
      state.armed &&
      !preview &&
      s !== "connected" &&
      (k === toy || k === "civet")
    )
      halt("Device connection changed. Control stopped.");
  },
  onFault: (m) => halt(m),
});
const valve = new ValveHold({
  report(stage, direction, reason) {
    const name = direction === "minus" ? "Stroke −" : "Stroke +";
    const prefix = receiverDemo ? "Demo · " : "";
    airNote = prefix + (stage === "closed" ? (reason ? reason + " · " : "") + "Valve closed" :
      stage === "closing" ? "Closing valve…" : stage === "open" ? name + " open · release to close" : name + " · opening…");
    if (stage === "closing") press = null;
    renderPrivate();
  },
  fault(message) {
    stopFailure = true;
    airNote = message;
    halt(message);
  }
});
function renderPrivate() {
  if (!hostTouch()) return;
  const connected = dev.connected(VG);
  const locked = !connected || switchingToy || stopFailure || zeroCheck.active || valve.blocked || !!stopping || !!valve.closing;
  for (const [id,dir] of [["seal","minus"],["vent","plus"]]) {
    const active = valve.active?.direction === dir;
    $(id).setAttribute("aria-pressed",String(active));
    $(id).disabled = !active && (locked || valve.busy ||
      (id === "seal" && (!!state.until || (state.armed && !briefTestUntil && !sensorFresh()))));
  }
  $("airStatus").dataset.alert = String(stopFailure);
  put("airStatus", stopFailure ? airNote || "Stop unconfirmed. Check the device." :
    !connected ? "Connect VacuGlide to use the valves." :
      airNote || (receiverDemo ? "Demo only · hold either button for up to 2s." : "Release to close · 2s limit per hold. Cloud commands can lag."));
}
function closeValve(reason) {
  press = null;
  return valve.release(reason);
}
function startValve(id, direction, token) {
  if (!hostTouch() || switchingToy || document.hidden || $(id).disabled || press !== null || stopFailure ||
      valve.busy || stopping || (direction === "minus" && (state.until ||
      (state.armed && !briefTestUntil && (!sensorFresh() || pressure >= cutoff))))) return;
  const writer = valveWriter(dev);
  if (!writer) return;
  press = token;
  if (!valve.begin(direction,writer)) press = null;
}
// Only these local host controls can open air valves. They never start the motor.
if (!visitor) {
  for (const [id, direction] of [["seal","minus"],["vent","plus"]]) {
    const button = $(id);
    button.oncontextmenu = e => e.preventDefault();
    button.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary || press !== null) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      startValve(id,direction,e.pointerId);
    };
    for (const event of ["pointercancel","pointerup","lostpointercapture"])
      button.addEventListener(event,e => { if (press === e.pointerId) closeValve(); });
    button.onkeydown = e => {
      if (![" ","Enter"].includes(e.key)) return;
      e.preventDefault();
      if (!e.repeat) startValve(id,direction,id);
    };
    button.onkeyup = e => { if (press === id && [" ","Enter"].includes(e.key)) closeValve(); };
    button.onblur = () => { if (press === id) closeValve(); };
  }
}
function markFailure(message) {
  stopFailure = true;
  airNote = message;
  halt(message);
}
function resetTouch() {
  Object.assign(touch, new TouchSession());
  insights.reset();
  responseHistory.clear();
  demoGesture = -1;
}

// Illustrative tempo only. The device supplies no position or RPM telemetry.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let travel;
function showSpeed(speed, cap, command) {
  const spm = guestCadence(speed,command,gestureId,timings);
  const usingModel = deck?.cadence(spm);
  put("motor",String(speed));
  put("cap",Number.isFinite(cap) ? "Limit " + cap + "%" : "Waiting");
  if (usingModel || reducedMotion.matches || !Number.isFinite(cap)) {
    travel?.cancel();
    travel = null;
    return;
  }
  // Freeze in place on lift. Keep phase through every change of speed.
  if (!spm) {
    if (travel?.playState === "running") travel.pause();
    return;
  }
  travel ??= $("shuttle").animate(
    [{transform:"translateY(0)"},{transform:"translateY(-177px)"}],
    {duration:1000,iterations:Infinity,direction:"alternate",easing:"cubic-bezier(.37,0,.63,1)"}
  );
  if (travel.playState === "paused") travel.play();
  const rate = spm / 30; // One second per half stroke at playback rate 1.
  if (travel.playbackRate !== rate) travel.updatePlaybackRate(rate);
}
function paintPad(sample) {
  const touching = pointer !== null || keyDown;
  $("pad").classList.toggle("contact", touching);
  const active = touching && sample?.armed && !sample.held;
  // The input surface tracks the local gesture; channel samples belong to the graph.
  const setting = active ? Math.round(level) : 0;
  const limit = sample?.powerLimit ?? 100;
  const power = Math.round(Math.min(setting, sample?.inputCeiling ?? 100) * limit / 100);
  $("powerFill").style.height = setting + "%";
  const motion = $("input").value === "motion";
  const enabled = sample?.armed && !sample.held;
  put("padTitle", !enabled ? sample?.held ? "Cooling down" : "Waiting for host" :
    touching ? "Power · " + power + "%" : motion ? "Move up and down" : "Touch to set power");
  put("padHint", !enabled ? sample?.held ? "Wait for the signal to settle" : "Control is off" :
    touching ? "Release to stop" : motion ? "Move faster for more power" : "Slide up · release to stop");
  $("myFinger").hidden = !active || keyDown;
  if (active) {
    $("myFinger").style.left = touchX * 100 + "%";
    $("myFinger").style.top = (1 - pos) * 100 + "%";
  }
  renderPad(sample,active,touchX,pos);
  if (sample?.minimum) put("paceLabel","Host minimum · " + sample.minimum + "s");
  $("stroke").hidden = sample?.toy !== VG;
  if (sample?.toy === VG) showSpeed(active ? speedFor(padLevel(pos),limit) : 0, sample.powerLimit, sample.receiver);
  // No time-driven canvas effects in VacuGlide. Only the sleeve cycles.
  if (sample?.toy === VG) {
    if (!deck) padArt(0,.5);
  }
  else padArt(active ? setting/100 : 0,active ? 1-pos : .5);
}
function clearTouch() {
  fineAnchor = null;
  $("fineBadge").hidden = true;
  level = 0;
  pointer = null;
  keyDown = false;
  previousMotion = 0;
  paintPad(snapshot);
  $("setPower").value = "0";
  $("setValue").value = "0%";
}
function zero(force = false) {
  if (!activeOutput && !(force && hostTouch() && dev.connected(VG) && !stopping && !stopFailure)) return;
  activeOutput = false;
  const target = activeTarget || toy;
  activeTarget = drivingContact = null;
  acceptedSpeed = speedSent = 0;
  sentAt = -Infinity;
  if (target === VG) closeValve();
  const task = dev.stop(target).then(result => {
    if (target === VG && !result?.sent && result?.reason !== "already-zero")
      throw new Error("Stop unconfirmed. Check the VacuGlide controls.");
  }).catch(e => markFailure(e.message)).finally(() => {
    if (stopping === task) stopping = null;
  });
  if (target === VG) stopping = task;
}
function halt(reason) {
  zero(true);
  cueUntil = 0;
  put("sentCue","");
  const finishInsights = state.armed || snapshot?.armed;
  pressurePulses.reset();
  feedbackPulses?.reset();
  recovery.close();
  if ($("reward").open) $("reward").close();
  if (hostTouch()) {
    closeValve();
    touch.release(clock());
    if (state.armed && owner === "remote") {
      responseHistory.add(current(),false);
      responseHistory.finish(false);
    }
  }
  if (isGuest && snapshot?.toy === VG) responseHistory.finish(true);
  state.stop();
  briefTestUntil = 0;
  owner = "";
  clearTouch();
  if (!visitor) {
    $("guest").hidden = true;
    $("localTestStop").hidden = true;
  }
  status(reason);
  updateSetup();
  if (finishInsights && !preview) insights.finish();
  if (!visitor && !receiverDemo && conn?.open) net("Guest connected · control off");
}
function handlePressure() {
  const now = clock();
  const preset = hostTouch() ? prediction.current : null;
  const lead = activeOutput && !briefTestUntil ? (preset?.lead ?? options?.lead) : 0;
  const timing = preset ? {startPercent: preset.startPercent, sampledAt: sensorTime} : undefined;
  if (state.pressure(pressure, cutoff, now, calibration.Base, lead, timing)) {
    if (toy === VG) {
      pressurePulses.reset();
      touch.edge(now);
      closeValve();
    }
    zero();
    clearTouch();
  }
}
function validCalibration() {
  return (
    Number.isFinite(cutoff) &&
    keys.every((k) => Number.isFinite(calibration[k])) &&
    calibration.Full > calibration.Half &&
    calibration.Half > calibration.Base
  );
}
function save() {
  if (receiverDemo || visitor) return;
  try {
    localStorage.setItem(
      "ctmp.studio.cal.v1",
      JSON.stringify({ calibration, cutoff }),
    );
  } catch {}
}
const displayKpa = raw => relativeKpa(raw, calibration.Zero).toFixed(2);
function showCutoff() {
  $("cutoff").value = Number.isFinite(cutoff) ? displayKpa(cutoff) : "";
  for (const id of ["cutoff","cutMore","cutLess","mid"])
    $(id).disabled = !Number.isFinite(calibration.Half) || !Number.isFinite(calibration.Full);
}
function midpoint() {
  if (Number.isFinite(calibration.Half) && Number.isFinite(calibration.Full)) {
    cutoff = +(0.5 * (calibration.Half + calibration.Full)).toFixed(2);
    showCutoff();
    save();
    handlePressure();
  }
}
$("limitForm").onsubmit = (event) => {
  event.preventDefault();
  if (!$("maxPower").reportValidity()) return;
  const percent = $("maxPower").valueAsNumber;
  if (!Number.isFinite(percent)) return;
  const previous = powerLimits[toy];
  powerLimits[toy] = toy === VG ? maxSpeed(percent) : Math.max(0, Math.min(100, percent));
  if (toy === VG && (!powerLimits[VG] || powerLimits[VG] > previous ||
      (activeOutput && pendingSpeed && speedSent > powerLimits[VG]))) {
    // A higher ceiling must not accelerate a held or delayed gesture.
    // A pending request above the new ceiling needs a priority stop.
    zero();
    touch.release(clock());
    state.resetInput();
    closeValve();
  }
  $("maxValue").value = powerLimits[toy] + "%";
  if (!powerLimits[toy]) zero();
  updateSetup();
};
$("limitRange").oninput = () => {
  $("maxPower").value = $("limitRange").value;
  $("limitForm").requestSubmit();
};
$("setup").onclick = $("devices").onclick = () => {
  if (state.armed || visitor) return;
  closeValve();
  $("setupStatus").textContent = "";
  renderCalibration();
  setup.showModal();
};
$("done").onclick = $("closeSetup").onclick = () => setup.close();
function updateSetup() {
  $("hostCues").hidden = !hostTouch() || !state.armed || owner !== "remote";
  privatePanel.hidden = !hostTouch();
  $("minimumHost").hidden = $("matchPanel").hidden = !hostTouch();
  $("stopPresets").hidden = !hostTouch() || !!briefTestUntil;
  options?.setSensed(!hostTouch());
  $("connectToy").disabled = switchingToy || zeroCheck.active;
  $("connectCivet").disabled = zeroCheck.active;
  $("host").classList.toggle("vgHost",hostTouch());
  if (hostTouch()) {
    const parent = $("padMirror").parentElement;
    if (hostSignal.parentElement !== parent) parent.append(hostSignal);
  } else if (hostSignal.parentElement !== hostMeters) {
    hostMeters.firstElementChild.after(hostSignal);
    $("hostBar").style.background = "";
  }
  $("receiverDemoLink").href = (receiverDemo ? "?toy=" : "?demo=receiver&toy=") + toy;
  const max = toy === VG ? LIMIT : 100;
  $("maxPower").max = $("limitRange").max = max;
  $("maxPower").step = $("limitRange").step = 1;
  put("limitLabel",toy === VG ? "Max motor speed" : "Max toy power");
  const ceiling = powerLimits[VG], floor = speedFor(0, ceiling);
  const range = floor === ceiling ? ceiling + "%" : floor + "–" + ceiling + "%";
  put("rangeInfo",toy === VG ? (ceiling ? "While held · " + range : "Guest speed off") : "Share of the toy’s range");
  $("speedHelp").hidden = toy !== VG;
  $("limitRange").value = powerLimits[toy];
  $("limitRange").style.setProperty("--p",100 * powerLimits[toy] / max + "%");
  if (document.activeElement !== $("maxPower")) $("maxPower").value = powerLimits[toy];
  $("maxValue").value = powerLimits[toy] + "%";
  $("devices").textContent = (dev.connected(toy) ? "" : "Set up · ") + toys[toy];
  $("setup").disabled = $("devices").disabled = state.armed;
  put("armLabel", state.armed ? owner === "self" ? "Local test" : "Guest enabled" : "Enable guest");
  $("deviceStatus").textContent =
    toys[toy] +
    " · " +
    dev.status(toy) +
    "   /   Civet · " +
    dev.status("civet");
  $("preview").href = "?preview=" + toy;
  $("tokenField").hidden = receiverDemo || toy !== "vacuglide";
  renderCalibration();
  $("arm").disabled = !(receiverDemo || conn?.open) || state.armed || zeroCheck.active;
  $("self").disabled = state.armed || zeroCheck.active;
  $("toy").disabled = state.armed || stopFailure || switchingToy || zeroCheck.active;
  renderPrivate();
}
function arm(source) {
  if (visitor || zeroCheck.active || switchingToy || document.hidden || (toy === VG && (stopping || valve.busy))) {
    if (!visitor) status("Wait for the controls to settle, then try again.");
    return;
  }
  if (stopFailure)
    return status(
      "A stop could not be confirmed. Check the device controls, then press Connect toy to confirm zero output.",
    );
  if (toy === VG && !maxSpeed(powerLimits[VG])) return status("Set a motor speed limit of at least 1% to start.");
  if (!dev.connected(toy)) {
    $("setup").click();
    return status("Connect your selected toy first.");
  }
  if (source === "self" && !dev.connected("civet")) {
    if (state.until)
      return status("Reconnect Civet to clear the active cooldown.");
    setup.close();
    owner = source;
    state.arm();
    briefTestUntil = clock() + 5000;
    lastTick = clock();
    timer.reset();
    $("guest").hidden = false;
    $("localTestStop").hidden = false;
    updateSetup();
    status("Five-second toy test · output capped at " + (toy === VG ? "1%." : "10%."));
    $("guest").scrollIntoView({ behavior: "smooth" });
    return;
  }
  if (!dev.connected("civet"))
    return status("Connect Civet before enabling guest control.");
  if (
    !validCalibration() ||
    cutoff <= calibration.Base ||
    cutoff > calibration.Full
  )
    return status(
      "Capture all four readings and set the cutoff above Base and at or below Full.",
    );
  if (clock() - sensorTime > 1500)
    return status("Waiting for a fresh Civet reading.");
  if (pressure >= cutoff)
    return status("Let the Civet reading fall below cutoff before starting.");
  if (source === "remote" && !receiverDemo && !conn?.open) return status("Waiting for a guest.");
  setup.close();
  owner = source;
  pressurePulses.reset();
  state.manual = toy === VG && source === "remote";
  if (state.manual && state.until) state.setMinimum(state.minimum);
  state.arm();
  lastReply = clock();
  lastTick = clock();
  timer.reset();
  $("guest").hidden = source !== "self";
  $("localTestStop").hidden = source !== "self";
  updateSetup();
  if (source === "remote" && !receiverDemo) net("Guest connected · control enabled");
  status(
    source === "self"
      ? "Local toy test enabled. Use the pad below."
      : receiverDemo ? "Simulated guest playing." : options.background
        ? "Guest enabled · background play on" : "Guest control enabled.",
  );
  if (source === "self") $("guest").scrollIntoView({ behavior: "smooth" });
}
function current() {
  const now = clock();
  let [a, b] = state.channels(now, toy);
  const contact = toy === VG ? touch.update(now,state,powerLimits[VG]) : null;
  if (toy === VG) {
    a = motorTarget(contact?.speed, powerLimits[VG], !!briefTestUntil);
    b = 0;
  }
  if (briefTestUntil) {
    a = Math.min(a, 10);
    b = Math.min(b, 10);
  }
  const scale = toy === VG ? 1 : powerLimits[toy] / 100;
  a *= scale;
  b *= scale;
  return {
    type: "state",
    ...(toy === VG && { stats:touch.summary(), pace:a / Math.max(1, powerLimits[VG]) }),
    powerLimit: toy === VG && briefTestUntil ? Math.min(1,powerLimits[VG]) : powerLimits[toy],
    inputCeiling: briefTestUntil ? 10 : 100,
    toy,
    epoch: state.epoch,
    stamp: clock(),
    armed: state.armed,
    mode: state.mode,
    seconds: state.seconds,
    ...(state.manual && {
      ...(state.until && {pulse: pressurePulses.latest(now)}),
      minimum: state.minimum,
      // Position isn't reported. Estimate the tempo from the most recent
      // accepted command for this touch, independently of the live target.
      ...(!preview && {receiver:{
        id:contact?.id,
        spm:contact && contact===drivingContact && !state.until && activeOutput
          ? strokesPerMinute(acceptedSpeed,timings) : 0,
      }}),
      ...(cueUntil > now && {cue}),
      edgeAt: state.edgeAt,
      ready: state.recovered(pressure,cutoff,now) && (preview || sensorFresh()),
    }),
    edges: state.edges,
    played: Math.floor(state.elapsed(clock()) / 1000),
    rest: state.until
      ? Math.max(0, Math.ceil((state.until - clock()) / 1000))
      : 0,
    held: !!state.until,
    bar: Math.min(
      1,
      Math.max(
        0,
        (pressure - (calibration.Base || 0)) /
          Math.max(0.01, cutoff - (calibration.Base || 0)),
      ),
    ),
    a,
    b,
  };
}
$("previewEdge").hidden = !preview;
$("previewEdge").onclick = () => {
  if (!preview || !state.armed) return;
  // Advance only the simulated recovery and pressure signal.
  state.pressure(0, cutoff, Math.max(clock(), state.until));
  pressure = cutoff;
  handlePressure();
  render(current());
};

const channelHistory = [];
function drawChannels(s) {
  const visible = s?.toy === "opossum";
  $("channels").hidden = !visible;
  if (!visible) {
    channelHistory.length = 0;
    return;
  }
  const {stamp, a, b} = s;
  if (![stamp, a, b].every(Number.isFinite)) return;
  const last = channelHistory.at(-1);
  if (last && stamp <= last.stamp) channelHistory.pop();
  channelHistory.push({stamp, a, b});
  while (channelHistory[0].stamp < stamp - 6000) channelHistory.shift();
  for (const key of ["a", "b"]) {
    const suffix = key.toUpperCase();
    const path = channelHistory.map((point, i) => {
      const x = 300 - (stamp - point.stamp) / 20;
      const y = 63 - Math.max(0, Math.min(100, point[key])) * 0.6;
      const move = i === 0 || point.stamp - channelHistory[i-1].stamp > 500;
      return (move ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
    }).join(" ");
    $("trace" + suffix).setAttribute("d", path);
    $("level" + suffix).value = Math.round(s[key]) + "%";
  }
}
$("rewardControls").onclick = () => $("reward").close();
let lastReward = 0;
const reward = $("reward");
$("rewardStop").hidden = visitor;
$("rewardStop").onclick = () => { if (!visitor) halt("Stopped by host."); };
$("localTestStop").onclick = () => {
  if (!visitor && owner === "self") {
    release();
    halt("Local test stopped.");
  }
};
for (const button of document.querySelectorAll("[data-rest]")) button.onclick = () => {
  if (snapshot?.toy === VG && snapshot.armed && snapshot.held)
    action({type:"rest",seconds:Number(button.dataset.rest),epoch:snapshot.epoch});
};
for (const id of ["hostRecap","guestRecap"]) $(id).onclick = () => {
  if (state.armed || (isGuest && snapshot?.armed)) return;
  closeValve();
  $("recap").showModal();
};
$("recapDone").onclick = $("closeRecap").onclick = () => $("recap").close();
// Use the host clock so a longer minimum never restarts the elapsed timer.
// A host still running the previous version only provides whole seconds left.
let recoveryStart;
function showRecovery(s) {
  $("moreDialog").close();
  put("edgeNumber",(preview ? "Preview · Edge " : "Edge ") + String(s.edges).padStart(2,"0"));
  if (!recovery.open) recoveryStart = s.stamp - (s.minimum - s.rest) * 1000;
  const elapsed = Math.max(0,(s.stamp - (s.edgeAt ?? recoveryStart)) / 1000);
  put("elapsedRest",timeText(Math.floor(elapsed)));
  $("dial").style.setProperty("--left",100 * Math.min(1,elapsed / s.minimum) + "%");
  put("floorText","Host minimum · " + s.minimum + "s");
  put("responseValue",Math.round(s.bar * 100) + "%");
  const y = bar => (70 - 64 * bar).toFixed(1);
  const points = responseHistory.recent.filter(p => s.stamp-p.t <= 8000);
  const line = points.map((p,i) => (i ? "L" : "M") +
    (316-(s.stamp-p.t)*.039).toFixed(1)+" "+y(p.bar)).join(" ");
  $("signal").setAttribute("d",line);
  $("area").setAttribute("d",line+" L316 76 L"+(316-(s.stamp-points[0].t)*.039)+" 76 Z");
  $("tip").setAttribute("cy",y(s.bar));
  put("readyNote",s.rest ? "Minimum ends in " + s.rest + "s" :
    s.ready ? "Resume when you’re ready" : "Waiting for pressure to settle");
  $("resumeControl").disabled = !s.ready;
  if (!recovery.open) recovery.showModal();
}
function updateReward(s) {
  if (visitor && s.minimum && s.armed && s.held) {
    reward.close();
    return showRecovery(s);
  }
  if (recovery.open) {
    recovery.close();
    if (s.armed && !s.held) $("stroke").parentElement.scrollIntoView({block:"nearest"});
  }
  $("minimumEdge").hidden = !s.minimum || visitor;
  const {edges,rest,played,armed} = s;
  const newEdge = edges !== lastReward;
  lastReward = edges;
  if (!edges || !armed || rest <= 0) {
    if (reward.open) reward.close();
    return;
  }
  edgeDetails(s,visitor || owner === "self");
  $("rewardControls").hidden = !hostTouch() || owner !== "remote";
  $("stopRating").hidden = $("rewardControls").hidden;
  $("rewardTime").textContent = rest + "s";
  $("rewardPlayed").textContent = Number.isFinite(played)
    ? Math.floor(played / 60) + ":" + String(played % 60).padStart(2, "0")
    : "—";
  if (!newEdge) return;
  if (!$("stopRating").hidden) prediction.beginCooldown();
  $("rewardCount").textContent = "Edge " + edges;
  if (!reward.open) reward.showModal();
}
function render(s) {
  if (!s || !Object.hasOwn(toys, s.toy)) return;
  if (s.toy === "opossum" && snapshot?.toy !== "opossum") $("mode").value = "Chase";
  if (s.toy !== snapshot?.toy) {
    if (visitor) insights.reset();
    clearTouch();
    if (s.toy === VG || snapshot?.toy === VG) {
      $("input").value = "slider";
      $("pad").hidden = false;
      $("fixedPower").hidden = true;
    }
    responseHistory.clear();
  }
  if (s.toy === VG && s.armed) {
    if ($("recap").open) $("recap").close();
    $("guestRecap").hidden = true;
    responseHistory.add(s,true);
    if (visitor) insights.sample(s);
  }
  if (snapshot?.armed && !s.armed && snapshot.toy === VG) {
    responseHistory.finish(true);
    insights.finish();
  }
  document.body.classList.remove("joining");
  guestDisplay(s);
  deck?.render(s,responseHistory.recent);
  put("edgeLabel",s.toy === VG ? "Edge level" : "Arousal");
  $("levelPct").hidden = s.toy !== VG || !s.armed;
  if (s.toy === VG) put("levelPct",Math.round(s.bar * 100) + "%");
  drawChannels(s);
  updateReward(s);
  feedbackPulses?.render(s);
  $("guestTease").value = Math.min(1, s.edges / 100);
  if (snapshot?.epoch !== s.epoch || !s.armed || s.held) clearTouch();
  snapshot = s;
  lastSnapshot = clock();
  put("guestToy",toys[s.toy]);
  put("played", timeText(s.played || 0));
  put("padStatus", !s.armed ? "Waiting" : s.held ? "Resting" : "Live");
  $("padDot").classList.toggle("on",s.armed && !s.held);
  $("statusDot").classList.toggle("on",s.armed);
  $("localTestStop").hidden = visitor || owner !== "self" || !s.armed;
  $("rewardStop").hidden = visitor;
  $("previewEdge").disabled = s.held;
  $("edges").textContent = s.edges + (s.edges === 1 ? " edge" : " edges");
  $("bar").style.width = s.bar * 100 + "%";
  $("modeField").hidden = s.toy !== "opossum";
  $("guestDelay").hidden = !!s.minimum;
  $("guestMinimum").hidden = !s.minimum;
  if (s.minimum) put("minimumText",s.minimum+"s");
  $("minus").disabled = !s.armed || s.seconds <= 10;
  $("plus").disabled = !s.armed || s.seconds >= 90;
  $("seconds").textContent = s.seconds + "s";
  put("message", s.minimum ? "100% is the host’s cutoff. After the minimum, you decide when to resume." : s.held
    ? (s.rest ? "Cooldown · " + s.rest + "s" : "Waiting for the bar to settle")
    : (s.armed ? "Change how long the next cooldown lasts." : "Waiting for the host to enable control."));
  $("powerForm").querySelector("button").disabled = $("pad").disabled = $("setPower").disabled =
    !s.armed || s.held || (s.toy === VG && !s.powerLimit);
  paintPad(s);
}
function expireTouch(now) {
  if (toy !== VG || !touch.contact || now-touch.contact.at < LEASE) return;
  touch.release(now);
  state.resetInput();
  zero();
}
function receive(d, source) {
  if (!d || typeof d !== "object") return;
  if (
    source === "remote" &&
    d.type === "heartbeat" &&
    Number.isFinite(d.stamp) &&
    clock() - d.stamp < 1500 &&
    d.stamp <= clock()
  ) {
    lastReply = clock();
    return;
  }
  if (source !== owner || !state.armed) return;
  expireTouch(clock());
  // Older guest pages may still ask to stop. Treat that as lifting a
  // finger, never as permission to end a session or clear a cooldown.
  if (d.type === "stop") {
    if (d.epoch === state.epoch && !state.until) {
      if (toy === VG) touch.release(clock());
      state.resetInput();
      zero();
    }
    return;
  }
  if (state.manual && d.type === "resume") {
    if (preview || sensorFresh()) state.resume(d,clock(),pressure,cutoff);
    if (!state.until) pressurePulses.reset();
    return;
  }
  if (toy === VG && d.type === "rest" && d.epoch === state.epoch && state.until &&
      [15,30,60].includes(d.seconds)) {
    state.cooldown(d.seconds);
    return;
  }
  if (d.type === "time" && [-1, 1].includes(d.delta)) {
    state.cooldown(state.seconds + d.delta);
    return;
  }
  if (toy === VG) {
    if (d.type !== "touch") return;
    const prior = touch.contact;
    touch.input(d,clock(),state,powerLimits[VG]);
    if (!touch.contact?.speed) {
      if (prior?.speed) closeValve();
      zero();
    }
    return;
  }
  if (d.type === "input") {
    state.command(d, clock());
    if (state.level === 0) zero();
  }
}
function send(d) {
  if (conn?.open) {
    try {
      conn.send(d);
    } catch {
      closeRoom("Connection lost.");
    }
  }
}
function action(d) {
  if (isGuest) send(d);
  else receive(d, preview ? "preview" : "self");
}
function sendTouch(phase = "move") {
  if (!snapshot) return;
  if (snapshot.toy === VG) {
    sentLevel = padLevel(pos);
    if (phase !== "end" && pointer === null) return;
    action({type:"touch",phase,id:gestureId,epoch:snapshot.epoch,stamp:snapshot.stamp,x:touchX,y:pos});
    return;
  }
  action({
    type: "input",
    epoch: snapshot.epoch,
    stamp: snapshot.stamp,
    mode: $("mode").value,
    position: pos,
    touching: pointer !== null,
    touchX,
    level,
  });
}
function release() {
  const hadContact = pointer !== null;
  if (snapshot?.toy === VG && hadContact) {
    pointer = null;
    sendTouch("end");
  }
  clearTouch();
  if (snapshot?.toy !== VG) sendTouch("end");
}
function closeRoom(message) {
  const old = peer;
  conn = null;
  peer = null;
  old?.destroy();
  closeValve();
  $("sharing").hidden = true;
  $("url").value = "";
  $("invite").disabled = false;
  $("invite").hidden = false;
  if (owner === "remote" || isGuest) halt(message);
  if (isGuest) {
    $("paceScale").hidden = true;
    put("paceLabel","No contact");
    put("padTitle","Connection closed");
    put("padHint","Reopen your guest link");
    $("minus").disabled = $("plus").disabled = true;
    $("localTestStop").hidden = true;
    $("statusDot").classList.remove("on");
    $("padDot").classList.remove("on");
    put("padStatus","Offline");
    deck?.offline();
    put("message",message);
    $("bar").style.width = "0%";
    $("setPower").disabled = true;
    snapshot = null;
    drawChannels(null);
    $("pad").disabled = true;
  }
  net(message);
  updateSetup();
}
function wire(c, host) {
  conn = c;
  let opened = false;
  function lost() {
    clearTimeout(timeout);
    if (conn !== c) return;
    if (!host || !peer?.open) {
      closeRoom("Connection closed. Reopen the invite to reconnect.");
      return;
    }
    conn = null;
    c.close();
    if (owner === "remote") halt("Guest disconnected. Output paused.");
    net("Invite open · waiting for guest to reconnect");
    updateSetup();
  }
  const timeout = setTimeout(() => { if (!opened) lost(); }, 20000);
  c.on("open", () => {
    if (conn !== c) return;
    opened = true;
    clearTimeout(timeout);
    lastReply = lastSnapshot = clock();
    net(
      host
        ? "Guest connected. Enable control when ready."
        : "Connected · waiting for host",
    );
    updateSetup();
  });
  c.on("data", (d) => {
    if (conn !== c || !c.open) return;
    if (host) {
      if (state.armed && owner === "remote") {
        timer.check();
        if (state.armed && clock() - lastReply > 1600)
          halt("Guest signal interrupted. Enable control again when ready.");
      }
      receive(d, "remote");
      if (document.hidden && state.armed) timer.pulse();
    } else if (d?.type === "state") {
      render(d);
      send({ type: "heartbeat", stamp: d.stamp });
      status(
        d.armed
          ? "Connected · guest control enabled"
          : "Connected · waiting for host",
      );
    }
  });
  c.on("error", lost);
  c.on("close", lost);
}
function randomInviteCode() {
  // Skip I, L and O for readability. This also excludes the /relay/ path.
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ";
  return Array.from(crypto.getRandomValues(new Uint32Array(4)),
    n => letters[n % letters.length]).join("");
}
function startPeer(host, attempt = 0) {
  try {
    const code = host ? randomInviteCode() : null,
      id = host ? "ctmp-studio-" + code : crypto.randomUUID(),
      p = new Peer(id, { secure: true });
    peer = p;
    const timer = setTimeout(() => {
      if (peer === p && !p.open)
        closeRoom("Signalling unavailable. Try a new connection.");
    }, 20000);
    p.on("open", () => {
      clearTimeout(timer);
      if (peer !== p) return;
      if (host) {
        $("url").value = location.host + "/r" + code.toLowerCase();
        $("sharing").hidden = false;
        $("invite").hidden = true;
        net("Invite ready · waiting for guest");
      } else wire(p.connect(inviteId, { reliable: true }), false);
    });
    p.on("error", (e) => {
      if (peer !== p) return;
      if (host && !p.open && e.type === "unavailable-id" && attempt < 8) {
        clearTimeout(timer);
        peer = null;
        p.destroy();
        startPeer(true, attempt + 1);
        return;
      }
      closeRoom(e.type === "peer-unavailable" ? "This invite is closed. Ask the host for a new link." : "Connection failed · " + e.message);
    });
    p.on("connection", (c) => {
      if (!host || conn || peer !== p) {
        c.on("open", () => c.close());
        return;
      }
      wire(c, true);
    });
  } catch (e) {
    closeRoom(e.message);
  }
}
function simulateGuest(now) {
  if (!state.armed && setup.open) {
    dev.setFakePressure(zeroCheck.active ? 0 : dev.fakePressure);
    return;
  }
  if (state.manual && state.until && now >= state.until + 2000)
    receive({type:"resume",epoch:state.epoch,stamp:now},"remote");
  const time = state.elapsed(now) / 1000;
  const gesture = time % 8;
  const strength = gesture < 2 ? 30 + 25 * gesture :
    gesture < 5 ? 80 : gesture < 7 ? 80 - 25 * (gesture - 5) : 0;
  const pattern = modes[Math.floor(time / 6) % modes.length];
  if (state.armed && !state.until && toy === VG) {
    const phase = gesture >= 7 ? "end" : touch.contact ? "move" : "down";
    if (phase === "down") demoGesture++;
    const id = demoGesture + 1;
    receive({type:"touch", phase, id, epoch:state.epoch, stamp:now,
      x:.51+.22*Math.cos(time*.72), y:.08+.84*Math.sin(gesture/8*Math.PI)**2},"remote");
  } else if (state.armed && !state.until) {
    receive({type:"input", epoch:state.epoch, stamp:now, level:strength,
      touching: gesture < 7, touchX: 0.5 + 0.28 * Math.sin(time * 0.6),
      position:strength / 100, mode:pattern}, "remote");
  }
  const output = current();
  const dt = Math.min(0.25, Math.max(0, (now - lastTick) / 1000));
  const applied = Math.max(output.a, output.b);
  const rate = applied > 0 ? toy === VG ? .3 + applied/31 : applied/55 : -1.7;
  dev.setFakePressure(Math.max(2, Math.min(22, pressure + dt * rate)));
}
function moveDevice(s,now) {
  if (document.hidden && (owner !== "remote" || !options?.background)) return zero();
  if (!s.a && !s.b) return zero();
  let demand = s.a;
  if (toy === VG) {
    if (valve.blocked || stopFailure || stopping || pendingSpeed || !touch.contact ||
        (!briefTestUntil && !sensorFresh())) return;
    // Never queue speed changes behind an outstanding speed. Read a fresh
    // gesture at the next tick. Release, cutoff and a lower cap skip pacing.
    const first = drivingContact !== touch.contact;
    // First contact uses its actual position. Only the sensor-free local
    // hardware check is restricted to a 1% command.
    demand = motorTarget(demand, powerLimits[VG], !!briefTestUntil);
    if (!demand) return zero();
    if (!first && speedSent <= powerLimits[VG] && now-sentAt < 250) return;
    if (first) acceptedSpeed = 0;
    drivingContact = touch.contact;
    speedSent = demand;
    sentAt = now;
  }
  activeTarget = toy;
  activeOutput = true;
  // Relay has already capped the absolute percentage. Transport scaling is 1:1.
  const write = dev.setOutput(toy,{ a: toy === "lush" ? demand * .65 : demand,b:s.b },
    {hardwareCap:40,speedCap:100}).catch(e => halt(e.message));
  if (toy === VG) {
    const requestedContact = drivingContact;
    pendingSpeed = write;
    write.then(result => {
      if (requestedContact===drivingContact && activeOutput && (result?.sent || result?.reason==="unchanged"))
        acceptedSpeed = result.native ?? demand;
    }).finally(() => { if (pendingSpeed === write) pendingSpeed = null; });
  }
}
// Only the simulated edge cooldown has pulses. Normal play builds smoothly.
function previewPressure(now) {
  if (state.until) return cutoff * previewRecovery(now-state.edgeAt);
  const contact = touch.update(now,state,powerLimits[VG]);
  const delta = contact?.speed ? .32 + .036 * contact.speed : -1.7;
  return Math.max(0,Math.min(cutoff,pressure + delta));
}
function tick() {
  const now = clock();
  if (isGuest) {
    if (snapshot?.toy === VG && pointer !== null && (now-lastSnapshot > LEASE || now-lastTick > LEASE))
      release();
    if (conn?.open && now - lastSnapshot > 2200) {
      closeRoom("Host connection lost.");
      return;
    }
  } else {
    if (receiverDemo) simulateGuest(now);
    if (preview) {
      if (state.armed) {
        if (toy === VG) {
          pressure = previewPressure(now);
          if (state.until) pressurePulses.sample(pressure,calibration.Base,cutoff,now);
        } else {
          const delta = state.level > 0 && !state.until ? state.level * .018 : -1.7;
          pressure = Math.max(0,Math.min(100,pressure + delta));
        }
        handlePressure();
      }
    } else if (
      state.armed &&
      ((!receiverDemo && now - lastTick > 550) ||
        (briefTestUntil ? now >= briefTestUntil : now - sensorTime > 1500) ||
        (owner === "remote" && !receiverDemo && now - lastReply > 1600))
    )
      halt(
        briefTestUntil
          ? "Five-second toy test finished."
          : "Session paused after a signal gap. Enable control again when ready.",
      );
    expireTouch(now);
    const s = current();
    // Device output, touch expiry and state replies keep running when the
    // host switches apps. Only the local view waits for the page to return.
    if (!preview && state.armed) moveDevice(s,now);
    if (hostTouch() && owner === "remote" && state.armed) {
      responseHistory.add(s,false);
      insights.sample(s);
      if (now >= cueUntil) put("sentCue","");
    }
    if (!document.hidden) renderHost(s, now);
    // Pairing alone does not grant visibility into live pressure or local tests.
    if (conn?.open) send(owner === "remote" && s.armed ? s : {
      type:"state", toy, epoch:s.epoch, stamp:s.stamp, seconds:s.seconds, mode:s.mode,
      armed:false, bar:0, a:0, b:0, rest:0, held:false, edges:0, played:0,
    });
  }
  lastTick = now;
  if (pointer !== null || keyDown || ($("input").value === "float" && level > 0)) {
    if ($("input").value === "motion" && !keyDown && pos < 1 && now - lastMove > 160)
      level = 0;
    sendTouch();
  }
}
function renderHost(s, now) {
  if (!preview) updateReward(s);
  $("hostTease").value = Math.min(1, s.edges / 100);
  if (hostTouch()) {
    if (owner === "remote" && state.armed) {
      $("hostRecap").hidden = true;
      if ($("recap").open) $("recap").close();
    }
    renderPrivate();
  }
  const contact = owner === "remote" && state.armed && !s.held &&
    (toy === VG ? !!touch.contact : state.touching && now - state.lastInput <= 650);
  const contactX = toy === VG ? touch.contact?.x : state.touchX;
  const contactY = toy === VG ? touch.contact?.y : state.position;
  mirror(s);
  $("fingerDot").hidden = !contact;
  const hasSignal = now - sensorTime <= 1500 && dev.connected("civet");
  const guestHere = receiverDemo || !!conn?.open;
  $("statusDot").classList.toggle("on",s.armed);
  $("hostFocus").hidden = contact;
  put("hostCue",s.ready ? "Waiting for guest to resume" : s.held ? s.rest ? "Cooldown · " + s.rest + "s" : "Waiting to settle" :
    s.armed ? owner === "self" ? "Testing locally" : "Ready for touch" :
    guestHere ? "Guest connected" : "Waiting for a guest");
  $("touchLevel").style.height = contact && toy !== VG ? contactY * 100 + "%" : "0%";
  if (!visitor) {
    if (toy === VG) mirrorArt(0,.5);
    else mirrorArt(contact ? s.a/100+.12 : 0,contact ? 1-contactY : .5);
  }
  put("time",timeText(s.played));
  put("kpa",hasSignal ? displayKpa(pressure) + " kPa" : "—");
  $("touchState").textContent = toy === VG ? "Target · " + s.a + "% / " + s.powerLimit + "%" :
    contact ? "Touching" : "No touch";
  if (contact) {
    $("fingerDot").style.left = contactX * 100 + "%";
    $("fingerDot").style.top = (1 - contactY) * 100 + "%";
  }
  $("hostBar").style.width = (hasSignal ? s.bar : 0) * 100 + "%";
  $("activity").textContent =
    (owner === "self" ? "Local test · " : "") +
    (s.ready ? "Waiting for guest to resume" : s.held
      ? (state.earlyAt !== null ? "Early stop · " : "") + "Cooldown " + s.rest + "s"
      : s.armed
        ? toy === "opossum"
          ? s.mode +
            " · A " +
            Math.round(s.a) +
            "% / B " +
            Math.round(s.b) +
            "%"
          : toy === VG ? "Motor target · " + s.a + "%" : "Control " + Math.round(s.a) + "%"
        : "Output stopped");
  put("hostEdge",String(s.edges));
  if (setup.open) renderCalibration();
  if (owner === "self" || preview) render(s);
}
function position(e) {
  let r = $("pad").getBoundingClientRect();
  touchX = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  const raw = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
  if (!deck || snapshot?.toy !== VG || !$("fineToggle").checked) return raw;
  if (!fineAnchor && Math.abs(e.clientX-startX) >= 46) {
    fineAnchor = {y:raw, target:pos};
    $("fineBadge").hidden = false;
  }
  if (!fineAnchor) return raw;
  // Keep the bottom of the pad usable for an immediate return to minimum.
  if (raw <= TRACK_INSET) fineAnchor = {y:TRACK_INSET,target:TRACK_INSET};
  return Math.max(0,Math.min(1, fineAnchor.target+(raw-fineAnchor.y)/4));
}
$("pad").onpointerdown = (e) => {
  if (pointer !== null || !snapshot?.armed || snapshot.held || document.hidden) return;
  if (snapshot.toy === VG && (!snapshot.powerLimit || !e.isPrimary || e.button !== 0 ||
      (isGuest && clock()-lastSnapshot > LEASE))) return;
  e.preventDefault();
  e.currentTarget.setPointerCapture(e.pointerId);
  pointer = e.pointerId;
  gestureId++;
  startX = e.clientX;
  fineAnchor = null;
  pos = lastY = position(e);
  lastMove = clock();
  level = pos === 1 ? 100 : $("input").value === "slider" ? pos * 100 : 0;
  paintPad(snapshot);
  sendTouch("down");
};
$("pad").onpointermove = (e) => {
  if (e.pointerId !== pointer) return;
  if (e.pointerType === "mouse" && !(e.buttons & 1)) return release();
  pos = position(e);
  if (snapshot?.toy === VG) {
    const next = padLevel(pos);
    if (Math.abs(next - sentLevel) >= .055 ||
        (next !== sentLevel && (next === 0 || next === 1))) sendTouch();
    paintPad(snapshot);
    return;
  }
  let now = clock(),
    speed = (Math.abs(pos - lastY) * 65000) / Math.max(12, now - lastMove);
  previousMotion = 0.35 * previousMotion + 0.65 * Math.min(100, speed);
  level = pos === 1 ? 100 : $("input").value === "slider" ? pos * 100 : previousMotion;
  lastY = pos;
  lastMove = now;
  paintPad(snapshot);
};
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  $("pad").addEventListener(event, (e) => {
    if (e.pointerId === pointer) release();
  });
$("pad").onkeydown = (e) => {
  if (document.hidden || snapshot?.toy === VG) return;
  if ([" ", "ArrowUp", "ArrowDown"].includes(e.key)) {
    e.preventDefault();
    keyDown = true;
    pos = Math.max(
      0,
      Math.min(
        1,
        pos + (e.key === "ArrowUp" ? 0.05 : e.key === "ArrowDown" ? -0.05 : 0),
      ),
    );
    level = pos * 100;
    sendTouch();
  }
};
$("pad").onkeyup = () => { if (keyDown) release(); };
$("pad").onblur = release;
$("input").onchange = () => {
  release();
  const fixed = $("input").value === "float";
  $("pad").hidden = fixed;
  $("fixedPower").hidden = !fixed;
  paintPad(snapshot);
};
$("powerForm").onsubmit = (event) => {
  event.preventDefault();
  if (!$("setPower").reportValidity()) return;
  if ($("input").value !== "float" || !snapshot?.armed || snapshot.held) return;
  level = $("setPower").valueAsNumber;
  pos = level / 100;
  $("setValue").value = level + "%";
  sendTouch();
};

$("minus").onclick = () => action({ type: "time", delta: -1 });
$("plus").onclick = () => action({ type: "time", delta: 1 });
$("invite").onclick = () => {
  if (state.armed) halt("Local test ended.");
  closeValve();
  resetTouch();
  // Creating a link resets session history but retains the host slider.
  const {minimum} = state;
  Object.assign(state, new Session(), {minimum});
  $("invite").disabled = true;
  net("Opening invite…");
  startPeer(true);
};
$("revoke").onclick = () => closeRoom("Invite ended.");
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.protocol + "//" + $("url").value);
    net("Link copied.");
  } catch {
    $("url").select();
    net("Select and copy the link.");
  }
};
$("connectToy").onclick = () =>
  dev
    .connect(toy, { token: $("token").value.trim() })
    .then(() => {
      if (stopFailure) {
        if (toy === VG && !dev.test) dev.slots[VG].zeroConfirmed = false;
        dev
          .stop(toy)
          .then((result) => {
            if (!result?.sent && result?.reason !== "already-zero") throw new Error("Stop still unconfirmed.");
            if (toy === VG) {
              valve.blocked = false;
              airNote = "";
            }
            stopFailure = false;
            updateSetup();
            status("Zero output confirmed.");
          })
          .catch((e) => status(e.message));
      } else status("Toy connected.");
    })
    .catch((e) => status(e.message));
$("connectCivet").onclick = () =>
  dev.connect("civet").catch((e) => status(e.message));
$("toy").onchange = async () => {
  if (stopFailure || switchingToy || state.armed) { $("toy").value = toy; return; }
  const selected = $("toy").value;
  if (selected === toy || !Object.hasOwn(toys, selected)) return;
  switchingToy = true;
  halt("Device selection changed.");
  try {
    await Promise.all([valve.closing,stopping]);
    if (valve.blocked || stopFailure) return;
    await dev.disconnect(toy);
    resetTouch();
    airNote = "";
    toy = selected;
    if (receiverDemo) await dev.connect(toy);
  } catch (e) {
    status(e.message);
  } finally {
    switchingToy = false;
    $("toy").value = toy;
    updateSetup();
  }
};
$("arm").onclick = () => arm("remote");
$("self").onclick = () => arm("self");
$("stop").onclick = () => halt("Stopped by host.");
$("mid").onclick = midpoint;
function applyCutoff(v) {
  if (!Number.isFinite(v) || !Number.isFinite(calibration.Base) || !Number.isFinite(calibration.Full) ||
      v <= calibration.Base || v > calibration.Full) {
    showCutoff();
    status("Choose a cutoff above Base and at or below Full.");
    return;
  }
  cutoff = v;
  state.trend.reset();
  showCutoff();
  save();
  handlePressure();
}
$("cutoff").onchange = () => applyCutoff(sensorKpa($("cutoff").valueAsNumber, calibration.Zero));
function nudgeCutoff(step) {
  let next = Number((cutoff + step).toFixed(2));
  if (Number.isFinite(calibration.Full)) next = Math.min(next, calibration.Full);
  if (Number.isFinite(calibration.Base)) next = Math.max(next, Number((calibration.Base + 0.01).toFixed(2)));
  applyCutoff(next);
}
$("cutLess").onclick = () => nudgeCutoff(-0.1);
$("cutMore").onclick = () => nudgeCutoff(0.1);
function canCalibrate() {
  return !visitor && !state.armed && !zeroCheck.active && !stopFailure && !stopping &&
    !pendingSpeed && !switchingToy && !valve.busy && sensorFresh() && !document.hidden;
}
function renderCalibration() {
  const ready = canCalibrate();
  const hasZero = Number.isFinite(calibration.Zero);
  $("calZero").disabled = !ready;
  put("calZero", zeroCheck.active ? "Zeroing…" : "Zero Civet");
  put("reading", sensorFresh() ? displayKpa(pressure) + " kPa" : "Waiting for Civet");
  put("zeroDetail", zeroCheck.active ? "Keep pressure off" : hasZero ?
    "Zero reference · " + calibration.Zero.toFixed(2) + " kPa" : "No zero recorded");
  for (const k of keys.slice(1)) {
    const b = $("cal" + k);
    b.disabled = !ready || !hasZero;
    put(k + "Value", Number.isFinite(calibration[k]) ? displayKpa(calibration[k]) + " kPa" : "Capture");
  }
}
$("calZero").onclick = () => {
  if (!setup.open || !canCalibrate()) return;
  if (state.until && (clock() < state.until || pressure >= cutoff ||
      (state.earlyAt !== null && pressure >= state.earlyAt)))
    return status("Wait for cooldown and pressure recovery before zeroing.");
  // A reset can change the sensor reference even if its reply is lost.
  calibration = {};
  cutoff = null;
  state.trend.reset();
  state.earlyAt = null;
  save();
  showCutoff();
  status("Zeroing Civet. Keep pressure off until the readings settle.");
  zeroCheck.start(dev);
  updateSetup();
};
for (const k of keys.slice(1)) {
  let b = document.createElement("button");
  b.id = "cal" + k;
  b.innerHTML = k + '<small id="' + k + 'Value"></small>';
  b.onclick = () => {
    if (!setup.open || !canCalibrate() || !Number.isFinite(calibration.Zero)) return;
    if (receiverDemo) dev.setFakePressure({Base:2,Half:8,Full:18}[k]);
    calibration[k] = pressure;
    if (k === "Half" || k === "Full") midpoint();
    save();
    updateSetup();
    status(validCalibration() ? "Calibration ready. Check your cutoff before enabling control." :
      "Capture Base, Half and Full in increasing order.");
  };
  $("captures").append(b);
}
try {
  const v = !visitor && !receiverDemo && JSON.parse(localStorage.getItem("ctmp.studio.cal.v1"));
  if (v?.calibration && Number.isFinite(v.calibration.Zero)) {
    calibration = v.calibration;
    cutoff = Number.isFinite(v.cutoff) ? v.cutoff : null;
  }
} catch {}
showCutoff();
updateSetup();
function releaseLocalControls() {
  closeValve();
  if (visitor || owner === "self") release();
}
const timer = sessionClock({
  tick,
  active: () => !visitor && state.armed && (!receiverDemo || document.hidden),
  maxGap: 550,
  interrupt(reason) {
    releaseLocalControls();
    if (!visitor && !receiverDemo) sensorTime = -Infinity;
    if (!visitor && (state.armed || activeOutput)) halt(reason);
  },
  hide() {
    zeroCheck.cancel("Zero interrupted. Return to setup and try again.");
    releaseLocalControls();
    if (!visitor && state.armed && (owner !== "remote" || !options.background))
      halt(owner === "self" ? "Local test stopped." : "Background play is off. Enable the guest to continue.");
  },
  show() {
    if (!visitor) {
      expireTouch(clock());
      renderHost(current(), clock());
    }
  },
  fault(error) {
    if (isGuest) { release(); closeRoom("Controls interrupted. Reopen the invite."); }
    else if (!preview && (state.armed || activeOutput || valve.active)) halt("Controls interrupted. Check your device.");
    console.error(error);
  },
});
window.addEventListener("blur", releaseLocalControls);
if (isGuest || preview) {
  $("input").querySelector('option[value="float"]').remove();
  $("input").value = "slider";
  $("host").hidden = true;
  $("guest").hidden = false;
  $("pad").disabled = true;
  $("title").innerHTML = "Guest <em>controls</em>";
  paintPad(null);
  document.body.classList.toggle("joining",isGuest);
  $("role").textContent = preview ? "Guest preview" : "Guest";
  if (preview) {
    calibration = { Base: 0 };
    cutoff = 75;
    state.manual = toy === VG;
    state.arm();
    status(toy === VG ? "Preview · simulated touchpad and Civet" : "Preview · move the pad to build simulated arousal.");
    render(current());
  } else if (shortInvite || /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(inviteCode)) {
    status("Connecting to host…");
    startPeer(false);
  } else status("This invite is invalid. Ask for a fresh link.");
}
if (receiverDemo) {
  $("role").textContent = "Receiver simulation";
  $("title").insertAdjacentHTML("afterend", "<span class='chip sim'>Demo</span>");
  $("title").nextElementSibling.classList.add("demoBadge");
  $("receiverDemoLink").querySelector("span").textContent = "Exit demo";
  $("pairing").hidden = $("testNote").hidden = true;
  $("accessTitle").textContent = "Simulated guest";
  $("inviteHint").textContent = "Try changing the power limit or cutoff as your simulated guest plays.";
  for (const id of ["invite", "connectToy", "connectCivet", "self"]) $(id).hidden = true;
  $("invite").disabled = true;
  calibration = {Zero: 0, Base: 2, Half: 8, Full: 18};
  cutoff = 13;
  showCutoff();
  await dev.setTest(true);
  await dev.connect(toy);
  await dev.connect("civet");
  dev.setFakePressure(2);
  $("network").hidden = true;
  arm("remote");

}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("moreDialog").open && !$("recap").open) {
    release();
    if (!visitor) halt("Stopped.");
  }
});
const phone = matchMedia("(max-width: 780px)");
const feedback = document.querySelector(".feedback");
const signal = $("bar").parentElement.parentElement;
const hostLayout = document.querySelector("#host .layout");
const guestLayout = document.querySelector("#guest .layout");
function dock() {
  $("hostActions").classList.toggle("mobileDock",phone.matches);
  $("localTestStop").classList.toggle("mobileDock",phone.matches);
  signal.classList.toggle("signalTop",phone.matches);
  (phone.matches ? hostLayout : document.querySelector(".control")).append($("hostActions"));
  (phone.matches ? guestLayout : feedback).append($("localTestStop"));
  if (phone.matches) guestLayout.prepend(signal);
  else feedback.firstElementChild.after(signal);
}
phone.addEventListener("change",dock);
dock();
