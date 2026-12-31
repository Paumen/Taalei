import { keyOf } from './feedback.mjs?v=670c677d32';
import { put, valueOf, valuesOf } from './feedback-store.js?v=25ea3ed013';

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

  if (bands.length) strip.append(bandPicker(model, redraw));
  return strip;
}

function bandPicker(model, redraw) {
  const picker = document.createElement('select');
  picker.className = 'detail-staal-keuze';
  picker.setAttribute('aria-label', 'Propose a band this model should carry');
  picker.title = 'Propose a band this model should carry';
  const placeholder = new Option('+', '');
  placeholder.disabled = true;
  placeholder.selected = true;
  picker.append(placeholder);
  for (const band of bands) picker.append(new Option(band.name, band.hex));
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    set(model, picker.value, 'add');
    redraw();
  });
  return picker;
}
