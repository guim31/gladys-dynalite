// -----------------------------------------------------------------------------
// The integration against a fake Dynalite gateway speaking real DyNet frames
// on 127.0.0.1 (test/helpers/fakePdeg.js) and the SDK's fake Gladys: states
// asked at connection, commands sent as frames, the bus pushing its changes,
// the scene trigger, a gateway reboot.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dynet from '../src/dynet.js';
import { connected, createWorld, featureId, lastState, pause, until } from './helpers/world.js';

const feature = (world, type, id, key) => ({ external_id: featureId(world, type, id, key) });

test('at connection: the devices, then the preset and every level asked to the bus', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  assert.deepEqual(
    world.fake.discoveredDevices.map((device) => device.name),
    [
      'Living room',
      'Living room – Channel 1',
      'Living room – Channel 2',
      'Living room – Floor lamp',
      'Kitchen',
      'Kitchen – Channel 5',
      'Office blind',
    ],
  );
  await until(() => lastState(world, 'channel', '2-5', 'switch') === 1, 2000, 'kitchen relay');
  await until(() => lastState(world, 'cover', '5', 'state') !== undefined, 2000, 'the blind');
  assert.equal(lastState(world, 'area', '1', 'preset'), '4');
  assert.equal(lastState(world, 'channel', '1-1', 'light'), 0);
  assert.equal(lastState(world, 'channel', '1-3', 'brightness'), 0);
  // Preset 1 of the kitchen is the default "On" of its selector.
  assert.equal(lastState(world, 'area', '2', 'preset'), '1');
  // The blind reported preset 2: closed (COVER_STATE.CLOSE).
  assert.equal(lastState(world, 'cover', '5', 'state'), -1);
  assert.equal(world.fake.connectionStatus.connected, true);
  // The answers to the requests are not triggers.
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('a preset chosen in Gladys goes out with the area fade, then the levels follow', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  const ack = await world.fake.setValue(
    { external_id: world.gladys.externalIds('area', '1').device },
    feature(world, 'area', '1', 'preset'),
    '2',
  );
  assert.equal(ack.success, true);
  await until(() => world.pdeg.received.some((frame) => frame.type === 'preset'));
  const sent = world.pdeg.received.find((frame) => frame.type === 'preset');
  assert.deepEqual([sent.area, sent.preset], [1, 2]);
  assert.ok(Math.abs(sent.fade - 1.5) < 0.02, 'the fade of the area (1,5 s)');
  await until(() => lastState(world, 'channel', '1-1', 'brightness') === 60, 2000, 'levels');
  await until(() => lastState(world, 'channel', '1-2', 'brightness') === 40, 2000, 'level 2');
  assert.equal(lastState(world, 'channel', '1-1', 'light'), 1);
  assert.equal(lastState(world, 'area', '1', 'preset'), '2');
  // Gladys sent it: no trigger, even if the bus repeats it.
  const seen = world.frames.length;
  world.pdeg.broadcast(dynet.selectPreset(1, 2, 1.5));
  await until(() => world.frames.length > seen, 2000, 'the echo');
  await pause(10);
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('lights: brightness, off, then on again at the last level; relays; blinds', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  const set = (type, id, key, value) =>
    world.fake.setValue({}, feature(world, type, id, key), value);

  assert.equal((await set('channel', '1-3', 'brightness', 35)).success, true);
  await until(() => world.pdeg.bus[1].levels[3] === 35, 2000, 'level 35 on the bus');
  assert.equal(lastState(world, 'channel', '1-3', 'light'), 1);
  await set('channel', '1-3', 'light', 0);
  await until(() => world.pdeg.bus[1].levels[3] === 0);
  assert.equal(lastState(world, 'channel', '1-3', 'brightness'), 0);
  await set('channel', '1-3', 'light', 1);
  await until(() => world.pdeg.bus[1].levels[3] === 35, 2000, 'the last level back');

  await set('channel', '2-5', 'switch', 0);
  await until(() => world.pdeg.bus[2].levels[5] === 0);
  assert.equal(lastState(world, 'channel', '2-5', 'switch'), 0);

  await set('cover', '5', 'state', 1);
  await set('cover', '5', 'state', 0);
  await set('cover', '5', 'state', -1);
  await until(
    () => world.pdeg.received.filter((f) => f.area === 5 && f.type === 'preset').length === 3,
  );
  assert.deepEqual(
    world.pdeg.received.filter((f) => f.area === 5 && f.type === 'preset').map((f) => f.preset),
    [1, 4, 2],
  );
  // The channel fade is the area's, capped by the 8 bits of the frame.
  const level = world.pdeg.raw.find((frame) => frame[3] >= 0x80 && frame[1] === 1);
  assert.equal(level[5], 75);
});

test('a wall panel: the preset, the levels after it, and the scene trigger', async (t) => {
  let clock = 1_000_000;
  const world = await createWorld({ created: true, now: () => clock });
  t.after(() => world.stop());
  await connected(world);
  await until(() => lastState(world, 'area', '1', 'preset') === '4', 2000, 'preset 4');
  world.pdeg.press(1, 1);
  await until(() => lastState(world, 'channel', '1-2', 'brightness') === 100, 2000, 'levels');
  assert.equal(lastState(world, 'area', '1', 'preset'), '1');
  assert.deepEqual(world.fake.sceneEvents, [
    {
      key: 'preset_selected',
      data: {
        device: world.gladys.externalIds('area', '1').device,
        area: 1,
        preset: 1,
        preset_name: 'Day',
      },
    },
  ]);
  // A panel repeating itself within a second: one trigger.
  const seen = world.frames.length;
  world.pdeg.press(1, 1);
  await until(() => world.frames.length > seen, 2000, 'the repeated frame');
  await pause(10);
  assert.equal(world.fake.sceneEvents.length, 1);
  clock += 5000;
  // An area Gladys does not know: still a trigger (a panel used as a button).
  world.pdeg.broadcast(dynet.linearPreset(42, 3, 1));
  await until(
    () => world.fake.sceneEvents.length === 2,
    2000,
    () => JSON.stringify(world.fake.sceneEvents),
  );
  assert.deepEqual(world.fake.sceneEvents[1].data, {
    device: null,
    area: 42,
    preset: 3,
    preset_name: null,
  });
  // The blind area: its open preset.
  world.pdeg.press(5, 1);
  await until(() => lastState(world, 'cover', '5', 'state') === 1, 2000, 'cover open');
});

test('a level set by another system, and an "off" that does not say the levels', async (t) => {
  const world = await createWorld({ created: true, pdeg: { chunked: true } });
  t.after(() => world.stop());
  await connected(world);
  world.pdeg.bus[1].levels[2] = 80;
  world.pdeg.broadcast(dynet.setChannelLevel(1, 2, 80, 0));
  await until(() => lastState(world, 'channel', '1-2', 'brightness') === 80);
  // "Recall off" (0x04): the bridge asks the levels again.
  world.pdeg.bus[1].levels[2] = 0;
  const off = [0x1c, 1, 0, 0x04, 0, 0, 0xff];
  off.push(dynet.checksum(off));
  world.pdeg.broadcast(Buffer.from(off));
  await until(
    () => lastState(world, 'channel', '1-2', 'brightness') === 0,
    2000,
    'level after off',
  );
});

test('a gateway reboot: disconnected status, commands refused in red, then everything again', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  world.pdeg.drop();
  await until(() => world.fake.connectionStatus.connected === false);
  assert.equal(typeof world.fake.connectionStatus.message.de, 'string');
  // While it is down, a command fails with a message in every language
  // (unless the reconnection already happened).
  world.app.gateway.stop();
  const ack = await world.fake.setValue({}, feature(world, 'channel', '1-1', 'light'), 1);
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, "La passerelle Dynalite n'est pas connectée.");
  world.app.gateway.start('127.0.0.1', world.pdeg.port);
  const before = world.pdeg.received.filter((f) => f.type === 'request').length;
  await until(() => world.fake.connectionStatus.connected === true);
  await until(() => world.pdeg.received.filter((f) => f.type === 'request').length > before);
});

test('onDeviceCreated publishes the known states of the device again', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await connected(world);
  await until(() => world.bridge.states.size >= 8, 2000, 'every state');
  const device = world.fake.discoveredDevices.find((d) => d.name === 'Living room – Floor lamp');
  const count = world.fake.states.length;
  await world.fake.deviceCreated(device);
  await until(() => world.fake.states.length > count);
  assert.deepEqual(
    world.fake.states
      .slice(count)
      .map((s) => s.device_feature_external_id)
      .sort(),
    device.features.map((f) => f.external_id).sort(),
  );
});

test('the periodic refresh asks every area again, by the bridge own timer', async (t) => {
  const world = await createWorld({ config: { refresh_minutes: '5' } });
  t.after(() => world.stop());
  await connected(world);
  await until(() => world.pdeg.received.length >= 7);
  const before = world.pdeg.received.length;
  // The timer is off in tests: run what it runs.
  world.bridge.refreshAll();
  await until(() => world.pdeg.received.length >= before + 7);
  assert.equal(world.bridge.config.refreshMinutes, 5);
});

test('heartbeat: unchanged states go again once 6 h old, by a timer of the bridge', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await connected(world);
  await until(() => world.bridge.states.size >= 8, 2000, 'every state');
  await pause(50);
  const count = world.fake.states.length;
  await world.bridge.heartbeat();
  assert.equal(world.fake.states.length, count, 'nothing is due yet');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6 * 60 * 60 * 1000 + 1000 });
  await world.bridge.heartbeat();
  t.mock.timers.reset();
  assert.equal(world.fake.states.length, count + world.bridge.states.size);
});
