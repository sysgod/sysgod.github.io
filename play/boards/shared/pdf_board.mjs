// A PDF of a board (ours, Miro, Mural, FigJam, Lucidspark, Conceptboard, Freehand, Jamboard, any other) becomes things of the board: shapes
// with their words, stickies, lines that hold on to shapes, strokes of a pen, pictures. The page of a PDF is only paint: which thing it was
// is guessed here from how it looks. An untrusted file: counts are limited, nothing but paint is read (no scripts, forms or attachments).
import { blocksOf, boxOf, PageDrawing, pointAt, times } from "./deck_pdf.mjs";
import { FILE_LIMITS } from "./foreign_pages.mjs";
import { readPdfFile } from "./pdf_read.mjs";

const PIXELS_IN_POINT = 4 / 3;
const MOST_PAGES = 300;
const NEAR = 14;             // an end of a line this close to a shape holds on to it
const HEAD = 34;             // the largest head of an arrow
const CURVE_STEPS = 8;
const WORDS_MARGIN = 24;     // a shape keeps its words this far from both its edges
const MOST_BENDS = 6;
const MOST_POINTS = 900;
const show = value => String(Math.round(value * 100) / 100);

// A path as points: curves are cut into short straight pieces. -> [[[x, y], …], …], one list for every stroke without a break.
function strokesOf(trace) {
  const strokes = [];
  for (const [letter, ...numbers] of trace) {
    const stroke = strokes.at(-1);
    if (letter === "M" || !stroke) {
      strokes.push([numbers.slice(-2)]);
    } else if (letter === "L") {
      stroke.push(numbers);
    } else if (letter === "Z") {
      stroke.push(stroke[0]);
    } else {
      const [startX, startY] = stroke.at(-1);
      const [firstX, firstY, secondX, secondY, endX, endY] = numbers;
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const [part, rest] = [i / CURVE_STEPS, 1 - i / CURVE_STEPS];
        const mix = (start, first, second, end) => rest ** 3 * start + 3 * rest ** 2 * part * first
          + 3 * rest * part ** 2 * second + part ** 3 * end;
        stroke.push([mix(startX, firstX, secondX, endX), mix(startY, firstY, secondY, endY)]);
      }
    }
  }
  return strokes;
}

const pathOf = trace => trace.map(([letter, ...numbers]) => `${letter}${numbers.map(show).join(" ")}`).join("");
const isClosed = trace => trace.at(-1)?.[0] === "Z";
const styleOf = dash => (!dash?.length || !dash.some(value => value > 0) ? {} : { stroke: dash[0] < 1.5 ? "dot" : "dash" });

// A shadow is a dark, almost clear piece right under another body of about the same size: it is no thing of its own.
const isShadowOf = (thing, body) => isBody(thing) && isBody(body) && thing.opacity && thing.opacity < 0.35 && !(body.opacity < 0.35)
  && !isColorful(thing.color) && Math.abs(body.width - thing.width) < 30 && Math.abs(body.height - thing.height) < 30
  && Math.abs(body.x + body.width / 2 - thing.x - thing.width / 2) < 14
  && Math.abs(body.y + body.height / 2 - thing.y - thing.height / 2) < 14;

class BoardDrawing extends PageDrawing {
  plate(points, curves, how, state, trace) {
    const box = boxOf(points);
    const { fill, stroke, alpha, lineWidth = 1, dash } = state;
    if (this.things.length >= FILE_LIMITS.things) {
      this.missed.add(`всё после ${FILE_LIMITS.things} вещей на странице`);
      return;
    }
    if (alpha < 0.05 || (box.width < 1.5 && box.height < 1.5)) {
      return;
    }
    const isFilled = how.includes("f");
    const look = { strokeWidth: Math.max(1, Math.min(40, lineWidth)), ...styleOf(dash) };
    if (isFilled && box.width > this.width * 0.97 && box.height > this.height * 0.97) {
      return;   // the paper itself
    }
    if (!isFilled && !isClosed(trace)) {
      strokesOf(trace).filter(line => line.length > 1)
        .forEach(line => this.things.push({ kind: "stroke", points: line, curves, color: stroke, ...look }));
      return;
    }
    const before = this.things.length;
    const hadLost = this.missed.has("рисунки из линий");
    if (isFilled) {
      super.plate(points, curves, how, state);
      hadLost || this.missed.delete("рисунки из линий");
    }
    const [thing] = this.things.slice(before);
    if (thing?.kind === "shape") {
      Object.assign(thing, look, how.includes("s") ? {} : { stroke: "none", strokeWidth: undefined });
    } else if (thing?.kind === "line") {
      const { x, y, width, height } = this.things.pop();
      this.things.push({ kind: "stroke", curves: 0, color: fill, strokeWidth: Math.max(1, Math.min(width, height)),
        points: width >= height ? [[x, y + height / 2], [x + width, y + height / 2]]
          : [[x + width / 2, y], [x + width / 2, y + height]] });
    } else {
      this.things.push({ kind: "drawn", ...box, corners: new Set(points.map(point => point.map(Math.round).join())).size, curves,
        color: isFilled ? fill : stroke, paths: [{ path: pathOf(trace), isLine: !isFilled }], ...look,
        ...(how.includes("s") ? { strokeColor: stroke } : { stroke: "none" }) });
    }
    const shadow = this.things.at(-2);
    if (shadow && isShadowOf(shadow, this.things.at(-1))) {
      this.things.splice(-2, 1);
    }
  }

  // Our things turn around their middle, a word of the file starts at its corner.
  leaning(text, scale, { size, width, color }) {
    const turn = Math.atan2(scale[1], scale[0]);
    const [alongX, alongY] = [Math.cos(turn), Math.sin(turn)];
    const [middleX, middleY] = [scale[4] + alongX * width / 2 + alongY * size * 0.35,
      scale[5] + alongY * width / 2 - alongX * size * 0.35];
    this.things.push({ kind: "leaning", text, angle: Math.round(turn * 180 / Math.PI), x: middleX - (width + size) / 2,
      y: middleY - size * 0.65, width: width + size, height: size * 1.3, textSize: size, color });
  }
}

const holds = (outer, inner, slack = 2) => inner.x >= outer.x - slack && inner.y >= outer.y - slack
  && inner.x + inner.width <= outer.x + outer.width + slack && inner.y + inner.height <= outer.y + outer.height + slack;
const areaOf = box => box.width * box.height;
const isBody = thing => ["shape", "drawn", "picture"].includes(thing.kind);
const isNearPoint = ([x, y], box, slack) => x >= box.x - slack && x <= box.x + box.width + slack && y >= box.y - slack
  && y <= box.y + box.height + slack;

// A head of an arrow: a small filled piece with three or four corners at the end of a line.
function takeHeads(things) {
  const heads = things.filter(thing => thing.kind === "drawn" && thing.width <= HEAD && thing.height <= HEAD && thing.corners <= 5
    && !thing.curves && !thing.paths[0].isLine);
  const used = new Set();
  const strokes = things.filter(thing => thing.kind === "stroke");
  for (const head of heads) {
    const line = strokes.find(stroke => isNearPoint(stroke.points.at(-1), head, 6) || isNearPoint(stroke.points[0], head, 6));
    if (!line) {
      continue;
    }
    const isEnd = isNearPoint(line.points.at(-1), head, 6);
    const before = isEnd ? line.points.at(-2) : line.points[1];
    const middle = [head.x + head.width / 2, head.y + head.height / 2];
    const long = Math.hypot(middle[0] - before[0], middle[1] - before[1]) || 1;
    const reach = Math.max(head.width, head.height) / 2;
    line[isEnd ? "toEnd" : "fromEnd"] = "arrow";
    line.points[isEnd ? line.points.length - 1 : 0] = middle.map((value, index) => value + (value - before[index]) / long * reach);
    used.add(head);
  }
  return things.filter(thing => !used.has(thing));
}

// Two strokes that make an open head (">") at the end of a line.
function takeOpenHeads(things) {
  const strokes = things.filter(thing => thing.kind === "stroke");
  const used = new Set();
  for (const mark of strokes.filter(stroke => stroke.points.length === 3 && !stroke.curves)) {
    const box = boxOf(mark.points);
    const [tipX, tipY] = mark.points[1];
    const isTip = point => Math.hypot(point[0] - tipX, point[1] - tipY) < 5;
    const line = Math.max(box.width, box.height) <= HEAD && strokes.find(stroke => stroke !== mark && !used.has(stroke)
      && (isTip(stroke.points[0]) || isTip(stroke.points.at(-1))));
    if (line) {
      line[isTip(line.points.at(-1)) ? "toEnd" : "fromEnd"] = "arrow";
      used.add(mark);
    }
  }
  return things.filter(thing => !used.has(thing));
}

// The body whose edge is nearest to the point; of two equal ones the smaller.
function bodyAt([x, y], bodies) {
  const wayTo = box => {
    const [across, down] = [Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height)];
    return across || down ? Math.hypot(across, down)
      : Math.min(x - box.x, box.x + box.width - x, y - box.y, box.y + box.height - y);
  };
  return bodies.filter(({ box }) => isNearPoint([x, y], box, NEAR)).map(body => ({ ...body, way: Math.round(wayTo(body.box)) }))
    .sort((first, second) => first.way - second.way || areaOf(first.box) - areaOf(second.box))[0] || null;
}

function edgeOf(stroke, key, bodies) {
  const [first, last] = [stroke.points[0], stroke.points.at(-1)];
  const [from, to] = [bodyAt(first, bodies), bodyAt(last, bodies)];
  const isTied = from && to && from !== to;
  if (!isTied && stroke.points.length > 2 && !stroke.toEnd && !stroke.fromEnd) {
    return null;
  }
  const middle = stroke.curves ? [] : stroke.points.slice(1, -1);
  if (!isTied && (stroke.curves > 3 || middle.length > MOST_BENDS)) {
    return null;
  }
  const isLoop = from === to;
  return { key, from: isLoop ? "" : from?.key || "", to: isLoop ? "" : to?.key || "", points: [first, ...middle.slice(0, MOST_BENDS), last],
    hasBends: !isTied && middle.length > 0, style: stroke.curves ? "curve" : middle.length ? "elbow" : "straight",
    fromEnd: stroke.fromEnd || "none", toEnd: stroke.toEnd || "none", color: stroke.color,
    lineWidth: Math.max(1, Math.round(stroke.strokeWidth)), ...(stroke.stroke ? { stroke: stroke.stroke } : {}) };
}

function penOf({ points, color, strokeWidth }) {
  const box = boxOf(points);
  const step = Math.ceil(points.length / MOST_POINTS);
  const kept = points.filter((_, index) => index % step === 0 || index === points.length - 1);
  return { x: box.x, y: box.y, width: Math.max(4, box.width), height: Math.max(4, box.height), kept: { type: "pen", pen: "pen", color,
    lineWidth: Math.max(1, Math.round(strokeWidth)), points: kept.flatMap(point => [Math.round(point[0] - box.x),
      Math.round(point[1] - box.y)]) } };
}

function isColorful(color) {
  const parts = (String(color).slice(1).match(/../g) || []).map(pair => parseInt(pair, 16));
  return Math.max(...parts) - Math.min(...parts) > 24;
}

function base64(bytes) {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x6000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x6000));
  }
  return btoa(text);
}

// A thin lying line right under or through words is a line of these words, not a thing.
function withoutWordLines(things, pieces) {
  return things.filter(thing => {
    const [first, last] = thing.kind === "stroke" && thing.points.length === 2 ? thing.points : [];
    if (!first || Math.abs(first[1] - last[1]) > 1 || thing.toEnd || thing.fromEnd) {
      return true;
    }
    const [left, right] = [Math.min(first[0], last[0]), Math.max(first[0], last[0])];
    return !pieces.some(piece => first[1] > piece.y - piece.size * 0.6 && first[1] < piece.y + piece.size * 0.35
      && left > piece.x - piece.size * 0.5 && right < piece.right + piece.size * 0.5 && right - left > (piece.right - piece.x) * 0.3);
  });
}

const mayHoldWords = thing => (thing.kind === "shape" || (thing.kind === "drawn" && !thing.paths[0].isLine)) && thing.width > 16
  && thing.height > 12;

// Words of neighbour shapes stand in one line of the page: they are put together only inside of one shape. Shapes lie in a grid of cells,
// so
// a page of thousands stays quick.
const CELL = 400;
const MOST_CELLS = 100;
function blocksByBody({ things, pieces }) {
  const cells = new Map();
  const large = [];
  for (const body of things.filter(mayHoldWords)) {
    if (areaOf(body) > CELL * CELL * MOST_CELLS) {
      large.push(body);
      continue;
    }
    for (let across = Math.floor(body.x / CELL); across <= (body.x + body.width) / CELL; across++) {
      for (let down = Math.floor(body.y / CELL); down <= (body.y + body.height) / CELL; down++) {
        const key = `${across} ${down}`;
        cells.set(key, cells.get(key) || []).get(key).push(body);
      }
    }
  }
  const groups = new Map();
  for (const piece of pieces) {
    const [middle, base] = [(piece.x + piece.right) / 2, piece.y - piece.size * 0.3];
    const near = cells.get(`${Math.floor(middle / CELL)} ${Math.floor(base / CELL)}`) || [];
    const [holder] = [...near, ...large].filter(body => isNearPoint([middle, base], body, 0))
      .sort((first, second) => areaOf(first) - areaOf(second));
    groups.set(holder, groups.get(holder) || []).get(holder).push(piece);
  }
  return [...groups.values()].flatMap(blocksOf);
}

// A file keeps every line apart. A line that broke only because the next word did not fit goes on in the same line of our text.
function flowing({ lines, width }, room) {
  const letter = width / Math.max(1, ...lines.map(line => line.length));
  return lines.reduce((text, line, index) => {
    const before = lines[index - 1];
    const isBroken = index > 0 && (before.length + 1 + line.split(" ")[0].length) * letter > room * 0.95;
    return index ? `${text}${isBroken ? " " : "\n"}${line}` : line;
  }, "");
}

// Words that lie in one shape alone are the words of this shape. -> the words that belong to no shape.
function giveWords(things, blocks) {
  const bodies = things.filter(mayHoldWords);
  const held = new Map();
  const loose = [];
  for (const block of blocks) {
    const [holder] = bodies.filter(body => holds(body, block, Math.max(6, block.size * 0.4)))
      .sort((first, second) => areaOf(first) - areaOf(second));
    if (holder) {
      held.set(holder, [...(held.get(holder) || []), block]);
    } else {
      loose.push(block);
    }
  }
  for (const [holder, blocksInside] of held) {
    const largest = Math.max(...blocksInside.map(block => block.size));
    // A small signature in a corner of a sticky is not a part of its words.
    const signs = blocksInside.filter(block => block.size < largest * 0.55 && block.text.length < 40);
    const inside = blocksInside.filter(block => !signs.includes(block));
    const isLetter = thing => thing.kind === "picture" && thing.height < largest * 1.6;
    const hasMore = things.some(thing => thing !== holder && isBody(thing) && holds(holder, thing)
      && areaOf(thing) > areaOf(holder) * 0.02 && !isLetter(thing));
    const sizes = inside.map(block => block.size);
    if (hasMore || largest > Math.min(...sizes) * 1.3) {
      loose.push(...blocksInside);
      continue;
    }
    loose.push(...signs);
    const letters = things.filter(thing => isLetter(thing) && thing !== holder && holds(holder, thing));
    const lines = [...inside].sort((first, second) => first.y - second.y);
    const left = Math.min(...inside.map(block => block.x)) - holder.x;
    const right = holder.x + holder.width - Math.max(...inside.map(block => block.x + block.width));
    const isMiddle = Math.abs(left - right) < Math.max(12, holder.width * 0.08);
    const room = holder.width * (["rectangle", "rounded"].includes(holder.shape) ? 1 : 0.71) - WORDS_MARGIN;
    Object.assign(holder, { text: flowing({ lines: lines.flatMap(block => block.lines),
      width: Math.max(...lines.map(block => block.width)) }, room), textSize: Math.max(6, Math.round(sizes[0])),
      textColor: inside[0].color, isBold: inside.every(block => block.isBold), align: isMiddle ? "center" : left < right ? "left"
        : "right" });
    // A sign the font did not have is a picture in the line: words that stand in the middle now take its half of the way with them.
    const middle = (Math.min(...inside.map(block => block.x)) + Math.max(...inside.map(block => block.x + block.width))) / 2;
    letters.filter(() => holder.align === "center").forEach(letter => {
      letter.x += letter.width / 2 * (letter.x > middle ? 1 : -1);
    });
  }
  return loose;
}

function nodeOf(thing, key) {
  const { x, y, width, height } = thing;
  const place = { key, x, y, width, height };
  if (thing.kind === "picture") {
    return { ...place, text: thing.file.name, picture: `data:${thing.file.type};base64,${base64(thing.file.bytes)}` };
  }
  if (thing.kind === "leaning") {
    return { ...place, isText: true, text: thing.text, textSize: Math.max(6, Math.round(thing.textSize)), textColor: thing.color,
      angle: thing.angle };
  }
  const words = { text: thing.text || "", textSize: thing.textSize, textColor: thing.textColor };
  const isSticky = ["rectangle", "rounded"].includes(thing.shape) && !thing.opacity && thing.stroke === "none" && thing.text
    && isColorful(thing.color) && width > 50
    && width / height > 0.75 && width / height < 2.1;
  if (isSticky) {
    return { ...place, kept: { type: "sticky", color: thing.color, ...words } };
  }
  return { ...place, ...words, bold: thing.isBold || undefined, align: thing.align, color: thing.color,
    strokeColor: thing.stroke === "none" ? undefined : thing.strokeColor, stroke: thing.stroke,
    lineWidth: thing.strokeWidth ? Math.max(1, Math.round(thing.strokeWidth)) : undefined, opacity: thing.opacity,
    ...(thing.kind === "drawn" ? { paths: thing.paths } : { shape: thing.shape }) };
}

function linksOf(file, page, matrix) {
  const found = [];
  for (const entry of file.list(file.field(page, "Annots")).slice(0, 2000)) {
    const note = file.get(entry);
    const action = note && file.field(note, "A");
    const address = action && file.field(action, "URI");
    const [left, bottom, right, top] = note ? file.list(file.field(note, "Rect")).map(value => file.get(value)) : [];
    const url = address?.bytes ? new TextDecoder().decode(Uint8Array.from(address.bytes, letter => letter.charCodeAt(0))) : "";
    if (/^https?:\/\//i.test(url) && Number.isFinite(top)) {
      found.push({ url, box: boxOf([pointAt(matrix, left, bottom), pointAt(matrix, right, top)]) });
    }
  }
  return found;
}

function giveLinks(nodes, links) {
  for (const { box, url } of links) {
    const [spot] = nodes.filter(node => isNearPoint([box.x + box.width / 2, box.y + box.height / 2], node, 0))
      .sort((first, second) => areaOf(first) - areaOf(second));
    if (spot) {
      Object.assign(spot.kept || spot, { href: url });
    }
  }
}

// What lies outside of the paper is not seen in the file.
function onPaper(drawing) {
  const isSeen = box => box.x < drawing.width && box.y < drawing.height && box.x + box.width > 0 && box.y + box.height > 0;
  drawing.things = drawing.things.filter(thing => isSeen(thing.points ? boxOf(thing.points) : thing));
  drawing.pieces = drawing.pieces.filter(({ x, y, right, size }) => isSeen({ x, y: y - size * 0.7, width: right - x, height: size * 0.7 }));
}

function pageOf(drawing, { title, links }) {
  onPaper(drawing);
  const blocks = blocksByBody(drawing).map(block => ({ ...block, text: block.lines.join("\n"), y: block.top - block.size * 1.02,
    width: block.right - block.x, height: block.lastY - block.top + block.size * 1.35 }));
  const things = withoutWordLines(takeOpenHeads(takeHeads(drawing.things)), drawing.pieces);
  const loose = giveWords(things, blocks);
  const bodies = things.map((thing, index) => ({ key: `b${index}`, box: thing }))
    .filter(({ box }) => isBody(box) && areaOf(box) < drawing.width * drawing.height * 0.5);
  const [nodes, edges] = [[], []];
  things.forEach((thing, index) => {
    const key = `b${index}`;
    const edge = thing.kind === "stroke" ? edgeOf(thing, key, bodies) : null;
    if (edge) {
      edges.push(edge);
    } else {
      nodes.push(thing.kind === "stroke" ? { key, ...penOf(thing) } : nodeOf(thing, key));
    }
  });
  loose.forEach((block, index) => nodes.push({ key: `w${index}`, isText: true, text: block.text, y: block.y,
    x: block.isCentered ? block.x - block.size / 2 : block.x, width: block.width * 1.08 + block.size, height: Math.max(8, block.height),
    textSize: Math.max(6, Math.round(block.size)), textColor: block.color, align: block.isCentered ? "center" : undefined,
    bold: block.isBold || undefined }));
  giveLinks(nodes, links);
  return { title, nodes, edges };
}

const pagesIn = file => {
  const pages = file.pages(MOST_PAGES).slice(0, MOST_PAGES);
  if (!pages.length) {
    throw new Error("в файле нет страниц");
  }
  return pages;
};

// The size of every page, quick: for the window where pages are chosen.
export async function pagesOfPdf(bytes) {
  return pagesIn(await readPdfFile(bytes)).map(({ box: [left, bottom, right, top] }, index) => ({ number: index + 1,
    title: `Страница ${index + 1}`, width: Math.round((right - left) * PIXELS_IN_POINT),
      height: Math.round((top - bottom) * PIXELS_IN_POINT) }));
}

// numbers: which pages (from 1), nothing = all. -> { pages: for foreign_pages.mjs, missed: words }
export async function readPdfBoard(bytes, { numbers = null, say = () => {} } = {}) {
  const file = await readPdfFile(bytes);
  const all = pagesIn(file);
  const [missed, kept] = [new Set(), new Map()];
  const wanted = all.map((entry, index) => [entry, index + 1]).filter(([, number]) => !numbers || numbers.includes(number));
  const pages = [];
  for (const [{ page, resources, box: [left, bottom, right, top], turn }, number] of wanted.slice(0, FILE_LIMITS.pages)) {
    say(pages.length + 1, wanted.length);
    const [across, down] = turn % 180 !== 0 ? [top - bottom, right - left] : [right - left, top - bottom];
    const scale = Math.min(PIXELS_IN_POINT, FILE_LIMITS.side / Math.max(across, down));
    const upright = { 0: [1, 0, 0, -1, -left, top], 90: [0, 1, 1, 0, -bottom, -left], 180: [-1, 0, 0, 1, right, -bottom],
      270: [0, -1, -1, 0, top, right] }[turn] || [1, 0, 0, -1, -left, top];
    const matrix = times(upright, [scale, 0, 0, scale, 0, 0]);
    const drawing = Object.assign(new BoardDrawing(file, missed, kept), { width: across * scale, height: down * scale });
    await drawing.run(await file.content(page), resources, matrix);
    if (drawing.lost > 10) {
      missed.add("буквы шрифта без таблицы букв");
    }
    pages.push(pageOf(drawing, { title: `Страница ${number}`, links: linksOf(file, page, matrix) }));
  }
  if (wanted.length > FILE_LIMITS.pages) {
    missed.add(`страницы после ${FILE_LIMITS.pages}-й из выбранных`);
  }
  return { pages, missed: [...missed] };
}
