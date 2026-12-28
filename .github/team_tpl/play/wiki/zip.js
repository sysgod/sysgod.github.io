// A small zip: written without packing, read with the unpacker of the browser. For the export with nested pages, Notion exports and Word.
const LONGEST = 40 * 1024 * 1024;
const FILE_LIMIT = 2000;

const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});
const checkSum = bytes => {
  let sum = 0xFFFFFFFF;
  for (const byte of bytes) {
    sum = TABLE[(sum ^ byte) & 0xFF] ^ (sum >>> 8);
  }
  return (sum ^ 0xFFFFFFFF) >>> 0;
};

function header(size, fields) {
  const view = new DataView(new ArrayBuffer(size));
  fields.forEach(([at, width, value]) => (width === 2 ? view.setUint16(at, value, true) : view.setUint32(at, value, true)));
  return new Uint8Array(view.buffer);
}

// files: [{ name, bytes }] -> Blob
export function writeZip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const { name, bytes } of files) {
    const title = new TextEncoder().encode(name);
    // 0x0800: the name is UTF-8. 0x5C21: a day of 2026, the same for all, so equal files give an equal zip.
    const shared = [[0x0800, 2], [0, 2], [0, 2], [0x5C21, 2], [checkSum(bytes), 4], [bytes.length, 4], [bytes.length, 4], [title.length, 2],
      [0, 2]];
    const place = start => {
      let offset = start;
      return shared.map(([value, width]) => {
        offset += width;
        return [offset - width, width, value];
      });
    };
    const local = header(30, [[0, 4, 0x04034B50], [4, 2, 20], ...place(6)]);
    list.push(header(46, [[0, 4, 0x02014B50], [4, 2, 20], [6, 2, 20], ...place(8), [42, 4, at]]), title);
    parts.push(local, title, bytes);
    at += local.length + title.length + bytes.length;
  }
  const size = list.reduce((sum, part) => sum + part.length, 0);
  const end = header(22, [[0, 4, 0x06054B50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, at]]);
  return new Blob([...parts, ...list, end], { type: "application/zip" });
}

// Uint8Array -> [{ name, read() -> Uint8Array }]
export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054B50) {
    end--;
  }
  if (end < 0) {
    throw new Error("Это не zip-архив или он повреждён");
  }
  const count = Math.min(view.getUint16(end + 10, true), FILE_LIMIT);
  const files = [];
  let at = view.getUint32(end + 16, true);
  for (let index = 0; index < count && view.getUint32(at, true) === 0x02014B50; index++) {
    const [method, packed, full] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint32(at + 24, true)];
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map(place => view.getUint16(at + place, true));
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
    at += 46 + nameSize + extraSize + noteSize;
    if (name.endsWith("/") || full > LONGEST) {
      continue;
    }
    files.push({ name, async read() {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const body = bytes.subarray(start, start + packed);
      if (method === 0) {
        return body;
      }
      if (method !== 8) {
        throw new Error(`${name}: незнакомое сжатие`);
      }
      return new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw")))
        .arrayBuffer());
    } });
  }
  return files;
}
