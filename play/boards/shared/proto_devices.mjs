// Devices of the screens of a prototype, and what happens to the parts when a screen is turned or changes its device. Pure geometry.
export const DEVICES = {
  phone: { label: "Телефон", width: 390, height: 844, letters: 1, bezel: 10, corner: 44 },
  game: { label: "Игра 1080×1920", width: 1080, height: 1920, letters: 2.75, bezel: 26, corner: 96 },
  tablet: { label: "Планшет", width: 820, height: 1180, letters: 1.2, bezel: 14, corner: 34 },
  computer: { label: "Компьютер", width: 1280, height: 800, letters: 1, bezel: 8, corner: 12 },
};
export const TALLEST = 6;   // screens one under another that one long screen may hold

export function deviceOf(screen) {
  return DEVICES[screen?.device] || DEVICES.phone;
}

// What is seen at once: the rest of a long screen is reached by scrolling.
export function viewOf(screen) {
  const { width, height } = deviceOf(screen);
  return screen?.isTurned ? { width: height, height: width } : { width, height };
}

export const lettersOf = screen => deviceOf(screen).letters;

const LOW_EDGE = 6;
const stands = (part, before) => ({ isDown: part.height >= before.height * 0.9, isLow: before.y + before.height - part.y - part.height < LOW_EDGE
  * lettersOf(before) && part.y > before.y + LOW_EDGE });

// The same parts on another sheet: a bar from edge to edge stays one, what stood at the very bottom stays there, the rest keeps its distance
// from the top. Nothing is squeezed: when it does not fit, the sheet gets longer and is scrolled, so a turn there and back changes nothing.
// before, after: sheets { device, x, y, width, height }; -> { height, sets: [{ id, set }] }
export function placesAfter(parts, before, after) {
  const share = lettersOf(after) / lettersOf(before);
  const kept = parts.map(part => ({ part, ...stands(part, before) }));
  const free = kept.filter(entry => !entry.isDown && !entry.isLow).map(({ part }) => (part.y + part.height - before.y) * share);
  const low = kept.filter(entry => entry.isLow && !entry.isDown).map(({ part }) => part.height * share);
  const height = Math.round(Math.max(after.height, free.length ? Math.max(...free) + Math.max(0, ...low) + 8 * lettersOf(after) : 0));
  return { height, sets: kept.map(({ part, isDown, isLow }) => {
    const isAcross = part.width >= before.width * 0.72;
    const margin = Math.min(part.x - before.x, before.x + before.width - part.x - part.width) * share;
    const width = isAcross ? after.width - margin * 2 : Math.min(after.width, part.width * share);
    const middle = (part.x + part.width / 2 - before.x) / before.width;
    const high = isDown ? height - (before.height - part.height) * share : part.height * share;
    const x = isAcross ? margin : Math.max(0, Math.min(after.width - width, middle * after.width - width / 2));
    const y = isLow && !isDown ? height - high : (part.y - before.y) * share;
    const set = { x: Math.round(after.x + x), y: Math.round(after.y + y), width: Math.max(8, Math.round(width)), height: Math.max(8, Math.round(high)) };
    return { id: part.id, set: share === 1 || !part.textSize ? set : { ...set, textSize: Math.max(6, Math.round(part.textSize * share)) } };
  }) };
}
