// Node 24: node --test tests/stk500.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntelHex, uploadSketch } from '../src/upload/stk500.ts';

function record(addr, bytes, type = 0) {
  const data = [bytes.length, addr >> 8, addr & 255, type, ...bytes];
  data.push(-data.reduce((a, b) => a + b, 0) & 255);
  return ':' + Buffer.from(data).toString('hex');
}

const nano = 'arduino:avr:nano';
const uno = 'arduino:avr:uno';
const eof = ':00000001FF';
const hex = [record(0, [1, 2, 3, 4]), record(128, [5, 6]), eof].join('\r\n');

function emulator({ speed = 115200, chip = 15, corrupt = false, disconnect = false, syncTail = false, rejectEntry = 0 } = {}) {
  const memory = new Uint8Array(32768).fill(0xaa);
  let address = 0;
  let input;
  const port = {
    memory, entries: 0, rates: [], pages: [], signals: [], closed: 0, left: false,
    async open({ baudRate }) {
      port.rates.push(baudRate);
      port.readable = new ReadableStream({ start(c) { input = c; } });
      port.writable = new WritableStream({
        write(packet) {
          const bytes = [...packet];
          assert.equal(bytes.pop(), 0x20);
          const [op, lo, hi] = bytes;
          if (baudRate !== speed) {
            assert.equal(op, 0x30);
            return;
          }
          let payload = [];
          switch (op) {
            case 0x30:
              assert.deepEqual(bytes, [0x30]);
              input.enqueue(Uint8Array.of(0x41, 0x42));
              break;
            case 0x50:
              port.entries++;
              if (port.entries <= rejectEntry) return input.enqueue(Uint8Array.of(0x14, 0x11));
              assert.deepEqual(bytes, [0x50]);
              break;
            case 0x51:
              assert.equal(bytes.length, 1);
              port.left = op === 0x51;
              break;
            case 0x75:
              if (disconnect) return input.close();
              payload = [0x1e, 0x95, chip];
              break;
            case 0x55:
              assert.equal(bytes.length, 3);
              address = 2 * (lo + hi * 256);
              break;
            case 0x64:
              assert.deepEqual(bytes.slice(0, 4), [0x64, 0, 128, 0x46]);
              assert.equal(bytes.length, 132);
              port.pages.push(address);
              memory.set(bytes.slice(4), address);
              address += 128;
              break;
            case 0x74:
              assert.deepEqual(bytes, [0x74, 0, 128, 0x46]);
              payload = memory.slice(address, address + 128);
              if (corrupt) payload[3] ^= 1;
              address += 128;
              break;
            default: assert.fail('Unexpected command ' + op);
          }
          const reply = Uint8Array.of(0x14, ...payload, 0x10);
          if (op === 0x30 && syncTail) {
            // Boot chatter in the same USB transfer, then a second, delayed reply.
            input.enqueue(Uint8Array.of(0x14, 0x10, 0x00, 0xff));
            setTimeout(() => input.enqueue(Uint8Array.of(0x14, 0x10)), 5);
            return;
          }
          // The browser can split a reply anywhere, including inside the data.
          for (let i = 0; i < reply.length; i += 11) input.enqueue(reply.slice(i, i + 11));
        },
      });
    },
    async setSignals({ dataTerminalReady }) { port.signals.push(dataTerminalReady); },
    async close() {
      assert.ok(!port.writable.locked && !port.readable.locked);
      port.closed++;
    },
  };
  return port;
}

function upload(port, board = nano, source = hex) {
  return uploadSketch(port, btoa(source), () => {}, board);
}

test('reject malformed, truncated, overlapping and out-of-bounds HEX before opening', async () => {
  const port = emulator();
  for (const bad of [hex.replace('01020304', '01020305'), hex.slice(0, -11), eof, hex + '\n' + eof,
    record(0, [1, 2]) + '\n' + hex, record(30720, [1]) + '\n' + hex, record(0, [0, 1], 4) + '\n' + hex]) {
    await assert.rejects(upload(port, nano, bad), /HEX/);
  }
  await assert.rejects(upload(port, 'arduino:avr:mega'), /ATmega328P/);
  assert.deepEqual(port.rates, []);
});

test('last sketch page is allowed, bootloader is protected', () => {
  for (const limit of [30720, 32256]) {
    const image = record(0, [1, 2]) + '\n' + record(limit - 1, [0]) + '\n' + eof;
    assert.equal(parseIntelHex(image, limit).length, limit);
    assert.throws(() => parseIntelHex(image, limit - 128));
  }
});

test('Nano and Uno write and verify aligned pages and leave all later flash untouched', async () => {
  for (const board of [nano, uno]) {
    const port = emulator();
    await upload(port, board);
    assert.deepEqual(port.rates, [115200]);
    assert.deepEqual(port.signals, [false, true]);
    assert.deepEqual(port.pages, [0, 128]);
    assert.deepEqual(port.memory.slice(0, 256), parseIntelHex(hex));
    assert.equal(port.memory[256], 0xaa);
    assert.ok(port.left && port.closed === 1);
  }
});

test('Nano retries at 57600 only after sync timeout', async () => {
  const port = emulator({ speed: 57600 });
  await upload(port);
  assert.deepEqual(port.rates, [115200, 57600]);
  assert.equal(port.closed, 2);
  assert.deepEqual(port.pages, [0, 128]);
});

test('wrong signature and unplugging block all writes', async () => {
  for (const options of [{ chip: 0 }, { disconnect: true }]) {
    const port = emulator(options);
    await assert.rejects(upload(port), /ATmega328P|отключён/);
    assert.equal(port.closed, 1);
    assert.deepEqual(port.pages, []);
    assert.deepEqual(port.rates, [115200]);
  }
});

test('readback mismatch immediately stops writing without retrying', async () => {
  const port = emulator({ corrupt: true });
  await assert.rejects(upload(port), /0x3/);
  assert.equal(port.closed, 1);
  assert.deepEqual(port.pages, [0]);
  assert.deepEqual(port.rates, [115200]);
});

test('delayed sync bytes must not be interpreted as the reply to 0x50', async () => {
  const port = emulator({ syncTail: true });
  await upload(port);
  assert.equal(port.entries, 1);
  assert.deepEqual(port.pages, [0, 128]);
});

test('one failed ENTER_PROGMODE triggers resync before any write', async () => {
  const port = emulator({ rejectEntry: 1 });
  await upload(port);
  assert.equal(port.entries, 2);
  assert.deepEqual(port.rates, [115200]);
  assert.deepEqual(port.pages, [0, 128]);
});

test('repeated negative acknowledgements to 0x50 stop before writing and show received bytes', async () => {
  const port = emulator({ rejectEntry: Infinity });
  await assert.rejects(upload(port), /0x50.*14 11/);
  assert.deepEqual(port.pages, []);
  assert.deepEqual(port.rates, [115200]);
  assert.equal(port.closed, 1);
});
