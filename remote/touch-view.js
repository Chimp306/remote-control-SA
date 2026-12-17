import { VG, cues, hue, padLevel, paceName, speedFor } from "./touch.js?v=absolute-1";

const $ = id => document.getElementById(id);
const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const stamp = ms => {
  if (!ms) return "—";
  const seconds = Math.floor(ms / 1000);
  return seconds ? Math.floor(seconds/60) + ":" + String(seconds % 60).padStart(2,"0") : "<1s";
};
const clamp = x => Math.min(1, Math.max(0,x || 0));
const path = (rows, readX, readY) => rows.map((point,i) => (i ? "L" : "M") +
  readX(point,i).toFixed(1) + " " + (72-68*clamp(readY(point))).toFixed(1)).join(" ");
const point = (id, p) => {
  const node = $(id);
  node.hidden = !p;
  if (!p) return;
  node.style.left = Math.min(96,Math.max(4,100*p.x)) + "%";
  node.style.top = Math.min(94,Math.max(6,100*(1-p.y))) + "%";
};
function glow(element, s, x, y) {
  const shade = hue(s?.bar ?? 0);
  element.style.setProperty("--hue", shade);
  element.style.setProperty("--beat", (2.4-1.6*clamp(s?.bar)).toFixed(2)+"s");
  element.style.setProperty("--fx", clamp(x)*100 + "%");
  element.style.setProperty("--fy", (1-clamp(y))*100 + "%");
}
export function renderPad(s, active, x, y) {
  if (s?.toy !== VG) return;
  glow($("pad"),s,x,y);
  const level = padLevel(y);
  $("paceFill").style.height = (active ? level*100 : 0) + "%";
  $("powerFill").style.height = "0%";
  const marked = active && s.marker && Math.abs(s.marker.distance-level) <= .035;
  const speed = active ? speedFor(level,s.powerLimit) : 0;
  $("paceScale").hidden = !s.armed || !s.powerLimit;
  put("paceMax",speedFor(1,s.powerLimit) + "%");
  put("paceMin",speedFor(0,s.powerLimit) + "%");
  put("paceLabel", s.armed ? "Target · " + speed + "% / " + s.powerLimit + "%" : "No contact");
  put("padTitle",!s.armed ? "Waiting for host" : s.held ? "Cooling down" : !s.powerLimit ? "Speed off" :
    active ? (marked ? "Perfect pace" : paceName(level)) : "Hold to play");
  put("padHint",!s.armed ? "Touch is off" : s.held ? "Wait for the signal to settle" :
    !s.powerLimit ? "Waiting for the host" : active ? "Lift to stop" : "Touch higher for more speed");
  put("touchTip","Lift to stop");
}
export function mirror(s, contact) {
  if (s.toy !== VG) return;
  const surface = $("fingerDot").parentElement;
  glow(surface,s,contact?.x,contact?.y);
  surface.classList.toggle("tracking",!!contact);
  $("hostBar").style.background = hue(s.bar);
  point("hostPin",s.marker);
}
export function guestDisplay(s) {
  const enabled = s.toy === VG;
  $("guest").classList.toggle("touchMode",enabled);
  for (const id of ["responsePlot","touchFooter","trend"]) $(id).hidden = !enabled;
  $("choices").hidden = enabled;
  $("pad").setAttribute("aria-label", enabled ? "Touch low for slow, high for fast. Lift to stop" : "Power control pad");
  $("bar").style.background = enabled ? hue(s.bar) : "";
  if (!enabled) {
    $("cueBanner").hidden = true;
    $("guestPin").hidden = true;
    return;
  }
  put("trend",!s.armed ? "Offline" : s.held ? "Rest" :
    s.bar >= .92 ? "Near cutoff" : s.bar >= .73 ? "Close" : s.bar >= .40 ? "Building" : "Low");
  $("trend").style.color = hue(s.bar);
  point("guestPin", s.armed && s.marker);
  $("paceMark").hidden = !s.armed || !s.marker;
  if (s.marker) $("paceMark").style.bottom = clamp(s.marker.distance) * 100 + "%";
}
let cueTimer;
export function cue(code) {
  if (!Object.hasOwn(cues,code)) return;
  clearTimeout(cueTimer);
  const banner = $("cueBanner");
  put("cueText",cues[code]);
  banner.hidden = false;
  banner.dataset.cue = code;
  cueTimer = setTimeout(() => { banner.hidden = true; },4800);
}

export function edgeDetails(s, canChoose) {
  const enabled = s.toy === VG;
  $("restChoice").hidden = !enabled || !canChoose;
  $("buildTime").hidden = !enabled || !s.stats?.last;
  $("priorTime").hidden = !enabled || !s.stats?.previous;
  if (!enabled) return;
  put("lastBuild",stamp(s.stats?.last));
  put("previousBuild",stamp(s.stats?.previous));
  for (const b of document.querySelectorAll("[data-rest]")) {
    b.setAttribute("aria-pressed",String(Number(b.dataset.rest) === s.seconds));
  }
}

// Keep a rolling detailed graph plus at most 600 peaks per session in memory.
// Reconnection and new invites clear both. No pressure history goes to storage.
export class History {
  constructor() { this.clear(); }
  clear() {
    this.recent = [];
    this.highlights = [];
    this.step = 1;
    this.last = null;
    for (const id of ["touchTrace","civetTrace","summaryTrace"]) $(id).removeAttribute("d");
    $("hostRecap").hidden = $("guestRecap").hidden = true;
    $("recap").close();
  }
  add(s, forGuest) {
    if (!s.armed || s.toy !== VG || !Number.isFinite(s.stamp)) return;
    if (this.last && (this.last.played > s.played || this.last.stamp > s.stamp)) this.clear();
    this.last = s;
    this.recent.push({t:s.stamp, bar:s.bar, pace:s.pace});
    while (this.recent.length > 310 || this.recent[0]?.t < s.stamp-30000) this.recent.shift();
    if (forGuest) {
      const x = p => 300 - (s.stamp - p.t)/100;
      $("touchTrace").setAttribute("d",path(this.recent,x,p => p.pace));
      $("civetTrace").setAttribute("d",path(this.recent,x,p => p.bar));
    }
    if (!Number.isSafeInteger(s.played) || s.played < 0 || s.played > 864000) return;
    while (s.played >= this.step * 600) {
      const peaks = [];
      for (let j=0;j<this.highlights.length;j+=2)
        peaks.push(Math.max(this.highlights[j] || 0,this.highlights[j+1] || 0));
      this.highlights = peaks;
      this.step *= 2;
    }
    const index = Math.floor(s.played/this.step);
    this.highlights[index] = Math.max(this.highlights[index] || 0,clamp(s.bar));
  }
  finish(guest) {
    const s = this.last;
    if (!s?.stats) return;
    const stats = s.stats;
    put("sumTime",stamp(s.played*1000));
    put("sumContact",stamp(stats.active));
    put("sumEdges",String(s.edges));
    put("sumAverage",stamp(stats.average));
    put("sumShort",stamp(stats.shortest));
    put("sumLong",stamp(stats.longest));
    put("sumSpeed",stats.common ? stats.common + "%" : "—");
    const peaks = Array.from(this.highlights);
    if (peaks.length === 1) peaks.push(peaks[0]);
    $("summaryTrace").setAttribute("d",path(peaks,(_,i)=>300*i/(peaks.length-1),x=>x));
    $(guest ? "guestRecap" : "hostRecap").hidden = false;
  }
}
