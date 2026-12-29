// Pages of a PDF or slides of a PowerPoint as frames of the board, every page with its own paper (spec BD-03 §22).
import { MOST_THINGS, objectOf } from "./deck_make.mjs";

const SHEET = "sheet";
const PAGE_GAP = 120;

function base64(bytes) {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x6000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x6000));
  }
  return btoa(text);
}

// The paper is a frame, everything else stands in it.
export function onSheet(page, { width, height, color = "", notes = "" }) {
  const sheet = { key: SHEET, x: 0, y: 0, width, height, kept: { type: "frame", text: page.title, ...(color ? { color } : {}),
    ...(notes ? { notes: notes.slice(0, 5000) } : {}) } };
  return { ...page, nodes: [sheet, ...page.nodes.map(node => ({ ...node, parent: node.parent || SHEET }))] };
}

// slides = what readPptx gave; numbers: which ones (from 1), nothing = all. -> pages for foreign_pages.mjs
export function pagesOfSlides({ slides, width, height }, numbers = null) {
  return slides.map((slide, index) => ({ slide, number: index + 1 })).filter(({ number }) => !numbers || numbers.includes(number))
    .map(({ slide, number }) => {
      const nodes = [];
      const edges = [];
      slide.things.slice(0, MOST_THINGS).forEach((thing, index) => {
        const files = new Map(thing.file ? [[thing.file, "0".repeat(32)]] : []);
        const { id: _, file: __, ...kept } = objectOf(thing, files) || {};
        const key = `t${index}`;
        if (kept.type === "connector") {
          edges.push({ key, points: [[kept.fromX, kept.fromY], [kept.toX, kept.toY]], style: "straight", toEnd: kept.toEnd,
            color: kept.color });
        } else if (kept.type) {
          nodes.push({ key, x: kept.x, y: kept.y, width: kept.width, height: kept.height, angle: kept.angle, text: thing.file?.name, kept,
            ...(thing.file ? { picture: `data:${thing.file.type};base64,${base64(thing.file.bytes)}` } : {}) });
        }
      });
      return onSheet({ title: slide.title || `Слайд ${number}`, nodes, edges }, { width: slide.width || width, height: slide.height
        || height,
        color: slide.color, notes: slide.notes });
    });
}

// Frames of a file stand in a long row; here the row is folded, so sixty pages are seen at once.
export function foldRow(objects) {
  const frames = objects.filter(object => object.type === "frame" && !object.frame).sort((first, second) => first.x - second.x);
  const across = Math.ceil(Math.sqrt(frames.length * 1.5));
  if (frames.length < 4) {
    return objects;
  }
  const [{ x: left, y: top }] = frames;
  const wide = Math.max(...frames.map(frame => frame.width)) + PAGE_GAP;
  const high = Math.max(...frames.map(frame => frame.height)) + PAGE_GAP;
  const shifts = frames.map((frame, index) => ({ from: frame.x, to: frame.x + frame.width, right: left + index % across * wide - frame.x,
    down: top + Math.floor(index / across) * high - frame.y }));
  return objects.map(object => {
    const at = object.x ?? object.fromX ?? object.toX;
    const shift = shifts.find(({ from, to }) => at >= from - PAGE_GAP / 2 && at <= to + PAGE_GAP / 2);
    if (!shift || (object.type === "connector" && object.fromX === undefined && object.toX === undefined && !object.bends)) {
      return object;
    }
    const moved = { ...object };
    ["x", "fromX", "toX"].filter(field => Number.isFinite(moved[field])).forEach(field => {
      moved[field] += shift.right;
    });
    ["y", "fromY", "toY"].filter(field => Number.isFinite(moved[field])).forEach(field => {
      moved[field] += shift.down;
    });
    return moved.bends ? { ...moved, bends: moved.bends.map((value, place) => value + (place % 2 ? shift.down : shift.right)) } : moved;
  });
}
