// Files of Word, Excel and PowerPoint are ZIP archives of XML. Reading and writing them without a package: the page and the server have
// CompressionStream. Sizes are limited, so an archive that unpacks into gigabytes stops early.
const LONGEST_ENTRY = 40 * 1024 * 1024;
const LARGEST_WHOLE = 120 * 1024 * 1024;
const MOST_ENTRIES = 4000;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function throughStream(stream, bytes, limit) {
  const writer = stream.writable.getWriter();
  const fed = writer.write(bytes).then(() => writer.close()).catch(() => {});
  const reader = stream.readable.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Файл слишком большой внутри");
    }
    parts.push(value);
  }
  await fed;
  return joinBytes(parts);
}

export function joinBytes(parts) {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return whole;
}

// Map name -> { bytes() , text() }. Only names are read at once, the insides when they are asked for.
export function unzip(given, { whole = LARGEST_WHOLE } = {}) {
  const bytes = given instanceof Uint8Array ? given : new Uint8Array(given);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) {
    end -= 1;
  }
  if (end < 0) {
    throw new Error("Файл не читается: это не документ Office");
  }
  const count = view.getUint16(end + 10, true);
  if (count > MOST_ENTRIES) {
    throw new Error("В файле слишком много частей");
  }
  let place = view.getUint32(end + 16, true);
  let spent = 0;
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (place + 46 > bytes.length || view.getUint32(place, true) !== 0x02014b50) {
      throw new Error("Файл повреждён");
    }
    const method = view.getUint16(place + 10, true);
    const packed = view.getUint32(place + 20, true);
    const nameLength = view.getUint16(place + 28, true);
    const start = view.getUint32(place + 42, true);
    const name = decoder.decode(bytes.subarray(place + 46, place + 46 + nameLength));
    const readBytes = async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const body = bytes.subarray(from, from + packed);
      if (method !== 0 && method !== 8) {
        throw new Error("Файл упакован незнакомым способом");
      }
      const opened = method === 0 ? body : await throughStream(new DecompressionStream("deflate-raw"), body, LONGEST_ENTRY);
      spent += opened.length;
      if (spent > whole) {
        throw new Error("Файл слишком большой внутри");
      }
      return opened;
    };
    entries.set(name, { bytes: readBytes, text: async () => decoder.decode(await readBytes()) });
    place += 46 + nameLength + view.getUint16(place + 30, true) + view.getUint16(place + 32, true);
  }
  return entries;
}

const CRC = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value >>> 0;
});

export function checkSum(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = CRC[(value ^ byte) & 255] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

// how: "deflate" (inside of a PNG) or "deflate-raw" (inside of a ZIP).
export const packed = (bytes, how) => throughStream(new CompressionStream(how), bytes, LARGEST_WHOLE);
export const unpacked = (bytes, how, limit = LONGEST_ENTRY) => throughStream(new DecompressionStream(how), bytes, limit);

// files: [[name, text or bytes]]. Returns the bytes of an archive.
export async function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of files) {
    const title = encoder.encode(name);
    const body = typeof content === "string" ? encoder.encode(content) : content;
    const packed = await throughStream(new CompressionStream("deflate-raw"), body, LONGEST_ENTRY);
    const numbers = [20, 0x0800, 8, 0, 0x21];
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    numbers.forEach((value, index) => head.setUint16(4 + index * 2, value, true));
    head.setUint32(14, checkSum(body), true);
    head.setUint32(18, packed.length, true);
    head.setUint32(22, body.length, true);
    head.setUint16(26, title.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    numbers.forEach((value, index) => entry.setUint16(6 + index * 2, value, true));
    entry.setUint32(16, checkSum(body), true);
    entry.setUint32(20, packed.length, true);
    entry.setUint32(24, body.length, true);
    entry.setUint16(28, title.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(head.buffer), title, packed);
    directory.push(new Uint8Array(entry.buffer), title);
    offset += 30 + title.length + packed.length;
  }
  const list = joinBytes(directory);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, list.length, true);
  end.setUint32(16, offset, true);
  return joinBytes([...parts, list, new Uint8Array(end.buffer)]);
}
