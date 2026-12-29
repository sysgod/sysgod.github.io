// Block "decks": its types and fields.
import { whole } from "./rules.mjs";

// Between two neighbours there is always a number, so putting a slide changes only that slide.
const place = value => {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e6) {
    throw new Error("нужно число");
  }
  return value;
};

export const DECKS_KINDS = {
  types: {
    // Under the frames: the slides that lie on it are frames.
    deck: { label: "слайды", isWidget: true, layer: -1, traits: ["uncolored"], defaults: { width: 1008, height: 656, text: "" } },
  },
  fields: {
    deckRow: { rule: whole(0, 100000), label: "ряд слайда в колоде" },
    deckAt: { rule: place, label: "место слайда в ряду" },
  },
};
