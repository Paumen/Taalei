import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf, valuesOf } from './feedback-store.js?v=cc6fae55d6';

const VERDICTS = ['partial', 'wrong'];
const LABEL = { partial: 'partly wrong', wrong: 'wrong', add: 'proposed, not on the model' };

let bands = [];
const bandName = new Map();

export function setBands(list) {
  bands = list;
  bandName.clear();
  for (const band of list) bandName.set(band.hex, band.name);
}

const bandLabel = (hex) => {
  const name = bandName.get(hex);
  return name ? `${name} — ${hex}` : hex;
};

const verdictOf = (model, hex) => valueOf('colour', model.id, hex);
const verdictLabel = (verdict) => LABEL[verdict] ?? 'as the rules ask';

const set = (model, hex, verdict) => put({ [keyOf('colour', model.id, hex)]: verdict });

const proposedBands = (model) => valuesOf('colour', model.id).filter(([, v]) => v === 'add').map(([hex]) => hex);

function cycleVerdict(model, hex) {
  const current = verdictOf(model, hex);
  if (current === 'add') {
    set(model, hex, null);
    return null;
  }
  const next = VERDICTS[VERDICTS.indexOf(current) + 1] ?? null;
  set(model, hex, next);
  return next;
}

export function colorSwatches(model, { onChange: onEdit } = {}) {
  if (!model.colors?.length && !bands.length) return null;
  const strip = document.createElement('div');
  strip.className = 'detail-stalen';

  const redraw = () => {
    const fresh = colorSwatches(model, { onChange: onEdit });
    if (fresh) strip.replaceWith(fresh);
    onEdit?.();
  };

  const swatch = (hex) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'detail-staal';
    dot.style.setProperty('--staal-kleur', hex);
    const verdict = verdictOf(model, hex);
    dot.title = `${bandLabel(hex)} — ${verdictLabel(verdict)} (tap to change)`;
    if (verdict) dot.dataset.oordeel = verdict;
    dot.addEventListener('click', () => {
      cycleVerdict(model, hex);
      redraw();
    });
    return dot;
  };

  for (const hex of model.colors ?? []) strip.append(swatch(hex));
  for (const hex of proposedBands(model)) {
    if (!model.colors?.includes(hex)) strip.append(swatch(hex));
  }

  if (bands.length) strip.append(...bandPicker(model, redraw));
  return strip;
}

function bandPicker(model, redraw) {
  const own = new Set([...(model.colors ?? []), ...proposedBands(model)]);
  const choices = document.createElement('div');
  choices.className = 'detail-staal-keuze';
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Colour to propose');
  choices.hidden = true;
  for (const band of bands.filter((b) => !own.has(b.hex))) {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.className = 'detail-staal';
    choice.style.setProperty('--staal-kleur', band.hex);
    choice.title = bandLabel(band.hex);
    choice.setAttribute('aria-label', `Propose ${band.name}`);
    choice.addEventListener('click', () => {
      set(model, band.hex, 'add');
      redraw();
    });
    choices.append(choice);
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'detail-staal-add';
  toggle.textContent = '+';
  toggle.title = 'Propose a colour this model should carry';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => {
    choices.hidden = !choices.hidden;
    toggle.setAttribute('aria-expanded', String(!choices.hidden));
  });
  return [toggle, choices];
}
