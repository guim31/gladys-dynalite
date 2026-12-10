// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// The areas are described in one text field (Gladys renders a single-line
// input), areas separated by ";", the parts of an area by "|":
//
//   1 Living room | channels 1-3, 4=Floor lamp | presets 1=Day, 2=Evening, 4=Off | fade 2;
//   5 Office blind | cover 1, 2, 4
//
// - first part: the area number (1-255), then an optional name;
// - channels N, N-M or N=Name: dimmable lights, one Gladys device each;
// - switches: the same, for relay channels (on/off only);
// - presets N or N=Name: the presets offered by the area selector
//   (1=On, 2, 3, 4=Off when absent, the Dynalite factory convention);
// - fade S: the fade of the area, in seconds (the general setting otherwise);
// - cover [open, close, stop]: the area drives a blind or a curtain through
//   three presets (1, 2 and 4 when not given), instead of a preset selector.
// -----------------------------------------------------------------------------

import { MAX_AREA, MAX_CHANNEL, MAX_PRESET, MAX_PRESET_FADE } from './dynet.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];
export const DEFAULT_PORT = 12345;
export const FADES = ['0', '0.5', '1', '2', '3', '5'];
export const REFRESH_MINUTES = ['0', '5', '15', '60'];

export const DEFAULT_CONFIG = {
  host: '',
  port: DEFAULT_PORT,
  areas: '',
  fade: '2',
  refresh_minutes: '15',
  language: 'fr',
};

const MAX_AREAS = 64;
const MAX_CHANNELS = 256; // all areas together
const MAX_NAME = 40;
const KEYWORDS = ['channels', 'switches', 'presets', 'fade', 'cover'];
const HOST = /^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/;

/** A decimal number, comma accepted, or NaN. */
export function parseDecimal(text) {
  const value = String(text).trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
}

const cleanName = (text) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

function parseInteger(text, min, max) {
  const value = text.trim();
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

/**
 * Parses "1-3, 4=Floor lamp, 6" into [{ number, name }]. Problems go to
 * `errors`; what is valid is kept.
 */
function parseNumberedList(text, max, what, errors, where) {
  const items = [];
  for (const raw of text.split(',')) {
    const item = raw.trim();
    if (!item) {
      continue;
    }
    const equal = item.indexOf('=');
    const head = equal === -1 ? item : item.slice(0, equal);
    const name = equal === -1 ? '' : cleanName(item.slice(equal + 1));
    const range = head.match(/^\s*(\d+)\s*-\s*(\d+)\s*$/);
    if (range && equal === -1) {
      const from = parseInteger(range[1], 1, max);
      const to = parseInteger(range[2], 1, max);
      if (from === null || to === null || from > to || to - from >= 64) {
        errors.push(`${where}: ${what} "${item}"`);
        continue;
      }
      for (let number = from; number <= to; number += 1) {
        items.push({ number, name: '' });
      }
      continue;
    }
    const number = parseInteger(head, 1, max);
    if (number === null) {
      errors.push(`${where}: ${what} "${item}"`);
      continue;
    }
    items.push({ number, name });
  }
  // The last mention of a number wins, in the order of the first one.
  const unique = new Map();
  for (const entry of items) {
    unique.set(
      entry.number,
      unique.has(entry.number) && !entry.name ? unique.get(entry.number) : entry,
    );
  }
  return [...unique.values()];
}

function parseArea(text, errors) {
  const parts = text.split('|').map((part) => part.trim());
  const head = parts.shift().match(/^(\d+)\s*(.*)$/);
  if (!head) {
    errors.push(`"${text.slice(0, 40)}": the area must start with its number`);
    return null;
  }
  const number = parseInteger(head[1], 1, MAX_AREA);
  if (number === null) {
    errors.push(`area ${head[1]}: the number must be 1 to ${MAX_AREA}`);
    return null;
  }
  const where = `area ${number}`;
  const area = {
    number,
    name: cleanName(head[2]),
    channels: [],
    presets: null,
    fade: null,
    cover: null,
  };
  for (const part of parts) {
    if (!part) {
      continue;
    }
    const [, word = '', rest = ''] = part.match(/^([a-zA-Z]+)\s*(.*)$/) ?? [];
    const keyword = word.toLowerCase();
    if (!KEYWORDS.includes(keyword)) {
      errors.push(`${where}: unknown part "${part.slice(0, 30)}"`);
      continue;
    }
    if (keyword === 'channels' || keyword === 'switches') {
      const kind = keyword === 'channels' ? 'light' : 'switch';
      for (const entry of parseNumberedList(rest, MAX_CHANNEL, 'channel', errors, where)) {
        area.channels = area.channels.filter((known) => known.number !== entry.number);
        area.channels.push({ ...entry, kind });
      }
    } else if (keyword === 'presets') {
      const presets = parseNumberedList(rest, MAX_PRESET, 'preset', errors, where);
      if (presets.length > 0) {
        area.presets = presets;
      } else {
        // An empty selector would never show a preset: keep the default list.
        errors.push(`${where}: presets without any valid preset number`);
      }
    } else if (keyword === 'fade') {
      const fade = parseDecimal(rest);
      if (Number.isNaN(fade) || fade > MAX_PRESET_FADE) {
        errors.push(`${where}: fade "${rest}" (0 to ${MAX_PRESET_FADE} seconds)`);
      } else {
        area.fade = fade;
      }
    } else {
      const presets = rest.trim()
        ? rest.split(',').map((value) => parseInteger(value, 1, MAX_PRESET))
        : [1, 2, 4];
      if (presets.length !== 3 || presets.includes(null) || new Set(presets).size !== 3) {
        errors.push(`${where}: cover "${rest}" needs three presets: open, close, stop`);
      } else {
        area.cover = { open: presets[0], close: presets[1], stop: presets[2] };
      }
    }
  }
  area.channels.sort((a, b) => a.number - b.number);
  return area;
}

/**
 * Parses the `areas` text.
 * @returns {{ areas: object[], errors: string[] }}
 */
export function parseAreas(text) {
  const errors = [];
  const areas = [];
  let channels = 0;
  const entries = typeof text === 'string' ? text.split(/[;\n]/) : [];
  for (const entry of entries) {
    if (!entry.trim()) {
      continue;
    }
    const area = parseArea(entry.trim(), errors);
    if (!area) {
      continue;
    }
    if (areas.some((known) => known.number === area.number)) {
      errors.push(`area ${area.number}: described twice, the first one is kept`);
      continue;
    }
    if (areas.length >= MAX_AREAS) {
      errors.push(`more than ${MAX_AREAS} areas: area ${area.number} ignored`);
      continue;
    }
    if (channels + area.channels.length > MAX_CHANNELS) {
      errors.push(
        `more than ${MAX_CHANNELS} channels: the channels of area ${area.number} ignored`,
      );
      area.channels = [];
    }
    channels += area.channels.length;
    areas.push(area);
  }
  return { areas, errors };
}

function parseHost(raw) {
  const host = typeof raw === 'string' ? raw.trim() : '';
  return HOST.test(host) ? host : '';
}

function parsePort(raw) {
  const port = Number(raw);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_PORT;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pick = (key, list) =>
    list.includes(String(source[key])) ? String(source[key]) : DEFAULT_CONFIG[key];
  const { areas, errors } = parseAreas(
    typeof source.areas === 'string' ? source.areas : DEFAULT_CONFIG.areas,
  );
  const hostText = typeof source.host === 'string' ? source.host.trim() : '';
  const host = parseHost(hostText);
  return {
    host,
    invalidHost: hostText !== '' && host === '',
    port: parsePort(source.port ?? DEFAULT_CONFIG.port),
    areas,
    areaErrors: errors,
    fade: Number(pick('fade', FADES)),
    refreshMinutes: Number(pick('refresh_minutes', REFRESH_MINUTES)),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
