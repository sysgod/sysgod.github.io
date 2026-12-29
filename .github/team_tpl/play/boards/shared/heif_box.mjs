// A photo of an iPhone (.heic, .heif): a box file like mp4 in which one picture lies as a grid of small ones, each one frame of H.265.
// Here only the boxes are read; the frames are decoded by the browser (photo_heic.mjs). Every number of the file is untrusted.
const [MOST_ITEMS, MOST_TILES, MOST_POINTS] = [5000, 600, 120_000_000];
const HOLDERS = ["iprp", "ipco", "iinf", "iref"];

const nameAt = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));

function boxesOf(bytes, view, from, to) {
  const boxes = [];
  for (let at = from; at + 8 <= to && boxes.length < MOST_ITEMS;) {
    let [size, start] = [view.getUint32(at), at + 8];
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      start += 8;
    }
    const end = size === 0 ? to : at + size;
    if (end <= at + 7 || end > to) {
      break;
    }
    boxes.push({ name: nameAt(bytes, at + 4), start, end });
    at = end;
  }
  return boxes;
}

// -> { tiles: [{ bytes }], codec, description, columns, rows, tileWidth, tileHeight, width, height, turns, isFlipped, small: jpeg bytes |
// null }
export function readHeif(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const top = boxesOf(bytes, view, 0, bytes.length);
  const meta = top.find(({ name }) => name === "meta");
  if (top[0]?.name !== "ftyp" || !meta) {
    throw new Error("это не фото HEIC");
  }
  const inside = (box, skip = 0) => boxesOf(bytes, view, box.start + skip, box.end);
  const parts = Object.fromEntries(inside(meta, 4).map(box => [box.name, box]));
  if (!parts.pitm || !parts.iinf || !parts.iloc || !parts.iprp) {
    throw new Error("в файле HEIC нет главного снимка");
  }
  const wide = (at, size) => (size === 8 ? Number(view.getBigUint64(at)) : size === 4 ? view.getUint32(at) : size === 2
    ? view.getUint16(at) : 0);
  const primary = wide(parts.pitm.start + 4, bytes[parts.pitm.start] ? 4 : 2);

  const kinds = new Map(inside(parts.iinf, bytes[parts.iinf.start] ? 8 : 6).filter(({ name }) => name === "infe").map(({ start }) => {
    const isLong = bytes[start] >= 3;
    return [wide(start + 4, isLong ? 4 : 2), nameAt(bytes, start + (isLong ? 10 : 8))];
  }));

  const places = new Map();
  {
    let at = parts.iloc.start;
    const version = bytes[at];
    const [offsetSize, lengthSize, baseSize, indexSize] = [bytes[at + 4] >> 4, bytes[at + 4] & 15, bytes[at + 5] >> 4,
      version ? bytes[at + 5] & 15 : 0];
    const idSize = version < 2 ? 2 : 4;
    const count = Math.min(MOST_ITEMS, wide(at + 6, idSize));
    at += 6 + idSize;
    for (let i = 0; i < count && at < parts.iloc.end; i++) {
      const id = wide(at, idSize);
      at += idSize;
      const isInner = version > 0 && (view.getUint16(at) & 15) === 1;
      at += (version > 0 ? 2 : 0) + 2;
      const base = wide(at, baseSize);
      at += baseSize;
      const pieces = view.getUint16(at);
      at += 2;
      const extents = [];
      for (let j = 0; j < pieces && at < parts.iloc.end; j++) {
        at += indexSize;
        const from = base + wide(at, offsetSize) + (isInner ? parts.idat?.start || 0 : 0);
        extents.push([from, from + wide(at + offsetSize, lengthSize)]);
        at += offsetSize + lengthSize;
      }
      places.set(id, extents);
    }
  }
  const dataOf = id => {
    const extents = places.get(id) || [];
    const whole = new Uint8Array(extents.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, bytes.length) - from), 0));
    let filled = 0;
    extents.forEach(([from, to]) => {
      const piece = bytes.subarray(from, to);
      whole.set(piece, filled);
      filled += piece.length;
    });
    return whole;
  };

  const links = [];
  if (parts.iref) {
    const idSize = bytes[parts.iref.start] ? 4 : 2;
    inside(parts.iref, 4).forEach(({ name, start }) => {
      const count = view.getUint16(start + idSize);
      links.push({ name, from: wide(start, idSize),
        to: Array.from({ length: Math.min(count, MOST_ITEMS) }, (_, index) => wide(start + idSize + 2 + index * idSize, idSize)) });
    });
  }

  const properties = Object.fromEntries(inside(parts.iprp).filter(({ name }) => HOLDERS.includes(name)
    || name === "ipma").map(box => [box.name, box]));
  const all = properties.ipco ? inside(properties.ipco) : [];
  const owned = new Map();
  {
    let at = properties.ipma?.start ?? 0;
    const [version, isLong] = [bytes[at], bytes[at + 3] & 1];
    const count = properties.ipma ? Math.min(MOST_ITEMS, view.getUint32(at + 4)) : 0;
    at += 8;
    for (let i = 0; i < count && at < properties.ipma.end; i++) {
      const id = wide(at, version ? 4 : 2);
      at += version ? 4 : 2;
      const size = bytes[at];
      at += 1;
      owned.set(id, Array.from({ length: size }, (_, index) =>
        all[(isLong ? view.getUint16(at + index * 2) & 0x7fff : bytes[at + index] & 0x7f) - 1]).filter(Boolean));
      at += size * (isLong ? 2 : 1);
    }
  }
  const propertyOf = (id, name) => (owned.get(id) || []).find(property => property.name === name);
  const sizeOf = id => {
    const box = propertyOf(id, "ispe");
    return box ? [view.getUint32(box.start + 4), view.getUint32(box.start + 8)] : [0, 0];
  };

  const isGrid = kinds.get(primary) === "grid";
  const grid = isGrid ? dataOf(primary) : null;
  const tileIds = isGrid ? links.find(({ name, from }) => name === "dimg" && from === primary)?.to || [] : [primary];
  const [rows, columns] = isGrid ? [grid[2] + 1, grid[3] + 1] : [1, 1];
  const [width, height] = sizeOf(primary);
  const [tileWidth, tileHeight] = sizeOf(tileIds[0]);
  const config = propertyOf(tileIds[0], "hvcC");
  const isReadable = !!config && kinds.get(tileIds[0]) === "hvc1" && tileIds.length >= rows * columns && tileIds.length <= MOST_TILES;
  if (width * height > MOST_POINTS || (isReadable && !(tileWidth && tileHeight))) {
    throw new Error("снимок слишком велик");
  }
  const turn = propertyOf(primary, "irot");
  return { width, height, rows, columns, tileWidth, tileHeight, turns: turn ? bytes[turn.start] & 3 : 0,
    mirror: propertyOf(primary, "imir") ? bytes[propertyOf(primary, "imir").start] & 1 : -1,
    codec: isReadable ? codecOf(bytes.subarray(config.start, config.end)) : "",
      description: isReadable ? bytes.slice(config.start, config.end) : null,
    tiles: isReadable ? tileIds.slice(0, rows * columns).map(dataOf) : [],
      small: smallPicture([...kinds].filter(([, kind]) => kind === "Exif" || kind === "jpeg").map(([id]) => dataOf(id))) };
}

// "hvc1.1.6.L120.B0": the browser asks for the profile of the frames in this form.
function codecOf(config) {
  const space = ["", "A", "B", "C"][config[1] >> 6];
  const flags = new DataView(config.buffer, config.byteOffset).getUint32(2);
  let turned = 0;
  for (let i = 0; i < 32; i++) {
    turned = (turned * 2) + ((flags >>> i) & 1);
  }
  const rest = [...config.subarray(6, 12)];
  while (rest.length && !rest.at(-1)) {
    rest.pop();
  }
  return [`hvc1.${space}${config[1] & 31}`, turned.toString(16).toUpperCase(), `${config[1] & 32 ? "H" : "L"}${config[12]}`,
    ...rest.map(value => value.toString(16).toUpperCase())].join(".");
}

// The small JPEG that a camera puts beside the big picture.
function smallPicture(parts) {
  for (const part of parts) {
    for (let at = 0; at + 4 < part.length; at++) {
      if (part[at] === 0xff && part[at + 1] === 0xd8 && part[at + 2] === 0xff) {
        return part.slice(at);
      }
    }
  }
  return null;
}
