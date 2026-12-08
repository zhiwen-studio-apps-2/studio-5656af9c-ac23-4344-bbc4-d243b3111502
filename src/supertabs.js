/**
 * @typedef {'saved' | 'published'} SupertabSource
 * @typedef {'all' | SupertabSource} SupertabFilter
 *
 * @typedef {Object} Supertab
 * @property {string} id
 * @property {string} title
 * @property {SupertabSource} source
 *
 * @typedef {Object} SupertabCounts
 * @property {number} all
 * @property {number} saved
 * @property {number} published
 *
 * @typedef {Object} InstrumentContext
 * @property {string} ticker
 * @property {string | undefined} name
 */

/** Stable id of the built-in HERE Platform MCP connector. */
export const PLATFORM_CONNECTOR_ID = 'a0000001-0000-4000-8000-000000000001';

/**
 * Extract the JSON payload from an MCP tool result.
 * @param {{ content?: unknown[] } | undefined} result
 * @returns {unknown}
 */
function readToolPayload(result) {
  const items = Array.isArray(result && result.content) ? result.content : [];
  for (const item of items) {
    if (item && typeof item === 'object' && typeof item.text === 'string') {
      try {
        return JSON.parse(item.text);
      } catch {
        // try next content item
      }
    }
  }
  return undefined;
}

/**
 * Validate + sanitize a list-supertabs result: drops rows with missing fields, dedupes.
 * @param {{ content?: unknown[] } | undefined} result
 * @returns {Supertab[] | null} null when the shape is invalid
 */
export function parseSupertabs(result) {
  const payload = readToolPayload(result);
  const rows = payload && payload.data && payload.data.supertabs;
  if (!Array.isArray(rows)) return null;

  /** @type {Map<string, Supertab>} */
  const byKey = new Map();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || row.id.trim() === '') continue;
    if (typeof row.title !== 'string' || row.title.trim() === '') continue;
    if (row.source !== 'saved' && row.source !== 'published') continue;
    byKey.set(row.source + ':' + row.id, { id: row.id, title: row.title, source: row.source });
  }
  return [...byKey.values()];
}

/**
 * Count supertabs per source. Raw numbers only; formatting lives in the UI.
 * @param {Supertab[]} items
 * @returns {SupertabCounts}
 */
export function countBySource(items) {
  const counts = { all: items.length, saved: 0, published: 0 };
  for (const item of items) counts[item.source] += 1;
  return counts;
}

/**
 * Filter supertabs by source.
 * @param {Supertab[]} items
 * @param {SupertabFilter} filter
 * @returns {Supertab[]}
 */
export function filterSupertabs(items, filter) {
  if (filter === 'saved' || filter === 'published') return items.filter((x) => x.source === filter);
  return items;
}

/**
 * Read an instrument from an FDC3 context, or null if unusable.
 * @param {unknown} ctx
 * @returns {InstrumentContext | null}
 */
export function parseInstrument(ctx) {
  if (!ctx || typeof ctx !== 'object' || ctx.type !== 'fdc3.instrument') return null;
  const ticker = ctx.id && typeof ctx.id.ticker === 'string' ? ctx.id.ticker.trim().slice(0, 24) : '';
  if (!ticker) return null;
  const name = typeof ctx.name === 'string' && ctx.name.trim() ? ctx.name.trim().slice(0, 80) : undefined;
  return { ticker, name };
}
