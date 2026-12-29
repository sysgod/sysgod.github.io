// A pool: lanes in lanes, each with its name along its side and its own colour. A lane = cell.<key>.{ text, parent, size }, its colour is
// paint.<key>.all; their order is `rows`. What lies on it is carried along as on any container.
import { cellField, cellsOf, linesOf, newKey, paintOf, withoutKeys } from "./cells.mjs";
import { borderOf, fillColor, lettersOn } from "./colors.mjs";
import { clampLines, LINE_HEIGHT, wrapText } from "./text.mjs";

const BAND = 40;
const LANE = 160;
const SIZE = 16;
export const POOL_LIMITS = { lanes: 60, depth: 4, least: 60 };
export const isUpright = object => object.direction === "down";

export function lanesOf(object) {
  const keys = linesOf(object, "rows");
  const cells = cellsOf(object);
  const parentOf = key => (keys.includes(cells.get(key)?.parent) ? cells.get(key).parent : "");
  const build = (parent, depth, seen) => keys.filter(key => parentOf(key) === parent && !seen.has(key)).map(key => {
    const inner = depth < POOL_LIMITS.depth ? build(key, depth + 1, new Set([...seen, key])) : [];
    const own = Math.max(POOL_LIMITS.least, Number(cells.get(key)?.size) || LANE);
    return { key, depth, lanes: inner, size: inner.length ? inner.reduce((sum, lane) => sum + lane.size, 0) : own };
  });
  const top = build("", 0, new Set());
  // Two people may hang two lanes on each other at once: such a ring stands at the top again.
  const met = new Set();
  const visit = lane => {
    met.add(lane.key);
    lane.lanes.forEach(visit);
  };
  top.forEach(visit);
  const lost = keys.filter(key => !met.has(key)).map(key => ({ key, depth: 0, lanes: [], size: LANE }));
  return [...top, ...lost];
}

export function layoutPool(object) {
  const { x, y, width, height } = object;
  const tree = lanesOf(object);
  const isDown = isUpright(object);
  const whole = isDown ? width : height;
  const scale = whole / (tree.reduce((sum, lane) => sum + lane.size, 0) || 1);
  const spots = [{ kind: "pool", key: "title", field: "text", x, y, width: isDown ? width : BAND, height: isDown ? BAND : height, text: String(object.text || ""),
    size: 18, bold: true, align: "center" }];
  const rows = [];
  const put = (lanes, from, depth) => {
    let at = from;
    for (const lane of lanes) {
      const size = lane.size * scale;
      const start = BAND * (depth + 1);
      const box = isDown ? { x: at, y: y + start, width: size, height: height - start } : { x: x + start, y: at, width: width - start, height: size };
      const color = paintOf(object, lane.key);
      rows.push({ ...box, key: lane.key, depth, color, isLeaf: !lane.lanes.length });
      spots.push({ kind: "lane", key: lane.key, field: cellField(lane.key, "text"), x: box.x, y: box.y, width: isDown ? box.width : BAND,
        height: isDown ? BAND : box.height, text: String(cellsOf(object).get(lane.key)?.text ?? ""), size: SIZE, bold: true, align: "center", color });
      put(lane.lanes, at, depth + 1);
      at += size;
    }
  };
  put(tree, isDown ? x : y, 0);
  for (const spot of spots) {
    const along = isDown ? spot.width : spot.height;
    spot.lines = clampLines(wrapText(spot.text, along - 12, spot.size, true).lines, 2);
  }
  return { width, height, rows, spots, scale };
}

export function drawPool(object, { theme }, { rows, spots }) {
  const isDown = isUpright(object);
  const own = object.color ? fillColor(object.color) : theme.sheet;
  const line = { stroke: borderOf(own), strokeWidth: object.lineWidth || 2 };
  const plate = box => `M${box.x} ${box.y}h${box.width}v${box.height}h${-box.width}z`;
  const parts = [{ path: plate(object), fill: theme.sheet, ...line }];
  rows.filter(row => row.isLeaf).forEach(row => {
    parts.push({ path: plate(row), fill: row.color ? fillColor(row.color) : theme.sheet, opacity: row.color ? 0.28 : 1 }, { path: plate(row), ...line });
  });
  for (const spot of spots) {
    const fill = spot.kind === "pool" ? own : spot.color ? fillColor(spot.color) : theme.sheet;
    parts.push({ path: plate(spot), fill, ...line });
    const step = spot.size * LINE_HEIGHT;
    const across = isDown ? spot.height : spot.width;
    const first = (across - spot.lines.length * step) / 2;
    const lines = spot.lines.map((text, index) => ({ text, x: (isDown ? spot.x + spot.width / 2 : spot.height / 2), y: (isDown ? spot.y : 0) + first
      + step * (index + 0.78) }));
    parts.push({ lines, size: spot.size, bold: true, anchor: "middle", color: spot.color || (spot.kind === "pool" && object.color) ? lettersOn(fill)
      : theme.ink, ...(isDown ? {} : { turn: [-90, spot.x, spot.y + spot.height] }) });
  }
  return parts;
}

export function poolFields({ title = "Процесс", lanes = ["Дорожка 1", "Дорожка 2"], direction = "right" } = {}) {
  const fields = { text: title, rows: [], direction };
  let size = 0;
  const add = (given, parent, depth) => given.forEach(lane => {
    const { text, lanes: inner = [], color = "" } = typeof lane === "string" ? { text: lane } : lane;
    const key = newKey("r");
    fields.rows.push(key);
    fields[cellField(key, "text")] = String(text || "").slice(0, 200);
    if (parent) {
      fields[cellField(key, "parent")] = parent;
    }
    if (color) {
      fields[`paint.${key}.all`] = color;
    }
    if (inner.length && depth + 1 < POOL_LIMITS.depth) {
      add(inner, key, depth + 1);
    } else {
      size += LANE;
    }
  });
  add(lanes, "", 0);
  if (fields.rows.length > POOL_LIMITS.lanes) {
    throw new Error(`Не больше ${POOL_LIMITS.lanes} дорожек`);
  }
  return { ...fields, ...(direction === "down" ? { width: size, height: 700 } : { width: 1100, height: size }) };
}

const flat = lanes => lanes.flatMap(lane => [lane, ...flat(lane.lanes)]);

// inside = the lane that gets one more lane in it; without it the new one stands after `after` in the same parent.
export function addLane(object, { inside = "", after = "", text = "Дорожка" } = {}) {
  const rows = [...linesOf(object, "rows")];
  if (rows.length >= POOL_LIMITS.lanes) {
    throw new Error(`Не больше ${POOL_LIMITS.lanes} дорожек`);
  }
  const all = flat(lanesOf(object));
  const host = all.find(lane => lane.key === inside);
  if (host && host.depth + 1 >= POOL_LIMITS.depth) {
    throw new Error(`Глубже ${POOL_LIMITS.depth} дорожек вкладывать нельзя`);
  }
  const key = newKey("r");
  const parent = inside || cellsOf(object).get(after)?.parent || "";
  rows.splice(after && rows.includes(after) ? rows.indexOf(after) + 1 : rows.length, 0, key);
  // The first lane inside takes the size of its host, so nothing jumps.
  const grows = !(host && !host.lanes.length);
  const size = grows ? LANE : host.size;
  const side = isUpright(object) ? "width" : "height";
  const { scale } = layoutPool(object);
  return { key, set: { rows, [cellField(key, "text")]: text, [cellField(key, "size")]: size, ...(parent ? { [cellField(key, "parent")]: parent } : {}),
    ...(grows ? { [side]: Math.round(object[side] + LANE * scale) } : {}) } };
}

export function removeLane(object, key) {
  const all = flat(lanesOf(object));
  const lane = all.find(entry => entry.key === key);
  const gone = new Set(lane ? flat([lane]).map(entry => entry.key) : [key]);
  const rows = linesOf(object, "rows").filter(row => !gone.has(row));
  if (!rows.length) {
    throw new Error("Последнюю дорожку убрать нельзя: уберите весь бассейн");
  }
  const side = isUpright(object) ? "width" : "height";
  const { scale } = layoutPool(object);
  return { ...withoutKeys(object, [...gone]), rows, [side]: Math.max(POOL_LIMITS.least, Math.round(object[side] - (lane?.size || 0) * scale)) };
}

// The border after a lane without lanes inside was pulled by so many pixels: only this lane becomes larger, the pool grows with it.
export function resizeLane(object, key, by) {
  const lane = flat(lanesOf(object)).find(entry => entry.key === key);
  const side = isUpright(object) ? "width" : "height";
  const { scale } = layoutPool(object);
  const size = Math.max(POOL_LIMITS.least, Math.round(lane.size + by / scale));
  return { [cellField(key, "size")]: size, [side]: Math.round(object[side] + (size - lane.size) * scale) };
}

export const describePool = object => flat(lanesOf(object)).map(lane => `${"  ".repeat(lane.depth + 1)}- ${cellsOf(object).get(lane.key)?.text || ""} {${lane.key}}`);

// Lanes became other lanes (wider, one more, one less, turned): what lies on a lane goes with it. objects: Map before the change.
export function carryOnLanes(before, after, objects) {
  if (isUpright(before) !== isUpright(after)) {
    return [];
  }
  const leavesOf = object => new Map(layoutPool(object).rows.filter(row => row.isLeaf).map(row => [row.key, row]));
  const [old, next] = [leavesOf(before), leavesOf(after)];
  const changes = [];
  for (const thing of objects.values()) {
    if (thing.frame !== before.id || !Number.isFinite(thing.width) || thing.type === "connector") {
      continue;
    }
    const [middleX, middleY] = [thing.x + thing.width / 2, thing.y + thing.height / 2];
    const lane = [...old.values()].find(row => middleX >= row.x && middleX <= row.x + row.width && middleY >= row.y && middleY <= row.y + row.height);
    const goal = lane && next.get(lane.key);
    const [byX, byY] = goal ? [goal.x - lane.x, goal.y - lane.y].map(Math.round) : [0, 0];
    if (byX || byY) {
      changes.push({ id: thing.id, set: { x: thing.x + byX, y: thing.y + byY } });
    }
  }
  return changes;
}

const LANE_FIELD = /^(?:rows|width|height|cell\.r[a-z0-9]+\.(?:size|parent))$/;

// Companion of the store. A pool that is moved whole carries its things by itself (x, y are in the change), so it is left alone.
export function followLanes(changes, objects) {
  return changes.flatMap(({ id, set }) => {
    const pool = objects.get(id);
    return pool?.type === "pool" && !set.deleted && !("x" in set) && !("y" in set) && Object.keys(set).some(name => LANE_FIELD.test(name))
      ? carryOnLanes(pool, { ...pool, ...set }, objects).filter(change => !changes.some(given => given.id === change.id)) : [];
  });
}
