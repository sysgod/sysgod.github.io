// Formats: big things that live on a board and open on the whole screen (a document, a table of records, slides). Their states and the
// little plate that shows the state on the board.
import { roundedBox } from "./shapes.mjs";
import { measureText } from "./text.mjs";

export const FORMAT_STATES = {
  draft: { label: "Черновик", fill: "#868e96" }, review: { label: "На проверке", fill: "#b35900" },
  approved: { label: "Принят", fill: "#1f6fc9" }, ready: { label: "Готов", fill: "#0a7a1f" }, outdated: { label: "Устарел",
    fill: "#8c4a4a" },
};

// The plate stands with its right edge at x; returns its width too, so the title beside it knows where to end.
export function statePlate(object, right, top) {
  const state = FORMAT_STATES[object.formatState];
  if (!state) {
    return { width: 0, parts: [] };
  }
  const width = measureText(state.label, 12, true) + 16;
  return { width: width + 8, parts: [{ path: roundedBox(right - width, top, width, 22, 11), fill: state.fill },
    { lines: [{ text: state.label, x: right - width / 2, y: top + 15.5 }], size: 12, bold: true, color: "#ffffff", anchor: "middle" }] };
}
