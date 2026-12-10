// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRIGGER, WIDGET_KEY } from '../src/bridge.js';
import { DEFAULT_CONFIG, FADES, LANGUAGES, REFRESH_MINUTES } from '../src/config.js';
import { MAX_PRESET_FADE } from '../src/dynet.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { WIDGETS } from '../src/widgets.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

test('identity: name, image, cover, local transport, lighting', () => {
  assert.equal(manifest.name, 'Philips Dynalite');
  assert.equal(manifest.type, 'device');
  assert.match(manifest.docker_image, /^ghcr\.io\/guim31\/gladys-dynalite:/);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-dynalite/main/cover.png',
  );
  assert.deepEqual(manifest.transports, ['local']);
  assert.deepEqual(manifest.categories, ['lighting']);
});

test('version: package.json, manifest and image tag agree', () => {
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.docker_image.split(':').pop(), pkg.version);
});

test('Gladys 5.2.0 at least: the text/select preset selector', () => {
  // text/select was added to the core in 5.2.0 (widgets, triggers and scene
  // actions only need 5.1.0).
  const [major, minor] = minGladysVersion();
  assert.ok(major > 5 || (major === 5 && minor >= 2), manifest.gladys_version);
});

test('the configuration fields are the defaults of the code', () => {
  const fields = Object.fromEntries(
    manifest.config_schema.filter((f) => f.type !== 'section').map((f) => [f.key, f]),
  );
  assert.deepEqual(Object.keys(fields).sort(), Object.keys(DEFAULT_CONFIG).sort());
  for (const [key, field] of Object.entries(fields)) {
    if (field.default !== undefined) {
      assert.deepEqual(field.default, DEFAULT_CONFIG[key], key);
    }
  }
  assert.deepEqual(
    fields.fade.options.map((o) => o.value),
    FADES,
  );
  assert.deepEqual(
    fields.refresh_minutes.options.map((o) => o.value),
    REFRESH_MINUTES,
  );
  assert.deepEqual(
    fields.language.options.map((o) => o.value),
    LANGUAGES,
  );
  // Number fields: integer bounds and default (rendered without `step`).
  for (const field of manifest.config_schema.filter((f) => f.type === 'number')) {
    assert.ok(Number.isInteger(field.min) && Number.isInteger(field.default), field.key);
  }
});

test('the action has a handler and never requires a field', () => {
  assert.deepEqual(keysOf(manifest.actions), ['check']);
  for (const action of manifest.actions) {
    for (const field of action.fields ?? []) {
      assert.notEqual(field.required, true, `${action.key}.${field.key}`);
    }
  }
});

test('the trigger is the one the bridge fires, with its filters and variables', () => {
  assert.deepEqual(keysOf(manifest.scene_triggers), [TRIGGER]);
  const [trigger] = manifest.scene_triggers;
  const data = ['device', 'area', 'preset', 'preset_name'];
  for (const key of keysOf(trigger.fields)) {
    assert.ok(data.includes(key), `field "${key}" is in the event data`);
  }
  for (const key of keysOf(trigger.variables)) {
    assert.ok(data.includes(key), `variable "${key}" is in the event data`);
  }
});

test('the scene action and the widget have their handlers', () => {
  assert.deepEqual(keysOf(manifest.scene_actions), Object.keys(SCENE_ACTIONS));
  assert.deepEqual(keysOf(manifest.widgets), Object.keys(WIDGETS));
  assert.deepEqual(keysOf(manifest.widgets), [WIDGET_KEY]);
  const fade = manifest.scene_actions[0].fields.find((f) => f.key === 'fade');
  assert.equal(fade.max, MAX_PRESET_FADE);
  for (const widget of manifest.widgets) {
    assert.ok(widget.label.en.length <= 30);
    // Every optional block of the widget can be hidden.
    assert.ok(widget.settings.some((s) => s.key === 'show_channels' && s.type === 'boolean'));
  }
});
