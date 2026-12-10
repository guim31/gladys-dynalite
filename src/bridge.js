// -----------------------------------------------------------------------------
// The bridge between the DyNet bus (through the gateway) and Gladys: it
// publishes the devices of the configured areas, turns the frames of the bus
// into states and scene events, and the commands of Gladys into frames.
//
// The bus pushes what happens on it (a preset chosen on a wall panel, a level
// set by another system). What it does not say (the levels after a preset,
// after an "off"), the bridge asks: right after the event, at each
// connection, and every `refresh_minutes`, which also keeps the states of
// Gladys recently dated.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { MAX_CHANNEL_FADE, MAX_PRESET_FADE, decode, hex } from './dynet.js';
import * as dynet from './dynet.js';
import { SHUTTER, areaIds, areaPresets, buildDevices, channelIds, coverIds } from './devices.js';
import { NotConnectedError } from './gateway.js';
import { ProblemLog } from './problems.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  FAILURE,
  checkMessage,
  noAnswerMessage,
  unreachableMessage,
} from './texts.js';

const logger = createLogger({ name: 'dynalite' });

export const TRIGGER = 'preset_selected';
export const WIDGET_KEY = 'area_presets';

export const DEFAULT_BRIDGE_TIMINGS = {
  refreshDelayMs: 300, // levels asked this long after a change, grouped
  echoMs: 3000, // a preset Gladys sent, seen again on the bus: not a trigger
  repeatMs: 1000, // a panel repeating the same preset: one trigger
  checkConnectMs: 5000,
  checkAnswerMs: 3000,
  widgetRefreshMs: 10000,
};

// Re-send an unchanged state this often: Gladys shows "no recent value" after
// 48 h. Its own timer, as the periodic refresh can be off and some areas never
// answer; the SDK's dedup sends only the states whose heartbeat is due.
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
const HEARTBEAT_CHECK_MS = 60 * 60 * 1000;

export class Bridge {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {import('./gateway.js').Gateway} options.gateway
   * @param {boolean} [options.timers] the periodic refresh (off in most tests)
   * @param {object} [options.timings]
   * @param {() => number} [options.now] the clock
   */
  constructor({ gladys, gateway, timers = true, timings = {}, now = () => Date.now() }) {
    this.gladys = gladys;
    this.gateway = gateway;
    this.timers = timers;
    this.timings = { ...DEFAULT_BRIDGE_TIMINGS, ...timings };
    this.now = now;
    this.problems = new ProblemLog(logger);
    this.config = null;
    this.areas = new Map(); // number → configured area
    this.features = new Map(); // feature external_id → { kind, area, channel }
    this.states = new Map(); // feature external_id → last known value (number or string)
    this.lastOn = new Map(); // "area-channel" → last level above 0
    this.seen = new Set(); // area numbers seen on the bus
    this.answered = null; // area numbers that reported a preset, during a check
    this.sent = new Map(); // "area:preset" → time Gladys selected it
    this.repeats = new Map(); // "area:preset" → time of the last trigger
    this.pending = new Map(); // area → refresh timer
    this.refreshTimer = null;
    this.heartbeatTimer = null;
    this.widgetTimer = null;
    this.lastWidgetRefresh = 0;

    gateway.on('connected', () => this.onConnected());
    gateway.on('disconnected', (error, wasConnected) => this.onDisconnected(error, wasConnected));
    gateway.on('frame', (frame) => {
      try {
        this.onFrame(frame);
      } catch (error) {
        // One odd frame must never stop the integration.
        logger.warn(`DyNet frame not handled: ${error.message}`);
      }
    });
  }

  // --- Life cycle ---------------------------------------------------------

  async start(config) {
    this.config = config;
    this.areas = new Map(config.areas.map((area) => [area.number, area]));
    this.indexFeatures();
    for (const error of config.areaErrors) {
      logger.warn(`Areas setting: ${error}`);
    }
    await this.gladys.publishDiscoveredDevices(buildDevices(this.gladys, config));
    if (this.timers) {
      this.heartbeatTimer = setInterval(() => this.heartbeat(), HEARTBEAT_CHECK_MS);
      this.heartbeatTimer.unref?.();
    }
    if (!config.host) {
      this.gateway.stop();
      await this.setStatus(
        false,
        config.invalidHost ? CONNECTION_TEXT.invalidHost : CONNECTION_TEXT.noHost,
      );
      logger.info('No Dynalite gateway configured yet');
      return;
    }
    logger.info(
      `Connecting to the Dynalite gateway ${config.host}:${config.port} (${config.areas.length} areas)`,
    );
    this.gateway.start(config.host, config.port);
    if (this.timers && config.refreshMinutes > 0) {
      this.refreshTimer = setInterval(() => this.refreshAll(), config.refreshMinutes * 60000);
      this.refreshTimer.unref?.();
    }
  }

  async reconfigure(config) {
    this.stopTimers();
    this.gateway.stop();
    this.problems.active.delete('gateway'); // a new address deserves its own line
    this.states.clear();
    this.gladys.forgetPublishedStates?.();
    await this.start(config);
  }

  /** Gladys restarted: publish the devices and the states again. */
  async resync() {
    await this.gladys.publishDiscoveredDevices(buildDevices(this.gladys, this.config));
    this.gladys.forgetPublishedStates?.();
    await this.publish([...this.states]);
    if (this.config.host) {
      await this.setStatus(
        this.gateway.connected,
        this.gateway.connected ? undefined : CONNECTION_TEXT.unreachable,
      );
    }
  }

  /** The known states again; the SDK keeps only those whose heartbeat is due. */
  heartbeat() {
    return this.publish([...this.states]);
  }

  stopTimers() {
    clearInterval(this.refreshTimer);
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.widgetTimer);
    this.refreshTimer = null;
    this.heartbeatTimer = null;
    this.widgetTimer = null;
    for (const timer of this.pending.values()) {
      clearTimeout(timer);
    }
    this.pending.clear();
  }

  stop() {
    this.stopTimers();
    this.gateway.stop();
  }

  indexFeatures() {
    this.features.clear();
    for (const area of this.config.areas) {
      if (area.cover) {
        this.features.set(coverIds(this.gladys, area.number).feature('state'), {
          kind: 'cover',
          area: area.number,
        });
      } else {
        this.features.set(areaIds(this.gladys, area.number).feature('preset'), {
          kind: 'preset',
          area: area.number,
        });
      }
      for (const channel of area.channels) {
        const ids = channelIds(this.gladys, area.number, channel.number);
        const target = { area: area.number, channel: channel.number };
        if (channel.kind === 'switch') {
          this.features.set(ids.feature('switch'), { kind: 'switch', ...target });
        } else {
          this.features.set(ids.feature('light'), { kind: 'light', ...target });
          this.features.set(ids.feature('brightness'), { kind: 'brightness', ...target });
        }
      }
    }
  }

  async setStatus(connected, message) {
    try {
      await this.gladys.setConnectionStatus(connected, message);
    } catch (error) {
      logger.debug(`Connection status not sent: ${error.message}`);
    }
  }

  onConnected() {
    if (!this.problems.recover('gateway', 'Dynalite gateway connected again')) {
      logger.info(`Connected to the Dynalite gateway ${this.config.host}:${this.config.port}`);
    }
    this.setStatus(true);
    this.refreshAll();
  }

  onDisconnected(error, wasConnected) {
    if (this.problems.active.has('gateway')) {
      // Still down: the first line said it, the attempts go to debug.
      logger.debug(`Dynalite gateway still unreachable (${error.message})`);
      return;
    }
    this.problems.fail(
      'gateway',
      wasConnected
        ? `Connection to the Dynalite gateway lost (${error.message}), reconnecting`
        : `The Dynalite gateway ${this.config.host}:${this.config.port} does not answer (${error.message}), retrying`,
    );
    this.setStatus(false, CONNECTION_TEXT.unreachable);
  }

  // --- States -------------------------------------------------------------

  /** Publishes [featureId, value] pairs; a string goes as text (the select). */
  async publish(entries) {
    if (entries.length === 0) {
      return;
    }
    for (const [id, value] of entries) {
      this.states.set(id, value);
    }
    const states = entries.map(([id, value]) =>
      typeof value === 'string'
        ? { device_feature_external_id: id, text: value }
        : { device_feature_external_id: id, state: value },
    );
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      this.problems.recover('publish', 'States reach Gladys again');
    } catch (error) {
      this.problems.fail('publish', `States not published: ${error.message}`);
    }
  }

  channelEntries(area, channel, level) {
    const configured = this.areas.get(area)?.channels.find((entry) => entry.number === channel);
    if (!configured) {
      return [];
    }
    if (level > 0) {
      this.lastOn.set(`${area}-${channel}`, level);
    }
    const ids = channelIds(this.gladys, area, channel);
    if (configured.kind === 'switch') {
      return [[ids.feature('switch'), level > 0 ? 1 : 0]];
    }
    return [
      [ids.feature('light'), level > 0 ? 1 : 0],
      [ids.feature('brightness'), level],
    ];
  }

  presetEntries(areaNumber, preset) {
    const area = this.areas.get(areaNumber);
    if (!area) {
      return [];
    }
    if (area.cover) {
      const state =
        preset === area.cover.open
          ? SHUTTER.OPEN
          : preset === area.cover.close
            ? SHUTTER.CLOSE
            : preset === area.cover.stop
              ? SHUTTER.STOP
              : null;
      return state === null ? [] : [[coverIds(this.gladys, areaNumber).feature('state'), state]];
    }
    // A preset outside the selector's options would show as an unknown value.
    const known = areaPresets(area, this.config.language).some((entry) => entry.number === preset);
    return known ? [[areaIds(this.gladys, areaNumber).feature('preset'), String(preset)]] : [];
  }

  /** The current preset of an area, as known, or null. */
  currentPreset(areaNumber) {
    const value = this.states.get(areaIds(this.gladys, areaNumber).feature('preset'));
    return value === undefined ? null : Number(value);
  }

  // --- The bus --------------------------------------------------------------

  onFrame(frame) {
    const event = decode(frame);
    logger.debug(`DyNet ${hex(frame)} → ${event ? JSON.stringify(event) : 'ignored'}`);
    if (!event) {
      return;
    }
    if (event.area) {
      this.seen.add(event.area);
    }
    switch (event.type) {
      case 'preset':
        this.onPreset(event);
        break;
      case 'level':
        this.publish(this.channelEntries(event.area, event.channel, event.level));
        break;
      case 'stop':
        this.scheduleRefresh(event.area, false);
        break;
      case 'area':
        this.scheduleRefresh(event.area, true);
        break;
      case 'all':
        for (const area of this.areas.keys()) {
          this.scheduleRefresh(area, true);
        }
        break;
      default:
        break;
    }
  }

  onPreset({ area, preset, report }) {
    this.answered?.add(area);
    this.publish(this.presetEntries(area, preset));
    if (this.areas.has(area)) {
      this.refreshWidget();
    }
    if (report) {
      return; // an answer to a request, not something that happened
    }
    this.scheduleRefresh(area, false);
    const key = `${area}:${preset}`;
    const now = this.now();
    if (now - (this.sent.get(key) ?? -Infinity) < this.timings.echoMs) {
      return; // Gladys sent it: a scene bound to the trigger would loop
    }
    if (now - (this.repeats.get(key) ?? -Infinity) < this.timings.repeatMs) {
      return;
    }
    this.repeats.set(key, now);
    if (this.repeats.size > 512) {
      this.repeats.clear();
    }
    this.fireTrigger(area, preset);
  }

  fireTrigger(areaNumber, preset) {
    const area = this.areas.get(areaNumber);
    const name =
      area && !area.cover
        ? (areaPresets(area, this.config.language).find((entry) => entry.number === preset)?.name ??
          null)
        : null;
    let device = null;
    if (area) {
      device = area.cover
        ? coverIds(this.gladys, areaNumber).device
        : areaIds(this.gladys, areaNumber).device;
    }
    this.gladys
      .publishSceneEvent(TRIGGER, { device, area: areaNumber, preset, preset_name: name })
      .catch((error) => logger.warn(`Scene trigger not sent: ${error.message}`));
  }

  /** Asks for the levels (and the preset) of an area, a little later, once. */
  scheduleRefresh(areaNumber, withPreset) {
    if (!this.areas.has(areaNumber) || this.pending.has(areaNumber)) {
      return;
    }
    const timer = setTimeout(() => {
      this.pending.delete(areaNumber);
      this.refreshArea(areaNumber, withPreset);
    }, this.timings.refreshDelayMs);
    timer.unref?.();
    this.pending.set(areaNumber, timer);
  }

  refreshArea(areaNumber, withPreset = true) {
    const area = this.areas.get(areaNumber);
    if (!area || !this.gateway.connected) {
      return;
    }
    if (withPreset) {
      const query = area.channels[0]?.number ?? 1;
      this.gateway.send(dynet.requestPreset(area.number, query), { request: true });
    }
    for (const channel of area.channels) {
      this.gateway.send(dynet.requestChannelLevel(area.number, channel.number), { request: true });
    }
  }

  refreshAll() {
    for (const area of this.areas.keys()) {
      this.refreshArea(area, true);
    }
  }

  refreshWidget() {
    if (this.widgetTimer) {
      return;
    }
    const wait = this.lastWidgetRefresh + this.timings.widgetRefreshMs - this.now();
    const run = () => {
      this.widgetTimer = null;
      this.lastWidgetRefresh = this.now();
      try {
        this.gladys.requestWidgetRefresh(WIDGET_KEY);
      } catch (error) {
        logger.debug(`Widget refresh not requested: ${error.message}`);
      }
    };
    if (wait <= 0) {
      run();
      return;
    }
    this.widgetTimer = setTimeout(run, wait);
    this.widgetTimer.unref?.();
  }

  // --- Commands from Gladys ---------------------------------------------------

  async command(frame) {
    try {
      await this.gateway.send(frame);
    } catch (error) {
      if (error instanceof NotConnectedError) {
        throw new ActionFailure(FAILURE.notConnected);
      }
      throw error;
    }
  }

  areaFade(areaNumber) {
    return this.areas.get(areaNumber)?.fade ?? this.config.fade;
  }

  /** Selects a preset; `fade` in seconds, the area's when absent. */
  async selectPreset(areaNumber, preset, fade = this.areaFade(areaNumber)) {
    if (!Number.isInteger(preset) || preset < 1 || preset > dynet.MAX_PRESET) {
      throw new ActionFailure(FAILURE.badPreset);
    }
    if (!(fade >= 0 && fade <= MAX_PRESET_FADE)) {
      throw new ActionFailure(FAILURE.badFade);
    }
    this.sent.set(`${areaNumber}:${preset}`, this.now());
    await this.command(dynet.selectPreset(areaNumber, preset, fade));
    await this.publish(this.presetEntries(areaNumber, preset));
    this.refreshWidget();
    // The levels the preset sets are the area's own business: ask them.
    this.scheduleRefresh(areaNumber, false);
  }

  async setChannel(areaNumber, channel, level) {
    const fade = Math.min(MAX_CHANNEL_FADE, this.areaFade(areaNumber));
    await this.command(dynet.setChannelLevel(areaNumber, channel, level, fade));
    await this.publish(this.channelEntries(areaNumber, channel, level));
  }

  async setValue(device, feature, value) {
    const target = this.features.get(feature?.external_id);
    if (!target) {
      throw new Error(`Unknown feature ${feature?.external_id}`);
    }
    const { kind, area, channel } = target;
    logger.info(
      `Command: ${kind} of area ${area}${channel ? ` channel ${channel}` : ''} → ${value}`,
    );
    switch (kind) {
      case 'preset':
        return this.selectPreset(area, Number(value));
      case 'cover': {
        const { open, close, stop } = this.areas.get(area).cover;
        const number = Number(value);
        const preset = number === SHUTTER.OPEN ? open : number === SHUTTER.CLOSE ? close : stop;
        return this.selectPreset(area, preset);
      }
      case 'light':
      case 'switch': {
        const on = Number(value) > 0;
        const level = on
          ? kind === 'light'
            ? (this.lastOn.get(`${area}-${channel}`) ?? 100)
            : 100
          : 0;
        return this.setChannel(area, channel, level);
      }
      default:
        return this.setChannel(
          area,
          channel,
          Math.round(Math.min(100, Math.max(0, Number(value) || 0))),
        );
    }
  }

  /** A device was added in Gladys: its states again (Gladys dropped them). */
  async onDeviceCreated(device) {
    const prefix = `${device?.external_id}:`;
    await this.publish([...this.states].filter(([id]) => id.startsWith(prefix)));
    this.refreshWidget();
  }

  // --- The "Test the connection" action ---------------------------------------

  async check() {
    if (!this.config.host) {
      throw new ActionFailure(
        this.config.invalidHost ? CONNECTION_TEXT.invalidHost : CONNECTION_TEXT.noHost,
      );
    }
    const { host, port } = this.config;
    if (!this.gateway.connected) {
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.gateway.off('connected', done);
          resolve();
        };
        const timer = setTimeout(done, this.timings.checkConnectMs);
        this.gateway.on('connected', done);
      });
    }
    if (!this.gateway.connected) {
      throw new ActionFailure(unreachableMessage(host, port));
    }
    this.answered = new Set();
    // Only the presets: the levels would queue in front of the next areas.
    for (const area of this.areas.values()) {
      const query = area.channels[0]?.number ?? 1;
      this.gateway.send(dynet.requestPreset(area.number, query), { request: true });
    }
    const countAnswered = () => [...this.answered].filter((area) => this.areas.has(area)).length;
    // The requests leave one by one behind what was already queued.
    const budget =
      this.areas.size === 0
        ? 0
        : this.timings.checkAnswerMs +
          (this.gateway.queue?.length ?? 0) * (this.gateway.timings?.messageDelayMs ?? 0);
    // The action times out after 30 s in Gladys, connection wait included.
    const limit = Math.min(budget, 22000);
    const step = 50;
    for (let waited = 0; waited < limit && countAnswered() < this.areas.size; waited += step) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(step, limit - waited)));
    }
    const answered = countAnswered();
    this.answered = null;
    if (this.areas.size > 0 && answered === 0 && this.seen.size === 0) {
      logger.info('Connection test: no area answered, nothing seen on the bus');
      throw new ActionFailure(noAnswerMessage(host, port));
    }
    const seen = [...this.seen].sort((a, b) => a - b);
    logger.info(`Connection test: ${answered} of ${this.areas.size} areas answered`);
    return checkMessage({
      host,
      port,
      answered,
      total: this.areas.size,
      seen: seen.slice(0, 20),
      unknown: seen.filter((area) => !this.areas.has(area)).slice(0, 20),
      errors: this.config.areaErrors.slice(0, 3),
    });
  }
}
