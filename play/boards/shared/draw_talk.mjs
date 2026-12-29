// How the block "talk" is drawn: the pin of a comment in its own colour, grey with a tick when the question is settled.
import { strongColor } from "./colors.mjs";

const LIGHT_LETTERS = "#ffffff";

function drawComment(object, { theme }) {
  const { x, y } = object;
  const own = object.color ? strongColor(object.color, theme) : theme.accent;
  const letter = object.resolved ? "✓" : (object.authorName || "?").slice(0, 1).toUpperCase();
  const isDark = theme.sheet !== "#ffffff";
  return [
    { path: `M${x} ${y + 36}v-18a18 18 0 1 1 18 18z`, fill: object.resolved ? "#868e96" : own, stroke: theme.sheet, strokeWidth: 2 },
    { lines: [{ text: letter, x: x + 18, y: y + 24 }], size: 16, bold: true, anchor: "middle",
      color: !object.resolved && object.color && isDark ? "#17181b" : LIGHT_LETTERS },
  ];
}

export const TALK_LOOKS = { types: { comment: { draw: drawComment } } };
