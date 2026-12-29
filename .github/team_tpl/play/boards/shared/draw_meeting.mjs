// How a button of a meeting is drawn: a plate of its colour, the sign of what it does, its words, a small line of what is set in it.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { ACTS } from "./kinds_meeting.mjs";
import { badges } from "./parts.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, measureText, wrapText } from "./text.mjs";

const MARGIN = 14;

export function aboutAct({ act, actMinutes, actVotes, actObjects, actEmoji }) {
  return {
    timer: `${actMinutes || 5} мин`,
    voting: [`голосов: ${actVotes || 3}`, actObjects?.length ? `объектов: ${actObjects.length}` : "", actMinutes ? `${actMinutes} мин` : ""]
      .filter(Boolean).join(", "),
    reaction: actEmoji || "",
  }[act] || "";
}

export const wordsOfAct = object => object.text || ACTS[object.act]?.words || "Кнопка";

function drawAction(object, { theme }) {
  const { x, y, width, height } = object;
  const color = object.color || "green";
  const fill = fillColor(color);
  const ink = lettersOn(fill);
  const size = Math.max(12, Math.min(22, height * 0.32));
  const signSize = size * 1.35;
  const about = height >= 56 ? aboutAct(object) : "";
  const left = x + MARGIN + signSize + 8;
  const room = Math.max(20, width - MARGIN * 2 - signSize - 8);
  const [words = ""] = clampLines(wrapText(wordsOfAct(object), room, size, true).lines, 1);
  const middle = y + height / 2 + size * 0.34 - (about ? size * 0.45 : 0);
  return [
    { path: roundedBox(x, y, width, height, Math.min(18, height / 3)), fill, stroke: strongColor(color, theme), strokeWidth: 2.5 },
    { lines: [{ text: ACTS[object.act]?.sign || "▶", x: x + MARGIN + signSize / 2, y: y + height / 2 + signSize * 0.35 }], size: signSize,
      color: ink, anchor: "middle" },
    { lines: [{ text: words, x: left, y: middle }], size, bold: true, color: ink, anchor: "start" },
    about && measureText(about, size * 0.68) <= room
      ? { lines: [{ text: about, x: left, y: middle + size * 1.05 }], size: size * 0.68, color: ink, anchor: "start" } : null,
    ...badges(object)].filter(Boolean);
}

// For an agent that reads the board as text (core/reading.mjs).
export const buttonInWords = object => `${(ACTS[object.act]?.label || "").toLowerCase()} ${aboutAct(object)}`.trim();

export const MEETING_LOOKS = { types: { action: { draw: drawAction } } };
