// -----------------------------------------------------------------------------
// The "Test the connection" action, the scene action and the widget: a real
// success is green (resolved), every failure red (thrown with a message in the
// four languages).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { buildDevices } from '../src/devices.js';
import * as dynet from '../src/dynet.js';
import { connected, createWorld, lastState, until } from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];
const assertFailure = (ack) => {
  assert.equal(ack.success, false);
  for (const lang of LANGS) {
    assert.equal(typeof ack.error[lang], 'string', `error.${lang}`);
  }
};

test('check: areas answered, areas seen on the bus, mistakes of the areas field', async (t) => {
  const world = await createWorld({
    config: { areas: '1 Living room | channels 1 ; 2 Kitchen ; 9 Ghost ; x' },
  });
  t.after(() => world.stop());
  await connected(world);
  world.pdeg.broadcast(dynet.selectPreset(42, 1));
  await until(() => world.bridge.seen.has(42));
  const ack = await world.fake.action('check', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /^Connected to 127\.0\.0\.1:\d+\. 2 of 3 areas answered\./);
  assert.match(ack.data.message.en, /Seen on the bus: areas 1, 2, 42\. Not described: 42\./);
  assert.match(
    ack.data.message.fr,
    /Ignoré dans les zones : "x": the area must start with its number\./,
  );
  for (const lang of LANGS) {
    assert.ok(ack.data.message[lang].length > 20);
  }
});

test('check: no gateway configured, or a gateway that does not answer, is red', async (t) => {
  const none = await createWorld({ config: { host: '' } });
  t.after(() => none.stop());
  assertFailure(await none.fake.action('check', {}));
  assert.equal(none.fake.connectionStatus.connected, false);
  assert.match(none.fake.connectionStatus.message.fr, /Saisissez l'adresse/);

  const down = await createWorld({ gateway: false });
  t.after(() => down.stop());
  const ack = await down.fake.action('check', {});
  assertFailure(ack);
  assert.match(ack.error.en, /No answer from the Dynalite gateway at 127\.0\.0\.1:\d+/);
});

test('check: areas that never answer, on a silent bus, are red', async (t) => {
  const world = await createWorld({ pdeg: { answers: false } });
  t.after(() => world.stop());
  await connected(world);
  const ack = await world.fake.action('check', {});
  assertFailure(ack);
  assert.match(ack.error.fr, /aucune zone n'a répondu/);
});

test('scene action: a preset with the fade of the scene; failures are red', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  const area = world.gladys.externalIds('area', '1').device;
  const ack = await world.fake.sceneAction('select_preset', { device: area, preset: 3, fade: 600 });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, { preset: 3 });
  await until(() => world.pdeg.received.some((f) => f.type === 'preset'));
  const sent = world.pdeg.received.find((f) => f.type === 'preset');
  assert.deepEqual([sent.area, sent.preset, Math.round(sent.fade)], [1, 3, 600]);
  assert.equal(lastState(world, 'area', '1', 'preset'), '3');
  // No fade: the area's (1.5 s).
  await world.fake.sceneAction('select_preset', { device: area, preset: 4 });
  await until(() => world.pdeg.received.filter((f) => f.type === 'preset').length === 2);
  assert.ok(Math.abs(world.pdeg.received.filter((f) => f.type === 'preset')[1].fade - 1.5) < 0.02);

  const channel = world.gladys.externalIds('channel', '1-1').device;
  assertFailure(await world.fake.sceneAction('select_preset', { device: channel, preset: 1 }));
  assertFailure(await world.fake.sceneAction('select_preset', { device: area, preset: 0 }));
  assertFailure(
    await world.fake.sceneAction('select_preset', { device: area, preset: 1, fade: 5000 }),
  );
  world.app.gateway.stop();
  assertFailure(await world.fake.sceneAction('select_preset', { device: area, preset: 1 }));
  // Nothing of this is a trigger.
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('widget: preset buttons with the current one marked, live channel tiles', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  await until(() => lastState(world, 'area', '1', 'preset') === '4');
  const settings = { device: world.gladys.externalIds('area', '1').device };
  const ack = await world.fake.widgetGet('area_presets', { settings, language: 'fr' });
  assert.equal(ack.success, true);
  const { content } = ack.data;
  assert.deepEqual(validateWidgetContent(content), []);
  const buttons = content.components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((b) => [b.label, b.icon, b.action.key]),
    [
      ['Day', 'circle', 'preset_1'],
      ['Evening', 'circle', 'preset_2'],
      ['Night', 'circle', 'preset_3'],
      ['Off', 'check-circle', 'preset_4'],
    ],
  );
  // The tiles are bound to features that exist.
  const ids = new Set(
    buildDevices(world.gladys, world.bridge.config).flatMap((d) =>
      d.features.map((f) => f.external_id),
    ),
  );
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.equal(tiles.length, 3);
  for (const tile of tiles) {
    assert.ok(ids.has(tile.device_feature), tile.device_feature);
  }

  const chosen = await world.fake.widgetGet('area_presets', {
    settings: { ...settings, presets: '2, 9', show_channels: false },
    language: 'en',
  });
  assert.deepEqual(
    chosen.data.content.components.filter((c) => c.type === 'button').map((b) => b.label),
    ['Evening', 'Preset 9'],
  );
  assert.equal(chosen.data.content.components.filter((c) => c.type === 'value').length, 0);

  const tap = await world.fake.widgetAction(
    'area_presets',
    'preset_2',
    { preset: 2 },
    { settings },
  );
  assert.equal(tap.success, true);
  assert.equal((tap.data.message ?? tap.data).fr, 'Evening sélectionné');
  await until(() => world.pdeg.bus[1].preset === 2);

  const empty = await world.fake.widgetGet('area_presets', { settings: {}, language: 'de' });
  assert.match(empty.data.content.components[0].text, /Wähle einen Dynalite-Bereich/);
  assertFailure(
    await world.fake.widgetAction('area_presets', 'preset_1', { preset: 1 }, { settings: {} }),
  );
  world.app.gateway.stop();
  const offline = await world.fake.widgetGet('area_presets', { settings, language: 'en' });
  assert.deepEqual(validateWidgetContent(offline.data.content), []);
  assert.ok(offline.data.content.components.some((c) => c.type === 'status'));
  assertFailure(
    await world.fake.widgetAction('area_presets', 'preset_1', { preset: 1 }, { settings }),
  );
});

test('a preset change asks Gladys to refresh the widget', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  const before = world.fake.widgetRefreshes.length;
  world.pdeg.press(1, 2);
  await until(() => world.fake.widgetRefreshes.length > before);
});
