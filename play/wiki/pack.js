// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Writing a zip (spec WK-07): exports, Word files. Shared with the page. Reading is unpack.mjs.
const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let i = 0; i < 8; i++) {
    value = value & 1 ? (value >>> 1) ^ 0xEDB88320 : value >>> 1;
  }
  return value >>> 0;
});
const PACKED_ALREADY = /\.(png|jpe?g|webp|gif|mp[34]|webm|m4[av]|zip|docx|xlsx|pdf|avif|heic|ogg)$/i;
const DAY = (now => ({ day: ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
  time: (now.getHours() << 11) | (now.getMinutes() << 5) }));

export function crc32(bytes) {
  let value = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    value = TABLE[(value ^ bytes[i]) & 0xFF] ^ (value >>> 8);
  }
  return (value ^ 0xFFFFFFFF) >>> 0;
}

// kind: "deflate-raw" for a zip, "deflate" for a PDF.
export async function deflate(bytes, kind = "deflate-raw") {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream(kind))).arrayBuffer());
}

export const joinBytes = parts => {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => {
    whole.set(part, at);
    return at + part.length;
  }, 0);
  return whole;
};

function header(mark, fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 4)));
  view.setUint32(0, mark, true);
  let at = 4;
  for (const [size, value] of fields) {
    if (size === 2) {
      view.setUint16(at, value, true);
    } else {
      view.setUint32(at, value, true);
    }
    at += size;
  }
  return new Uint8Array(view.buffer);
}

// files: [{ name, bytes | text }] -> the bytes of the archive.
export async function packZip(files, now = new Date()) {
  const { day, time } = DAY(now);
  const [parts, list] = [[], []];
  let at = 0;
  for (const file of files) {
    const bytes = file.bytes || new TextEncoder().encode(file.text);
    const isStored = PACKED_ALREADY.test(file.name) || bytes.length < 64;
    const packed = isStored ? bytes : await deflate(bytes);
    const name = new TextEncoder().encode(file.name);
    const shared = [[2, 20], [2, 0x0800], [2, isStored ? 0 : 8], [2, time], [2, day], [4, crc32(bytes)], [4, packed.length],
      [4, bytes.length], [2, name.length], [2, 0]];
    const head = header(0x04034B50, shared);
    parts.push(head, name, packed);
    list.push(header(0x02014B50, [[2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
    at += head.length + name.length + packed.length;
    if (at > 0xFFFFFFF0) {
      throw new Error("Архив больше 4 ГБ: выгрузите папками");
    }
  }
  const folder = joinBytes(list);
  if (files.length > 65000) {
    throw new Error("В архиве больше 65 тысяч файлов: выгрузите папками");
  }
  return joinBytes([...parts, folder,
    header(0x06054B50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, folder.length], [4, at], [2, 0]])]);
}
