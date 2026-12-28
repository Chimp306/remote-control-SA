// Animation only. One cycle is a full return to the same end of travel.
// Estimates use the published 10–225 strokes/min range and assume the
// normal 5% floor is the low endpoint. The API does not specify a curve.
const defaults = [[5,10],[100,225]];
const key = "ctmp.studio.receiver-timing.v1";

export function validTimings(points) {
  return Array.isArray(points) && points.length <= 100 && points.every((point,i) =>
    Array.isArray(point) && point.length===2 &&
    Number.isInteger(point[0]) && point[0]>=1 && point[0]<=100 &&
    Number.isFinite(point[1]) && point[1]>=1 && point[1]<=300 &&
    (!i || point[0]>points[i-1][0] && point[1]>=points[i-1][1]));
}

export function strokesPerMinute(percent,points=[]) {
  if (!Number.isFinite(percent) || percent<=0) return 0;
  const x=Math.min(100,percent);
  let low=0, rate=0;
  for (const [high,next] of points.length ? points : defaults) {
    if (x<=high) return rate+(x-low)*(next-rate)/(high-low);
    low=high;
    rate=next;
  }
  // Above the last observation, blend back towards the rated maximum.
  return rate+(x-low)*Math.max(0,225-rate)/(100-low);
}

export function guestCadence(target,command,id,localPoints) {
  if (!target) return 0;
  // A preview, local test or earlier host may have no accepted-speed field.
  if (command===undefined) return strokesPerMinute(target,localPoints);
  if (!command || command.id!==id || !Number.isFinite(command.spm)) return 0;
  return Math.min(300,Math.max(0,command.spm));
}

export function advancePhase(phase,spm,elapsedMs) {
  return (phase+Math.max(0,elapsedMs)*spm*(2*Math.PI/60000))%(2*Math.PI);
}

export function receiverTiming({host,demo}) {
  let points=[];
  if (!demo) {
    try {
      const saved=JSON.parse(localStorage.getItem(key));
      if (validTimings(saved)) points=saved;
    } catch { /* Estimate without local storage. */ }
  }
  if (!host) return points;
  const $=id=>document.getElementById(id);
  const speed=$("matchSpeed"), seconds=$("matchSeconds"), timer=$("matchTimer");
  const note=$("matchNote"), list=$("matchList");
  let started=null;
  const resetTimer=()=>{
    started=null;
    timer.textContent="Start timing";
    speed.readOnly=seconds.readOnly=$("matchSave").disabled=false;
  };
  function renderPoints() {
    list.replaceChildren();
    for (const [value,spm] of points) {
      const item=document.createElement("div"), remove=document.createElement("button");
      item.className="line";
      item.textContent=value+"% · "+Number(spm.toFixed(1))+" strokes/min";
      remove.type="button";
      remove.textContent="Remove";
      remove.setAttribute("aria-label","Remove timing at "+value+" percent");
      remove.onclick=()=>save(points.filter(p=>p[0]!==value));
      item.append(remove);
      list.append(item);
    }
  }
  const empty="Using the estimated rhythm. Add a timing at each speed you use most.";
  const savedText="Using your timings. Save the same speed again to replace a measurement.";
  function save(next) {
    if (!validTimings(next)) {
      note.textContent="Check the timing. Higher speeds should have the same or more strokes per minute.";
      return;
    }
    points.splice(0,points.length,...next);
    renderPoints();
    note.textContent=points.length ? savedText : empty;
    if (demo) { note.textContent+=" Demo only."; return; }
    try { localStorage.setItem(key,JSON.stringify(points)); }
    catch { note.textContent="Applied for this page only. Browser storage is unavailable."; }
  }
  timer.onclick=()=>{
    if (started===null) {
      if (!speed.reportValidity()) return;
      started=performance.now();
      speed.readOnly=seconds.readOnly=$("matchSave").disabled=true;
      timer.textContent="10 complete";
      note.textContent="Count each return to the starting position. Tap 10 complete on the tenth return.";
    } else {
      seconds.value=((performance.now()-started)/1000).toFixed(2);
      resetTimer();
      note.textContent="Check your time, then tap Save timing.";
    }
  };
  $("matchPanel").addEventListener("toggle",()=>{
    if (!$("matchPanel").open && started!==null) {
      resetTimer();
      note.textContent="Timer cancelled. Your saved timings are unchanged.";
    }
  });
  $("matchForm").onsubmit=e=>{
    e.preventDefault();
    if (started!==null || !e.currentTarget.reportValidity()) return;
    const pct=speed.valueAsNumber;
    const next=points.filter(([n])=>n!==pct);
    next.push([pct,600/seconds.valueAsNumber]);
    save(next.sort((a,b)=>a[0]-b[0]));
  };
  renderPoints();
  note.textContent=points.length ? savedText : empty;
  return points;
}
