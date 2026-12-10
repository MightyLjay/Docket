// @ts-check
/**
 * Draws flow insights in the History panel: a few figures, cards finished per
 * day, cards in each column over time, time spent in each column and the
 * cards waiting longest. Charts are plain SVG; every value is also in a table.
 */
import { h } from './view.js';
import { plural } from './store.js';
import { setFlap, flapCount } from './flap.js';

/** The last value each figure showed, so a figure flips only when it changes. @type {Map<string, string>} */
const lastFigures = new Map();

/** @typedef {import('./history.js').Insights} Insights */

const SVG_NS = 'http://www.w3.org/2000/svg';
const SERIES = 8;
const DAY = 24 * 60 * 60 * 1000;
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * @param {HTMLElement} root
 * @param {Insights} data
 * @param {{ onFocusCard: (cardId: string) => void }} handlers
 */
export function renderInsights(root, data, { onFocusCard }) {
  const finished = data.throughput.reduce((sum, d) => sum + d.count, 0);
  // In progress: every column but the first and the one that counts as done.
  const middle = data.columns.filter((c, i) => i > 0 && c.id !== data.done?.id).reduce((sum, c) => sum + c.cards, 0);
  const days = data.throughput.length;

  const sections = [
    h('dl', { class: 'stats' },
      stat(`Finished, ${days} days`, String(finished), ''),
      data.cycle.medianDays === null
        ? stat('Typical finish', '–', '', 'Shows once a card you added is finished')
        : stat('Typical finish', formatDays(data.cycle.medianDays).value, formatDays(data.cycle.medianDays).unit),
      stat('In progress', String(middle), ''),
    ),
  ];
  if (data.done) {
    sections.push(h('p', { class: 'hood__note insights__done' }, `Counting “${data.done.title}” as finished: the column named like Done, or the last column when none is.`));
  }

  if (!data.since) {
    sections.push(h('p', { class: 'hood__note' }, 'Nothing to measure yet. Add and move a few cards, and this fills in as you work.'));
    root.replaceChildren(...sections);
    return;
  }

  // A chart with nothing in it looks broken, so until there is something to
  // draw, each says in a sentence what it will show and when.
  const doneName = data.done ? data.done.title : 'the last column';
  const firstDay = data.flow.findIndex((d) => d.day + DAY > data.since);
  const daysOfHistory = firstDay < 0 ? 0 : data.flow.length - firstDay;
  sections.push(
    section('insights-done', `Finished per day${data.done ? `, into ${data.done.title}` : ''}`,
      ...(finished
        ? [columnChart(data.throughput), tableView(['Day', 'Finished'], data.throughput.map((d) => [weekday.format(d.day), String(d.count)]))]
        : [h('p', { class: 'hood__note' }, `Nothing finished in the last ${days} days. Move a card into ${doneName} and it shows here as a bar for that day.`)]),
    ),
    section('insights-flow', 'Cards in each column',
      ...(daysOfHistory >= 2
        ? [...flowChart(data), tableView(['Day', ...data.columns.map((c) => c.title)], data.flow.map((d) => [weekday.format(d.day), ...d.counts.map(String)]))]
        : [h('p', { class: 'hood__note' }, `This shows how many cards sat in each column, day by day. The history here starts on ${day.format(data.since)}, so it fills in from tomorrow.`)]),
    ),
    section('insights-time', 'Average time in each column',
      timeBars(data),
    ),
  );
  if (data.aging.length) {
    sections.push(section('insights-waiting', 'Waiting longest',
      h('ul', { class: 'waiting' }, ...data.aging.map((card) => {
        const button = h('button', { type: 'button' },
          h('span', {}, card.title, h('span', { class: 'sr-only' }, `, in ${card.column}`)),
          h('span', { class: 'waiting__days', 'aria-hidden': 'true' }, `${formatDays(card.days).value} ${formatDays(card.days).unit} in ${card.column}`),
          h('span', { class: 'sr-only' }, `, ${formatDays(card.days).value} ${formatDays(card.days).unit}`),
        );
        button.addEventListener('click', () => onFocusCard(card.cardId));
        return h('li', {}, button);
      })),
    ));
  }
  sections.push(h('p', { class: 'hood__note' }, `Measured from ${plural(data.total, 'card')} and every change since ${day.format(data.since)}.`));
  root.replaceChildren(...sections);
}

/**
 * @param {string} id
 * @param {string} title
 * @param {...(Node | null)} children
 */
function section(id, title, ...children) {
  return h('section', { class: 'hood__section', 'aria-labelledby': id }, h('h3', { id }, title), ...children);
}

/** @param {string} label @param {string} value @param {string} unit */
function stat(label, value, unit, note = '') {
  // Whole numbers are set on flap tiles, like the column counts; screen readers get the number.
  const shown = /^\d+$/.test(value)
    ? [figure(label, value), h('span', { class: 'sr-only' }, value)]
    : [value];
  return h('div', { class: 'stat' }, h('dt', {}, label),
    h('dd', {}, ...shown, unit ? h('span', { class: 'stat__unit' }, ` ${unit}`) : '', note ? h('span', { class: 'stat__note' }, note) : ''));
}

/**
 * A figure on flap tiles. It flips from its last value when that changed,
 * and from blank the first time the panel shows it.
 * @param {string} label @param {string} value
 */
function figure(label, value) {
  const el = h('span', { class: 'flap flap--stat', 'aria-hidden': 'true' });
  const text = flapCount(Number(value));
  const before = lastFigures.get(label);
  lastFigures.set(label, text);
  setFlap(el, before && before.length === text.length ? before : text.replace(/./g, ' '));
  if (before !== text) requestAnimationFrame(() => setFlap(el, text, { animate: true, stagger: 60, minSteps: 3 }));
  else setFlap(el, text);
  return el;
}

/** @param {number} days */
function formatDays(days) {
  if (days * 1440 < 0.5) return { value: 'under 1', unit: 'min' };
  if (days < 1 / 24) {
    const mins = Math.max(1, Math.round(days * 1440));
    return { value: String(mins), unit: mins === 1 ? 'min' : 'mins' };
  }
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return { value: String(hours), unit: hours === 1 ? 'hour' : 'hours' };
  }
  const rounded = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return { value: String(rounded), unit: rounded === 1 ? 'day' : 'days' };
}

/* ---------- Finished per day ---------- */

/** @param {{ day: number, count: number }[]} data */
function columnChart(data) {
  const W = 352;
  const H = 132;
  const top = 14;
  const bottom = 22;
  const left = 22;
  const plotH = H - top - bottom;
  const slot = (W - left) / data.length;
  const barW = Math.min(24, slot - 6);
  const max = Math.max(1, ...data.map((d) => d.count));
  const ticks = niceTicks(max);
  const scaleMax = ticks.at(-1) || 1;
  const y = (/** @type {number} */ v) => top + plotH - (v / scaleMax) * plotH;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Cards finished per day over ${data.length} days. ${data.reduce((s, d) => s + d.count, 0)} in all, at most ${max} in a day.` });
  for (const t of ticks) {
    svg.append(svgEl('line', { class: t ? 'chart__grid' : 'chart__base', x1: left, x2: W, y1: y(t), y2: y(t) }));
    svg.append(svgText(String(t), left - 6, y(t) + 4, 'end'));
  }
  const tip = h('div', { class: 'chart__tip', hidden: true });
  const wrap = h('div', { class: 'chart' }, svg, tip);
  const peak = data.reduce((best, d, i) => (d.count > data[best].count ? i : best), 0);

  data.forEach((d, i) => {
    const x = left + i * slot + (slot - barW) / 2;
    const hit = svgEl('rect', { class: 'chart__hit', x: left + i * slot, y: top, width: slot, height: plotH });
    const bar = d.count ? roundedTop(x, y(d.count), barW, y(0) - y(d.count), 4) : null;
    svg.append(hit);
    if (bar) svg.append(bar);
    hit.addEventListener('pointerenter', () => showTip(wrap, tip, [h('strong', {}, `${d.count} finished`), weekday.format(d.day)], (x + barW / 2) / W));
    // A touch leaves as soon as the finger lifts; keep its tooltip until the next tap.
    hit.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') tip.hidden = true; });
    if (i === peak && d.count) svg.append(svgText(String(d.count), x + barW / 2, y(d.count) - 4, 'middle', 'chart__value'));
    if (i === 0 || i === data.length - 1 || i === Math.floor(data.length / 2)) {
      svg.append(svgText(day.format(d.day), x + barW / 2, H - 6, i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'));
    }
  });
  return wrap;
}

/* ---------- Cards in each column over time ---------- */

/** @param {Insights} data */
function flowChart(data) {
  // Columns past the eighth fold into one band, so no colour is invented.
  let names = data.columns.map((c) => c.title);
  let rows = data.flow.map((d) => d.counts);
  if (names.length > SERIES) {
    names = [...names.slice(0, SERIES - 1), 'Other'];
    rows = rows.map((r) => [...r.slice(0, SERIES - 1), r.slice(SERIES - 1).reduce((a, b) => a + b, 0)]);
  }
  const W = 352;
  const H = 150;
  const top = 10;
  const bottom = 22;
  const left = 22;
  const plotW = W - left;
  const plotH = H - top - bottom;
  const max = Math.max(1, ...rows.map((r) => r.reduce((a, b) => a + b, 0)));
  const ticks = niceTicks(max);
  const scaleMax = ticks.at(-1) || 1;
  const x = (/** @type {number} */ i) => left + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (/** @type {number} */ v) => top + plotH - (v / scaleMax) * plotH;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Cards in each column, day by day, stacked. Today: ${names.map((n, i) => `${n} ${rows.at(-1)?.[i] ?? 0}`).join(', ')}.` });
  for (const t of ticks) {
    svg.append(svgEl('line', { class: t ? 'chart__grid' : 'chart__base', x1: left, x2: W, y1: y(t), y2: y(t) }));
    svg.append(svgText(String(t), left - 6, y(t) + 4, 'end'));
  }
  // Stack from the first column at the bottom, so work moves upwards as it finishes.
  const base = rows.map(() => 0);
  names.forEach((_, s) => {
    const lower = rows.map((_, i) => base[i]);
    const upper = rows.map((r, i) => (base[i] += r[s]));
    if (upper.every((v, i) => v === lower[i])) return;
    const points = [...upper.map((v, i) => `${x(i)},${y(v)}`), ...lower.map((v, i) => `${x(i)},${y(v)}`).reverse()];
    svg.append(svgEl('polygon', { class: 'chart__area', points: points.join(' '), style: `fill: var(--series-${s + 1})` }));
  });
  [0, Math.floor((rows.length - 1) / 2), rows.length - 1].forEach((i, n) => {
    svg.append(svgText(day.format(data.flow[i].day), x(i), H - 6, n === 0 ? 'start' : n === 2 ? 'end' : 'middle'));
  });

  const cross = svgEl('line', { class: 'chart__cross', x1: 0, x2: 0, y1: top, y2: top + plotH, visibility: 'hidden' });
  const hit = svgEl('rect', { class: 'chart__hit', x: left, y: top, width: plotW, height: plotH });
  svg.append(cross, hit);
  const tip = h('div', { class: 'chart__tip', hidden: true });
  const wrap = h('div', { class: 'chart' }, svg, tip);
  hit.addEventListener('pointermove', (event) => {
    const box = svg.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - left) / plotW) * (rows.length - 1))));
    cross.setAttribute('x1', String(x(i)));
    cross.setAttribute('x2', String(x(i)));
    cross.setAttribute('visibility', 'visible');
    showTip(wrap, tip, [
      h('strong', {}, weekday.format(data.flow[i].day)),
      ...names.map((name, s) => h('div', { class: 'chart__tip-row' }, h('span', { class: 'chart__key', style: `background: var(--series-${s + 1})` }), h('b', {}, String(rows[i][s])), name)).reverse(),
    ], x(i) / W);
  });
  hit.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse') hit.dispatchEvent(new PointerEvent('pointermove', event));
  });
  hit.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
  });

  const legend = h('ul', { class: 'legend', 'aria-hidden': 'true' }, ...names.map((name, s) => h('li', {}, h('span', { class: 'legend__swatch', style: `background: var(--series-${s + 1})` }), name)));
  return [wrap, legend];
}

/* ---------- Time in each column ---------- */

/** @param {Insights} data */
function timeBars(data) {
  const measured = data.columns.filter((c) => c.avgDays !== null);
  if (!measured.length) return h('p', { class: 'hood__note' }, 'Not measured yet: no card has moved since the history began.');
  const max = Math.max(...measured.map((c) => /** @type {number} */ (c.avgDays)));
  return h('ul', { class: 'bars' }, ...data.columns.map((c) => {
    const text = c.avgDays === null ? 'not measured' : `${formatDays(c.avgDays).value} ${formatDays(c.avgDays).unit}`;
    const width = c.avgDays === null || !max ? 0 : Math.max(1, (c.avgDays / max) * 100);
    return h('li', {},
      h('span', { class: 'bars__name' }, c.title),
      h('span', { class: 'bars__track' },
        width ? h('span', { class: 'bars__fill', style: `width: ${(width * 0.62).toFixed(1)}%`, 'aria-hidden': 'true' }) : '',
        h('span', { class: 'bars__value' }, text, h('span', { class: 'sr-only' }, `, from ${plural(c.samples, 'stay')}`)),
      ),
    );
  }));
}

/* ---------- Shared pieces ---------- */

/**
 * @param {string[]} head
 * @param {string[][]} rows
 */
function tableView(head, rows) {
  return h('details', { class: 'table-view' },
    h('summary', {}, 'Show as a table'),
    h('table', {},
      h('thead', {}, h('tr', {}, ...head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((cell, i) => (i === 0 ? h('th', { scope: 'row' }, cell) : h('td', {}, cell)))))),
    ),
  );
}

/**
 * @param {HTMLElement} wrap
 * @param {HTMLElement} tip
 * @param {(Node | string)[]} content
 * @param {number} fraction where along the chart, 0 to 1
 */
function showTip(wrap, tip, content, fraction) {
  tip.replaceChildren(...content);
  tip.hidden = false;
  const width = wrap.clientWidth;
  const left = Math.max(0, Math.min(width - tip.offsetWidth, fraction * width - tip.offsetWidth / 2));
  tip.style.left = `${left}px`;
  tip.style.bottom = `calc(100% + 6px)`;
}

/** @param {number} max */
function niceTicks(max) {
  const step = max <= 4 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
  const ticks = [];
  for (let t = 0; t < max + step; t += step) ticks.push(t);
  return ticks;
}

/**
 * A bar with a rounded top and a square foot on the baseline.
 * @param {number} x @param {number} y @param {number} w @param {number} hgt @param {number} r
 */
function roundedTop(x, y, w, hgt, r) {
  const rr = Math.min(r, hgt, w / 2);
  return svgEl('path', {
    class: 'chart__bar',
    d: `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}Z`,
  });
}

/**
 * @param {string} tag
 * @param {Record<string, string | number>} attributes
 */
function svgEl(tag, attributes) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
  return el;
}

/**
 * @param {string} text @param {number} x @param {number} y
 * @param {'start' | 'middle' | 'end'} anchor
 * @param {string} [className]
 */
function svgText(text, x, y, anchor, className = '') {
  const el = svgEl('text', { x, y, 'text-anchor': anchor, 'aria-hidden': 'true' });
  if (className) el.setAttribute('class', className);
  el.textContent = text;
  return el;
}
