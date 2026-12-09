// -----------------------------------------------------------------------------
// DyNet 1 logical messages, as a Philips Dynalite Ethernet gateway (PDEG,
// DDNG) relays them on its TCP port: 8 bytes, a sync byte (0x1C), the area,
// three data bytes around the opcode, the join, and a checksum that makes the
// sum of the 8 bytes 0 modulo 256.
//
//   [0x1C, area, d1, opcode, d2, d3, join, checksum]
//
// Encoding and decoding follow `dynalite_devices` (MIT, Troy Kelly and Ziv,
// the library of the Home Assistant integration), checked against the DyNet 1
// opcode table. A level byte runs backwards: 0x01 is 100 %, 0xFF is 0 %.
// -----------------------------------------------------------------------------

export const SYNC_LOGICAL = 0x1c;
const SYNC_DEVICE = 0x5c;
const SYNC_DEBUG = 0x6c;
const JOIN_ALL = 0xff;
const FRAME = 8;

export const OPCODE = {
  RECALL_OFF: 0x04,
  REPORT_CHANNEL_LEVEL: 0x60,
  REQUEST_CHANNEL_LEVEL: 0x61,
  REPORT_PRESET: 0x62,
  REQUEST_PRESET: 0x63,
  LINEAR_PRESET: 0x65,
  TURN_ALL_AREAS_OFF: 0x68,
  TURN_ALL_AREAS_ON: 0x69,
  FADE_CHANNEL_AREA_TO_PRESET: 0x6b,
  STOP_FADING: 0x76,
  SET_CHANNEL_LEVEL: 0x80, // 0x80 to 0x83, channel 1 to 4 of a bank
};

// Opcodes that change the levels of an area without saying which: the
// gateway is asked for the levels again. Off, decrease, increase, reset to
// preset, decrement and increment preset, panel lighting ramps, toggle
// channel, start fading, start and stop fading all.
const AREA_CHANGES = new Set([
  0x04, 0x05, 0x06, 0x0f, 0x1e, 0x1f, 0x5f, 0x70, 0x71, 0x72, 0x73, 0x79, 0x7a,
]);

export const MAX_AREA = 255;
export const MAX_CHANNEL = 255;
export const MAX_PRESET = 255;
// A preset fade travels in 16 bits of 20 ms, a channel fade in 8 bits.
export const MAX_PRESET_FADE = 1310;
export const MAX_CHANNEL_FADE = 5.1;

export class PacketError extends Error {}

/** The checksum of the first 7 bytes. */
export function checksum(bytes) {
  let sum = 0;
  for (let i = 0; i < 7; i += 1) {
    sum += bytes[i];
  }
  return -sum & 0xff;
}

function frame(area, d1, opcode, d2, d3) {
  const bytes = [SYNC_LOGICAL, area, d1, opcode, d2, d3, JOIN_ALL];
  bytes.push(checksum(bytes));
  return Buffer.from(bytes);
}

function checkRange(name, value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PacketError(`${name} ${value} is out of ${min}-${max}`);
  }
}

/** Percentage (0-100) → level byte (0xFF off, 0x01 full), truncated like dynalite_devices. */
export function levelByte(percent) {
  const clamped = Math.min(100, Math.max(0, Number(percent) || 0));
  return Math.floor(255 - (254 * clamped) / 100 + 1e-9);
}

/** Level byte → percentage (0-100). */
export function levelPercent(byte) {
  return Math.min(100, Math.max(0, Math.round(((255 - byte) * 100) / 254)));
}

const fadeUnits = (seconds, max) =>
  Math.min(max, Math.max(0, Math.round((Number(seconds) || 0) / 0.02)));

/** Select preset `preset` (1-255) of `area`, with a fade in seconds. */
export function selectPreset(area, preset, fade = 0) {
  checkRange('area', area, 1, MAX_AREA);
  checkRange('preset', preset, 1, MAX_PRESET);
  const index = preset - 1;
  const bank = Math.floor(index / 8);
  const slot = index % 8;
  const opcode = slot > 3 ? slot + 6 : slot; // presets 5-8 of a bank are 0x0A-0x0D
  const units = fadeUnits(fade, 0xffff);
  return frame(area, units & 0xff, opcode, units >> 8, bank);
}

/** Set channel `channel` (1-255) of `area` to `percent`, with a fade (5.1 s at most). */
export function setChannelLevel(area, channel, percent, fade = 0) {
  checkRange('area', area, 1, MAX_AREA);
  checkRange('channel', channel, 1, MAX_CHANNEL);
  const bank = channel <= 4 ? 0xff : Math.floor((channel - 1) / 4) - 1;
  const opcode = OPCODE.SET_CHANNEL_LEVEL + ((channel - 1) % 4);
  return frame(area, levelByte(percent), opcode, bank, fadeUnits(fade, 0xff));
}

/** Ask for the level of a channel: answered by REPORT_CHANNEL_LEVEL. */
export function requestChannelLevel(area, channel) {
  checkRange('area', area, 1, MAX_AREA);
  checkRange('channel', channel, 1, MAX_CHANNEL);
  return frame(area, channel - 1, OPCODE.REQUEST_CHANNEL_LEVEL, 0, 0);
}

/** Ask for the current preset of an area: answered by REPORT_PRESET. */
export function requestPreset(area, queryChannel = 1) {
  checkRange('area', area, 1, MAX_AREA);
  checkRange('channel', queryChannel, 1, MAX_CHANNEL);
  return frame(area, 0, OPCODE.REQUEST_PRESET, queryChannel - 1, 0);
}

/** What the gateway answers to requestPreset (used by the tests' fake gateway). */
export function reportPreset(area, preset) {
  return frame(area, preset - 1, OPCODE.REPORT_PRESET, 0, 0);
}

/** What the gateway answers to requestChannelLevel (target and actual levels, in %). */
export function reportChannelLevel(area, channel, target, actual = target) {
  return frame(
    area,
    channel - 1,
    OPCODE.REPORT_CHANNEL_LEVEL,
    levelByte(target),
    levelByte(actual),
  );
}

/** Linear preset: a preset with a 16-bit fade, as some panels send it. */
export function linearPreset(area, preset, fade = 0) {
  const units = fadeUnits(fade, 0xffff);
  return frame(area, preset - 1, OPCODE.LINEAR_PRESET, units & 0xff, units >> 8);
}

/** The opcode → preset of the classic preset messages, or null. */
function classicPreset(opcode, bank) {
  let slot;
  if (opcode <= 0x03) {
    slot = opcode;
  } else if (opcode >= 0x0a && opcode <= 0x0d) {
    slot = opcode - 6;
  } else {
    return null;
  }
  return bank * 8 + slot + 1;
}

/**
 * Decodes one checked logical frame into an event, or null when it means
 * nothing for the integration. Events:
 *   { type: 'preset', area, preset, fade, report }   report: an answer to a request
 *   { type: 'level', area, channel, level, report }   level in %
 *   { type: 'stop', area, channel|null }               a fade stopped (null: every channel)
 *   { type: 'area', area }                             levels changed, unknown how
 *   { type: 'all' }                                    every area switched off or on
 *   { type: 'request', area }                          someone else's request (ignored)
 */
export function decode(bytes) {
  const [, area, d1, opcode, d2, d3] = bytes;
  const preset = classicPreset(opcode, d3);
  if (preset !== null) {
    return { type: 'preset', area, preset, fade: (d1 + d2 * 256) * 0.02, report: false };
  }
  if (opcode >= OPCODE.SET_CHANNEL_LEVEL && opcode <= OPCODE.SET_CHANNEL_LEVEL + 3) {
    const channel = ((d2 + 1) % 256) * 4 + (opcode - OPCODE.SET_CHANNEL_LEVEL) + 1;
    return { type: 'level', area, channel, level: levelPercent(d1), report: false };
  }
  switch (opcode) {
    case OPCODE.REPORT_PRESET:
      return { type: 'preset', area, preset: d1 + 1, fade: 0, report: true };
    case OPCODE.LINEAR_PRESET:
      return { type: 'preset', area, preset: d1 + 1, fade: (d2 + d3 * 256) * 0.02, report: false };
    case OPCODE.REPORT_CHANNEL_LEVEL:
      // The target level: where the channel is going, what Gladys should show.
      return { type: 'level', area, channel: d1 + 1, level: levelPercent(d2), report: true };
    case OPCODE.STOP_FADING:
      return { type: 'stop', area, channel: d1 === 0xff ? null : d1 + 1 };
    case OPCODE.FADE_CHANNEL_AREA_TO_PRESET:
      return { type: 'area', area };
    case OPCODE.TURN_ALL_AREAS_OFF:
    case OPCODE.TURN_ALL_AREAS_ON:
      return { type: 'all' };
    case OPCODE.REQUEST_CHANNEL_LEVEL:
    case OPCODE.REQUEST_PRESET:
      return { type: 'request', area };
    default:
      return AREA_CHANGES.has(opcode) ? { type: 'area', area } : null;
  }
}

/**
 * Cuts a TCP byte stream into frames. Device (0x5C) and debug (0x6C) messages
 * are skipped whole; a byte that starts no valid frame is dropped, so the
 * parser finds its way back after noise or a cut message.
 */
export class FrameParser {
  constructor() {
    this.buffer = Buffer.alloc(0);
    /** frames dropped for a bad checksum or noise, for the debug log */
    this.dropped = 0;
  }

  /** @returns {Buffer[]} the complete logical frames found */
  push(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : Buffer.from(chunk);
    const frames = [];
    let offset = 0;
    while (this.buffer.length - offset >= FRAME) {
      const sync = this.buffer[offset];
      const candidate = this.buffer.subarray(offset, offset + FRAME);
      if (sync === SYNC_LOGICAL && checksum(candidate) === candidate[7]) {
        frames.push(Buffer.from(candidate));
        offset += FRAME;
      } else if (
        (sync === SYNC_DEVICE || sync === SYNC_DEBUG) &&
        checksum(candidate) === candidate[7]
      ) {
        offset += FRAME;
      } else {
        this.dropped += 1;
        offset += 1;
      }
    }
    this.buffer = Buffer.from(this.buffer.subarray(offset));
    return frames;
  }

  reset() {
    this.buffer = Buffer.alloc(0);
  }
}

export const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
