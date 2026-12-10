// -----------------------------------------------------------------------------
// The TCP link to the Dynalite Ethernet gateway (PDEG / DDNG, port 12345 by
// default): one connection, kept open, reconnected with a growing delay when
// it drops. Frames go out one at a time, 200 ms apart, as the gateway relays
// them on an RS-485 bus at 9600 bauds (`dynalite_devices` waits as long).
//
// Events: 'connected', 'disconnected' (error), 'frame' (Buffer of 8 bytes).
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import net from 'node:net';
import { FrameParser } from './dynet.js';

export const DEFAULT_TIMINGS = {
  connectTimeoutMs: 5000,
  retryMinMs: 1000,
  retryMaxMs: 60000,
  messageDelayMs: 200,
  keepAliveMs: 30000,
};

// A command queued behind more than this many frames would arrive too late
// to mean anything; requests are dropped first.
// Above a full refresh at the maximum setting (64 areas, 256 channels: 320).
const MAX_QUEUE = 400;

export class NotConnectedError extends Error {
  constructor() {
    super('The Dynalite gateway is not connected');
  }
}

export class Gateway extends EventEmitter {
  /**
   * @param {object} [options]
   * @param {Function} [options.connect] net.connect, replaceable in tests
   * @param {object} [options.timings]
   */
  constructor({ connect = net.connect, timings = {} } = {}) {
    super();
    this.connectFn = connect;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.socket = null;
    this.connected = false;
    this.target = null;
    this.parser = new FrameParser();
    this.queue = [];
    this.sending = null;
    this.retryTimer = null;
    this.retries = 0;
    this.stopped = true;
    this.lastError = null;
  }

  /** Starts (or moves) the connection to host:port. Returns at once. */
  start(host, port) {
    this.stop();
    this.stopped = false;
    this.target = { host, port };
    this.retries = 0;
    this.open();
  }

  open() {
    if (this.stopped) {
      return;
    }
    const { host, port } = this.target;
    const socket = this.connectFn({ host, port });
    this.socket = socket;
    socket.setNoDelay?.(true);
    socket.setTimeout?.(this.timings.connectTimeoutMs);
    let failed = false;
    const fail = (error) => {
      if (failed || socket !== this.socket) {
        return;
      }
      failed = true;
      this.socket = null;
      socket.destroy();
      this.dropLink(error);
    };
    socket.once('connect', () => {
      if (socket !== this.socket) {
        return;
      }
      socket.setTimeout?.(0);
      socket.setKeepAlive?.(true, this.timings.keepAliveMs);
      this.connected = true;
      this.retries = 0;
      this.lastError = null;
      this.parser.reset();
      this.emit('connected');
      this.pump();
    });
    socket.on('data', (chunk) => {
      if (socket !== this.socket) {
        return;
      }
      for (const frame of this.parser.push(chunk)) {
        this.emit('frame', frame);
      }
    });
    socket.on('timeout', () => fail(new Error(`no answer from ${host}:${port}`)));
    socket.on('error', (error) => fail(error));
    socket.on('close', () => fail(new Error('connection closed by the gateway')));
  }

  dropLink(error) {
    const wasConnected = this.connected;
    this.connected = false;
    this.lastError = error;
    // Commands waiting for the link fail now; requests are pointless after a
    // reconnection (everything is asked again then).
    for (const item of this.queue) {
      item.reject?.(new NotConnectedError());
    }
    this.queue = [];
    this.emit('disconnected', error, wasConnected);
    this.scheduleRetry();
  }

  scheduleRetry() {
    if (this.stopped) {
      return;
    }
    const delay = Math.min(this.timings.retryMaxMs, this.timings.retryMinMs * 2 ** this.retries);
    this.retries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
    this.retryTimer.unref?.();
  }

  /**
   * Queues a frame. A command (`request: false`) resolves once written and
   * rejects with NotConnectedError when the link is down; a request is
   * dropped silently instead.
   */
  send(frame, { request = false } = {}) {
    if (!this.connected) {
      return request ? Promise.resolve(false) : Promise.reject(new NotConnectedError());
    }
    if (this.queue.length >= MAX_QUEUE) {
      const index = this.queue.findIndex((item) => item.request);
      if (request || index === -1) {
        return Promise.resolve(false);
      }
      this.queue[index].resolve(false);
      this.queue.splice(index, 1);
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ frame, request, resolve, reject: request ? null : reject });
      this.pump();
    });
  }

  pump() {
    if (this.sending || !this.connected || this.queue.length === 0) {
      return;
    }
    const item = this.queue.shift();
    this.socket.write(item.frame);
    item.resolve(true);
    this.sending = setTimeout(() => {
      this.sending = null;
      this.pump();
    }, this.timings.messageDelayMs);
    this.sending.unref?.();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.sending);
    this.retryTimer = null;
    this.sending = null;
    for (const item of this.queue) {
      item.reject?.(new NotConnectedError());
    }
    this.queue = [];
    const socket = this.socket;
    this.socket = null;
    this.connected = false;
    socket?.destroy();
  }
}
