// The wheel of choice (catalogue "widget-spinner"): sectors, where it stops, what stands under the arrow. The service draws the lot, every
// page
// turns the same wheel to the same place.
import { plainWords } from "./activity_rules.mjs";

export const WHEEL_MS = 4500;
const FULL_TURNS = 5;
export const MOST_WORDS = 60;

export const wheelWords = words => words.map(word => plainWords(word, 80)).filter(Boolean).slice(0, MOST_WORDS);

// The arrow stands on top. share: where inside of its sector the wheel stops, 0…1, so it does not look the same every time.
export function turnTo(from, index, count, share) {
  const sector = 360 / count;
  const wanted = 360 - (index + 0.15 + share * 0.7) * sector;
  const base = Math.ceil((from || 0) / 360) * 360 + FULL_TURNS * 360;
  return Math.round(base + wanted);
}

export function wordUnderArrow(words, turn) {
  const sector = 360 / words.length;
  return words[Math.floor((((360 - turn % 360) % 360) + 360) % 360 / sector) % words.length];
}

// How far the wheel has turned by now: fast at first, slower and slower at the end.
export function turnAt(from, to, passedMs) {
  const share = Math.min(1, Math.max(0, passedMs / WHEEL_MS));
  return from + (to - from) * (1 - (1 - share) ** 3);
}

// Every order is equally likely; the numbers come from the generator of keys, not from Math.random.
export function shuffled(list) {
  const mixed = [...list];
  for (let index = mixed.length - 1; index > 0; index--) {
    const [number] = crypto.getRandomValues(new Uint32Array(1));
    const other = number % (index + 1);
    [mixed[index], mixed[other]] = [mixed[other], mixed[index]];
  }
  return mixed;
}
