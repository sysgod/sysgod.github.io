// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Opens files that came from outside: zip archives and packed streams (spec WK-07). Shared with the page.
//   Nobody vouches for such a file, so everything is counted while it is being read, never believed from its own headers: how many files,
//   how deep, how large after unpacking, how many times larger than packed, how long it takes. A name never leads out of its folder.

export const UNPACK_LIMITS = {
  archiveBytes: 200_000_000,     // the file a person has chosen
  files: 5000,
  fileBytes: 60_000_000,         // one file after unpacking
  totalBytes: 600_000_000,       // all of them together
  ratio: 200,                    // a packed text is 5-20 times smaller; an archive that wants to fill the memory is 1000 times smaller
  ratioFrom: 1_000_000,          // small files of equal letters are honest
  depth: 20,                     // folders in folders
  archives: 2,                   // an archive inside an archive: big exports of other notebooks do that once
  seconds: 120,
};

export class UnpackError extends Error {}
const stop = message => {
  throw new UnpackError(message);
};
const megabytes = bytes => `${Math.round(bytes / 1_000_000)} МБ`;

// One guard for the whole import: every archive in it, every file of them.
export function createGuard(given = {}) {
  const limits = { ...UNPACK_LIMITS, ...given };
  const started = Date.now();
  let [files, bytes] = [0, 0];
  return {
    limits,
    checkTime() {
      if (Date.now() - started > limits.seconds * 1000) {
        stop(`Файл читается дольше ${limits.seconds} секунд, поэтому остановлен. Разделите его`);
      }
    },
    takeFile() {
      files += 1;
      if (files > limits.files) {
        stop(`В архиве больше ${limits.files} файлов. Разделите его`);
      }
    },
    takeBytes(count) {
      bytes += count;
      if (bytes > limits.totalBytes) {
        stop(`После распаковки больше ${megabytes(limits.totalBytes)}. Разделите архив`);
      }
      this.checkTime();
    },
  };
}

// kind: deflate-raw (zip) or deflate (PDF). isLoose: what was read before the damaged place is given back (a PDF often ends so).
export async function inflate(packed, guard, { kind = "deflate-raw", name = "Файл", isLoose = false } = {}) {
  const { fileBytes, ratio, ratioFrom } = guard.limits;
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream(kind)).getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.length;
      guard.takeBytes(value.length);
      if (size > fileBytes) {
        stop(`${name}: после распаковки больше ${megabytes(fileBytes)}`);
      }
      if (size > ratioFrom && size > packed.length * ratio) {
        stop(`${name}: сжат больше чем в ${ratio} раз, такой файл не открываем`);
      }
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof UnpackError) {
      throw error;
    }
    if (!isLoose || !parts.length) {
      stop(`${name}: файл повреждён`);
    }
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

// "a/../../b", "C:\x", "/etc", names with signs of control: null. The answer uses only "/" between folders.
export function safeName(given, depth = UNPACK_LIMITS.depth) {
  const name = String(given).replace(/\\/g, "/");
  const parts = name.split("/");
  const isOut = /^\/|^[a-z]:/i.test(name) || parts.some(part => part === ".." || part === ".") || /[\u0000-\u001f\u007f]/.test(name);
  return isOut || !name || name.length > 1000 || parts.length > depth ? null : name;
}

const decoder = new TextDecoder("utf-8", { fatal: true });
// Old archivers of Windows write names in the letters of DOS.
function nameText(bytes, isUtf) {
  try {
    return decoder.decode(bytes);
  } catch {
    return new TextDecoder(isUtf ? "utf-8" : "ibm866").decode(bytes);
  }
}

const END_MARK = 0x06054B50;
const ENTRY_MARK = 0x02014B50;
const LOCAL_MARK = 0x04034B50;
const NOISE = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i;

// Uint8Array -> { files: [{ name, size, read() }], skipped: [{ name, why }] }
export function openArchive(bytes, guard = createGuard()) {
  const { limits } = guard;
  if (bytes.length > limits.archiveBytes) {
    stop(`Архив больше ${megabytes(limits.archiveBytes)}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const last = Math.max(0, bytes.length - 22 - 65535);
  while (end >= last && view.getUint32(end, true) !== END_MARK) {
    end -= 1;
  }
  if (end < last || end < 0) {
    stop("Это не zip-архив или он повреждён");
  }
  const [count, listAt] = [view.getUint16(end + 10, true), view.getUint32(end + 16, true)];
  if (count === 0xFFFF || listAt === 0xFFFFFFFF) {
    stop(`В архиве больше ${limits.files} файлов или он больше 4 ГБ. Разделите его`);
  }
  const [files, skipped, places] = [[], [], new Set()];
  let at = listAt;
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== ENTRY_MARK) {
      stop("Список файлов в архиве повреждён");
    }
    const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)];
    const [packed, size] = [view.getUint32(at + 20, true), view.getUint32(at + 24, true)];
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map(place => view.getUint16(at + place, true));
    const local = view.getUint32(at + 42, true);
    const given = nameText(bytes.subarray(at + 46, at + 46 + nameSize), (flags & 0x0800) !== 0);
    at += 46 + nameSize + extraSize + noteSize;
    if (given.endsWith("/") || NOISE.test(given)) {
      continue;
    }
    guard.takeFile();
    const name = safeName(given, limits.depth);
    const why = !name ? "путь ведёт за пределы папки или слишком глубокий" : flags & 1 ? "закрыт паролем"
      : ![0, 8].includes(method) ? "незнакомое сжатие" : size > limits.fileBytes ? `больше ${megabytes(limits.fileBytes)}`
        // Two names over the same bytes: this is how a small archive promises terabytes.
        : places.has(local) ? "повторяет другой файл архива" : "";
    if (why) {
      skipped.push({ name: given.slice(0, 200), why });
      continue;
    }
    places.add(local);
    files.push({ name, size, read: () => readEntry({ bytes, view, local, packed, method, name }, guard) });
  }
  return { files, skipped };
}

async function readEntry({ bytes, view, local, packed, method, name }, guard) {
  if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL_MARK) {
    stop(`${name}: файл в архиве повреждён`);
  }
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  if (start + packed > bytes.length) {
    stop(`${name}: файл в архиве оборван`);
  }
  const body = bytes.subarray(start, start + packed);
  if (method === 8) {
    return inflate(body, guard, { name });
  }
  guard.takeBytes(body.length);
  return body.slice();
}

export const isArchive = bytes => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] < 9 && bytes[3] < 9;
