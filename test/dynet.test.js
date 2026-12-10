// -----------------------------------------------------------------------------
// DyNet 1 frames: the bytes match the reference library (dynalite_devices,
// test/fixtures/dynet), the checksum the protocol documentation, and the
// parser finds its frames in a cut or noisy stream.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as dynet from '../src/dynet.js';

const reference = JSON.parse(
  await readFile(new URL('./fixtures/dynet/dynalite-devices-frames.json', import.meta.url), 'utf8'),
);
const bytes = (buffer) => [...buffer];

test('the checksum makes the 8 bytes sum to 0, as in the DyNet documentation example', () => {
  const frame = dynet.selectPreset(1, 1, 0.64);
  assert.deepEqual(bytes(frame), [0x1c, 0x01, 0x20, 0x00, 0x00, 0x00, 0xff, 0xc4]);
  assert.equal(bytes(frame).reduce((a, b) => a + b, 0) % 256, 0);
});

test('every builder produces the bytes of dynalite_devices', () => {
  for (const f of reference.selectPreset) {
    assert.deepEqual(
      bytes(dynet.selectPreset(f.area, f.preset, f.fade)),
      f.bytes,
      JSON.stringify(f),
    );
  }
  for (const f of reference.setChannelLevel) {
    assert.deepEqual(
      bytes(dynet.setChannelLevel(f.area, f.channel, f.percent, f.fade)),
      f.bytes,
      JSON.stringify(f),
    );
  }
  for (const f of reference.requestChannelLevel) {
    assert.deepEqual(bytes(dynet.requestChannelLevel(f.area, f.channel)), f.bytes);
  }
  for (const f of reference.requestPreset) {
    assert.deepEqual(bytes(dynet.requestPreset(f.area, f.channel)), f.bytes);
  }
  for (const f of reference.reportChannelLevel) {
    assert.deepEqual(
      bytes(dynet.reportChannelLevel(f.area, f.channel, f.target, f.actual)),
      f.bytes,
      JSON.stringify(f),
    );
  }
  for (const f of reference.reportPreset) {
    assert.deepEqual(bytes(dynet.reportPreset(f.area, f.preset)), f.bytes);
  }
});

test('the frames of the reference decode back to what they say', () => {
  for (const f of reference.selectPreset) {
    const event = dynet.decode(Buffer.from(f.bytes));
    assert.deepEqual(
      { type: event.type, area: event.area, preset: event.preset, report: event.report },
      { type: 'preset', area: f.area, preset: f.preset, report: false },
    );
    assert.ok(Math.abs(event.fade - f.fade) < 0.02, `fade ${event.fade} for ${f.fade}`);
  }
  for (const f of reference.setChannelLevel) {
    assert.deepEqual(dynet.decode(Buffer.from(f.bytes)), {
      type: 'level',
      area: f.area,
      channel: f.channel,
      level: f.percent,
      report: false,
    });
  }
  for (const f of reference.reportChannelLevel) {
    // The target level: where the channel is going.
    assert.deepEqual(dynet.decode(Buffer.from(f.bytes)), {
      type: 'level',
      area: f.area,
      channel: f.channel,
      level: f.target,
      report: true,
    });
  }
  for (const f of reference.reportPreset) {
    assert.deepEqual(dynet.decode(Buffer.from(f.bytes)), {
      type: 'preset',
      area: f.area,
      preset: f.preset,
      fade: 0,
      report: true,
    });
  }
  for (const f of [...reference.requestPreset, ...reference.requestChannelLevel]) {
    assert.equal(dynet.decode(Buffer.from(f.bytes)).type, 'request');
  }
});

test('levels: 0 and 100 % are the ends of the backwards byte, every percentage survives', () => {
  assert.equal(dynet.levelByte(0), 0xff);
  assert.equal(dynet.levelByte(100), 0x01);
  assert.equal(dynet.levelPercent(0xff), 0);
  assert.equal(dynet.levelPercent(0x01), 100);
  assert.equal(dynet.levelPercent(0x00), 100);
  for (let percent = 0; percent <= 100; percent += 1) {
    assert.equal(dynet.levelPercent(dynet.levelByte(percent)), percent);
  }
});

test('presets 1 to 255 and channels 1 to 255 survive their banks', () => {
  for (let preset = 1; preset <= 255; preset += 1) {
    assert.equal(dynet.decode(dynet.selectPreset(9, preset, 0)).preset, preset);
  }
  for (let channel = 1; channel <= 255; channel += 1) {
    assert.equal(dynet.decode(dynet.setChannelLevel(9, channel, 50)).channel, channel);
  }
  assert.throws(() => dynet.selectPreset(0, 1), dynet.PacketError);
  assert.throws(() => dynet.selectPreset(1, 256), dynet.PacketError);
  assert.throws(() => dynet.setChannelLevel(1, 0, 50), dynet.PacketError);
});

test('fades are capped: 1310 s for a preset, 5.1 s for a channel', () => {
  assert.ok(Math.abs(dynet.decode(dynet.selectPreset(1, 2, 1310)).fade - 1310) < 0.02);
  assert.equal(dynet.selectPreset(1, 2, 5000)[2] + dynet.selectPreset(1, 2, 5000)[4] * 256, 0xffff);
  assert.equal(dynet.setChannelLevel(1, 1, 50, 60)[5], 0xff);
});

test('linear presets, stops, area changes and all-areas messages are understood', () => {
  assert.deepEqual(dynet.decode(dynet.linearPreset(3, 12, 2)), {
    type: 'preset',
    area: 3,
    preset: 12,
    fade: 2,
    report: false,
  });
  const frame = (area, d1, opcode) => {
    const b = [0x1c, area, d1, opcode, 0, 0, 0xff];
    b.push(dynet.checksum(b));
    return Buffer.from(b);
  };
  assert.deepEqual(dynet.decode(frame(2, 0xff, 0x76)), { type: 'stop', area: 2, channel: null });
  assert.deepEqual(dynet.decode(frame(2, 3, 0x76)), { type: 'stop', area: 2, channel: 4 });
  assert.deepEqual(dynet.decode(frame(2, 0, 0x04)), { type: 'area', area: 2 });
  assert.deepEqual(dynet.decode(frame(2, 0, 0x6b)), { type: 'area', area: 2 });
  assert.deepEqual(dynet.decode(frame(0, 0, 0x68)), { type: 'all' });
  assert.equal(dynet.decode(frame(2, 0, 0x48)), null); // panel lighting: nothing to show
});

test('the parser finds the frames in a cut, noisy stream and skips device and debug messages', () => {
  const parser = new dynet.FrameParser();
  const a = dynet.selectPreset(1, 2, 0);
  const b = dynet.reportChannelLevel(1, 3, 40);
  const device = [0x5c, 1, 2, 3, 4, 5, 6];
  device.push(dynet.checksum(device));
  const debug = [0x6c, 0x48, 0x45, 0x4c, 0x4c, 0x4f, 0x21];
  debug.push(dynet.checksum(debug));
  const bad = Buffer.from(a);
  bad[7] ^= 0xff;
  const stream = Buffer.concat([
    Buffer.from([0x00, 0x1c, 0x99]),
    a,
    Buffer.from(device),
    bad,
    Buffer.from(debug),
    b,
  ]);
  const found = [];
  for (let i = 0; i < stream.length; i += 3) {
    found.push(...parser.push(stream.subarray(i, i + 3)));
  }
  assert.deepEqual(found.map(bytes), [bytes(a), bytes(b)]);
  assert.ok(parser.dropped > 0);
});
