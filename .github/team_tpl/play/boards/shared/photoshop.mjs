// A Photoshop file (.psd, .psb): the ready picture of all layers together that Photoshop puts at the end of the file. Layers are not read.
const MOST_POINTS = 120_000_000;
const MODE = { gray: 1, indexed: 2, rgb: 3, cmyk: 4, duotone: 8 };

// side: the longest side of what comes out; a larger picture is read with a step. -> { width, height, whole: [w, h], pixels: RGBA }
export function readPsd(bytes, { side = 2048 } = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sign = String.fromCharCode(...bytes.subarray(0, 4));
  const version = bytes.length > 30 ? view.getUint16(4) : 0;
  if (sign !== "8BPS" || ![1, 2].includes(version)) {
    throw new Error("это не файл Photoshop");
  }
  const [channels, high, wide, depth, mode] = [view.getUint16(12), view.getUint32(14), view.getUint32(18), view.getUint16(22),
    view.getUint16(24)];
  if (!wide || !high || wide * high > MOST_POINTS || channels < 1 || channels > 56) {
    throw new Error("картинка внутри слишком велика");
  }
  if (![8, 16].includes(depth) || !Object.values(MODE).includes(mode)) {
    throw new Error("такой вид цвета (Lab, 1 или 32 бита) здесь не показывается");
  }
  const palette = bytes.subarray(30, 30 + view.getUint32(26));
  let at = 30 + view.getUint32(26);
  at += 4 + view.getUint32(at);
  at += version === 2 ? 8 + Number(view.getBigUint64(at)) : 4 + view.getUint32(at);
  if (at + 2 > bytes.length) {
    throw new Error("в файле нет готовой картинки: сохраните его в Photoshop с галочкой «Совместимость»");
  }
  const packing = view.getUint16(at);
  at += 2;
  if (packing > 1) {
    throw new Error("картинка внутри сжата незнакомым образом");
  }
  const step = Math.max(1, Math.ceil(Math.max(wide, high) / side));
  const [width, height] = [Math.ceil(wide / step), Math.ceil(high / step)];
  const used = Math.min(channels, { [MODE.rgb]: 4, [MODE.cmyk]: 5, [MODE.indexed]: 1 }[mode] || 2);
  const sizeOfPoint = depth / 8;
  const lineBytes = wide * sizeOfPoint;
  const planes = Array.from({ length: used }, () => new Uint8Array(width * height));
  const line = new Uint8Array(lineBytes);
  const lengths = version === 2 ? 4 : 2;
  let data = packing ? at + channels * high * lengths : at;
  for (let channel = 0; channel < used; channel++) {
    for (let row = 0; row < high; row++) {
      const length = packing ? (version === 2 ? view.getUint32(at + (channel * high + row) * 4) : view.getUint16(at
        + (channel * high + row) * 2)) : lineBytes;
      if (row % step === 0) {
        packing ? unpack(bytes, data, Math.min(bytes.length, data + length), line) : line.set(bytes.subarray(data, data + lineBytes));
        for (let column = 0; column < width; column++) {
          planes[channel][(row / step) * width + column] = line[column * step * sizeOfPoint];
        }
      }
      data += length;
    }
  }
  return { width, height, whole: [wide, high], pixels: pixelsOf(planes, mode, palette, width * height) };
}

// One line: a number n >= 0 is followed by n + 1 bytes as they are, n < 0 by one byte that repeats 1 - n times.
function unpack(bytes, from, to, line) {
  let place = 0;
  for (let at = from; at < to && place < line.length;) {
    const count = (bytes[at] << 24) >> 24;
    at += 1;
    if (count >= 0) {
      line.set(bytes.subarray(at, Math.min(to, at + Math.min(count + 1, line.length - place))), place);
      place += count + 1;
      at += count + 1;
    } else if (count !== -128) {
      line.fill(bytes[at], place, place + 1 - count);
      place += 1 - count;
      at += 1;
    }
  }
}

function pixelsOf(planes, mode, palette, count) {
  const pixels = new Uint8ClampedArray(count * 4).fill(255);
  const [first, second, third, fourth, fifth] = planes;
  for (let index = 0; index < count; index++) {
    const place = index * 4;
    if (mode === MODE.rgb) {
      pixels[place] = first[index];
      pixels[place + 1] = (second || first)[index];
      pixels[place + 2] = (third || first)[index];
      pixels[place + 3] = fourth ? fourth[index] : 255;
    } else if (mode === MODE.cmyk) {
      const black = fourth[index] / 255;
      [first, second, third].forEach((plane, part) => {
        pixels[place + part] = plane[index] * black;
      });
      pixels[place + 3] = fifth ? fifth[index] : 255;
    } else if (mode === MODE.indexed) {
      [0, 256, 512].forEach((shift, part) => {
        pixels[place + part] = palette[shift + first[index]];
      });
    } else {
      pixels.fill(first[index], place, place + 3);
      pixels[place + 3] = second ? second[index] : 255;
    }
  }
  return pixels;
}
