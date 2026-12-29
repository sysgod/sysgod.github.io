// Ready looks of frames: a set of colours that go together and a form. Pure: the page and the service make the same changes from it.
import { PALETTE } from "./names.mjs";

export const FRAME_PALETTES = {
  calm: { label: "Спокойная", colors: ["blue", "teal", "green", "gray"] },
  warm: { label: "Тёплая", colors: ["yellow", "orange", "red", "pink"] },
  bright: { label: "Яркая", colors: ["red", "yellow", "green", "blue", "violet"] },
  berry: { label: "Ягоды", colors: ["violet", "pink", "red"] },
  sea: { label: "Море", colors: ["blue", "teal"] },
  plain: { label: "Серая", colors: ["gray"] },
};
// A sheet in the full colour of a sticky would swallow the stickies on it, so the sheet takes a third of that colour.
const COLOR_SHARE = 0.35;
const paler = value => Math.round(255 - (255 - value) * COLOR_SHARE).toString(16).padStart(2, "0");
const paleOf = color => `#${[1, 3, 5].map(start => paler(parseInt(PALETTE[color].fill.slice(start, start + 2), 16))).join("")}`;

export const FRAME_FORMS = {
  edge: { label: "Цветной край", set: color => ({ color: null, strokeColor: color, lineWidth: 6, stroke: null }) },
  dash: { label: "Штрихи", set: color => ({ color: null, strokeColor: color, lineWidth: 4, stroke: "dash" }) },
  filled: { label: "Цветной лист", set: color => ({ color: paleOf(color), strokeColor: color, lineWidth: 2, stroke: null }) },
};
const NOTHING = { color: null, strokeColor: null, lineWidth: null, stroke: null };

// frames in their order: colours go round, neighbours never have the same one while the palette has more than one.
export function frameLooks(frames, { palette = "calm", form = "edge" }) {
  const { colors } = FRAME_PALETTES[palette];
  return frames.map((frame, index) => ({ id: frame.id, set: FRAME_FORMS[form].set(colors[index % colors.length]) }));
}

export const plainFrames = frames => frames.map(frame => ({ id: frame.id, set: { ...NOTHING } }));
