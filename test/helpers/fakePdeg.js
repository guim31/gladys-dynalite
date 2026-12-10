// -----------------------------------------------------------------------------
// A fake Dynalite Ethernet gateway (PDEG) on 127.0.0.1, with a small DyNet bus
// behind it: areas with presets (each preset sets channel levels, like the
// presets programmed in a real installation) and channels. It speaks the real
// frames (src/dynet.js builds and checks the same bytes as `dynalite_devices`):
// it answers the preset and level requests, applies the preset and level
// commands, and can play a wall panel (a preset sent by the bus) or cut the
// connection.
// -----------------------------------------------------------------------------

import net from 'node:net';
import * as dynet from '../../src/dynet.js';

export class FakePdeg {
  /**
   * @param {Record<number, { preset: number, presets: Record<number, Record<number, number>>, levels: Record<number, number> }>} bus
   * @param {object} [options]
   * @param {boolean} [options.answers] whether the areas answer the requests
   * @param {boolean} [options.chunked] whether replies arrive cut in pieces
   */
  constructor(bus, { answers = true, chunked = false } = {}) {
    this.bus = bus;
    this.answers = answers;
    this.chunked = chunked;
    this.clients = new Set();
    this.received = []; // decoded frames received, in order
    this.raw = []; // raw frames received
    this.server = net.createServer((socket) => this.accept(socket));
  }

  async listen() {
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return this;
  }

  accept(socket) {
    this.clients.add(socket);
    const parser = new dynet.FrameParser();
    socket.on('data', (chunk) => {
      for (const frame of parser.push(chunk)) {
        this.raw.push(frame);
        this.handle(socket, frame);
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => this.clients.delete(socket));
  }

  reply(socket, frame) {
    if (!this.chunked) {
      socket.write(frame);
      return;
    }
    // Byte by byte, with noise in front: the parser must find the frame.
    socket.write(Buffer.from([0x00, 0x13]));
    for (const byte of frame) {
      socket.write(Buffer.from([byte]));
    }
  }

  applyPreset(area, preset) {
    const state = this.bus[area];
    if (!state) {
      return;
    }
    state.preset = preset;
    Object.assign(state.levels, state.presets[preset] ?? {});
  }

  handle(socket, frame) {
    const [, area, d1, opcode, d2] = frame;
    const event = dynet.decode(frame);
    this.received.push({ opcode, ...event });
    const state = this.bus[area];
    if (!state) {
      return;
    }
    if (opcode === dynet.OPCODE.REQUEST_PRESET && this.answers) {
      this.reply(socket, dynet.reportPreset(area, state.preset));
    } else if (opcode === dynet.OPCODE.REQUEST_CHANNEL_LEVEL && this.answers) {
      const channel = d1 + 1;
      if (state.levels[channel] !== undefined) {
        this.reply(socket, dynet.reportChannelLevel(area, channel, state.levels[channel]));
      }
    } else if (event?.type === 'preset') {
      this.applyPreset(area, event.preset);
    } else if (event?.type === 'level') {
      state.levels[event.channel] = event.level;
    }
    void d2;
  }

  /** A frame from the bus (a wall panel, another system), to every client. */
  broadcast(frame) {
    for (const socket of this.clients) {
      socket.write(frame);
    }
  }

  /** A wall panel selects a preset: the bus applies it and the gateway relays it. */
  press(area, preset, fade = 0) {
    this.applyPreset(area, preset);
    this.broadcast(dynet.selectPreset(area, preset, fade));
  }

  /** Cuts every connection (a gateway reboot). */
  drop() {
    for (const socket of this.clients) {
      socket.destroy();
    }
  }

  async close() {
    this.drop();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

/** The bus of the tests: a living room (lights), a kitchen (one relay), a blind. */
export function sampleBus() {
  return {
    1: {
      preset: 4,
      presets: {
        1: { 1: 100, 2: 100, 3: 100 },
        2: { 1: 60, 2: 40, 3: 0 },
        3: { 1: 20, 2: 0, 3: 0 },
        4: { 1: 0, 2: 0, 3: 0 },
      },
      levels: { 1: 0, 2: 0, 3: 0 },
    },
    2: {
      preset: 1,
      presets: { 1: { 5: 100 }, 4: { 5: 0 } },
      levels: { 5: 100 },
    },
    5: { preset: 2, presets: {}, levels: {} },
  };
}

export const SAMPLE_AREAS =
  '1 Living room | channels 1-2, 3=Floor lamp | presets 1=Day, 2=Evening, 3=Night, 4=Off | fade 1,5 ; ' +
  '2 Kitchen | switches 5 ; 5 Office blind | cover 1, 2, 4';
