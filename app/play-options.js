import { defaultLead, leadTimes } from './civet-lead.js';

// Host preferences are shared across Solo and Relay on this browser.
// Simulations never read or write real session preferences.
export function playOptions(root, demo, onChange) {
  const key = 'ctmp.play-options.v1';
  let saved = {};
  if (!demo) {
    try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  }
  root.innerHTML = `
    <label class="line" for="lead" id="lead-row">Stop early
      <select id="lead" aria-describedby="lead-info"></select>
    </label>
    <small id="lead-info">Predict when a rising signal will reach the cutoff.</small>
    <label class="line" for="background">Background play
      <input type="checkbox" role="switch" id="background" aria-describedby="background-info">
    </label>
    <small id="background-info"></small>`;
  const lead = root.querySelector('#lead');
  for (const ms of leadTimes) lead.add(new Option(ms ? ms / 1000 + ' s' : 'Off', ms));
  lead.value = leadTimes.includes(saved.lead) ? saved.lead : defaultLead;
  const background = root.querySelector('#background');
  background.checked = saved.background !== false;
  const options = {
    get lead() { return Number(lead.value); },
    get background() { return background.checked; },
    setSensed(enabled) {
      root.querySelector('#lead-row').hidden = root.querySelector('#lead-info').hidden = !enabled;
    }
  };
  function describe() {
    root.querySelector('#background-info').textContent = background.checked
      ? 'Switch apps without pausing. If Android suspends this page, use the device controls to stop.'
      : 'Switching apps pauses play. Return here to restart.';
  }
  root.addEventListener('change', () => {
    describe();
    if (!demo) {
      try { localStorage.setItem(key, JSON.stringify({lead:options.lead, background:options.background})); } catch {}
    }
    onChange();
  });
  describe();
  return options;
}
