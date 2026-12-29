// A TIFF picture (scans, prints) as dots for a canvas: no browser of the studio opens it itself. Reads what scanners and Photoshop write:
// 1, 8 and 16 bits, grey, RGB, palette, CMYK, strips and tiles, no packing, LZW, Deflate, PackBits. Anything else is refused in words.
const KNOWN = { 256: "width", 257: "height", 258: "bits", 259: "packing", 262: "colours", 273: "places", 277: "samples", 278: "stripRows",
  279: "sizes", 284: "planes", 317: "predictor", 320: "palette", 322: "tileWidth", 323: "tileHeight", 324: "places", 325: "sizes" };
const TYPE_BYTES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
const MOST_DOTS = 60000000;

function readFields(view) {
  const isLittle = view.getUint16(0) === 0x4949;
  if ((!isLittle && view.getUint16(0) !== 0x4D4D) || view.getUint16(2, isLittle) !== 42) {
    throw new Error("Это не TIFF");
  }
  const start = view.getUint32(4, isLittle);
  const fields = { bits: [1], packing: [1], samples: [1], predictor: [1], planes: [1], colours: [1] };
  for (let index = 0; index < view.getUint16(start, isLittle); index++) {
    const at = start + 2 + index * 12;
    const name = KNOWN[view.getUint16(at, isLittle)];
    const type = view.getUint16(at + 2, isLittle);
    const count = view.getUint32(at + 4, isLittle);
    const size = TYPE_BYTES[type];
    if (name && size && size <= 4) {
      const from = size * count > 4 ? view.getUint32(at + 8, isLittle) : at + 8;
      fields[name] = Array.from({ length: count }, (_, item) => (size === 1 ? view.getUint8(from + item)
        : size === 2 ? view.getUint16(from + item * 2, isLittle) : view.getUint32(from + item * 4, isLittle)));
    }
  }
  return { fields, isLittle };
}

function unpackBits(bytes) {
  const found = [];
  for (let at = 0; at < bytes.length;) {
    const count = (bytes[at] << 24) >> 24;
    at++;
    if (count >= 0) {
      for (let left = count + 1; left > 0; left--) {
        found.push(bytes[at++]);
      }
    } else if (count > -128) {
      found.push(...new Array(1 - count).fill(bytes[at]));
      at++;
    }
  }
  return Uint8Array.from(found);
}

function unpackLzw(bytes, wanted) {
  const found = new Uint8Array(wanted);
  let size = 0;
  let table = [];
  let width = 9;
  let last = null;
  let place = 0;
  const clear = () => {
    table = Array.from({ length: 258 }, (_, value) => [value]);
    width = 9;
    last = null;
  };
  clear();
  while (place + width <= bytes.length * 8 && size < wanted) {
    let code = 0;
    for (let left = width; left > 0; left--, place++) {
      code = (code << 1) | ((bytes[place >> 3] >> (7 - (place & 7))) & 1);
    }
    if (code === 257) {
      break;
    }
    if (code === 256) {
      clear();
      continue;
    }
    const entry = table[code] || (last && [...last, last[0]]);
    if (!entry) {
      throw new Error("Картинка TIFF повреждена");
    }
    found.set(entry.slice(0, wanted - size), size);
    size += entry.length;
    if (last) {
      table.push([...last, entry[0]]);
    }
    last = entry;
    width = table.length >= 2047 ? 12 : table.length >= 1023 ? 11 : table.length >= 511 ? 10 : 9;
  }
  return found;
}

async function unpack(bytes, packing, wanted) {
  switch (packing) {
    case 1: return bytes;
    case 5: return unpackLzw(bytes, wanted);
    case 8:
    case 32946: return new Uint8Array(
      await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
    case 32773: return unpackBits(bytes);
    default: throw new Error("Такая упаковка TIFF не открывается. Сохраните картинку как PNG или JPEG");
  }
}

// One dot as red, green, blue, opacity. values: its samples from 0 to 255.
function dotOf(colours, values, palette, index) {
  switch (colours) {
    case 0: return [255 - values[0], 255 - values[0], 255 - values[0], 255];
    case 1: return [values[0], values[0], values[0], 255];
    case 2: return [values[0], values[1], values[2], values[3] ?? 255];
    case 3: {
      const third = palette.length / 3;
      return [0, 1, 2].map(part => palette[index + part * third] >> 8).concat(255);
    }
    case 5: return [0, 1, 2].map(part => (255 - values[part]) * (255 - values[3]) / 255).concat(255);
    default: throw new Error("Такие цвета TIFF не открываются. Сохраните картинку как PNG или JPEG");
  }
}

// ArrayBuffer -> ImageData of the first picture.
export async function readTiff(buffer) {
  const view = new DataView(buffer);
  const { fields, isLittle } = readFields(view);
  const [width, height, bits, samples] = [fields.width[0], fields.height[0], fields.bits[0], fields.samples[0]];
  if (width * height > MOST_DOTS || ![1, 8, 16].includes(bits) || fields.planes[0] !== 1) {
    throw new Error("Такой TIFF не открывается. Сохраните картинку как PNG или JPEG");
  }
  const picture = new ImageData(width, height);
  const boxWidth = fields.tileWidth?.[0] || width;
  const boxHeight = fields.tileHeight?.[0] || Math.min(fields.stripRows?.[0] || height, height);
  const lineBytes = Math.ceil(boxWidth * samples * bits / 8);
  const boxesAcross = Math.ceil(width / boxWidth);
  for (const [number, place] of fields.places.entries()) {
    const bytes = (await unpack(new Uint8Array(buffer, place, fields.sizes[number]), fields.packing[0], lineBytes * boxHeight)).slice();
    const [left, top] = [number % boxesAcross * boxWidth, Math.floor(number / boxesAcross) * boxHeight];
    for (let y = 0; y < boxHeight && top + y < height; y++) {
      const line = bytes.subarray(y * lineBytes, (y + 1) * lineBytes);
      const words = bits === 16 ? new DataView(line.buffer, line.byteOffset, line.length) : null;
      const isDifference = fields.predictor[0] === 2;
      const before = new Array(samples).fill(0);
      for (let x = 0; x < boxWidth; x++) {
        const values = before.map((value, sample) => {
          const at = x * samples + sample;
          if (bits === 1) {
            return ((line[at >> 3] >> (7 - (at & 7))) & 1) * 255;
          }
          const now = words ? words.getUint16(at * 2, isLittle) : line[at];
          const whole = isDifference ? (now + value) & (words ? 65535 : 255) : now;
          before[sample] = whole;
          return whole;
        });
        if (left + x < width) {
          const seen = words ? values.map(value => value >> 8) : values;
          picture.data.set(dotOf(fields.colours[0], seen, fields.palette || [], bits === 1 ? seen[0] / 255 : seen[0]),
            ((top + y) * width + left + x) * 4);
        }
      }
    }
  }
  return picture;
}
