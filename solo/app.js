import { DeviceManager } from '../solo2/devices.js';
import { decorate, silk } from '../app/studio.js?v=14a';
import { deviceFetch, sessionClock } from '../app/session-clock.js';
import { playOptions } from '../app/play-options.js';
import { formatClock } from './session.js';
import { cutoffFrom, formatKpa } from './protocol.js';
import { Conductor, catalogue, calibrated, styles } from './conductor.js?v=play-2';
import { Output } from './transport.js?v=14a';

const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const demo = new URLSearchParams(location.search).has('test');
// A simulated clock can slow down on busy devices. Hardware always uses
// unmodified monotonic time, including gaps and sensor age.
let demoTime = 0;
const now = () => demo ? demoTime : performance.now();
const names = { opossum: 'Opossum', lush: 'Lush Mini', vacuglide: 'VacuGlide' };
const caps = { opossum: 40, lush: 65, vacuglide: 35 };
const positions = { zero: ['Zero', 'No load'], baseline: ['Base', 'Under load'], half: ['Half', 'Half clench'], full: ['Full', 'Full clench'] };
const num = (v, min, max, fallback) => Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;
const setText = (id, value) => { if ($(id).textContent !== String(value)) $(id).textContent = value; };
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const tokenKey = 'solo.vg-token';
function load() {
  let old = {};
  if (!demo) {
    try { old = JSON.parse(read('solo.v1')) || {}; } catch {}
  }
  const settings = {
    toy: Object.hasOwn(names, old.toy) ? old.toy : 'opossum',
    auto: old.auto !== false, civet: old.civet !== false,
    style: Object.hasOwn(styles, old.style) ? old.style : 'tease',
    restMin: num(old.restMin, 1, 600, demo ? 3 : 10),
    restMax: num(old.restMax, 1, 600, demo ? 8 : 30),
    minutes: [5,10,15,20,30,45,60].includes(old.minutes) ? old.minutes : 15,
    calibration: demo ? { zero:19.62, baseline:20.05, half:20.28, full:20.55 } : { ...old.calibration },
    cutoffManual: Number.isFinite(old.cutoffManual) ? old.cutoffManual : null,
  };
  settings.restMax = Math.max(settings.restMin, settings.restMax);
  for (const key of Object.keys(names)) {
    const p = old[key] || {};
    settings[key] = {
      mode: catalogue(key).some(v => v.id === p.mode) ? p.mode : key === 'vacuglide' ? 'steady' : 'random',
      power: num(p.power, 0, 100, key === 'vacuglide' ? 40 : 60),
      ceiling: num(p.ceiling, 5, 100, caps[key]),
      include: p.include || {}, remember: p.remember === true,
    };
  }
  return settings;
}

const settings = load();
const profile = () => settings[settings.toy];
const sensed = () => settings.auto || settings.civet;
const cutoff = () => settings.cutoffManual ?? cutoffFrom(settings.calibration.half, settings.calibration.full);
const ceiling = () => Math.min(profile().ceiling, settings.auto ? caps[settings.toy] : 100);
const selected = () => catalogue(settings.toy).filter(p => profile().include[p.id] !== false).map(p => p.id);
const engine = new Conductor();
let pending = false, wake = null, lastRun = 0, simulated = 20.05;
const graph = [];
const paintArt = silk($('silk'));
const deviceDialog = $('devices');
const dialogs = [deviceDialog, $('library')];
const busy = () => engine.live || engine.phase === 'paused';
const options = playOptions($('play-options'), demo, () => {
  sync();
  paint();
});
const paired = () => devices.connected(settings.toy) && (!sensed() || devices.connected('civet'));
const say = text => { setText(deviceDialog.open ? 'pair-note' : 'notice', text || ''); };
const devices = new DeviceManager({
  now,
  fetchImpl: deviceFetch,
  onStatus(key, state) {
    if (key === 'civet' && state !== 'connected') engine.loseSignal();
    if (state !== 'connected' && (key === settings.toy || (key === 'civet' && sensed())) && engine.live) fault('Connection changed. Check your devices.');
    if (!engine.live) output.stop();
    links();
  },
  onPressure(value, time) {
    if (engine.live && !demo) timer.check();
    engine.pressure(value, time);
    if (engine.phase !== 'playing') output.stop();
    // A Bluetooth notification can arrive even when Android has slowed
    // both timers. Always process a cutoff before offering a clock pulse.
    if (!demo && document.hidden && engine.live) timer.pulse();
  },
  onFault: fault,
});
const output = new Output(devices, fault);

function fault(text) {
  engine.pause(text);
  output.stop();
  releaseScreen();
  say(text);
  paint();
}
function relayCalibration() {
  if (demo) return null;
  try {
    const source = JSON.parse(read('relay.cal.v1'));
    const { Zero:zero, Base:baseline, Half:half, Full:full } = source.calibration;
    const values = { zero, baseline, half, full };
    if (calibrated(values, source.cutoff)) return { values, cutoff:source.cutoff };
  } catch { /* no saved Relay calibration */ }
  return null;
}
function save() {
  if (demo) return;
  try { localStorage.setItem('solo.v1', JSON.stringify(settings)); }
  catch { say('This browser could not remember your settings.'); }
}
function sync() {
  engine.configure({
    toy:settings.toy, auto:settings.auto, style:settings.style, mode:profile().mode, include:selected(),
    power:profile().power, calibration:settings.calibration, civet:settings.civet, cutoff:cutoff(),
    min:settings.restMin, max:settings.restMax, minutes:settings.minutes, lead:options.lead,
  }, now());
  if (engine.phase !== 'playing') output.stop();
}
function changed() {
  say('');
  save();
  sync();
  controls();
  paint();
}
function range(id, n) {
  const field = $(id);
  field.value = n;
  field.style.setProperty('--p', 100 * (field.valueAsNumber - Number(field.min)) / (field.max - field.min) + '%');
}
function links() {
  const toy = settings.toy;
  setText('toy-name', names[toy]);
  for (const k of ['toy','civet']) {
    const key = k === 'toy' ? toy : k;
    const off = k === 'civet' && !sensed();
    const connected = devices.connected(key);
    const waiting = ['connecting','reconnecting'].includes(devices.status(key));
    const label = off ? 'Off' : connected ? demo ? 'Demo' : 'Linked' : waiting ? 'Pairing…' : 'Connect';
    setText(k+'-state',label);
    $(k+'-link').classList.toggle('on',connected && !off);
    $(k+'-link').disabled = pending || (off && !connected);
    $('connect-'+k).disabled = pending || (off && !connected);
    setText('connect-'+k, connected ? 'Disconnect' : waiting ? 'Cancel' : 'Connect');
  }
  $('toy').disabled = pending || output.unconfirmed;
  $('cloud').hidden = toy !== 'vacuglide' || demo;
  $('token').disabled = devices.connected('vacuglide');
  $('remember').disabled = $('token').disabled;
  $('ceiling').max = settings.auto ? caps[toy] : 100;
  range('ceiling', ceiling());
  setText('ceiling-read', ceiling() + '%');
  setText('cap-info', 'The play slider scales within this ceiling.' + (settings.auto ? ' Adaptive allows up to ' + caps[toy] + '% on ' + names[toy] + '.' : ''));
}

function calibration() {
  for (const k of Object.keys(positions)) {
    const value = settings.calibration[k];
    if (document.activeElement !== $('val-'+k)) $('val-'+k).value = Number.isFinite(value) ? formatKpa(value) : '';
  }
  setText('cal-cut', formatKpa(cutoff()) + ' kPa');
}
function controls() {
  links();
  calibration();
  $('toy').value = settings.toy;
  $('manual').setAttribute('aria-pressed', String(!settings.auto));
  $('adaptive').setAttribute('aria-pressed', String(settings.auto));
  $('manual-settings').hidden = settings.auto;
  $('styles').hidden = !settings.auto;
  for (const button of all('[data-style]')) button.setAttribute('aria-pressed', String(button.dataset.style === settings.style));
  setText('style-tip',styles[settings.style].tip);
  $('use-civet').checked = settings.civet;
  setText('manual-tip', settings.civet ? 'Your pattern runs at the chosen limit. After an edge, rest is random within your range.' : 'Civet is off. There is no automatic edge cutoff.');
  $('cut-row').hidden = $('rest-row').hidden = !sensed();
  options.setSensed(sensed());
  $('cut').value = Number.isFinite(cutoff()) ? formatKpa(cutoff()) : '';
  $('min').value = settings.restMin;
  $('max').value = settings.restMax;
  $('minutes').value = settings.minutes;
  range('power', profile().power);
  setText('power-read', profile().power + '%');
  setText('power-label', settings.toy === 'vacuglide' ? 'Speed limit' : 'Power limit');
  setText('cap-read', 'Hardware ceiling · ' + ceiling() + '%');
  $('stroke-row').hidden = settings.toy !== 'vacuglide';
  $('b-label').hidden = $('b').hidden = $('trace-b').hidden = settings.toy !== 'opossum';
  setText('trace-name',settings.toy === 'opossum' ? 'A' : settings.toy === 'lush' ? 'Level' : 'Speed');
  $('simulator').hidden = !demo || !sensed();
  const list = catalogue(settings.toy);
  $('pattern').replaceChildren(new Option('Shuffle','random'), ...list.map(p => new Option(p.label,p.id)));
  $('pattern').value = profile().mode;
  const n = selected().length;
  setText('pattern-count', 'Patterns · ' + n);
  setText('count', n + ' of ' + list.length);
  $('library').querySelector('.done').disabled = !n;
  setText('foot', demo ? 'Demo only. No hardware commands or saved changes.' : 'Esc stops the session while this page has focus.');
}

function preparePool() {
  const list = $('list');
  list.replaceChildren();
  for (const pattern of catalogue(settings.toy)) {
    const label = document.createElement('label');
    label.className = 'cluster';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = profile().include[pattern.id] !== false;
    box.onchange = () => {
      profile().include[pattern.id] = box.checked;
      changed();
    };
    label.append(box,pattern.label);
    list.append(label);
  }
}
function drawTrace() {
  for (const key of ['a','b']) {
    const recent = graph.slice(-101);
    const path = recent.map((s,i) => (i ? 'L' : 'M') + (500 - 5*(recent.length-1-i)) + ' ' + (52-s[key]*.48).toFixed(1)).join(' ');
    $('trace-'+key).setAttribute('d',path || 'M0 52H500');
    setText(key,Math.round(engine.output[key]) + '%');
  }
}
function message() {
  if (engine.reason) return engine.reason;
  if (engine.phase === 'paused') return 'Paused. Resume when you’re ready.';
  if (engine.phase === 'resting') {
    if (!engine.rest) return 'Waiting for Civet to settle before another build.';
    return (engine.early ? 'Early stop · ' : '') + 'Last build ' + formatClock(engine.lastRound) + ' · ' + engine.restLength + 's rest' +
      (settings.auto && engine.quick > .65 ? ' · Gentler restart' : ' · Next up, ' + engine.pattern.label);
  }
  if (engine.live) {
    if (!settings.auto) return sensed() ? 'Manual pattern with Civet cutoff.' : 'Manual pattern · Civet off.';
    if (engine.level > .7) return 'Close to cutoff. Easing back.';
    if (engine.quick > .65 && engine.round < 15000) return 'That was quick. Slowing the next build.';
    return 'Varying power and rhythm within your limits.';
  }
  if (engine.finished) return 'Session stopped. Start again for a new session.';
  if (demo) return 'Start the demo to watch the controller respond to a simulated signal.';
  if (!paired()) {
    const missing = [settings.toy, ...(sensed() ? ['civet'] : [])].filter(key => !devices.connected(key));
    return 'Open Devices to pair ' + missing.map(key => names[key] || 'Civet').join(' and ') + '.';
  }
  if (sensed() && !calibrated(settings.calibration,cutoff())) return 'Set your four Civet readings in Devices.';
  return settings.auto ? 'Faster edges get longer rests. Your power limit stays fixed.' : 'Ready for manual control.';
}
function paint() {
  const live = engine.live, rest = engine.phase === 'resting', paused = engine.phase === 'paused';
  const fresh = sensed() && devices.connected('civet') && engine.fresh(now());
  const level = fresh ? engine.level : null;
  const value = !sensed() ? Math.max(engine.output.a,engine.output.b) : level == null ? null : level * 100;
  const fraction = rest ? engine.rest / (engine.restLength * 1000) : (value || 0) / 100;
  const phase = !live ? paused ? 'Paused' : engine.finished ? 'Stopped' : 'Idle' : rest ? 'Cooldown' : settings.auto ? level > .7 ? 'Easing off' : 'Building' : 'Playing';
  document.body.dataset.phase = engine.phase;
  setText('phase-name',phase);
  $('phase').classList.toggle('on',live);
  setText('signal-title',sensed() ? 'Arousal' : 'Power');
  const display = rest ? formatClock(Math.ceil(engine.rest/1000)*1000) : value === null ? '<small>Standby</small>' : Math.round(value) + '<small>%</small>';
  if ($('dial-value').innerHTML !== display) $('dial-value').innerHTML = display;
  setText('dial-caption',rest ? engine.rest ? 'Cooldown' : 'Settling' : !sensed() ? 'Output' : !fresh ? 'Connect to begin' : level == null ? 'Calibrate Civet' : 'of cutoff');
  setText('measure',!sensed() ? 'Civet off' : fresh ? formatKpa(engine.kpa) + ' kPa' : devices.connected('civet') ? 'Awaiting signal' : 'Civet offline');
  setText('live-reading',fresh ? formatKpa(engine.kpa) + ' kPa' : 'No signal');
  $('arc').setAttribute('stroke-dasharray', (fraction * 100).toFixed(2) + ' 101');
  $('pin').setAttribute('transform', 'rotate(' + (fraction * 280) + ' 150 150)');
  paintArt(live ? .16 + .84 * Math.max(engine.output.a,engine.output.b)/100 : 0);
  setText('duration',formatClock(engine.elapsed));
  setText('edges',engine.edges);
  setText('last',engine.edges ? formatClock(engine.lastRound) : '—');
  setText('pattern-now',!busy() ? engine.finished ? 'Session summary' : 'Live output' : rest ? 'Resting' : engine.pattern?.label || 'Live output');
  setText('decision',message());
  const action = live ? 'Pause' : paused ? 'Resume' : demo ? 'Start demo' : 'Start session';
  if ($('start').querySelector('span').textContent !== action) {
    $('start').querySelector('span').textContent = action;
    $('start').querySelector('i').dataset.icon = live ? 'pause' : 'play';
    decorate($('start'));
  }
  $('start').disabled = !live && (pending || !!output.stopping || output.unconfirmed);
  $('manual').disabled = $('adaptive').disabled = $('use-civet').disabled = $('minutes').disabled = busy();
  $('edge').disabled = !live || rest;
  $('shorter').disabled = $('longer').disabled = engine.phase !== 'playing' || !!output.stopping;
  if (demo) range('pressure',simulated);
  drawTrace();
}

function releaseScreen() {
  lastRun++;
  wake?.release().catch(() => {});
  wake = null;
}
function holdScreen() {
  const run = ++lastRun;
  navigator.wakeLock?.request('screen').then(lock => {
    if (run === lastRun && engine.live) wake = lock;
    else lock.release().catch(() => {});
  }).catch(() => {});
}
function stop(text = '') {
  engine.end(text);
  output.stop();
  releaseScreen();
  say(output.unconfirmed ? 'Stop unconfirmed. Check the device controls.' : text);
  paint();
}
function pause(text = '') {
  engine.pause(text);
  output.stop();
  releaseScreen();
  paint();
}
function open(dialog) {
  if (engine.live) pause('Paused for setup. Resume when ready.');
  if (dialog === deviceDialog) {
    links();
    calibration();
    $('from-relay').hidden = !relayCalibration();
  }
  else preparePool();
  setText('pair-note','');
  dialog.showModal();
  dialog.scrollTop = 0;
}
function toggle() {
  if (engine.live) return pause();
  if (pending || output.stopping || output.unconfirmed || document.hidden || dialogs.some(d => d.open)) return;
  say('');
  sync();
  if (!paired() || (sensed() && !calibrated(settings.calibration,cutoff()))) {
    open(deviceDialog);
    say(!paired() ? 'Connect the selected devices first.' : 'Capture or type all four readings and check the cutoff.');
    return;
  }
  if (demo && sensed()) devices.setFakePressure(simulated);
  const resume = engine.phase === 'paused';
  if (!engine.start(now())) { say(engine.reason); paint(); return; }
  timer.reset();
  if (!resume) graph.length = 0;
  if (!demo) holdScreen();
  paint();
}
function simulate() {
  if (!sensed() || !devices.connected('civet')) return;
  const base = settings.calibration.baseline;
  const span = cutoff() - base;
  if ($('simulate').checked && calibrated(settings.calibration,cutoff())) {
    if (engine.phase === 'playing') {
      const time = [16, 34, 11, 47][engine.edges % 4];
      const x = engine.round / (time * 1000);
      simulated = base + span * Math.min(1.06,.12 + .89*x + .04*Math.sin(engine.round / 690));
    } else if (engine.phase === 'resting' || !busy()) simulated += (base + span * .12 - simulated) * .14;
  }
  devices.setFakePressure(simulated);
}
let lastPaint = 0;
function tick() {
  const active = engine.live;
  if (demo) simulate();
  if (engine.live && !paired()) pause('Session interrupted. Check your devices.');
  if (engine.live) {
    const time = now();
    const requested = engine.tick(time);
    if (engine.phase === 'playing') output.write(settings.toy, requested, ceiling(), time, profile().power);
    else output.stop();
    graph.push(engine.output);
    if (graph.length > 101) graph.shift();
  }
  if (active && !engine.live) { output.stop(); releaseScreen(); }
  if (!active && wake) releaseScreen();
  if (!document.hidden && (active || demo || output.stopping || now()-lastPaint >= 350)) { paint(); lastPaint = now(); }
}

async function pair(key) {
  if (pending) return;
  if (engine.live) pause('Device setup changed.');
  const disconnect = ['connected','connecting','reconnecting'].includes(devices.status(key));
  pending = true;
  say('');
  if (key === 'civet') engine.loseSignal();
  try {
    if (disconnect) {
      await devices.disconnect(key);
    } else {
      const token = $('token').value.trim();
      await devices.connect(key, { token });
      if (key === settings.toy && devices.connected(key)) {
        if (output.unconfirmed) {
          const result = await devices.stop(key);
          if (!result.sent && result.reason !== 'already-zero') throw new Error('Stop still unconfirmed.');
          output.unconfirmed = false;
        }
        if (key === 'vacuglide' && !demo && settings.vacuglide.remember) {
          try { localStorage.setItem(tokenKey,token); } catch { say('Could not remember this token.'); }
        }
      }
    }
  } catch (err) { say(err.message); }
  finally { pending = false; links(); paint(); }
}
function setCut(v) {
  const { baseline, full } = settings.calibration;
  if (!Number.isFinite(v) || !Number.isFinite(full) || !Number.isFinite(baseline) || full <= baseline) {
    controls();
    say('Set Base, Half and Full in Devices first.');
    return;
  }
  settings.cutoffManual = Math.round(Math.max(baseline + .01, Math.min(full, v)) * 100) / 100;
  changed();
}
function setCalibration(k,value) {
  if (!Number.isFinite(value) || value < -327.68 || value > 327.67) return say('Enter a valid pressure in kPa.');
  if (busy()) stop('Calibration changed.');
  settings.calibration[k] = Math.round(value*100)/100;
  if (k === 'half' || k === 'full') settings.cutoffManual = null;
  changed();
}
for (const [k,[name,detail]] of Object.entries(positions)) {
  const row = document.createElement('div');
  row.className = 'cal-row';
  row.innerHTML = '<label for="val-'+k+'">'+name+'<small>'+detail+'</small></label><input type="number" step="0.01" inputmode="decimal" id="val-'+k+'"><button aria-label="Capture '+name+'">Capture</button>';
  row.querySelector('input').onchange = e => setCalibration(k,e.target.valueAsNumber);
  row.querySelector('button').onclick = () => {
    if (!devices.connected('civet') || !engine.fresh(now())) return say('Wait for a fresh Civet reading.');
    setCalibration(k,engine.kpa);
  };
  $('calibration').append(row);
}
$('setup').onclick = () => open(deviceDialog);
$('patterns').onclick = () => open($('library'));
for (const btn of all('[data-close]')) btn.onclick = () => btn.closest('dialog').close();
for (const dialog of dialogs) dialog.onclose = () => {
  if (dialog === deviceDialog && output.unconfirmed) setText('notice','Stop unconfirmed. Check your physical controls.');
  controls();
  paint();
};
$('toy-link').onclick = () => {
  if (devices.connected(settings.toy) || settings.toy === 'vacuglide' || busy()) open(deviceDialog);
  else pair(settings.toy);
};
$('civet-link').onclick = () => {
  if (devices.connected('civet') || busy()) open(deviceDialog);
  else pair('civet');
};
$('connect-toy').onclick = () => pair(settings.toy);
$('connect-civet').onclick = () => pair('civet');
$('toy').onchange = async () => {
  const target = $('toy').value;
  if (pending || output.unconfirmed || settings.toy === target || !Object.hasOwn(names,target)) return;
  if (busy()) stop();
  pending = true;
  links();
  try {
    await output.stop();
    if (output.unconfirmed) return;
    await devices.disconnect(settings.toy);
    settings.toy = target;
    if (demo) await devices.connect(target);
    engine.reset();
    graph.length = 0;
    changed();
  } catch (err) { say(err.message); }
  finally {pending = false; controls(); paint();}
};
$('remember').checked = settings.vacuglide.remember;
if (!demo && settings.vacuglide.remember) $('token').value = read(tokenKey) || '';
$('remember').onchange = () => {
  if (demo) return;
  settings.vacuglide.remember = $('remember').checked;
  if (!settings.vacuglide.remember) {
    try { localStorage.removeItem(tokenKey); } catch { say('Could not clear the saved token.'); }
  }
  save();
};
$('ceiling').oninput = e => { profile().ceiling = e.target.valueAsNumber; changed(); };
$('from-relay').onclick = () => {
  const previous = relayCalibration();
  if (!previous) return;
  if (busy()) stop();
  settings.calibration = previous.values;
  settings.cutoffManual = previous.cutoff;
  changed();
  say('Relay readings copied. Check them against today’s live signal.');
};
$('midpoint').onclick = () => { settings.cutoffManual = null; changed(); };
$('lower').onclick = () => setCut(cutoff() - .1);
$('higher').onclick = () => setCut(cutoff() + .1);
$('cut').onchange = e => setCut(e.target.valueAsNumber);
$('min').onchange = e => {
  settings.restMin = num(e.target.valueAsNumber,1,600,settings.restMin);
  settings.restMax = Math.max(settings.restMin,settings.restMax);
  changed();
};
$('max').onchange = e => {
  settings.restMax = num(e.target.valueAsNumber,1,600,settings.restMax);
  settings.restMin = Math.min(settings.restMin, settings.restMax);
  changed();
};
$('minutes').onchange = e => {settings.minutes = Number(e.target.value); changed();};
$('power').oninput = e => {profile().power = e.target.valueAsNumber; changed();};
$('adaptive').onclick = () => { settings.auto = true; changed(); };
$('manual').onclick = () => { settings.auto = false; changed(); };
$('use-civet').onchange = e => { settings.civet = e.target.checked; changed(); };
$('pattern').onchange = e => { profile().mode = e.target.value; changed(); };
for (const btn of all('[data-style]')) btn.onclick = () => {settings.style = btn.dataset.style; changed();};
for (const key of ['all','none']) $(key).onclick = () => {
  for (const p of catalogue(settings.toy)) profile().include[p.id] = key === 'all';
  preparePool();
  changed();
};
for (const id of ['shorter','longer']) $(id).onclick = () => {
  if (document.hidden || settings.toy !== 'vacuglide' || engine.phase !== 'playing' || output.stopping) return;
  output.toy = settings.toy;
  output.active = true;
  devices.stroke(id === 'longer' ? 1 : -1).catch(e => fault(e.message));
};
$('start').onclick = toggle;
$('stop').onclick = () => stop();
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && busy()) stop();
});
const timer = sessionClock({
  active: () => engine.live && (!demo || document.hidden),
  tick(elapsed) {
    if (demo) demoTime += Math.min(200, elapsed);
    tick();
  },
  fault: err => fault(err.message || 'Playback interrupted.'),
  interrupt(reason) {
    if (engine.live) pause(reason);
    else { output.stop(); releaseScreen(); }
    if (!demo) engine.loseSignal();
  },
  hide() {
    releaseScreen();
    if (!engine.live) return;
    if (!options.background) pause('Background play is off. Press Resume to continue.');
    else if (devices.slots.vacuglide.strokeBusy) pause('Stroke adjustment interrupted. Check the valve before resuming.');
  },
  show() {
    if (engine.live && !demo && !wake) holdScreen();
    paint();
  },
});
const phone = matchMedia('(max-width: 780px)');
function dock() {
  $('actions').classList.toggle('mobileDock',phone.matches);
  document.querySelector(phone.matches ? '.layout' : '.controls').append($('actions'));
}
phone.addEventListener('change',dock);
dock();
decorate();
sync();
if (demo) {
  $('demo-link').href = './';
  $('test-badge').hidden = false;
  setText('demo-label','Exit demo');
  setText('device-info','These devices and readings are simulated. Your real settings stay unchanged.');
  await devices.setTest(true);
  await devices.connect(settings.toy);
  await devices.connect('civet');
  devices.setFakePressure(simulated);
  $('pressure').oninput = e => {
    $('simulate').checked = false;
    simulated = e.target.valueAsNumber;
    devices.setFakePressure(simulated);
    paint();
  };
  $('edge').onclick = () => {
    if (engine.phase !== 'playing') return;
    simulated = cutoff();
    devices.setFakePressure(simulated);
    paint();
  };
}
controls();
paint();
if (location.hash === '#setup') open(deviceDialog);
