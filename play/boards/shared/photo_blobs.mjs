// Paper notes on a photo: patches of one bright colour, or white sheets on a dark table. Pixels in, boxes with the colour of the board out.
// No drawing and no page here, so a gate can try it on made pictures.
import { PALETTE } from "./names.mjs";

const LEAST_SATURATION = 0.2;
const LEAST_LIGHT = 0.35;
const HUE_STEP = 16;
const LEAST_SHARE = 0.002;    // of the photo; smaller patches are not sheets
const LEAST_FILL = 0.55;
const MOST_NOTES = 100;
const COLORED = ["yellow", "orange", "red", "pink", "violet", "blue", "teal", "green"];

function hueOf(red, green, blue) {
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const spread = most - least;
  if (!spread) {
    return 0;
  }
  const turn = most === red ? ((green - blue) / spread + 6) % 6 : most === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return turn * 60;
}

const apart = (first, second) => Math.min(Math.abs(first - second), 360 - Math.abs(first - second));
const HUES = COLORED.map(name => [name, hueOf(...[1, 3, 5].map(start => parseInt(PALETTE[name].fill.slice(start, start + 2), 16)))]);
const nameOfHue = hue => HUES.reduce((best, entry) => (apart(entry[1], hue) < apart(best[1], hue) ? entry : best))[0];

const median = values => [...values].sort((first, second) => first - second)[Math.floor(values.length / 2)];

// What stands around the edge of the photo: white sheets can be told only from something darker.
function isDarkGround(light, width, height) {
  const edge = [];
  for (let i = 0; i < width; i++) {
    edge.push(light[i], light[(height - 1) * width + i]);
  }
  for (let i = 0; i < height; i++) {
    edge.push(light[i * width], light[(i + 1) * width - 1]);
  }
  return median(edge) < 0.6;
}

// Two or three sheets of one colour that touch each other look like one long patch.
function splitLong(patches) {
  const side = median(patches.map(patch => Math.min(patch.width, patch.height))) || 1;
  return patches.flatMap(patch => {
    const [across, down] = [patch.width, patch.height].map(length => Math.max(1, Math.round(length / side)));
    if (across * down === 1 || across * down > 12 || patch.fill < 0.8 || Math.min(patch.width, patch.height) > side * 2.5) {
      return [patch];
    }
    return Array.from({ length: across * down }, (_, index) => ({ ...patch, width: patch.width / across, height: patch.height / down,
      x: patch.x + (index % across) * patch.width / across, y: patch.y + Math.floor(index / across) * patch.height / down }));
  });
}

// image = { data: RGBA, width, height }, best not wider than 320. Returns [{ x, y, width, height, color }] as shares of the photo, by rows.
export function findNotes({ data, width, height }) {
  const count = width * height;
  const hues = new Float32Array(count);
  const light = new Float32Array(count);
  const kinds = new Uint8Array(count);   // 0 ground, 1 colour, 2 white
  for (let i = 0; i < count; i++) {
    const [red, green, blue] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
    light[i] = most / 255;
    hues[i] = hueOf(red, green, blue);
    kinds[i] = most && (most - least) / most > LEAST_SATURATION && light[i] > LEAST_LIGHT ? 1 : light[i] > 0.78 ? 2 : 0;
  }
  const hasWhite = isDarkGround(light, width, height);
  const seen = new Uint8Array(count);
  const patches = [];
  for (let from = 0; from < count; from++) {
    if (seen[from] || !kinds[from] || (kinds[from] === 2 && !hasWhite)) {
      continue;
    }
    const kind = kinds[from];
    const queue = [from];
    seen[from] = 1;
    let [left, right, top, bottom, size, turnX, turnY] = [width, 0, height, 0, 0, 0, 0];
    while (queue.length) {
      const place = queue.pop();
      const [x, y] = [place % width, Math.floor(place / width)];
      size += 1;
      turnX += Math.cos(hues[place] * Math.PI / 180);
      turnY += Math.sin(hues[place] * Math.PI / 180);
      [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
      const near = [x > 0 && place - 1, x < width - 1 && place + 1, y > 0 && place - width, y < height - 1 && place + width];
      for (const next of near) {
        if (next !== false && !seen[next] && kinds[next] === kind && (kind === 2 || apart(hues[next], hues[place]) < HUE_STEP)) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    const box = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    const fill = size / (box.width * box.height);
    const isWhole = box.width > width * 0.9 && box.height > height * 0.9;
    if (size > count * LEAST_SHARE && fill > LEAST_FILL && !isWhole && Math.max(box.width / box.height, box.height / box.width) < 8) {
      patches.push({ ...box, fill, color: kind === 2 ? "white" : nameOfHue((Math.atan2(turnY, turnX) * 180 / Math.PI + 360) % 360) });
    }
  }
  if (!patches.length) {
    return [];
  }
  const typical = median(patches.map(patch => patch.width * patch.height));
  const notes = splitLong(patches.filter(patch => patch.width * patch.height > typical * 0.2));
  const row = median(notes.map(note => note.height));
  return byRows(notes, row).slice(0, MOST_NOTES)
    .map(note => ({ x: note.x / width, y: note.y / height, width: note.width / width, height: note.height / height, color: note.color }));
}

// As people read: a sheet belongs to the row whose first sheet hangs not much higher.
function byRows(notes, height) {
  const rows = [];
  for (const note of [...notes].sort((first, second) => first.y + first.height / 2 - second.y - second.height / 2)) {
    const row = rows.at(-1);
    if (row && note.y + note.height / 2 - row[0].y - row[0].height / 2 < height * 0.6) {
      row.push(note);
    } else {
      rows.push([note]);
    }
  }
  return rows.flatMap(row => row.sort((first, second) => first.x - second.x));
}

const USUAL_SIDE = 180;

// Where the stickies stand on the board: as they hung on the wall, the usual one 180 wide. ratio = width of the photo : its height.
export function layNotes(notes, ratio) {
  const scale = USUAL_SIDE / median(notes.map(note => note.width * ratio));
  const places = notes.map(note => ({ x: Math.round(note.x * ratio * scale), y: Math.round(note.y * scale),
    width: Math.max(80, Math.round(note.width * ratio * scale)), height: Math.max(80, Math.round(note.height * scale)) }));
  const [left, top] = [Math.min(...places.map(({ x }) => x)), Math.min(...places.map(({ y }) => y))];
  const moved = places.map(place => ({ ...place, x: place.x - left, y: place.y - top }));
  return { places: moved, width: Math.max(...moved.map(({ x, width }) => x + width)),
    height: Math.max(...moved.map(({ y, height }) => y + height)) };
}
