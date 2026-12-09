// -----------------------------------------------------------------------------
// What the container writes at the default level (info): the life of the
// gateway connection and the user's commands, never one line per frame or
// state, a repeated failure once.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dynet from '../src/dynet.js';
import { connected, createWorld, lastState, pause, until } from './helpers/world.js';

/** Everything written on stdout and stderr while `fn` runs, at `level`. */
async function capture(t, fn, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  // Only the log lines (they start with their timestamp): the test runner
  // reports through stdout too.
  const original = { stdout: process.stdout.write, stderr: process.stderr.write };
  const writer = (stream) =>
    function write(chunk, ...rest) {
      if (/^\[\d{4}-/.test(String(chunk))) {
        lines.push(...String(chunk).split('\n').filter(Boolean));
        return true;
      }
      return original[stream].call(this, chunk, ...rest);
    };
  const stdout = t.mock.method(process.stdout, 'write', writer('stdout'));
  const stderr = t.mock.method(process.stderr, 'write', writer('stderr'));
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = previous;
  }
  return lines;
}

test('logs: the bus pushing presets and levels, and the refreshes, write nothing at info', async (t) => {
  let world;
  const start = await capture(t, async () => {
    world = await createWorld({ created: true });
    await connected(world);
  });
  t.after(() => world.stop());
  assert.ok(
    start.some((line) => /Connected to the Dynalite gateway/.test(line)),
    start.join('\n'),
  );

  const lines = await capture(t, async () => {
    world.pdeg.press(1, 2);
    world.pdeg.bus[1].levels[3] = 70;
    world.pdeg.broadcast(dynet.setChannelLevel(1, 3, 70));
    await until(() => lastState(world, 'channel', '1-3', 'brightness') === 70, 2000, 'level 70');
    await pause(30);
    world.bridge.refreshAll();
    await pause(50);
  });
  assert.deepEqual(lines, []);
});

test('logs: a gateway that stays down writes one line, and one when it is back', async (t) => {
  let world;
  const lines = await capture(t, async () => {
    world = await createWorld();
    await connected(world);
    const { port } = world.pdeg;
    await world.pdeg.close();
    await pause(200); // several reconnection attempts
    // The gateway is back on the same port.
    world.pdeg.server.listen(port, '127.0.0.1');
    await until(() => world.app.gateway.connected, 3000, 'the reconnection');
  });
  t.after(() => world.stop());
  const lost = lines.filter((line) => /lost|does not answer/.test(line));
  assert.equal(lost.length, 1, lines.join('\n'));
  assert.equal(lines.filter((line) => /connected again/.test(line)).length, 1, lines.join('\n'));
});

test('logs: a command from Gladys is one line', async (t) => {
  const world = await createWorld({ created: true });
  t.after(() => world.stop());
  await connected(world);
  const lines = await capture(t, async () => {
    await world.fake.setValue(
      {},
      { external_id: world.gladys.externalIds('channel', '1-1').feature('brightness') },
      50,
    );
  });
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /\[INFO\].*brightness of area 1 channel 1 → 50/);
});
