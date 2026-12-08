import { connect } from '@here-io/studio';
import './styles.css';
import './panel.css';
import {
  PLATFORM_CONNECTOR_ID,
  countBySource,
  filterSupertabs,
  parseInstrument,
  parseSupertabs,
} from './supertabs.js';

/** @typedef {import('./supertabs.js').Supertab} Supertab */
/** @typedef {import('./supertabs.js').SupertabFilter} SupertabFilter */
/** @typedef {import('./supertabs.js').InstrumentContext} InstrumentContext */

const $ = (id) => document.getElementById(id);
const panels = { loading: $('loading'), empty: $('empty'), error: $('error'), data: $('data') };
const layoutEl = $('layout');
const listEl = $('list');
const statusEl = $('status');
const errorMsg = $('error-msg');
const chipEl = $('context-chip');
const filterBtns = [...document.querySelectorAll('.filter-btn')];

/** @type {any} */
let connectors;
/** @type {InstrumentContext | null} */
let currentInstrument = null;
/** @type {Supertab[]} */
let allItems = [];
/** @type {SupertabFilter} */
let activeFilter = 'all';

function showState(state) {
  Object.entries(panels).forEach(([key, el]) => {
    el.classList.toggle('is-visible', key === state);
  });
  // The left panel only makes sense alongside the list.
  layoutEl.classList.toggle('has-panel', state === 'data');
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('is-error', isError);
}

function showError(message) {
  errorMsg.textContent = message;
  showState('error');
}

/** Map a connector refusal to a user-facing message. */
function refusalMessage(error) {
  switch (error && error.code) {
    case 'ERROR_STUDIO_CONNECTOR_USER_NOT_AUTHORIZED':
      return 'Connect HERE Platform in Manage Connectors, then retry.';
    case 'ERROR_STUDIO_CONNECTORS_NOT_ENABLED':
      return 'This app is not set up to use connectors.';
    case 'ERROR_STUDIO_CONNECTOR_NOT_ASSIGNED':
      return "You don't have access to HERE Platform.";
    case 'ERROR_STUDIO_CONNECTORS_UNAVAILABLE':
      return 'Open this app in HERE Enterprise Browser.';
    default:
      return 'Could not load your supertabs. Please retry.';
  }
}

async function getConnectors() {
  if (connectors) return connectors;
  try {
    connectors = await connect();
  } catch (error) {
    showError(refusalMessage(error));
    return undefined;
  }
  return connectors;
}

function renderList(/** @type {Supertab[]} */ items) {
  listEl.replaceChildren();
  for (const item of items) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row-btn';
    btn.setAttribute('aria-label', 'Open ' + item.title);

    const name = document.createElement('span');
    name.className = 'row-name';
    name.textContent = item.title;
    const tag = document.createElement('span');
    tag.className = 'row-tag';
    tag.textContent = item.source === 'published' ? 'Published' : 'Saved';
    btn.append(name, tag);

    btn.addEventListener('click', () => openSupertab(item, btn));
    li.append(btn);
    listEl.append(li);
  }
}

/** Update the left panel: counts, disabled empty categories, pressed state. */
function renderPanel() {
  const counts = countBySource(allItems);
  for (const btn of filterBtns) {
    const key = btn.dataset.filter;
    const n = counts[key];
    const countEl = btn.querySelector('.filter-count');
    if (countEl) countEl.textContent = typeof n === 'number' && isFinite(n) ? n.toLocaleString() : '';
    btn.disabled = key !== 'all' && n === 0;
    btn.setAttribute('aria-pressed', String(key === activeFilter));
  }
}

function applyFilter() {
  const counts = countBySource(allItems);
  if (activeFilter !== 'all' && counts[activeFilter] === 0) activeFilter = 'all';
  const visible = filterSupertabs(allItems, activeFilter);
  renderList(visible);
  renderPanel();
  const noun = visible.length === 1 ? 'supertab' : 'supertabs';
  const scope = activeFilter === 'all' ? '' : ' ' + activeFilter;
  setStatus(visible.length + scope + ' ' + noun);
}

async function loadSupertabs() {
  showState('loading');
  setStatus('');
  const c = await getConnectors();
  if (!c) return;
  try {
    const available = await c.list();
    if (!Array.isArray(available) || !available.some((x) => x.connectorId === PLATFORM_CONNECTOR_ID)) {
      showError("You don't have access to HERE Platform.");
      return;
    }
    const result = await c.callTool(PLATFORM_CONNECTOR_ID, 'list-supertabs', {});
    if (result.isError) {
      showError('Could not load your supertabs. Please retry.');
      return;
    }
    const items = parseSupertabs(result);
    if (items === null) {
      showError('Unexpected response while loading supertabs.');
      return;
    }
    allItems = items;
    if (items.length === 0) {
      showState('empty');
      return;
    }
    showState('data');
    applyFilter();
  } catch (error) {
    showError(refusalMessage(error));
  }
}

async function openSupertab(/** @type {Supertab} */ item, /** @type {HTMLButtonElement} */ btn) {
  const c = await getConnectors();
  if (!c) return;
  btn.setAttribute('aria-busy', 'true');
  try {
    /** @type {Record<string, unknown>} */
    const args = { id: item.id, source: item.source };
    if (currentInstrument) {
      args.context = {
        type: 'fdc3.instrument',
        ...(currentInstrument.name ? { name: currentInstrument.name } : {}),
        id: { ticker: currentInstrument.ticker },
      };
    }
    const result = await c.callTool(PLATFORM_CONNECTOR_ID, 'open-supertab', args);
    if (result.isError) {
      setStatus('Could not open ' + item.title, true);
    } else {
      setStatus('Opened ' + item.title);
    }
  } catch (error) {
    setStatus(refusalMessage(error), true);
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

function applyInstrument(/** @type {InstrumentContext | null} */ instrument) {
  currentInstrument = instrument;
  if (instrument) {
    chipEl.textContent = instrument.ticker;
    chipEl.title = 'Supertabs will open with ' + instrument.ticker;
    chipEl.hidden = false;
  } else {
    chipEl.textContent = '';
    chipEl.hidden = true;
  }
}

/** Register FDC3 listeners early; this widget only consumes context (never rebroadcasts). */
function initFdc3() {
  if (typeof window.fdc3 === 'undefined') return;
  try {
    window.fdc3.addContextListener('fdc3.instrument', (context) => {
      try {
        const incoming = parseInstrument(context);
        if (!incoming) return;
        if (currentInstrument && currentInstrument.ticker === incoming.ticker) return;
        applyInstrument(incoming);
      } catch {
        // ignore callback errors
      }
    });
  } catch {
    // widget remains usable without interop
  }
}

function initPanel() {
  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.filter;
      if (next !== 'all' && next !== 'saved' && next !== 'published') return;
      if (next === activeFilter) return;
      activeFilter = next;
      applyFilter();
    });
  }
}

showState('loading');
initFdc3();
initPanel();
$('refresh').addEventListener('click', loadSupertabs);
$('retry').addEventListener('click', loadSupertabs);
$('empty-refresh').addEventListener('click', loadSupertabs);
loadSupertabs();
