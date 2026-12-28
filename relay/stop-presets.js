// Host state only. The guest protocol never carries a preset or a rating.
export const presets = [
  {id: "default", label: "Default", startPercent: 88, lead: 350},
  {id: "cautious", label: "Cautious", startPercent: 75, lead: 500},
  {id: "extra", label: "Extra cautious", startPercent: 60, lead: 750},
];
const key = "ctmp.studio.vacuglide.preset.v1";

export function initialPreset(saved, previousLead) {
  // Retain longer look-ahead settings the first time the host switches over.
  return presets.find(p => p.id === saved) ??
    presets.find(p => p.lead === previousLead) ?? presets[0];
}

export function stepPreset(current, step) {
  const i = presets.indexOf(current);
  return presets[i + step] ?? current;
}

export function hostPresets({demo, previousLead, enabled, canRate, onChange}) {
  const byId = id => document.getElementById(id);
  let saved;
  if (!demo) {
    try { saved = localStorage.getItem(key); } catch {}
  }
  let current = initialPreset(saved, previousLead);
  const choices = presets.map(p => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = p.label;
    button.dataset.preset = p.id;
    button.onclick = () => { if (enabled()) select(p); };
    byId("presetButtons").append(button);
    return button;
  });
  function paint() {
    choices.forEach((b,i) => b.setAttribute("aria-pressed", String(current === presets[i])));
    byId("presetTiming").textContent =
      `From ${current.startPercent}% · ${(current.lead / 1000).toFixed(2)} s ahead`;
  }
  function select(next) {
    current = next;
    onChange();
    paint();
    if (!demo) {
      try { localStorage.setItem(key, current.id); } catch {}
    }
  }
  paint();

  const ratings = byId("stopRating").querySelectorAll("[data-step]");
  let rated = false;
  for (const button of ratings) button.onclick = () => {
    if (rated || !enabled() || !canRate()) return;
    rated = true;
    const step = Number(button.dataset.step);
    const next = stepPreset(current, step);
    const atLimit = step && next === current;
    select(next);
    for (const b of ratings) {
      b.disabled = true;
      b.setAttribute("aria-pressed", String(b === button));
    }
    byId("ratingResult").textContent = atLimit ? "Already at " + current.label :
      (step ? "Next round · " : "Keeping ") + current.label;
  };

  return {
    get current() { return current; },
    beginCooldown() {
      rated = false;
      for (const b of ratings) {
        b.disabled = false;
        b.removeAttribute("aria-pressed");
      }
      byId("ratingResult").textContent = "Current setting · " + current.label;
    },
  };
}
