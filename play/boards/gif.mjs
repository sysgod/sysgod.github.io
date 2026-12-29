// Moving GIF pictures without a library: createImageBitmap shows only the first frame, and Safari has no ImageDecoder.
//   const movie = await readMovie(blob)      null when the picture does not move
//   movie.frameAt(milliseconds) -> { image, next }       next = in how many milliseconds the picture changes
const MOVIE_PIXELS = 24 * 1024 * 1024;
const FASTEST_MS = 20;
const USUAL_MS = 100;

// The words of LZW, packed from the lowest bit. Returns one colour number per point.
function unpack(bytes, codeSize, count) {
  const clear = 1 << codeSize;
  const end = clear + 1;
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let code = 0; code < clear; code++) {
    suffix[code] = code;
  }
  const points = new Uint8Array(count);
  let filled = 0;
  let size = codeSize + 1;
  let next = end + 1;
  let previous = -1;
  let first = 0;
  let bits = 0;
  let held = 0;
  for (let at = 0; at < bytes.length && filled < count;) {
    while (held < size && at < bytes.length) {
      bits |= bytes[at] << held;
      held += 8;
      at += 1;
    }
    while (held >= size && filled < count) {
      let code = bits & ((1 << size) - 1);
      bits >>>= size;
      held -= size;
      if (code === clear) {
        size = codeSize + 1;
        next = end + 1;
        previous = -1;
        continue;
      }
      if (code === end || code > next) {
        return points;
      }
      const wanted = code;
      let depth = 0;
      if (previous < 0) {
        points[filled++] = suffix[code];
        first = suffix[code];
        previous = code;
        continue;
      }
      if (code === next) {
        stack[depth++] = first;
        code = previous;
      }
      while (code >= clear) {
        stack[depth++] = suffix[code];
        code = prefix[code];
      }
      first = suffix[code];
      stack[depth++] = first;
      while (depth > 0 && filled < count) {
        points[filled++] = stack[--depth];
      }
      if (next < 4096) {
        prefix[next] = previous;
        suffix[next] = first;
        next += 1;
        if (next === 1 << size && size < 12) {
          size += 1;
        }
      }
      previous = wanted;
    }
  }
  return points;
}

// Frames as they lie in the file: { left, top, width, height, delay, disposal, transparent, palette, isInterlaced, codeSize, data }.
export function parseGif(bytes) {
  const word = at => bytes[at] | bytes[at + 1] << 8;
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "GIF8") {
    return null;
  }
  const picture = { width: word(6), height: word(8), frames: [] };
  let at = 13;
  const readPalette = flags => {
    const length = 3 * 2 ** ((flags & 7) + 1);
    const palette = bytes.subarray(at, at + length);
    at += length;
    return palette;
  };
  const readBlocks = isKept => {
    const blocks = [];
    while (at < bytes.length && bytes[at]) {
      isKept && blocks.push(bytes.subarray(at + 1, at + 1 + bytes[at]));
      at += bytes[at] + 1;
    }
    at += 1;
    const whole = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 0));
    blocks.reduce((place, block) => {
      whole.set(block, place);
      return place + block.length;
    }, 0);
    return whole;
  };
  const common = bytes[10] & 0x80 ? readPalette(bytes[10]) : null;
  let control = {};
  while (at < bytes.length && bytes[at] !== 0x3b) {
    if (bytes[at] === 0x21) {
      if (bytes[at + 1] === 0xf9) {
        const flags = bytes[at + 3];
        control = { delay: word(at + 4) * 10, disposal: flags >> 2 & 7, transparent: flags & 1 ? bytes[at + 6] : -1 };
      }
      at += 2;
      readBlocks(false);
    } else if (bytes[at] === 0x2c) {
      const frame = { left: word(at + 1), top: word(at + 3), width: word(at + 5), height: word(at + 7), delay: 0, disposal: 0,
        transparent: -1, ...control };
      const flags = bytes[at + 9];
      at += 10;
      frame.palette = flags & 0x80 ? readPalette(flags) : common;
      frame.isInterlaced = !!(flags & 0x40);
      frame.codeSize = bytes[at];
      at += 1;
      frame.data = readBlocks(true);
      frame.delay = frame.delay < FASTEST_MS ? USUAL_MS : frame.delay;
      picture.frames.push(frame);
      control = {};
    } else {
      break;
    }
  }
  return picture;
}

function rowOrder(height, isInterlaced) {
  const rows = Array.from({ length: height }, (_, row) => row);
  return isInterlaced ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([start, step]) =>
    rows.filter(row => row >= start && (row - start) % step === 0))
    : rows;
}

// Draws one frame over what lies on the sheet already. sheet = red, green, blue, opacity of every point.
export function drawFrame(sheet, sheetWidth, frame) {
  const points = unpack(frame.data, frame.codeSize, frame.width * frame.height);
  const sheetHeight = sheet.length / 4 / sheetWidth;
  rowOrder(frame.height, frame.isInterlaced).forEach((row, index) => {
    const y = frame.top + row;
    for (let x = 0; x < frame.width && y < sheetHeight; x++) {
      const color = points[index * frame.width + x];
      if (color !== frame.transparent && frame.left + x < sheetWidth) {
        const place = (y * sheetWidth + frame.left + x) * 4;
        sheet[place] = frame.palette[color * 3];
        sheet[place + 1] = frame.palette[color * 3 + 1];
        sheet[place + 2] = frame.palette[color * 3 + 2];
        sheet[place + 3] = 255;
      }
    }
  });
}

function wipe(sheet, sheetWidth, { left, top, width, height }) {
  for (let row = top; row < top + height; row++) {
    sheet.fill(0, (row * sheetWidth + left) * 4, (row * sheetWidth + Math.min(sheetWidth, left + width)) * 4);
  }
}

export async function readMovie(blob) {
  const picture = blob.type === "image/gif" ? parseGif(new Uint8Array(await blob.arrayBuffer())) : null;
  if (!picture || picture.frames.length < 2) {
    return null;
  }
  const { width, height } = picture;
  // A very long movie keeps its first part: the memory of a phone is dearer than its end.
  const frames = picture.frames.slice(0, Math.max(1, Math.floor(MOVIE_PIXELS / (width * height))));
  const sheet = new Uint8ClampedArray(width * height * 4);
  const images = [];
  for (const frame of frames) {
    const before = frame.disposal === 3 ? sheet.slice() : null;
    drawFrame(sheet, width, frame);
    images.push(await createImageBitmap(new ImageData(sheet.slice(), width, height)));
    if (before) {
      sheet.set(before);
    } else if (frame.disposal === 2) {
      wipe(sheet, width, frame);
    }
  }
  const total = frames.reduce((sum, frame) => sum + frame.delay, 0);
  return {
    images, total,
    frameAt(moment) {
      let rest = moment % total;
      const index = frames.findIndex(frame => {
        rest -= frame.delay;
        return rest < 0;
      });
      return { image: images[Math.max(0, index)], next: Math.max(1, -rest) };
    },
    close: () => images.forEach(image => image.close()),
  };
}
