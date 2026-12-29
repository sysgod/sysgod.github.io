// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A PDF out of the parts of flow.mjs (spec WK-07): real letters that can be found and copied, links, a table of contents, pictures. Shared
// with
// the page. Sizes are in points of PDF: 72 in an inch.
import { SHEETS } from "./docxwrite.js";
import { openFont } from "./fontfile.js";
import { deflate, joinBytes } from "./pack.js";
import { pictureOf, pngDots } from "./pictures.js";
import { createGuard } from "./unpack.js";

const POINT = 72 / 25.4;
const MARGIN = 18 * POINT;
const BODY = 11;
const LINE = 1.42;
const HEADINGS = [0, 22, 17, 14, 12.5, 11.5, 11];
const CELL = 5;
const LINK_COLOUR = "2B6CB0";
const number = value => (Math.round(value * 100) / 100).toString();
const colourOf = (hex, sign = "rg") => `${[0, 2, 4].map(at => number(parseInt(hex.slice(at, at + 2), 16) / 255)).join(" ")} ${sign}`;
const hex4 = value => value.toString(16).padStart(4, "0");
const utf16 = text => `FEFF${[...Array(text.length).keys()].map(index => hex4(text.charCodeAt(index))).join("").toUpperCase()}`;

// given: { title, pages: [{ anchor, title, parts }] }
// options: { font: bytes, sheet, isWide, scale (1 = as it is), picture(target, page) -> bytes, sign(text) -> { bytes of a png } for what
// the font has not }
export async function writePdf(given, options) {
  const font = openFont(options.font);
  const used = new Map();
  const signs = new Map();
  const [short, long] = SHEETS[options.sheet] || SHEETS.A4;
  const [width, height] = (options.isWide ? [long, short] : [short, long]).map(side => side * POINT);
  const scale = Math.min(2, Math.max(0.4, options.scale || 1));
  const room = width - MARGIN * 2;
  const sheets = [];
  const pictures = new Map();
  const places = new Map();
  const outline = [];
  let sheet = null;
  let y = 0;

  const newSheet = () => {
    sheet = { lines: [], links: [], pictures: new Set() };
    sheets.push(sheet);
    y = height - MARGIN;
  };
  const need = size => {
    if (y - size < MARGIN && y < height - MARGIN - 1) {
      newSheet();
    }
  };
  const draw = line => sheet.lines.push(line);

  // ---------------- letters ----------------
  function glyphOf(letter) {
    const glyph = font.glyphOf(letter.codePointAt(0));
    if (glyph) {
      used.set(glyph, letter);
    }
    return glyph;
  }
  // A run cut into pieces: words the font knows, and signs (emoji, hieroglyphs) that come as little pictures.
  async function piecesOf(run, size) {
    const letters = [...new Intl.Segmenter("ru", { granularity: "grapheme" }).segment(run.text.replace(/\t/g, "    "))]
      .map(entry => entry.segment);
    const pieces = [];
    for (const letter of letters) {
      const known = [...letter].map(code => (code === "\n" ? -1 : glyphOf(code)));
      const isKnown = known.every(Boolean);
      const last = pieces[pieces.length - 1];
      if (letter === "\n") {
        pieces.push({ ...run, isBreak: true, glyphs: [], width: 0, size });
      } else if (!isKnown) {
        if (!signs.has(letter)) {
          signs.set(letter, options.sign ? await options.sign(letter).catch(() => null) : null);
        }
        pieces.push({ ...run, sign: signs.get(letter) ? letter : null, glyphs: [], width: size * 1.1, size });
      } else {
        const isSpace = letter === " ";
        const wide = known.reduce((sum, glyph) => sum + font.widthOf(glyph), 0) * size / 1000 + (run.strong ? size * 0.02 : 0);
        if (last && !last.sign && !last.isBreak && last.glyphs.length && last.isSpace === isSpace) {
          last.glyphs.push(...known);
          last.width += wide;
        } else {
          pieces.push({ ...run, glyphs: known, width: wide, isSpace, size });
        }
      }
    }
    return pieces;
  }
  // [[piece]] by lines of the given width. A word longer than the line is cut.
  async function linesOf(runs, size, wide) {
    const pieces = (await Promise.all(runs.map(run => piecesOf(run, run.code ? size * 0.92 : size)))).flat();
    const lines = [[]];
    let left = wide;
    for (const piece of pieces) {
      if (piece.isBreak) {
        lines.push([]);
        left = wide;
        continue;
      }
      let rest = piece;
      while (rest.width > left) {
        const isAlone = !lines[lines.length - 1].some(entry => !entry.isSpace);
        if (!isAlone && rest.width <= wide) {
          lines.push([]);
          left = wide;
          break;
        }
        if (rest.glyphs.length < 2) {
          break;
        }
        const share = rest.width / rest.glyphs.length;
        const count = Math.max(1, Math.min(rest.glyphs.length - 1, Math.floor(left / share)));
        const [before, after] = [rest.glyphs.slice(0, count), rest.glyphs.slice(count)];
        const measure = glyphs => glyphs.reduce((sum, glyph) => sum + font.widthOf(glyph), 0) * rest.size / 1000;
        lines[lines.length - 1].push({ ...rest, glyphs: before, width: measure(before) });
        lines.push([]);
        left = wide;
        rest = { ...rest, glyphs: after, width: measure(after) };
      }
      if (rest.isSpace && !rest.code && !lines[lines.length - 1].length && lines.length > 1) {
        continue;
      }
      lines[lines.length - 1].push(rest);
      left -= rest.width;
    }
    return lines;
  }

  function drawLine(pieces, x, base) {
    let at = x;
    for (const piece of pieces) {
      const { size } = piece;
      if (piece.sign) {
        sheet.pictures.add(`sign:${piece.sign}`);
        draw(`q ${number(size * 1.05)} 0 0 ${number(size * 1.05)} ${number(at)} ${number(base - size * 0.18)} cm `
          + `/${pictureName(`sign:${piece.sign}`)} Do Q`);
      } else if (piece.glyphs.length) {
        const colour = piece.link ? LINK_COLOUR : piece.colour || "222222";
        if (piece.code) {
          draw(`q ${colourOf("F0F1F2")} ${number(at)} ${number(base - size * 0.25)} ${number(piece.width)} ${number(size * 1.2)} re f Q`);
        }
        const text = `<${piece.glyphs.map(hex4).join("")}> Tj`;
        draw(`BT /F1 ${number(size)} Tf ${piece.strong ? `2 Tr ${number(size * 0.035)} w ${colourOf(colour, "RG")} `
          : "0 Tr "}${colourOf(colour)} 1 0 ${piece.em ? "0.2" : "0"} 1 ${number(at)} ${number(base)} Tm ${text} ET`);
        if (piece.underline || piece.strike || piece.link) {
          const line = base + (piece.strike ? size * 0.3 : -size * 0.12);
          draw(`q ${colourOf(colour, "RG")} ${number(size * 0.05)} w ${number(at)} ${number(line)} m ${number(at
            + piece.width)} ${number(line)} l S Q`);
        }
      }
      if (piece.link) {
        sheet.links.push({ box: [at, base - size * 0.25, at + piece.width, base + size * 0.9], link: piece.link });
      }
      at += piece.width;
    }
    return at - x;
  }

  async function words(runs, { size = BODY, x = MARGIN, wide = room, after = 6, before = 0, keep = 0 } = {}) {
    const lines = await linesOf(runs, size * scale, wide);
    y -= before * scale;
    need((size * LINE * Math.min(lines.length, 2) + keep) * scale);
    for (const line of lines) {
      need(size * LINE * scale);
      drawLine(line, x, y - size * scale);
      y -= size * LINE * scale;
    }
    y -= after * scale;
  }

  // ---------------- pictures ----------------
  const pictureName = key => {
    if (!pictures.has(key)) {
      pictures.set(key, { name: `P${pictures.size + 1}`, key });
    }
    return pictures.get(key).name;
  };
  async function image(part, page, x, wide) {
    const key = `${page.anchor}:${part.target}`;
    if (!pictures.has(key)) {
      const bytes = await options.picture?.(part.target, page);
      const known = bytes && pictureOf(bytes);
      const dots = known?.type === "png" ? await pngDots(bytes, known, createGuard()) : null;
      if (known?.type === "jpeg" || dots) {
        Object.assign(pictures.get(key) || (pictureName(key), pictures.get(key)), { bytes, known, dots });
      } else {
        pictures.set(key, null);
      }
    }
    const found = pictures.get(key);
    if (!found) {
      if (!options.isBare) {
        await words([{ text: `[картинка${part.alt ? `: ${part.alt}` : ""}]`, em: true, colour: "787774" }], { x, wide });
      }
      return;
    }
    const { known } = found;
    const across = Math.min(wide, known.width * 0.75 * scale, (height - MARGIN * 2 - 10) * known.width / known.height);
    const down = across * known.height / known.width;
    need(down + 6);
    draw(`q ${number(across)} 0 0 ${number(down)} ${number(x)} ${number(y - down)} cm /${found.name} Do Q`);
    sheet.pictures.add(key);
    y -= down + 8 * scale;
  }

  // ---------------- tables ----------------
  async function table(part, x, wide) {
    const columns = Math.max(1, ...part.rows.map(row => row.length));
    let size = (columns > 6 ? 8.5 : 9.5) * scale;
    const pad = CELL * scale;
    const measure = async () => {
      const [full, least] = [Array(columns).fill(0), Array(columns).fill(0)];
      for (const row of part.rows.slice(0, 300)) {
        for (const [column, runs] of row.entries()) {
          const pieces = (await Promise.all(runs.map(run => piecesOf(run, size)))).flat();
          full[column] = Math.max(full[column], pieces.reduce((sum, piece) => sum + piece.width, 0));
          least[column] = Math.max(least[column], ...pieces.filter(piece => !piece.isSpace).map(piece => piece.width));
        }
      }
      return { full: full.map(value => value + pad * 2 + 1), least: least.map(value => Math.min(value, wide * 0.4) + pad * 2 + 1) };
    };
    let { full, least } = await measure();
    const sum = list => list.reduce((all, value) => all + value, 0);
    if (sum(least) > wide) {
      size *= Math.max(0.55, wide / sum(least));
      ({ full, least } = await measure());
    }
    // Every column gets its longest word, what is left goes to those with more to say.
    const spare = Math.max(0, wide - sum(least));
    const wish = full.map((value, column) => Math.min(value, wide * 0.6) - least[column]).map(value => Math.max(0, value));
    const widths = sum(least) >= wide ? least.map(value => value * wide / sum(least))
      : least.map((value, column) => value + (sum(wish) ? Math.min(wish[column], spare * wish[column] / sum(wish)) : 0));
    const step = size * 1.32;
    const drawRow = async (row, isHead) => {
      const cells = await Promise.all(Array.from({ length: columns },
        (_, column) => linesOf(row[column] || [], size, widths[column] - pad * 2)));
      const most = Math.max(1, ...cells.map(lines => lines.length));
      for (let from = 0; from < most;) {
        // A row higher than the sheet goes on, on the next one.
        const fits = Math.floor((y - MARGIN - pad * 2) / step);
        if (fits < Math.min(most - from, 3) && y < height - MARGIN - 1) {
          newSheet();
          if (!isHead && part.hasHead) {
            await drawRow(part.rows[0], true);
          }
          continue;
        }
        const count = Math.max(1, Math.min(most - from, fits));
        const tall = count * step + pad * 2;
        let at = x;
        widths.forEach((cellWide, column) => {
          draw(`q ${isHead ? `${colourOf("F1F2F4")} ${number(at)} ${number(y - tall)} ${number(cellWide)} ${number(tall)} re f `
            : ""}${colourOf("BBBBBB", "RG")} 0.5 w ${number(at)} ${number(y - tall)} ${number(cellWide)} ${number(tall)} re S Q`);
          cells[column].slice(from, from + count).forEach((line, index) => {
            const own = line.reduce((all, piece) => all + piece.width, 0);
            const shift = part.align?.[column] === "right" ? cellWide - pad * 2 - own : part.align?.[column] === "center"
              ? (cellWide - pad * 2 - own) / 2 : 0;
            drawLine(line, at + pad + shift, y - pad - index * step - size);
          });
          at += cellWide;
        });
        y -= tall;
        from += count;
      }
    };
    y -= 2 * scale;
    for (const [index, row] of part.rows.entries()) {
      await drawRow(row, index === 0 && !!part.hasHead);
    }
    y -= 10 * scale;
  }

  // ---------------- the parts ----------------
  async function put(part, page, x = MARGIN, wide = room) {
    switch (part.kind) {
      case "heading": {
        const size = HEADINGS[part.level] || BODY;
        const level = Math.min(part.level, 6);
        const lines = await linesOf(part.runs, size * scale, wide);
        y -= (y < height - MARGIN - 1 ? size * 0.7 : 0) * scale;
        need((lines.length * size * 1.25 + BODY * LINE * 2) * scale);
        if (part.anchor) {
          places.set(`${page.anchor}/${part.anchor}`, { sheet: sheets.length - 1, y });
          outline.push({ level: level + (given.pages.length > 1 ? 1 : 0), text: part.runs.map(run => run.text).join(""),
            sheet: sheets.length - 1, y });
        }
        for (const line of lines) {
          drawLine(line.map(piece => ({ ...piece, strong: true })), x, y - size * scale);
          y -= size * 1.25 * scale;
        }
        y -= 5 * scale;
        return;
      }
      case "text": await words(part.runs, { x: x + (part.level || 0) * 16 * scale, wide: wide - (part.level || 0) * 16 * scale }); return;
      case "item": {
        const shift = (part.level * 16 + 16) * scale;
        need(BODY * LINE * scale);
        const base = y - BODY * scale;
        if ("☐☑".includes(part.marker)) {
          const side = 8 * scale;
          const left = x + shift - 13 * scale;
          draw(`q ${colourOf("555555",
            "RG")} 0.8 w ${number(left)} ${number(base - 0.5)} ${number(side)} ${number(side)} re S${part.marker === "☑"
            ? ` 1.4 w ${number(left + side * 0.2)} ${number(base + side * 0.4)} m ${number(left + side * 0.42)} ${number(base
            + side * 0.15)} l ${number(left + side * 0.82)} ${number(base + side * 0.72)} l S` : ""} Q`);
        } else {
          drawLine((await linesOf([{ text: part.marker }], BODY * scale, 40 * scale))[0],
            x + shift - (part.marker === "•" ? 11 : 6 + part.marker.length * 6) * scale, base);
        }
        await words(part.runs, { x: x + shift, wide: wide - shift, after: 2 });
        return;
      }
      case "box": {
        const [from, top] = [sheets.length - 1, y];
        for (const inner of part.parts) {
          await put(inner, page, x + 14 * scale, wide - 14 * scale);
        }
        for (let index = from; index < sheets.length; index++) {
          const [start, end] = [index === from ? top + 2 : height - MARGIN, index === sheets.length - 1 ? y + 5 * scale : MARGIN];
          sheets[index].lines.push(
            `q ${colourOf(part.look === "quote" ? "999999" : LINK_COLOUR, "RG")} ${number(2.4 * scale)} w ${number(x
            + 3)} ${number(start)} m ${number(x + 3)} ${number(end)} l S Q`);
        }
        y -= 4 * scale;
        return;
      }
      case "code": {
        for (const line of part.text.split("\n")) {
          await words([{ text: line || " ", code: true }], { size: 9, x: x + 6, wide: wide - 12, after: 0 });
        }
        y -= 8 * scale;
        return;
      }
      case "table": await table(part, x, wide); return;
      case "image": await image(part, page, x, wide); return;
      case "divider":
        need(14 * scale);
        draw(`q ${colourOf("BBBBBB", "RG")} 0.7 w ${number(x)} ${number(y - 5 * scale)} m ${number(x
          + wide)} ${number(y - 5 * scale)} l S Q`);
        y -= 14 * scale;
        return;
      case "contents":
        for (const entry of part.entries) {
          await words([{ text: entry.text, link: `#${page.anchor}/${entry.anchor}` }],
            { x: x + (entry.level - 1) * 14 * scale, wide: wide - (entry.level - 1) * 14 * scale, after: 0 });
        }
        y -= 6 * scale;
        return;
      default:
    }
  }

  for (const page of given.pages) {
    newSheet();
    places.set(page.anchor, { sheet: sheets.length - 1, y });
    if (given.pages.length > 1) {
      outline.push({ level: 1, text: page.title, sheet: sheets.length - 1, y });
    }
    for (const part of page.parts) {
      await put(part, page);
    }
  }
  // «3 / 12» in the corner, drawn last: the number of all is known only now.
  for (const [index, entry] of sheets.entries()) {
    sheet = entry;
    if (sheets.length > 1) {
      const [line] = await linesOf([{ text: `${index + 1} / ${sheets.length}`, colour: "787774" }], 8, 100);
      drawLine(line, width - MARGIN - line.reduce((sum, piece) => sum + piece.width, 0), MARGIN / 2);
    }
  }
  return assemble({ font, used, sheets, pictures, signs, places, outline, title: given.title, width, height });
}

// ---------------- the file ----------------
async function assemble({ font, used, sheets, pictures, signs, places, outline, title, width, height }) {
  const encoder = new TextEncoder();
  const objects = [];
  const add = body => objects.push(body);
  const reserve = () => objects.push(null);
  const stream = async (head, bytes, isPacked = false) => {
    const body = isPacked ? bytes : await deflate(bytes, "deflate");
    return joinBytes([encoder.encode(`<<${head}${isPacked ? "" : "/Filter/FlateDecode"}/Length ${body.length}>>\nstream\n`), body,
      encoder.encode("\nendstream")]);
  };
  const [catalog, tree] = [reserve(), reserve()];
  const glyphs = [...used.keys()].sort((first, second) => first - second);
  const file = add(await stream("", font.subset(glyphs)));
  const face = add(`<</Type/FontDescriptor/FontName/WIKIAA+LiberationSans/Flags 32/FontBBox[-544 -303 1302 980]/ItalicAngle 0/Ascent `
    + `${number(font.ascent)}/Descent ${number(font.descent)}/CapHeight 729/StemV 80/FontFile2 ${file} 0 R>>`);
  const inner = add(`<</Type/Font/Subtype/CIDFontType2/BaseFont/WIKIAA+LiberationSans/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${face} 0 R/CIDToGIDMap/Identity/DW 0`
    + `/W[${glyphs.map(glyph => `${glyph}[${number(font.widthOf(glyph))}]`).join("")}]>>`);
  // What the letters are: without this the words of the PDF can be neither found nor copied.
  const lines = [];
  for (let at = 0; at < glyphs.length; at += 100) {
    const part = glyphs.slice(at, at + 100);
    lines.push(`${part.length} beginbfchar\n${part.map(glyph => `<${hex4(glyph)}><${utf16(used.get(glyph)).slice(4)}>`)
      .join("\n")}\nendbfchar`);
  }
  const names = add(await stream("",
    encoder.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def /CMapName/W def 1 begincodespacerange `
    + `<0000><FFFF> endcodespacerange\n${lines.join("\n")}\nendcmap end end`)));
  const letters = add(`<</Type/Font/Subtype/Type0/BaseFont/WIKIAA+LiberationSans/Encoding/Identity-H/DescendantFonts[${inner} 0 `
    + `R]/ToUnicode ${names} 0 R>>`);

  const drawn = new Map();
  for (const [key, picture] of pictures) {
    if (!picture) {
      continue;
    }
    const isSign = key.startsWith("sign:");
    const bytes = isSign ? signs.get(key.slice(5)) : picture.bytes;
    const known = isSign ? pictureOf(bytes) : picture.known;
    const head = `/Type/XObject/Subtype/Image/Width ${known.width}/Height ${known.height}/BitsPerComponent 8`;
    if (known.type === "jpeg") {
      drawn.set(key, add(await stream(`${head}/ColorSpace/${{ 1: "DeviceGray", 4: "DeviceCMYK" }[known.colours]
        || "DeviceRGB"}/Filter/DCTDecode`, bytes, true)));
      continue;
    }
    const dots = isSign ? await pngDots(bytes, known, createGuard()) : picture.dots;
    const mask = dots.alpha ? add(await stream(`${head}/ColorSpace/DeviceGray`, dots.alpha)) : 0;
    drawn.set(key, add(await stream(`${head}/ColorSpace/DeviceRGB${mask ? `/SMask ${mask} 0 R` : ""}`, dots.rgb)));
  }
  const pageNumbers = sheets.map(() => reserve());
  const goal = place => `[${pageNumbers[place.sheet]} 0 R/XYZ 0 ${number(place.y + 4)} null]`;
  for (const [index, sheet] of sheets.entries()) {
    const content = add(await stream("", encoder.encode(sheet.lines.join("\n"))));
    const links = sheet.links.map(({ box, link }) => {
      const place = link.startsWith("#") ? places.get(link.slice(1)) || places.get(link.slice(1).split("/")[0]) : null;
      const action = link.startsWith("#") ? place && `/Dest${goal(place)}`
        : `/A<</S/URI/URI<${[...encoder.encode(encodeURI(decodeSafe(link)))].map(byte => byte.toString(16).padStart(2, "0")).join("")}>>>`;
      return action ? add(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${box.map(number).join(" ")}]${action}>>`) : 0;
    }).filter(Boolean);
    objects[pageNumbers[index] - 1] = `<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${number(width)} ${number(height)}]/Contents `
      + `${content} 0 R/Resources<</Font<</F1 ${letters} 0 R>>/XObject<<${[...sheet.pictures]
      .filter(key => drawn.has(key)).map(key => `/${pictures.get(key).name} ${drawn.get(key)} 0 R`).join("")}>>>>${links.length
        ? `/Annots[${links.map(link => `${link} 0 R`).join(" ")}]` : ""}>>`;
  }
  const info = add(`<</Title<${utf16(title)}>/Producer(Studio Wiki)>>`);
  const marks = writeOutline(outline, reserve, objects, goal);
  objects[tree - 1] = `<</Type/Pages/Count ${sheets.length}/Kids[${pageNumbers.map(page => `${page} 0 R`).join(" ")}]>>`;
  objects[catalog - 1] = `<</Type/Catalog/Pages ${tree} 0 R${marks ? `/Outlines ${marks} 0 R/PageMode/UseOutlines` : ""}/Lang(ru)>>`;
  const parts = [encoder.encode("%PDF-1.7\n%\u00e2\u00e3\n")];
  let at = parts[0].length;
  const table = objects.map((body, index) => {
    const bytes = joinBytes([encoder.encode(`${index + 1} 0 obj\n`), typeof body === "string" ? encoder.encode(body) : body,
      encoder.encode("\nendobj\n")]);
    parts.push(bytes);
    at += bytes.length;
    return at - bytes.length;
  });
  parts.push(encoder.encode(`xref\n0 ${objects.length
    + 1}\n0000000000 65535 f \n${table.map(place => `${String(place).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<</Size ${objects.length + 1}/Root ${catalog} 0 R/Info ${info} 0 R>>\nstartxref\n${at}\n%%EOF\n`));
  return joinBytes(parts);
}

const decodeSafe = text => {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
};

// The headings as the side list of a PDF reader: a tree by their levels.
function writeOutline(entries, reserve, objects, goal) {
  if (!entries.length) {
    return 0;
  }
  const root = { id: reserve(), level: 0, children: [] };
  const open = [root];
  for (const entry of entries) {
    while (open[open.length - 1].level >= entry.level) {
      open.pop();
    }
    const node = { ...entry, id: reserve(), children: [], parent: open[open.length - 1] };
    node.parent.children.push(node);
    open.push(node);
  }
  const ends = node => (node.children.length
    ? `/First ${node.children[0].id} 0 R/Last ${node.children.at(-1).id} 0 R/Count ${node.children.length}` : "");
  const write = node => node.children.forEach((child, index) => {
    objects[child.id - 1] = `<</Title<${utf16(child.text)}>/Parent ${node.id} 0 R/Dest${goal(child)}${index
      ? `/Prev ${node.children[index - 1].id} 0 R` : ""}`
      + `${index < node.children.length - 1 ? `/Next ${node.children[index + 1].id} 0 R` : ""}${ends(child)}>>`;
    write(child);
  });
  objects[root.id - 1] = `<</Type/Outlines${ends(root)}>>`;
  write(root);
  return root.id;
}
