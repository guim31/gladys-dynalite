// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): the presets of an area
// as buttons, one tap each, the current one marked by its icon (the
// `primary` style does not show in dark mode), and the channels of the area
// as live tiles.
// -----------------------------------------------------------------------------

import { WIDGET_KEY } from './bridge.js';
import { areaName, areaPresets, channelIds } from './devices.js';
import { LANGUAGES } from './config.js';
import { ActionFailure, FAILURE, NAMES, presetSelected } from './texts.js';
import { areaOfDevice } from './scenes.js';

export const TEXT = {
  pick: {
    en: 'Choose a Dynalite area in the settings of this widget.',
    fr: 'Choisissez une zone Dynalite dans les réglages de ce widget.',
    de: 'Wähle einen Dynalite-Bereich in den Einstellungen dieses Widgets.',
    es: 'Elija una zona Dynalite en los ajustes de este widget.',
  },
  gateway: {
    en: 'Gateway',
    fr: 'Passerelle',
    de: 'Gateway',
    es: 'Pasarela',
  },
  disconnected: {
    en: 'Not connected',
    fr: 'Non connectée',
    de: 'Nicht verbunden',
    es: 'No conectada',
  },
};

const MAX_BUTTONS = 4;
const MAX_TILES = 6;
const MAX_COMPONENTS = 8; // the core budget, applied before anything else

const lang = (language) => (LANGUAGES.includes(language) ? language : 'en');
const short = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The presets shown as buttons: the typed list, else the first four. */
export function widgetPresets(area, typed, language) {
  const presets = areaPresets(area, language);
  const numbers =
    typeof typed === 'string' && typed.trim()
      ? typed
          .split(/[\s,;]+/)
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 255)
      : presets.map((preset) => preset.number);
  const result = [];
  for (const number of numbers) {
    if (result.length < MAX_BUTTONS && !result.some((preset) => preset.number === number)) {
      result.push(
        presets.find((preset) => preset.number === number) ?? {
          number,
          name: NAMES[language].presetOption(number),
        },
      );
    }
  }
  return result;
}

function settingsArea(bridge, settings) {
  const number = areaOfDevice(settings?.device);
  return number === null ? null : (bridge.areas.get(number) ?? null);
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    get(bridge, { settings = {}, language } = {}) {
      const l = lang(language);
      const area = settingsArea(bridge, settings);
      if (!area || area.cover) {
        return { ttl_seconds: 300, components: [{ type: 'text', text: TEXT.pick[l] }] };
      }
      const named = bridge.gladys.devices?.find((device) => device.external_id === settings.device);
      const components = [
        {
          type: 'text',
          variant: 'heading',
          text: short(named?.name ?? areaName(area, bridge.config.language), 40),
        },
      ];
      const presets = widgetPresets(area, settings.presets, bridge.config.language);
      const offline = !bridge.gateway.connected;
      // What stays for the tiles once the heading, the status and the buttons are counted.
      const room = Math.min(MAX_TILES, MAX_COMPONENTS - 1 - presets.length - (offline ? 1 : 0));
      if (settings.show_channels !== false) {
        const created = new Set(
          (bridge.gladys.devices ?? []).flatMap((device) =>
            (device.features ?? []).map((feature) => feature.external_id),
          ),
        );
        for (const channel of area.channels) {
          const ids = channelIds(bridge.gladys, area.number, channel.number);
          const feature =
            channel.kind === 'switch' ? ids.feature('switch') : ids.feature('brightness');
          if (created.has(feature) && components.length - 1 < room) {
            const device = bridge.gladys.devices.find((entry) => entry.external_id === ids.device);
            components.push({
              type: 'value',
              label: short(device?.name ?? NAMES[l].channel(channel.number), 24),
              device_feature: feature,
            });
          }
        }
      }
      if (offline) {
        components.push({
          type: 'status',
          items: [{ label: TEXT.gateway[l], value: TEXT.disconnected[l], color: 'danger' }],
        });
      }
      const current = bridge.currentPreset(area.number);
      for (const preset of presets) {
        components.push({
          type: 'button',
          label: short(preset.name, 24),
          icon: preset.number === current ? 'check-circle' : 'circle',
          style: 'secondary',
          action: { key: `preset_${preset.number}`, params: { preset: preset.number } },
        });
      }
      return { ttl_seconds: 300, components };
    },

    async action(bridge, { params = {}, settings = {} }) {
      const area = settingsArea(bridge, settings);
      if (!area || area.cover) {
        throw new ActionFailure(FAILURE.notArea);
      }
      const preset = Number(params.preset);
      await bridge.selectPreset(area.number, preset);
      const name =
        areaPresets(area, bridge.config.language).find((entry) => entry.number === preset)?.name ??
        NAMES[bridge.config.language].presetOption(preset);
      return presetSelected(name);
    },
  },
};
