// STK500v1 bootloaders on the ATmega328P. Flash addresses on the wire are words.
const PAGE = 128;
const EOP = 0x20;
const INSYNC = 0x14;
const OK = 0x10;
const FLASH = 0x46; // 'F'

interface UploadPort {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

export function requestUploadPort(): Promise<UploadPort> {
  const { serial } = navigator as Navigator & { serial?: { requestPort(): Promise<UploadPort> } };
  if (!serial) throw new Error('Web Serial недоступен. Откройте сайт в Chrome через localhost или HTTPS.');
  return serial.requestPort();
}

export function supportsUpload(board: string) {
  return board === 'arduino:avr:uno' || board === 'arduino:avr:nano';
}

export function parseIntelHex(hex: string, limit = 30720): Uint8Array {
  const flash = new Uint8Array(limit).fill(0xff);
  const used = new Uint8Array(limit);
  let base = 0;
  let end = 0;
  let eof = false;

  for (const [index, raw] of hex.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const invalid = () => new Error(`Некорректная запись HEX, строка ${index + 1}`);
    if (eof || !/^:(?:[0-9a-f]{2}){5,260}$/i.test(line)) throw invalid();
    const bytes = line.slice(1).match(/../g)!.map(pair => parseInt(pair, 16));
    const [count, hi, lo, type] = bytes;
    if (bytes.length !== count + 5 || (bytes.reduce((sum, v) => sum + v, 0) & 255)) throw invalid();
    const addr = (hi << 8) | lo;
    if (type === 0) {
      const start = base + addr;
      if (start + count > limit) throw new Error('HEX выходит за пределы памяти скетча');
      for (let i = 0; i < count; i++) {
        if (used[start + i]) throw invalid();
        used[start + i] = 1;
        flash[start + i] = bytes[4 + i];
      }
      if (count) end = Math.max(end, start + count);
    } else if (addr === 0 && type === 1 && count === 0) {
      eof = true;
    } else if (addr === 0 && (type === 2 || type === 4) && count === 2) {
      base = ((bytes[4] << 8) | bytes[5]) * (type === 2 ? 16 : 65536);
    } else {
      throw invalid();
    }
  }
  if (!eof || !used[0] || !used[1]) throw new Error('В HEX отсутствует начало скетча или конец файла');
  return flash.slice(0, Math.ceil(end / PAGE) * PAGE);
}

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function hexBytes(bytes: number[]) {
  return bytes.slice(0, 8).map(byte => byte.toString(16).padStart(2, '0')).join(' ') || 'нет данных';
}

function protocol(reader: ReadableStreamDefaultReader<Uint8Array>, writer: WritableStreamDefaultWriter<Uint8Array>) {
  const buffer: number[] = [];
  // A timeout must not leave a second reader competing for the next USB packet.
  let pending: ReturnType<typeof reader.read> | undefined;

  async function receive(ms: number) {
    if (ms <= 0) return false;
    pending ??= reader.read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), ms);
    });
    try {
      const result = await Promise.race([pending, timeout]);
      if (!result) return false;
      pending = undefined;
      if (result.done) throw new Error('Порт отключён');
      for (const byte of result.value) buffer.push(byte);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  // Only drain between handshake commands. Never discard data during programming.
  async function drain() {
    const end = performance.now() + 150;
    do {
      buffer.length = 0;
    } while (await receive(Math.min(35, end - performance.now())));
  }

  async function command(bytes: number[], size = 0, timeout = 2000) {
    await writer.write(Uint8Array.from([...bytes, EOP]));
    const end = performance.now() + timeout;
    const label = '0x' + bytes[0].toString(16);
    for (;;) {
      if (bytes[0] === 0x30) {
        const start = buffer.indexOf(INSYNC);
        buffer.splice(0, start < 0 ? buffer.length : start);
      }
      if (buffer.length >= size + 2) break;
      if (!await receive(end - performance.now())) {
        throw new Error(`Тайм-аут STK500, команда ${label}, получено: ${hexBytes(buffer)}`);
      }
    }
    const frame = buffer.splice(0, size + 2);
    if (frame[0] !== INSYNC || frame[size + 1] !== OK) {
      throw new Error(`Ошибка STK500, команда ${label}, получено: ${hexBytes(frame)}`);
    }
    return frame.slice(1, -1);
  }
  return { command, drain };
}

type Connection = ReturnType<typeof protocol>;

async function enterProgramming({ command, drain }: Connection, log: (msg: string) => void) {
  let entryError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    await drain();
    try {
      await command([0x30], 0, 300); // GET_SYNC
    } catch (error) {
      if (attempt === 3) log(String(error));
      continue;
    }
    // GET_SYNC and ENTER_PROGMODE have identical acknowledgements. Wait for
    // delayed sync replies to stop before sending a new command.
    await drain();
    try {
      await command([0x50], 0, 400);
      return true;
    } catch (error) {
      entryError = error;
      if (attempt < 3) log(`${String(error)}. Повторная синхронизация…`);
    }
  }
  if (entryError) throw entryError;
  return false;
}

async function program(command: Connection['command'], flash: Uint8Array, log: (msg: string) => void) {
  const signature = await command([0x75], 3);
  if (signature.join() !== [0x1e, 0x95, 0x0f].join()) {
    throw new Error('Ожидался ATmega328P. Запись отменена.');
  }
  log('ATmega328P обнаружен. Запись и проверка flash…');
  for (let offset = 0; offset < flash.length; offset += PAGE) {
    const word = offset / 2;
    const address = [0x55, word & 255, word >> 8];
    const page = flash.subarray(offset, offset + PAGE);
    await command(address);
    await command([0x64, 0, PAGE, FLASH, ...page]);
    await command(address);
    const actual = await command([0x74, 0, PAGE, FLASH], PAGE);
    const mismatch = page.findIndex((byte, i) => byte !== actual[i]);
    if (mismatch !== -1) {
      throw new Error(`Ошибка проверки flash по адресу 0x${(offset + mismatch).toString(16)}`);
    }
    if ((offset + PAGE) % 2048 === 0 || offset + PAGE === flash.length) {
      log(`Проверено ${offset + PAGE} из ${flash.length} байт`);
    }
  }
  await command([0x51]); // LEAVE_PROGMODE
}

export async function uploadSketch(
  port: UploadPort,
  hexBase64: string,
  log: (msg: string) => void,
  board: string,
) {
  if (!supportsUpload(board)) throw new Error('Поддерживаются только Uno и Nano с ATmega328P');
  const nano = board === 'arduino:avr:nano';
  const flash = parseIntelHex(atob(hexBase64), nano ? 30720 : 32256);

  for (const baudRate of nano ? [115200, 57600] : [115200]) {
    log(`Синхронизация STK500v1, ${baudRate} бод…`);
    await port.open({ baudRate });
    try {
      await port.setSignals({ dataTerminalReady: false });
      await delay(100);
      await port.setSignals({ dataTerminalReady: true });
      await delay(300);
      if (!port.readable || !port.writable) throw new Error('Потоки порта недоступны');
      const reader = port.readable.getReader();
      const writer = port.writable.getWriter();
      try {
        const connection = protocol(reader, writer);
        if (!await enterProgramming(connection, log)) continue;
        // Signature checking, writing and verification are never retried.
        await program(connection.command, flash, log);
      } finally {
        reader.releaseLock();
        writer.releaseLock();
      }
    } finally {
      await port.close();
    }
    log('Готово. Прошивка записана и проверена.');
    return;
  }
  throw new Error('Загрузчик не ответил. Проверьте плату, порт и автосброс.');
}
