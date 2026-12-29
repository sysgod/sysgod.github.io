// Block "docs": a document on the board as people see it, with proposals, talks, people, dates and the things that lie in it.
import { blocksOf, NOT_IN_DOC } from "./doc_blocks.mjs";
import { DOC_MARGIN, layoutDoc } from "./doc_layout.mjs";
import { markdownOf } from "./doc_markdown.mjs";
import { runsIn } from "./doc_marks.mjs";
import { fillColor, lettersOn, strongColor, THEMES } from "./colors.mjs";
import { statePlate } from "./formats.mjs";
import { roundedBox } from "./shapes.mjs";
import { wrapClamped } from "./text.mjs";

const SMALL_SHARE = 0.92;
const PROPOSAL = { added: { light: "#0a7a1f", dark: "#5fd672" }, removed: { light: "#b02a2a", dark: "#ff8f8f" } };
const known = new WeakMap();

// Another value as soon as a thing that lies in the document or a talk about its words is another one.
function depends(object, objects) {
  const wanted = blocksOf(object).flatMap(block => (block.kind === "embed" ? [objects.get(block.ref)]
    : runsIn(block.text).filter(run => run.marks.talk).map(run => objects.get(run.marks.talk))));
  const kept = known.get(object);
  if (kept && kept.length === wanted.length && kept.every((entry, index) => entry === wanted[index])) {
    return kept;
  }
  known.set(object, wanted);
  return wanted;
}

// The parts of a thing made smaller and put at another place.
function scaled(parts, scale, shiftX, shiftY) {
  const put = place => ({ ...place, x: place.x * scale + shiftX, y: place.y * scale + shiftY });
  return parts.map(part => {
    if (part.path) {
      const [xx = 1, yx = 0, xy = 0, yy = 1, x = 0, y = 0] = part.mirror || [];
      return { ...part, mirror: [xx * scale, yx * scale, xy * scale, yy * scale, x * scale + shiftX, y * scale + shiftY],
        ...(part.stroke ? { strokeWidth: part.strokeWidth } : {}) };
    }
    if (part.lines) {
      return { ...part, size: part.size * scale, lines: part.lines.map(put), ...(part.fit ? { fit: part.fit * scale } : {}) };
    }
    return { ...put(part), width: part.width * scale, height: part.height * scale };
  });
}

function embedParts({ ref, width, height, scale }, x, y, context) {
  const thing = context.objects?.get(ref);
  if (!thing || !context.partsOf || NOT_IN_DOC.includes(thing.type)) {
    return [{ path: roundedBox(x, y, width, height, 8), stroke: context.theme.sheetLine, strokeWidth: 1.5, dash: "dash" },
      { lines: [{ text: "Этой вещи больше нет на доске", x: x + width / 2, y: y + height / 2 + 5 }], size: 14, anchor: "middle",
        color: context.theme.muted }];
  }
  const share = Math.min(scale, width / thing.width, height / thing.height);
  return scaled(context.partsOf({ ...thing, x: 0, y: 0 }, context), share, x, y);
}

function pieceParts(piece, row, x, y, { theme, objects }) {
  const { marks, isPlate, width } = piece;
  const isDark = theme === THEMES.dark;
  const mode = isDark ? "dark" : "light";
  const wide = Math.max(4, width);
  const box = (fill, opacity) => ({ path: roundedBox(x + piece.left - 1, y - row.size * 1.0, wide + 2, row.size * 1.3, 4), fill, opacity });
  const parts = [];
  const talk = marks.talk && objects?.get(marks.talk);
  let color = row.kind === "quote" ? theme.muted : theme.ink;
  if (isPlate) {
    parts.push(box(theme.accent, 0.16));
    color = theme.accent;
  } else if (marks.highlight) {
    parts.push(box(fillColor(marks.highlight), 1));
    color = lettersOn(fillColor(marks.highlight));
  } else if (marks.color) {
    color = strongColor(marks.color, theme);
  } else if (marks.link) {
    color = theme.accent;
  }
  if (talk && !talk.resolved) {
    parts.push({ path: `M${x + piece.left} ${y + 4}h${wide}`, stroke: "#e8a200", strokeWidth: 3 });
  }
  const proposal = marks.added ? "added" : marks.removed ? "removed" : "";
  const size = piece.font === "mono" ? row.size * SMALL_SHARE : row.size;
  parts.push({ lines: [{ text: piece.text, x: x + piece.left + (isPlate ? 6 : 0), y }], size, bold: piece.bold, italic: marks.italic,
    strike: marks.strike || !!marks.removed || row.isDone, underline: marks.underline || !!marks.link || !!marks.added, font: piece.font,
    fit: piece.text.trim() && row.pieces.length > 1 ? wide - (isPlate ? 12 : 0) : 0, color: proposal ? PROPOSAL[proposal][mode] : color,
      anchor: "start" });
  return parts;
}

function drawDoc(object, context, layout) {
  const { theme } = context;
  const { width, height, rows, plates, embeds, left, top, head } = layout;
  const parts = [{ path: roundedBox(object.x, object.y, width, height, 8), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  if (object.color) {
    parts.push({ path: roundedBox(object.x, object.y, width, 8, 4), fill: fillColor(object.color) });
  }
  if (head) {
    const plate = statePlate(object, object.x + width - DOC_MARGIN, object.y + 20);
    parts.push(...plate.parts, { lines: [{ text: wrapClamped(object.text || "Документ", width - DOC_MARGIN * 2 - plate.width, 15, 1,
      true)[0],
      x: left, y: object.y + 36 }], size: 15, bold: true, color: theme.muted, anchor: "start" });
  }
  if (!rows.length && !embeds.length) {
    parts.push({ lines: [{ text: "Документ. Нажмите дважды, чтобы писать", x: left, y: top + 14 }], size: 16, color: theme.muted,
      anchor: "start" });
  }
  for (const { kind, x, y, width: wide, height: high } of plates) {
    if (kind === "line") {
      parts.push({ path: `M${left + x} ${top + y}h${wide}`, stroke: theme.sheetLine, strokeWidth: 1.5 });
    } else {
      parts.push({ path: roundedBox(left + x, top + y, wide, high, kind === "quote" ? 1 : 8), fill: kind === "code" ? theme.sheetLine
        : theme.accent, opacity: { quote: 1, code: 0.4, callout: 0.12 }[kind] });
    }
  }
  for (const row of rows) {
    const y = top + row.y + row.size * 1.02;
    if (row.mark) {
      parts.push({ lines: [{ text: row.mark, x: left + row.markX, y }], size: row.size, color: row.kind === "check" && !row.isDone
        ? theme.ink : theme.muted, anchor: "start" });
    }
    row.pieces.forEach(piece => parts.push(...pieceParts(piece, row, left + row.x, y, context)));
  }
  embeds.forEach(embed => parts.push(...embedParts(embed, left + embed.x, top + embed.y, context)));
  return parts;
}

export const DOCS_LOOKS = {
  types: {
    doc: {
      layout: layoutDoc, draw: drawDoc, depends,
      describe: (object, objects) => markdownOf(blocksOf(object), { wordsOfThing: ref => `[${objects?.get(ref)?.text || "вещь с доски"}]` })
        .split("\n"),
    },
  },
};
