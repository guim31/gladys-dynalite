import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseAreas } from '../src/config.js';

test('defaults: no gateway, no area, 2 s fade, refresh every 15 minutes, French names', () => {
  const config = normalizeConfig({});
  assert.deepEqual(
    { ...config, areas: config.areas.length },
    {
      host: '',
      invalidHost: false,
      port: 12345,
      areas: 0,
      areaErrors: [],
      fade: 2,
      refreshMinutes: 15,
      language: 'fr',
    },
  );
  assert.equal(DEFAULT_CONFIG.port, 12345);
});

test('the areas syntax: names, ranges, named channels, switches, presets, fade, cover', () => {
  const { areas, errors } = parseAreas(
    '1 Living room | channels 1-2, 3=Floor lamp | presets 1=Day, 2=Evening, 4=Off | fade 1,5 ;\n' +
      '2 Kitchen | switches 5 | channels 6 ; 5 Office blind | cover ; 7 | cover 3, 5, 6',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(areas[0], {
    number: 1,
    name: 'Living room',
    channels: [
      { number: 1, name: '', kind: 'light' },
      { number: 2, name: '', kind: 'light' },
      { number: 3, name: 'Floor lamp', kind: 'light' },
    ],
    presets: [
      { number: 1, name: 'Day' },
      { number: 2, name: 'Evening' },
      { number: 4, name: 'Off' },
    ],
    fade: 1.5,
    cover: null,
  });
  assert.deepEqual(
    areas[1].channels.map((c) => [c.number, c.kind]),
    [
      [5, 'switch'],
      [6, 'light'],
    ],
  );
  assert.deepEqual(areas[2].cover, { open: 1, close: 2, stop: 4 });
  assert.deepEqual(areas[3], {
    number: 7,
    name: '',
    channels: [],
    presets: null,
    fade: null,
    cover: { open: 3, close: 5, stop: 6 },
  });
});

test('mistakes are listed, the rest is kept', () => {
  const { areas, errors } = parseAreas(
    'Salon | channels 1 ; 300 Big ; 3 Hall | channels 0, 2, 9-4 | colour red | fade x | cover 1, 1, 2 ; 3 Again',
  );
  assert.deepEqual(
    areas.map((a) => [a.number, a.channels.map((c) => c.number), a.fade, a.cover]),
    [[3, [2], null, null]],
  );
  assert.equal(errors.length, 8, errors.join('\n'));
  assert.match(errors.join('\n'), /must start with its number/);
  assert.match(errors.join('\n'), /area 300/);
  assert.match(errors.join('\n'), /unknown part "colour red"/);
  assert.match(errors.join('\n'), /described twice/);
});

test('host, port and lists are normalized; unknown choices fall back to the defaults', () => {
  const config = normalizeConfig({
    host: ' 192.0.2.10 ',
    port: '70000',
    fade: '0.5',
    refresh_minutes: '7',
    language: 'it',
  });
  assert.equal(config.host, '192.0.2.10');
  assert.equal(config.port, 12345);
  assert.equal(config.fade, 0.5);
  assert.equal(config.refreshMinutes, 15);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ host: 'pdeg.home.lan' }).host, 'pdeg.home.lan');
  const invalid = normalizeConfig({ host: 'http://192.0.2.10/' });
  assert.equal(invalid.host, '');
  assert.equal(invalid.invalidHost, true);
});
