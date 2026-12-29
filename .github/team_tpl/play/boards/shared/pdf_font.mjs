// What a PDF needs to know of a TrueType font: which picture stands for a letter, how wide it is, its measures. Nothing is drawn here.
const wordAt = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

// Letter -> number of its picture. Tables of formats 4 (the common letters) and 12 (all of them) are enough for any font of today.
function lettersOf(view, table) {
  const found = new Map();
  const count = view.getUint16(table + 2);
  for (let index = 0; index < count; index++) {
    const start = table + view.getUint32(table + 4 + index * 8 + 4);
    const format = view.getUint16(start);
    if (format === 4) {
      const segments = view.getUint16(start + 6) / 2;
      const [ends, starts] = [start + 14, start + 16 + segments * 2];
      const [shifts, offsets] = [starts + segments * 2, starts + segments * 4];
      for (let segment = 0; segment < segments; segment++) {
        const [first, last] = [view.getUint16(starts + segment * 2), view.getUint16(ends + segment * 2)];
        const [shift, offset] = [view.getUint16(shifts + segment * 2), view.getUint16(offsets + segment * 2)];
        for (let code = first; code <= last && code !== 0xffff; code++) {
          const picture = offset ? view.getUint16(offsets + segment * 2 + offset + (code - first) * 2) : code;
          const glyph = picture || !offset ? (picture + shift) & 0xffff : 0;
          glyph && !found.has(code) && found.set(code, glyph);
        }
      }
    } else if (format === 12) {
      const groups = view.getUint32(start + 12);
      for (let group = 0; group < groups; group++) {
        const at = start + 16 + group * 12;
        const [first, last, glyph] = [view.getUint32(at), view.getUint32(at + 4), view.getUint32(at + 8)];
        for (let code = first; code <= last; code++) {
          found.has(code) || found.set(code, glyph + code - first);
        }
      }
    }
  }
  return found;
}

// bytes: Uint8Array of a .ttf. Widths and measures come in thousandths of the size of a letter, as a PDF wants them.
export function readFont(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map();
  for (let index = 0; index < view.getUint16(4); index++) {
    const at = 12 + index * 16;
    tables.set(wordAt(view, at), view.getUint32(at + 8));
  }
  const [head, across, widths] = ["head", "hhea", "hmtx"].map(name => tables.get(name));
  const unit = 1000 / view.getUint16(head + 18);
  const measured = view.getUint16(across + 34);
  const letters = lettersOf(view, tables.get("cmap"));
  return {
    bytes, box: [36, 38, 40, 42].map(at => Math.round(view.getInt16(head + at) * unit)),
    ascent: Math.round(view.getInt16(across + 4) * unit), descent: Math.round(view.getInt16(across + 6) * unit),
    glyphOf: letter => letters.get(letter.codePointAt(0)) || 0,
    widthOf: glyph => view.getUint16(widths + Math.min(glyph, measured - 1) * 4) * unit,
  };
}
