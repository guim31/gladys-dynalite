// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// Choosing a preset is already a Gladys scene action on the area selector;
// `select_preset` adds what the selector cannot: a fade chosen in the scene
// (a 20-minute wake-up, a slow evening dim), and any preset number, even one
// the selector does not list.
//
// The trigger (`preset_selected`) is fired by the bridge for what happens on
// the bus, never for a preset Gladys sent: a scene bound to it would loop.
// -----------------------------------------------------------------------------

import { parseDecimal } from './config.js';
import { ActionFailure, FAILURE } from './texts.js';

/** The area number of an area device external id (`…:area:<n>`), or null. */
export function areaOfDevice(externalId) {
  const match = typeof externalId === 'string' ? externalId.match(/:area:(\d+)$/) : null;
  return match ? Number(match[1]) : null;
}

/** An optional fade typed in a scene: a number, a decimal text or nothing. */
export function parseFade(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  const fade = typeof raw === 'number' ? raw : parseDecimal(raw);
  if (!Number.isFinite(fade)) {
    throw new ActionFailure(FAILURE.badFade);
  }
  return fade;
}

export const SCENE_ACTIONS = {
  async select_preset(bridge, { fields = {} }) {
    const area = areaOfDevice(fields.device);
    if (area === null || !bridge.areas.has(area)) {
      throw new ActionFailure(FAILURE.notArea);
    }
    const preset = Number(fields.preset);
    await bridge.selectPreset(area, preset, parseFade(fields.fade) ?? bridge.areaFade(area));
    return { preset };
  },
};
