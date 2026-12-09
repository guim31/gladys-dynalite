// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake Dynalite gateway on
// 127.0.0.1, and the integration wired on top through registerHandlers. The
// periodic refresh is off unless asked; delays are short.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FakePdeg, SAMPLE_AREAS, sampleBus } from './fakePdeg.js';

process.env.LOG_LEVEL ??= 'silent';

export const FAST_GATEWAY = {
  messageDelayMs: 0,
  retryMinMs: 10,
  retryMaxMs: 40,
  connectTimeoutMs: 500,
};
export const FAST_BRIDGE = {
  refreshDelayMs: 5,
  checkConnectMs: 300,
  checkAnswerMs: 80,
  widgetRefreshMs: 0,
};

/** Waits until `predicate()` is true (or throws after `timeout` ms). */
export async function until(predicate, timeout = 2000, what = 'condition') {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > timeout) {
      throw new Error(`timed out waiting for ${typeof what === 'function' ? what() : what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} [options]
 * @param {object} [options.bus] the fake bus (sampleBus() by default)
 * @param {object} [options.config] raw integration config, merged over host/port/areas
 * @param {object} [options.pdeg] FakePdeg options
 * @param {boolean} [options.gateway] whether a gateway listens at all
 */
export async function createWorld({
  bus = sampleBus(),
  config = {},
  pdeg: pdegOptions = {},
  gateway = true,
  timings = {},
  now,
  created = false,
} = {}) {
  const pdeg = gateway ? await new FakePdeg(bus, pdegOptions).listen() : null;
  // A closed port for the "no gateway" case: listen, note the port, close.
  let port = pdeg?.port;
  if (!pdeg) {
    const spare = await new FakePdeg({}).listen();
    port = spare.port;
    await spare.close();
  }
  const gladys = createFakeGladys({
    config: { host: '127.0.0.1', port, areas: SAMPLE_AREAS, language: 'en', ...config },
  });
  const app = registerHandlers(gladys, {
    timers: false,
    timings: { ...FAST_BRIDGE, ...timings },
    gatewayTimings: FAST_GATEWAY,
    now,
  });
  const frames = [];
  app.gateway.on('frame', (frame) => frames.push(frame));
  await gladys.connect();
  const world = {
    frames,
    gladys,
    fake: gladys.fake,
    pdeg,
    app,
    bridge: app.bridge,
    async stop() {
      app.stop();
      await pdeg?.close();
    },
  };
  if (created) {
    await createAll(world);
  }
  return world;
}

/** The user adds every discovered device in Gladys. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

export const featureId = (world, type, platformId, key) =>
  world.gladys.externalIds(type, platformId).feature(key);

export const lastState = (world, type, platformId, key) =>
  world.fake.lastState(featureId(world, type, platformId, key));

/** Waits for the gateway connection and the first answers of the bus. */
export async function connected(world) {
  await until(() => world.app.gateway.connected, 2000, 'the gateway connection');
}
