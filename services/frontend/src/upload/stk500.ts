export function parseIntelHex(hex: string): Uint8Array {
  const size = 32768; 
  const flash = new Uint8Array(size).fill(0xff);
  let extAddr = 0;
  for (const line of hex.split(/\r?\n/)) {
    const l = line.trim();
    if (!l.startsWith(':')) continue;
    const bytes = [];
    for (let i = 1; i < l.length; i += 2) bytes.push(parseInt(l.substr(i, 2), 16));
    const count = bytes[0];
    const addr = (bytes[1] << 8) | bytes[2];
    const type = bytes[3];
    if (type === 0x00) {
      const base = extAddr + addr;
      for (let i = 0; i < count; i++) {
        const a = base + i;
        if (a < size) flash[a] = bytes[4 + i];
      }
    } else if (type === 0x02) {
      extAddr = ((bytes[4] << 8) | bytes[5]) << 4;
    } else if (type === 0x04) {
      extAddr = ((bytes[4] << 8) | bytes[5]) << 16;
    }
  }
  return flash;
}

async function readByte(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<number> {
  const { value } = await reader.read();
  if (!value || value.length === 0) return -1;
  return value[0];
}

async function expect(reader: any, want: number, label: string) {
  const b = await readByte(reader);
  if (b !== want) throw new Error(`stk500 ${label}: expected ${want}, got ${b}`);
}

export async function uploadSketch(
  port: SerialPort,
  hexBase64: string,
  onLog: (msg: string) => void
) {
  const flash = parseIntelHex(atob(hexBase64));
  await port.open({ baudRate: 115200 });
  await port.setSignals({ dataTerminalReady: false });
  await new Promise((r) => setTimeout(r, 200));
  await port.setSignals({ dataTerminalReady: true });
  await new Promise((r) => setTimeout(r, 200));
  await port.setSignals({ dataTerminalReady: false });

  const writer = port.writable!.getWriter();
  const reader = port.readable!.getReader();
  const send = async (b: number[]) => { await writer.write(new Uint8Array(b)); };
  const sync = async () => {
    for (let i = 0; i < 5; i++) {
      await send([0x01]);
      const b = await readByte(reader);
      if (b === 0x01) return;
    }
    throw new Error('Не удалось синхронизироваться (stk500 sync)');
  };
  const enter = async () => {
    await send([0x50, 0, 0x08, 0x1e, 0x64, 0x0c, 0x0c, 0x10, 0x04, 0x1e, 0x01, 0x00]);
    await expect(reader, 0x01, 'enter prog mode');
  };
  const leave = async () => { await send([0x51]); await expect(reader, 0x01, 'leave'); };
  const setAddr = async (a: number) => {
    await send([0x55, (a >> 24) & 0xff, (a >> 16) & 0xff, (a >> 8) & 0xff, a & 0xff]);
    await expect(reader, 0x01, 'set addr');
  };
  const loadBlock = async (addr: number, data: Uint8Array) => {
    await send([0x64, (data.length >> 8) & 0xff, data.length & 0xff, ...data]);
    await expect(reader, 0x01, 'load block');
    await setAddr(addr);
    await send([0x64, (data.length >> 8) & 0xff, data.length & 0xff]);
    await expect(reader, 0x01, 'write block');
  };

  onLog('Синхронизация...');
  await sync();
  await enter();
  onLog('Режим программирования');
  await send([0xa4]);
  await expect(reader, 0x01, 'chip erase');
  onLog('Стирание чипа');

  const block = 128;
  for (let i = 0; i < flash.length; i += block) {
    const chunk = flash.slice(i, Math.min(i + block, flash.length));
    await loadBlock(i, chunk);
    if (i % 2048 === 0) onLog(`Прошивка ${Math.round((i / flash.length) * 100)}%`);
  }
  await leave();
  await new Promise((r) => setTimeout(r, 300));
  await writer.releaseLock();
  await reader.releaseLock();
  await port.close();
  onLog('Готово — прошивка записана');
}