// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device built from a realistic
// configuration (lights, named channels, relays, presets, a blind) — in every
// feature-name language.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const AREAS =
  '1 Living room | channels 1-4, 5=Floor lamp | presets 1=Day, 2=Evening, 3=Night, 4=Off ; ' +
  '2 Kitchen | switches 1, 2 | channels 3 ; 3 ; 4 Hall | presets 1, 2, 9=Party | fade 0 ; ' +
  '5 Office blind | cover ; 6 Patio | cover 3, 4, 5 | channels 2';

const scenarios = [
  { label: 'default configuration (French names)', config: { language: undefined } },
  { label: 'English names', config: { language: 'en' } },
  { label: 'German names', config: { language: 'de' } },
  { label: 'Spanish names', config: { language: 'es' } },
];

for (const scenario of scenarios) {
  test(`every published device follows the Gladys rules (${scenario.label})`, async (t) => {
    const world = await createWorld({ config: { areas: AREAS, ...scenario.config } });
    t.after(() => world.stop());
    const devices = world.fake.discoveredDevices;
    assert.equal(devices.length, 15, 'six areas, nine channels');

    const deviceIds = new Set();
    for (const device of devices) {
      const where = `${device.name}`;
      assert.ok(!deviceIds.has(device.external_id), `${where}: duplicate device external_id`);
      deviceIds.add(device.external_id);

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const externalIds = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
        }
        // The core refuses a blank, padded or duplicated option value.
        if (feature.supported_options !== undefined) {
          const values = feature.supported_options.map((option) => String(option.value));
          assert.equal(new Set(values).size, values.length, `${at}: duplicate option values`);
          for (const option of feature.supported_options) {
            assert.ok(
              typeof option.value === 'string' &&
                option.value === option.value.trim() &&
                option.value,
              `${at}: option value "${option.value}"`,
            );
            assert.ok(option.label?.trim(), `${at}: option without label`);
          }
        }

        assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
        externalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}

test('the blind follows COVER_STATE: open 1, stop 0, close -1', async (t) => {
  const world = await createWorld({ config: { areas: '5 Blind | cover' } });
  t.after(() => world.stop());
  const [blind] = world.fake.discoveredDevices;
  assert.deepEqual(
    blind.features.map((f) => [f.category, f.type, f.min, f.max]),
    [['shutter', 'state', -1, 1]],
  );
});
