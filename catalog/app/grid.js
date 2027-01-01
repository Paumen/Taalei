import { number, span, readStore, writeStore } from './shared.js?v=cb5fbffe4b';

const NEAR = 1500;
export const FAMILY_HUES = 6;
const SHADES = ['20%', '38%', '56%', '72%'];

function placeKinds(items, cols) {
  items.forEach((item, i) => Object.assign(item, { x: i % cols, y: Math.floor(i / cols) }));
  items.forEach(({ label, hue, x }, start) => {
    if (!label) return;
    const size = label.cards.length;
    const around = [
      ...items.slice(Math.max(0, start - cols), Math.min(start, Math.max(0, start - cols + size))),
      ...items.slice(Math.max(0, start - 1), start),
    ].filter((item) => item.hue === hue);
    const touching = (shade) => around.filter((item) => item.shade === shade).length;
    const shade = SHADES.reduce((best, next) => (touching(next) < touching(best) ? next : best));
    for (const item of label.cards) item.shade = shade;
    label.width = `calc(${Math.min(size, cols - x) * 100}% - 2px)`;
  });
  return items;
}

function kindLabel({ name, short, cards: kindCards }, { chosen, set }) {
  const label = span('soort-label');
  label.append(span('soort-naam', short));
  const all = document.createElement('button');
  all.type = 'button';
  all.className = 'soort-alles';
  all.textContent = number.format(kindCards.length);
  all.title = `Select all ${name}`;
  all.addEventListener('click', () => {
    const on = !kindCards.every((k) => chosen.has(k.path));
    set(kindCards.flatMap((k) => k.paths), on);
  });
  label.append(all);
  return label;
}

export function makeGrid({ panel, sections, selection, makeCard }) {
  const { chosen, set } = selection;

  function addSection({ id, type, title, count, color, hint, source, icon }) {
    const section = document.createElement('section');
    section.className = 'sectie';
    if (id) section.id = id;
    if (type) section.dataset.soort = type;
    if (color) section.style.setProperty('--sectie-kleur', color);

    const head = document.createElement('div');
    head.className = 'sectie-kop';

    const titleEl = document.createElement('h2');
    titleEl.textContent = title;
    if (icon) titleEl.insertAdjacentHTML('afterbegin', icon);

    const countEl = document.createElement('span');
    countEl.className = 'aantal';
    countEl.textContent = number.format(count);

    head.append(titleEl, countEl);

    if (hint) {
      const p = document.createElement('p');
      p.className = 'uitleg';
      p.textContent = hint;
      head.append(p);
    }

    if (source) {
      const link = document.createElement('a');
      link.className = 'bron';
      link.href = source.href;
      link.textContent = source.text;
      link.rel = 'noopener';
      head.append(link);
    }

    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'sectie-alles';
    all.textContent = 'Select all';
    all.addEventListener('click', () => {
      const own = sections.find((s) => s.element === section);
      if (!own) return;
      const on = !own.cards.every((k) => chosen.has(k.path));
      set(own.cards.flatMap((k) => k.paths), on);
    });
    head.append(all);

    const grid = document.createElement('div');
    grid.className = 'rooster windowed';
    section.append(head, grid);
    return { section, grid, countEl };
  }

  function dress(item) {
    makeCard(item);
    if (item.hue === undefined) return;
    item.element.style.setProperty('--family', `var(--family-${item.hue})`);
    if (item.label) item.element.append(kindLabel(item.label, selection));
  }

  function placeCard(item) {
    if (!item.element) dress(item);
    const { element } = item;
    element.style.gridArea = `${item.y + 1} / ${item.x + 1}`;
    if (item.hue === undefined) return element;
    element.style.setProperty('--shade', item.shade);
    if (item.label) element.querySelector('.soort-label').style.maxWidth = item.label.width;
    return element;
  }

  const narrow = matchMedia('(max-width: 560px)');
  let panelWidth = panel.clientWidth;
  let pitch = 0;

  function layoutCards() {
    if (!sections.length) return;
    const perRow = Number(document.body.style.getPropertyValue('--per-rij')) || 0;
    panel.style.setProperty('--kolommen', perRow || Math.max(1, Math.floor((panelWidth - 6) / (narrow.matches ? 72 : 108))));
    panel.style.minHeight = `${panel.offsetHeight}px`;

    for (const section of sections) {
      section.grid.replaceChildren();
      section.grid.style.gridAutoRows = '';
      section.grid.style.height = '';
      section.shown = new Map();
      section.backing = document.createElement('div');
      section.backing.className = 'backing';
      section.grid.append(section.backing);
      section.from = section.to = null;
    }
    const [{ grid: sample, cards: [first] }] = sections;
    if (!first.element) dress(first);
    first.element.style.gridArea = '';
    sample.append(first.element);
    const style = getComputedStyle(sample);
    const cols = style.gridTemplateColumns.split(' ').length;
    const gap = parseFloat(style.rowGap);
    const height = first.element.getBoundingClientRect().height;
    const card = first.element.querySelector('.kaart');
    const cell = {
      '--cell-w': first.element.getBoundingClientRect().width + (parseFloat(style.columnGap) || 0),
      '--cell-h': height + gap,
      '--card-x': card.offsetLeft,
      '--card-y': card.offsetTop,
      '--card-w': card.offsetWidth,
      '--card-h': card.offsetHeight,
    };
    first.element.remove();
    for (const [name, value] of Object.entries(cell)) panel.style.setProperty(name, `${value}px`);
    pitch = height + gap;

    for (const section of sections) {
      const placed = section.byKind
        ? placeKinds(section.cards, cols)
        : section.cards.map((item, i) => Object.assign(item, { x: i % cols, y: Math.floor(i / cols) }));
      section.rows = [];
      for (const item of placed) (section.rows[item.y] ??= []).push(item);
      section.grid.style.gridAutoRows = `${height}px`;
      section.grid.style.height = `${section.rows.length * pitch - gap}px`;
    }
    panel.style.minHeight = '';
    showNear();
  }

  function showNear() {
    const tops = sections.map((section) => section.grid.getBoundingClientRect().top);
    sections.forEach((section, i) => {
      const { grid, rows, shown, backing } = section;
      const from = Math.max(0, Math.floor((-NEAR - tops[i]) / pitch));
      const to = Math.min(rows.length - 1, Math.floor((innerHeight + NEAR - tops[i]) / pitch));
      for (const [y, row] of shown) {
        if (y >= from && y <= to) continue;
        if (row.some((item) => item.element.contains(document.activeElement))) continue;
        for (const item of row) item.element.remove();
        shown.delete(y);
      }
      const lowest = Math.min(...shown.keys());
      const before = [];
      const after = [];
      for (let y = from; y <= to; y++) {
        if (shown.has(y)) continue;
        shown.set(y, rows[y]);
        (y < lowest ? before : after).push(...rows[y].map(placeCard));
      }
      if (before.length) backing.after(...before);
      if (after.length) grid.append(...after);
      if (section.from === from && section.to === to) return;
      Object.assign(section, { from, to });
      backing.style.top = `${from * pitch}px`;
      backing.style.height = `${Math.max(0, to + 1 - from) * pitch}px`;
    });
  }

  addEventListener('scroll', showNear, { passive: true });
  addEventListener('resize', showNear);

  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === panelWidth) return;
    panelWidth = entry.contentRect.width;
    layoutCards();
  }).observe(panel);

  const topOf = (section, item) => section.grid.getBoundingClientRect().top + item.y * pitch;
  const placed = () => sections.flatMap((section) => section.cards.map((item) => ({ path: item.path, top: topOf(section, item) })));

  function keepPlace(redraw, changedPath) {
    const seen = placed().find(({ path, top }) => top >= 0 && path !== changedPath);
    panel.style.minHeight = `${panel.offsetHeight}px`;
    redraw();
    panel.style.minHeight = '';
    if (!seen) return;
    const shifts = placed().filter(({ path }) => path === seen.path).map(({ top }) => top - seen.top);
    if (!shifts.length) return;
    scrollBy({ top: shifts.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)), behavior: 'instant' });
    showNear();
  }

  return { addSection, layoutCards, keepPlace };
}

const PER_ROW_KEY = 'catalogus-per-rij';

export function mountPerRow(choice, onChange) {
  const show = (n) => {
    choice.value = n;
    if (n) document.body.style.setProperty('--per-rij', n);
    else document.body.style.removeProperty('--per-rij');
    document.body.toggleAttribute('data-per-rij', Boolean(n));
    onChange();
  };
  show(readStore(PER_ROW_KEY).n ?? '');
  choice.addEventListener('change', () => {
    show(choice.value);
    writeStore(PER_ROW_KEY, { n: choice.value });
  });
}
