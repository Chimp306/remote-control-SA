// Local, resolution-independent controls. No third-party fonts, art, or telemetry.
const icons = {
  brand: 'M2 12h3l2-6 3 13 4-16 3 14 2-5h3',
  solo: 'M3 12h3l3-8 4 16 3-12 2 4h3',
  relay: 'M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M1.5 20c0-7 13-7 13 0M16 5a3.5 3.5 0 0 1 0 7m1 3q5 0 5 5',
  settings: 'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
  power: 'M12 2v10M6 5a9 9 0 1 0 12 0',
  heart: 'M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6Z',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  wave: 'M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4',
  close:'m6 6 12 12M6 18 18 6',
  down:'m6 9 6 6 6-6',
  bluetooth:'m6 7 12 10-6 5V2l6 5L6 17',
  link:'M9 14a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2m4 5a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  copy:'M9 9h11v12H9zM15 5V3H4v12h1',
  play:'M6 3.8a.8.8 0 0 1 1.2-.7L21 11.3a.8.8 0 0 1 0 1.4L7.2 21A.8.8 0 0 1 6 20Z',
  pause:'M5 4h4v16H5zM15 4h4v16h-4z',
  stop:'M5 5h14v14H5z',
  shine:'M10 3c1 7 1.5 8 8 9-6.5 1-7 2-8 9-1-7-1.5-8-8-9 6.5-1 7-2 8-9ZM19 2v6m-3-3h6',
  target:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  hand:'M8 13V4a1.5 1.5 0 0 1 3 0v7-2a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1 3 0v3c0 4-2 7-6 7h-1c-3 0-5-2-6-4L4 13q-1-3 2-2Z',
  eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  silk:'M1 13C8-5 14 30 23 10',
  tease:'M1 12q3-15 7 0t7 0 8 0',
  wild:'M1 12h3l3-9 4 18 3-13 3 8 3-6 3 2',
};
export function decorate(container = document) {
  for (const el of container.querySelectorAll('[data-icon]')) {
    const key = el.dataset.icon;
    el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="' +
      (['play','pause','stop'].includes(key) ? 'currentColor' : 'none') +
      '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[key] + '"/></svg>';
  }
}

export function onHidden(fn) {
  document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
}

// A ribbon is a set of offset curves folded around two different frequencies.
// It reacts to the current level but never feeds a value into device control.
export function silk(canvas) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let strength = 0, position = .5, last = -Infinity, next = false, signature = '';
  const draw = t => {
    next = false;
    if (!canvas.clientWidth || !canvas.clientHeight || document.hidden) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const sig = [w, h, Math.round(100 * strength), position, d].join(',');
    if ((still.matches || !strength) && sig === signature) return;
    signature = sig;
    if (canvas.width !== Math.round(w*d) || canvas.height !== Math.round(h*d)) {
      canvas.width = Math.round(w*d);
      canvas.height = Math.round(h*d);
    }
    ctx.setTransform(w*d/700, 0, 0, h*d/350, 0, 0);
    ctx.clearRect(0,0,700,350);
    const stage = canvas.dataset.scene === 'dial';
    const time = !still.matches && strength ? t * .00055 : 0;
    const band = (side, layer) => {
      const flip = side ? -1 : 1;
      ctx.save();
      if (side) {ctx.translate(700,0); ctx.scale(-1,1);}
      const tint = ctx.createLinearGradient(0,0,410,0);
      const colours = side ? ['#7930ff','#ad55ff','#ef7eff','#ea498a'] : ['#fa226a','#ff325e','#ff80aa','#ed57cb'];
      colours.forEach((c,i) => tint.addColorStop([0,.28,.57,1][i],c + ['a0','ef','ed','00'][i]));
      ctx.strokeStyle = tint;
      ctx.globalCompositeOperation = 'lighter';
      const lift = (position - .5) * (stage ? 0 : 240);
      for (let j = 0; j <= 32; j++) {
        const s = j/32, q = s - .5;
        ctx.beginPath();
        for (let x = 0; x <= 412; x += 5) {
          const u = x/400;
          const theta = u*7.5 - .55 + .42 * Math.sin(time + side * 2) + q*1.9 + layer*1.15;
          const height = (stage ? .78 : .73) * (1 + .26 * strength) * (1 - .54 * u);
          const peak = Math.sin(theta) * (74 + 50*q) + 34 * Math.sin(theta*1.43 - q*2.6 + .6*time)
            + 29 * Math.cos(u*10 - q*3 - .5*time + layer*2) + q*51;
          const y = 175 + lift + flip * height * (peak * (layer ? -.62 : 1) + 17 * Math.sin(theta * .43));
          if (x) ctx.lineTo(x,y); else ctx.moveTo(x,y);
        }
        ctx.lineWidth = 1.05;
        ctx.globalAlpha = (.21 + .5 * Math.pow(s,5) + .23 * Math.pow(1-s,9)) * (layer ? .68 : 1.08);
        ctx.stroke();
      }
      ctx.restore();
    };
    for (const side of [0,1]) { band(side,1); band(side,0); }
    last = t;
  };
  function paint(level = 0, y = .5) {
    strength = level; position = y;
    if (!next && performance.now()-last >= 58) {next = true; requestAnimationFrame(draw);}
  }
  new ResizeObserver(() => paint(strength, position)).observe(canvas);
  paint();
  return paint;
}
