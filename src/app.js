// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake) and
// returns the bridge, so index.js stays a few lines and the tests drive the
// very same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { Bridge, WIDGET_KEY } from './bridge.js';
import { normalizeConfig } from './config.js';
import { Gateway } from './gateway.js';
import { SCENE_ACTIONS } from './scenes.js';
import { INIT_FAILED } from './texts.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'dynalite-app' });

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: gateway, timers, timings, now
 */
export function registerHandlers(gladys, options = {}) {
  const gateway = options.gateway ?? new Gateway({ timings: options.gatewayTimings });
  const bridge = new Bridge({
    gladys,
    gateway,
    timers: options.timers ?? true,
    timings: options.timings,
    now: options.now,
  });

  // Resolved once the bridge has started; every handler waits for it, so a
  // command arriving during the start is not lost.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let started = false;
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      if (started) {
        // A reconnection (Gladys restarted): re-send what Gladys may have lost.
        await bridge.resync();
        return;
      }
      started = true;
      await bridge.start(normalizeConfig(await gladys.getConfig()));
    } catch (err) {
      logger.error('Initialization failed', err);
      await gladys.setConnectionStatus(false, INIT_FAILED).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.onScanRequest(
    whenReady(async () => {
      await bridge.resync();
      bridge.refreshAll();
    }),
  );

  gladys.onSetValue(whenReady((device, feature, value) => bridge.setValue(device, feature, value)));

  // The devices are published with should_poll: false (the bus pushes, the
  // bridge asks by its own timer); this only serves a Gladys that would poll.
  gladys.onPoll(
    whenReady(async (device) => {
      const area = device?.params?.find?.((param) => param.name === 'area')?.value;
      if (area !== undefined) {
        bridge.refreshArea(Number(area), true);
      }
    }),
  );

  gladys.onDeviceCreated(whenReady((device) => bridge.onDeviceCreated(device)));
  const nudge = whenReady(() => bridge.refreshWidget());
  gladys.onDeviceUpdated(nudge);
  gladys.onDeviceDeleted(nudge);

  gladys.onConfigUpdated(
    whenReady(async (newConfig) => {
      logger.info('Configuration updated');
      await bridge.reconfigure(normalizeConfig(newConfig));
    }),
  );

  gladys.onAction(
    'check',
    whenReady(() => bridge.check()),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(
      key,
      whenReady((fields) => handler(bridge, { fields })),
    );
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(
      key,
      whenReady((request) => widget.get(bridge, request)),
    );
    gladys.onWidgetAction(
      key,
      whenReady((actionKey, params, context = {}) =>
        widget.action(bridge, { actionKey, params, ...context }),
      ),
    );
  }

  return { bridge, gateway, ready, stop: () => bridge.stop(), WIDGET_KEY };
}
