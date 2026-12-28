// Presentation only. No transport, device or controller dependencies.
// Snapshots use the host's monotonic clock. Keep the recent detail in RAM,
// then combine pairs of peak buckets as the session grows.
const pct = n => Math.round(n) + '%';
const ms = t => {
  if (!Number.isFinite(t)) return '—';
  if (t > 0 && t < 1000) return '<1s';
  const s = Math.floor(t / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const x = v => (3 + Math.min(1, Math.max(0, v)) * 294).toFixed(2);
const y = v => (70 - Math.min(100, Math.max(0, v)) * .64).toFixed(2);
function chart(name) {
  return `<div class="ri-key">
    <span>Edge <b data-val="bar"></b></span><span>Target <b data-val="speed"></b></span>
    <strong data-val="time"></strong>
  </div>
  <div class="ri-plot">
    <svg aria-hidden="true" viewBox="0 0 300 76" preserveAspectRatio="none">
      <path d="M3 6H297 M3 38H297 M3 70H297" stroke="#ffffff1c"/>
      <path data-curve="marker" stroke="#f8efe8" stroke-opacity=".6" stroke-dasharray="3 4"/>
      <path data-curve="speed" stroke="#90efba" stroke-dasharray="4 3"/>
      <path data-curve="bar" stroke="#ff879f"/>
      <g data-cursor>
        <path d="M0 1V75" stroke="#fff8f1" stroke-opacity=".8"/>
        <circle data-dot="bar" r="3.35" fill="#ff879f"/>
        <circle data-dot="speed" r="3.35" fill="#90efba"/>
      </g>
    </svg>
    <input type="range" step="1" min="0" max="1" value="0" aria-label="${name}">
  </div>`;
}

function draw(root, points, start, end, replay) {
  const range = root.querySelector('input');
  const position = t => x((t-start)/Math.max(1,end-start));
  for (const key of ['bar','speed']) {
    const path = points.map((p,i) => (i ? 'L' : 'M')+position(p.t)+' '+y(p[key])).join(' ');
    root.querySelector('[data-curve="'+key+'"]').setAttribute('d',path);
  }
  const stops = points.filter(p=>p.edge != null).map(p=>'M'+position(p.edge)+' 0V76');
  root.querySelector('[data-curve=marker]').setAttribute('d',stops.join(' '));
  // Keep drag position proportional to time even when samples arrive unevenly.
  const span = Math.max(1,end-start);
  const steps = Math.max(1,points.length-1);
  range.max = steps;
  function seek(t) {
    t = Math.min(end,Math.max(start,t));
    let lo = 0, hi = points.length-1;
    while (lo<hi) {
      const mid = Math.ceil((lo+hi)/2);
      if (points[mid].t<=t) lo=mid;
      else hi=mid-1;
    }
    const p = points[lo];
    range.value = Math.round(steps*(t-start)/span);
    root.querySelector('[data-cursor]').setAttribute('transform','translate('+position(p.t)+' 0)');
    const label = replay ? (t===end ? 'At edge' : '−'+((end-t)/1000).toFixed(1)+'s') : ms(t);
    root.querySelector('[data-val=time]').textContent = label;
    for (const key of ['bar','speed']) {
      root.querySelector('[data-val="'+key+'"]').textContent = pct(p[key]);
      root.querySelector('[data-dot="'+key+'"]').setAttribute('cy',y(p[key]));
    }
    range.setAttribute('aria-valuetext',label+', edge level '+pct(p.bar)+', speed target '+pct(p.speed));
  }
  range.oninput = () => seek(start + Math.round(span*range.value/steps));
  seek(end);
  return seek;
}

export class Insights {
  constructor() {
    const replay = this.replay = document.getElementById('replaySlot');
    this.summary = document.getElementById('insightsSlot');
    replay.innerHTML = `<details>
      <summary><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v5l3 2"/></svg><span>Replay last 10s</span></summary>
      ${chart('Explore the readings before the edge')}
      <div class="ri-caption"><button type="button">Play trace</button><span>Drag to review</span><span>Edge ↑</span></div>
    </details>`;
    this.details = replay.querySelector('details');
    this.play = replay.querySelector('button');
    this.details.ontoggle = () => { if (!this.details.open) this.pause(); };
    replay.querySelector('input').addEventListener('input',()=>this.pause());
    this.reset();
  }

  pause() {
    if (this.frame != null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.play.textContent = 'Play trace';
  }

  reset() {
    this.pause();
    this.replay.hidden = this.summary.hidden = true;
    this.details.open = false;
    this.replay.querySelector('input').oninput = this.play.onclick = null;
    for (const path of this.replay.querySelectorAll('[data-curve]')) path.removeAttribute('d');
    for (const label of this.replay.querySelectorAll('[data-val]')) label.textContent = '';
    this.summary.replaceChildren();
    this.recent = [];
    this.buckets = [];
    this.bucketMs = 250;
    this.total = this.cooldown = this.count = this.sum = 0;
    this.shortest = Infinity;
    this.longest = -Infinity;
    this.previousEdge = this.previousStamp = null;
    this.held = false;
    this.edges = 0;
  }

  showReplay(edge) {
    this.pause();
    this.details.open = false;
    const rows = this.recent.filter(p=>p.t>=edge.t-10000 && p.t<edge.t);
    this.replay.hidden = !rows.length;
    if (!rows.length) return;
    rows.push(edge);
    const first = rows[0].t;
    const duration = edge.t-first;
    this.replay.querySelector('summary span').textContent =
      duration>=9800 ? 'Replay last 10s' : 'Replay this edge';
    const seek = draw(this.replay,rows,first,edge.t,true);
    const range = this.replay.querySelector('input');
    this.play.onclick = () => {
      if (this.frame != null) return this.pause();
      const offset = +range.value >= +range.max ? 0 : duration*range.value/range.max;
      const begin = performance.now()-offset;
      this.play.textContent = 'Pause';
      const tick = now => {
        if (!this.details.open || document.hidden || !this.replay.getClientRects().length) return this.pause();
        const elapsed = Math.round(now-begin);
        seek(first+elapsed);
        if (elapsed>=duration) return this.pause();
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    };
  }

  sample(s) {
    if (!s?.armed || ![s.stamp,s.a,s.bar,s.edges].every(Number.isFinite)) return;
    if (s.edges < this.edges || (this.previousStamp != null && Math.round(s.stamp) < this.previousStamp)) this.reset();
    const delta = this.previousStamp == null ? 0 : Math.round(s.stamp)-this.previousStamp;
    this.previousStamp = Math.round(s.stamp);
    this.total += delta;
    const p = {t:this.total, speed:s.a, bar:s.bar*100};
    if (this.held) this.cooldown += delta;
    if (s.edges > this.edges && s.held) {
      const age = Number.isFinite(s.edgeAt) ? Math.min(delta,Math.max(0,Math.round(s.stamp-s.edgeAt))) : 0;
      p.edge = p.t-age;
      if (!this.held) this.cooldown += age;
      if (this.previousEdge != null && s.edges===this.edges+1) {
        const gap = p.edge-this.previousEdge;
        this.count++;
        this.sum += gap;
        this.shortest = Math.min(this.shortest,gap);
        this.longest = Math.max(this.longest,gap);
      }
      this.previousEdge = p.edge;
      this.showReplay({...p,t:p.edge,speed:0});
    }
    if (!s.held && this.held) {
      this.pause();
      this.details.open = false;
      this.replay.hidden = true;
    }
    this.held = s.held;
    this.edges = s.edges;
    this.recent.push(p);
    while (this.recent.length>768 || this.recent[0].t<p.t-10500) this.recent.shift();
    const last = this.buckets.at(-1);
    if (last && Math.floor(p.t/this.bucketMs)===Math.floor(last.t/this.bucketMs)) {
      this.buckets[this.buckets.length-1] = merge(last,p);
    } else this.buckets.push(p);
    if (this.buckets.length>600) {
      this.bucketMs *= 2;
      const compact = [];
      for (const item of this.buckets) {
        const prior = compact.at(-1);
        if (prior && Math.floor(item.t/this.bucketMs)===Math.floor(prior.t/this.bucketMs))
          compact[compact.length-1] = merge(prior,item);
        else compact.push(item);
      }
      this.buckets = compact;
    }
  }

  finish() {
    this.pause();
    this.details.open = false;
    this.replay.hidden = true;
    this.previousStamp = null;
    this.recent = [];
    if (!this.buckets.length) return;
    this.summary.hidden = false;
    this.summary.innerHTML = `<div class="ri-heading">Session timeline <span>Drag to review</span></div>
      ${chart('Explore session peaks')}
      <div class="ri-caption"><span>00:00</span><span>Dashed markers show edges</span><span>${ms(this.total)}</span></div>
      <div class="ri-heading">Total cooldown <strong>${ms(this.cooldown)}</strong></div>
      <div class="ri-heading">Time between edges</div>
      <div class="ri-intervals">
        <span>Shortest<b>${ms(this.shortest)}</b></span>
        <span>Average<b>${this.count ? ms(this.sum/this.count) : '—'}</b></span>
        <span>Longest<b>${ms(this.longest)}</b></span>
      </div>
      <small>${this.count ? 'Intervals include cooldowns.' : 'Intervals appear after two edges.'} Timeline shows peak readings.</small>`;
    draw(this.summary,this.buckets,0,this.total,false);
  }
}
function merge(a,b) {
  return {t:b.t, edge:b.edge ?? a.edge, speed:Math.max(a.speed,b.speed), bar:Math.max(a.bar,b.bar)};
}
