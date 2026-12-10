// -----------------------------------------------------------------------------
// The Gladys devices built from the configured areas:
//
//   area     (one per area without cover)  text/select      preset of the area
//   cover    (one per area with cover)     shutter/state    open, close, stop
//   channel  (one per light channel)       light/binary + light/brightness
//   channel  (one per relay channel)       switch/binary
//
// The ids carry the area and channel numbers, what DyNet addresses: they stay
// the same when the gateway moves or a name changes. Every device is
// published with should_poll: false: the bus pushes its changes, and the
// bridge asks for the levels again by its own timer.
// -----------------------------------------------------------------------------

import { NAMES } from './texts.js';

export const MODEL = 'Philips Dynalite';
export const SHUTTER = { OPEN: 1, STOP: 0, CLOSE: -1 }; // COVER_STATE of the core

export const areaIds = (gladys, area) => gladys.externalIds('area', String(area));
export const coverIds = (gladys, area) => gladys.externalIds('cover', String(area));
export const channelIds = (gladys, area, channel) =>
  gladys.externalIds('channel', `${area}-${channel}`);

// The Dynalite factory convention: preset 1 is full on, preset 4 is off.
export function areaPresets(area, language) {
  const names = NAMES[language];
  const presets = area.presets ?? [
    { number: 1, name: names.on },
    { number: 2, name: '' },
    { number: 3, name: '' },
    { number: 4, name: names.off },
  ];
  return presets.map(({ number, name }) => ({
    number,
    name: name || names.presetOption(number),
  }));
}

export const areaName = (area, language) => area.name || NAMES[language].area(area.number);

export function channelName(area, channel, language) {
  if (channel.name) {
    return area.name ? `${area.name} – ${channel.name}` : channel.name;
  }
  return `${areaName(area, language)} – ${NAMES[language].channel(channel.number)}`;
}

function feature(ids, key, values) {
  return {
    external_id: ids.feature(key),
    selector: ids.feature(key),
    read_only: false,
    has_feedback: true,
    keep_history: true,
    ...values,
  };
}

function device(ids, name, params, features) {
  return {
    name,
    external_id: ids.device,
    selector: ids.device,
    model: MODEL,
    should_poll: false,
    params,
    features,
  };
}

/** Every device of the configuration. */
export function buildDevices(gladys, config) {
  const names = NAMES[config.language];
  const devices = [];
  for (const area of config.areas) {
    const params = [{ name: 'area', value: String(area.number) }];
    if (area.cover) {
      const ids = coverIds(gladys, area.number);
      devices.push(
        device(ids, areaName(area, config.language), params, [
          feature(ids, 'state', {
            name: names.cover,
            category: 'shutter',
            type: 'state',
            min: -1,
            max: 1,
          }),
        ]),
      );
    } else {
      const ids = areaIds(gladys, area.number);
      devices.push(
        device(ids, areaName(area, config.language), params, [
          feature(ids, 'preset', {
            name: names.preset,
            category: 'text',
            type: 'select',
            min: 0,
            max: 0,
            keep_history: false,
            supported_options: areaPresets(area, config.language).map((preset, index) => ({
              value: String(preset.number),
              label: preset.name,
              sort_order: index,
            })),
          }),
        ]),
      );
    }
    for (const channel of area.channels) {
      const ids = channelIds(gladys, area.number, channel.number);
      const channelParams = [...params, { name: 'channel', value: String(channel.number) }];
      const name = channelName(area, channel, config.language);
      if (channel.kind === 'switch') {
        devices.push(
          device(ids, name, channelParams, [
            feature(ids, 'switch', {
              name: names.switch,
              category: 'switch',
              type: 'binary',
              min: 0,
              max: 1,
            }),
          ]),
        );
      } else {
        devices.push(
          device(ids, name, channelParams, [
            feature(ids, 'light', {
              name: names.light,
              category: 'light',
              type: 'binary',
              min: 0,
              max: 1,
            }),
            feature(ids, 'brightness', {
              name: names.brightness,
              category: 'light',
              type: 'brightness',
              min: 0,
              max: 100,
              unit: 'percent',
            }),
          ]),
        );
      }
    }
  }
  return devices;
}
