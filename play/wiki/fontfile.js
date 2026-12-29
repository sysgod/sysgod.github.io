// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A TrueType font for a PDF (spec WK-07): which picture a letter has, how wide it is, and a smaller copy that holds the used letters only.
// Shared with the page. The font itself is fonts/LiberationSans.ttf (OFL licence beside it).
const nameAt = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));

export function openFont(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map(Array.from({ length: data.getUint16(4) }, (_, index) => [nameAt(bytes, 12 + index * 16),
    { at: data.getUint32(20 + index * 16), size: data.getUint32(24 + index * 16) }]));
  const place = name => tables.get(name).at;
  const units = data.getUint16(place("head") + 18);
  const isLong = data.getInt16(place("head") + 50) === 1;
  const count = data.getUint16(place("maxp") + 4);
  const wide = data.getUint16(place("hhea") + 34);
  const glyphAt = glyph => place("glyf")
    + (isLong ? data.getUint32(place("loca") + glyph * 4) : data.getUint16(place("loca") + glyph * 2) * 2);
  const letters = readLetters(data, place("cmap"));
  const widthOf = glyph => data.getUint16(place("hmtx") + Math.min(glyph, wide - 1) * 4) * 1000 / units;

  // A letter like «й» is made of two others: they have to come along.
  const withParts = given => {
    const all = new Set([0, ...given]);
    for (const glyph of all) {
      const at = glyphAt(glyph);
      if (glyphAt(glyph + 1) === at || data.getInt16(at) >= 0) {
        continue;
      }
      for (let part = at + 10, flags = 0x20; flags & 0x20;) {
        flags = data.getUint16(part);
        all.add(data.getUint16(part + 2));
        part += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      }
    }
    return all;
  };

  // Numbers of the glyphs stay the same, the pictures of the others become empty.
  function subset(used) {
    const kept = withParts(used);
    const [parts, places] = [[], new Uint8Array((count + 1) * 4)];
    const placeView = new DataView(places.buffer);
    let at = 0;
    for (let glyph = 0; glyph < count; glyph++) {
      placeView.setUint32(glyph * 4, at);
      if (kept.has(glyph)) {
        const body = bytes.subarray(glyphAt(glyph), glyphAt(glyph + 1));
        parts.push(body, new Uint8Array((4 - body.length % 4) % 4));
        at += body.length + (4 - body.length % 4) % 4;
      }
    }
    placeView.setUint32(count * 4, at);
    const glyphs = new Uint8Array(at);
    parts.reduce((from, part) => {
      glyphs.set(part, from);
      return from + part.length;
    }, 0);
    const head = bytes.slice(place("head"), place("head") + tables.get("head").size);
    new DataView(head.buffer).setInt16(50, 1);
    const wanted = [["cvt ", null], ["fpgm", null], ["glyf", glyphs], ["head", head], ["hhea", null], ["hmtx", null], ["loca", places],
      ["maxp", null], ["prep", null]]
      .filter(([name, body]) => body || tables.has(name))
        .map(([name, body]) => [name, body || bytes.subarray(place(name), place(name) + tables.get(name).size)]);
    return joinTables(wanted);
  }
  return { units, glyphOf: code => letters.get(code) || 0, widthOf, subset, ascent: data.getInt16(place("hhea") + 4) * 1000 / units,
    descent: data.getInt16(place("hhea") + 6) * 1000 / units };
}

function readLetters(data, at) {
  const letters = new Map();
  for (let index = 0; index < data.getUint16(at + 2); index++) {
    const from = at + data.getUint32(at + 8 + index * 8);
    if (data.getUint16(from) !== 4) {
      continue;
    }
    const pieces = data.getUint16(from + 6) / 2;
    for (let piece = 0; piece < pieces; piece++) {
      const end = data.getUint16(from + 14 + piece * 2);
      const start = data.getUint16(from + 16 + pieces * 2 + piece * 2);
      const delta = data.getInt16(from + 16 + pieces * 4 + piece * 2);
      const shiftAt = from + 16 + pieces * 6 + piece * 2;
      const shift = data.getUint16(shiftAt);
      for (let code = start; code <= end && code < 0xFFFF; code++) {
        const glyph = shift ? data.getUint16(shiftAt + shift + (code - start) * 2) : code;
        if (glyph && !letters.has(code)) {
          letters.set(code, shift ? (glyph + delta) & 0xFFFF : (code + delta) & 0xFFFF);
        }
      }
    }
  }
  return letters;
}

function joinTables(list) {
  const head = new Uint8Array(12 + list.length * 16);
  const view = new DataView(head.buffer);
  const power = Math.floor(Math.log2(list.length));
  view.setUint32(0, 0x00010000);
  [list.length, 16 << power, power, list.length * 16 - (16 << power)].forEach((value, index) => view.setUint16(4 + index * 2, value));
  let at = head.length;
  const parts = [head];
  list.forEach(([name, body], index) => {
    const place = 12 + index * 16;
    head.set([...name].map(letter => letter.charCodeAt(0)), place);
    const padded = new Uint8Array(body.length + (4 - body.length % 4) % 4);
    padded.set(body);
    const sums = new DataView(padded.buffer);
    let sum = 0;
    for (let i = 0; i < padded.length; i += 4) {
      sum = (sum + sums.getUint32(i)) >>> 0;
    }
    view.setUint32(place + 4, sum);
    view.setUint32(place + 8, at);
    view.setUint32(place + 12, body.length);
    parts.push(padded);
    at += padded.length;
  });
  const whole = new Uint8Array(at);
  parts.reduce((from, part) => {
    whole.set(part, from);
    return from + part.length;
  }, 0);
  return whole;
}
