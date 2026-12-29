// The picture of a chart as SVG: columns, bars, lines, a ring. It knows nothing of tables: numbers come in, marks with data-group and
// data-part come out, so that a press and a pointer can be answered by tablechart.js (spec WK-03 «Графики»).
const SVG = "http://www.w3.org/2000/svg";
const THICKEST_BAR = 28;
const GAP = 2;
const ROUND = 4;
const LETTER = 6.6;
const RING = { size: 240, radius: 88, width: 34 };
export const HEIGHTS = { small: 200, "": 300, large: 430, huge: 580 };
const LINE_HEIGHTS = { small: 26, "": 34, large: 46, huge: 62 };

export function draw(name, attributes = {}, text = undefined) {
  const node = document.createElementNS(SVG, name);
  Object.entries(attributes).forEach(([key, value]) => value === undefined || node.setAttribute(key, value));
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export const short = value => {
  const size = Math.abs(value);
  const [divided, words] = size >= 1e6 ? [value / 1e6, " млн"] : size >= 1e4 ? [value / 1e3, " тыс."] : [value, ""];
  return `${(Math.round(divided * (words ? 10 : 100)) / (words ? 10 : 100)).toLocaleString("ru-RU")}${words}`;
};
const cut = (text, most) => (text.length > most ? `${text.slice(0, Math.max(1, most - 1))}…` : text);

// Round lines of a scale: 1, 2, 5, 10, 20, 50... that hold every value and the zero.
export function scaleOf(values) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map(value => value * power).find(value => value >= rough * 0.999);
  const [first, last] = [Math.floor(low / step + 1e-9) * step, Math.ceil(high / step - 1e-9) * step];
  const ticks = Array.from({ length: Math.round((last - first) / step) + 1 }, (_, index) => Math.round((first
    + index * step) * 1e10) / 1e10);
  return { first, last: last === first ? first + step : last, ticks };
}

// A bar with round corners at its far end only.
function barPath({ x, y, width, height }, isAcross, isNegative) {
  const round = Math.min(ROUND, width / 2, height / 2);
  const corners = isAcross ? (isNegative ? [round, 0, 0, round] : [0, round, round, 0]) : isNegative ? [0, 0, round, round] : [round, round,
    0, 0];
  const [first, second, third, fourth] = corners;
  return `M${x + first} ${y}H${x + width - second}${second ? `Q${x + width} ${y} ${x + width} ${y + second}` : ""}V${y + height - third}`
    + `${third ? `Q${x + width} ${y + height} ${x + width - third} ${y + height}` : ""}H${x + fourth}`
    + `${fourth ? `Q${x} ${y + height} ${x} ${y + height - fourth}` : ""}V${y + first}${first ? `Q${x} ${y} ${x + first} ${y}` : ""}Z`;
}

// The field of a chart with two sides: where values and groups stand, its lines, names and the goal.
function createField(numbers, scale, look) {
  const { width, isAcross, goal, xname, yname, gridlines } = look;
  const longest = Math.max(...numbers.map(group => group.label.length));
  const nameRoom = isAcross ? Math.min(width * 0.32, longest * LETTER + 14) : 0;
  const tickText = value => (look.isShare ? `${Math.round(value * 100)} %` : short(value));
  const tickRoom = Math.max(...scale.ticks.map(value => tickText(value).length)) * LETTER + 14;
  const need = numbers.length * LINE_HEIGHTS[look.height] + 34 + (yname ? 18 : 0);
  // fit: the room a widget of a dashboard has for the picture.
  const height = isAcross ? (look.fit ? Math.max(look.fit, numbers.length * LINE_HEIGHTS.small + 34) : need) : look.fit
    || HEIGHTS[look.height];
  const edge = isAcross ? { left: nameRoom + (xname ? 18 : 0), right: 54, top: 6, bottom: 28 + (yname ? 18 : 0) }
    : { left: tickRoom + (yname ? 18 : 0), right: 14, top: 20, bottom: 30 + (xname ? 18 : 0) };
  const [across, down] = [Math.max(40, width - edge.left - edge.right), height - edge.top - edge.bottom];
  const share = value => (value - scale.first) / (scale.last - scale.first);
  const room = (isAcross ? down : across) / numbers.length;
  const field = { width, height, edge, across, down, room, isAcross, share,
    // The place of a value along its axis and the middle of a group along the other one.
    at: value => (isAcross ? edge.left + share(value) * across : edge.top + (1 - share(value)) * down),
    middle: index => (isAcross ? edge.top : edge.left) + room * (index + 0.5) };
  field.svg = draw("svg", { viewBox: `0 0 ${width} ${height}`, width, height, class: "chart", role: "img" });
  const line = (x1, y1, x2, y2, name) => field.svg.append(draw("line", { x1, y1, x2, y2, class: name }));
  const hasValueLines = !gridlines || gridlines === "both" || gridlines === (isAcross ? "y" : "x");
  const hasGroupLines = gridlines === "both" || gridlines === (isAcross ? "x" : "y");
  for (const value of scale.ticks) {
    const place = field.at(value);
    if (hasValueLines || value === 0) {
      const name = value === 0 ? "chart-line is-base" : "chart-line";
      isAcross ? line(place, edge.top, place, edge.top + down, name) : line(edge.left, place, edge.left + across, place, name);
    }
    field.svg.append(isAcross ? draw("text", { x: place, y: edge.top + down + 18, "text-anchor": "middle" }, tickText(value))
      : draw("text", { x: edge.left - 8, y: place + 4, "text-anchor": "end" }, tickText(value)));
  }
  const every = isAcross ? 1 : Math.max(1, Math.ceil(Math.min(longest, 10) * LETTER / room));
  numbers.forEach((group, index) => {
    const middle = field.middle(index);
    if (hasGroupLines) {
      isAcross ? line(edge.left, middle, edge.left + across, middle, "chart-line") : line(middle, edge.top, middle, edge.top + down,
        "chart-line");
    }
    if (index % every === 0) {
      const most = isAcross ? Math.floor(nameRoom / LETTER) - 1 : Math.max(3, Math.floor(room * every / LETTER) - 1);
      field.svg.append(isAcross ? draw("text", { x: edge.left - 8, y: middle + 4, "text-anchor": "end", class: "chart-name" },
        cut(group.label, most))
        : draw("text", { x: middle, y: edge.top + down + 18, "text-anchor": "middle", class: "chart-name" }, cut(group.label, most)));
    }
  });
  const [below, beside] = isAcross ? [yname, xname] : [xname, yname];
  if (below) {
    field.svg.append(draw("text", { x: edge.left + across / 2, y: height - 4, "text-anchor": "middle", class: "chart-axis" }, below));
  }
  if (beside) {
    field.svg.append(draw("text", { transform: `translate(12 ${edge.top + down / 2}) rotate(-90)`, "text-anchor": "middle",
      class: "chart-axis" }, beside));
  }
  // The goal lies over the bars and is written at the end of its line.
  field.addGoal = () => {
    if (goal) {
      const place = field.at(goal.value);
      isAcross ? line(place, edge.top, place, edge.top + down, "chart-goal") : line(edge.left, place, edge.left + across, place,
        "chart-goal");
      field.svg.append(draw("text", { x: isAcross ? place + 5 : edge.left + across, y: isAcross ? edge.top + 10 : place - 6,
        "text-anchor": isAcross ? "start" : "end",
        class: "chart-goal-name" }, `${goal.name ? `${goal.name}: ` : ""}${short(goal.value)}`));
    }
  };
  // Everything of a group answers to the pointer, not only its thin mark.
  field.addBands = () => numbers.forEach((group, index) => {
    const start = (isAcross ? edge.top : edge.left) + room * index;
    const place = isAcross ? { x: 0, y: start, width, height: room } : { x: start, y: edge.top, width: room, height: down };
    field.svg.append(draw("rect", { ...place, class: "chart-band", "data-group": index, tabindex: 0, role: "button",
      "aria-label": `${group.label}: ${short(group.value)}` }));
  });
  return field;
}

// What is written at a mark: "" says the number, the other choices of "labels" say more or nothing.
function labelOf(look, name, value, total) {
  const percent = `${Math.round(value / (total || 1) * 1000) / 10} %`.replace(".", ",");
  return { none: "", name, percent, all: `${name}: ${short(value)} · ${percent}` }[look.labels] ?? short(value);
}

export function drawBars(numbers, look) {
  const partsOf = group => (group.parts.length ? group.parts.filter(part => part.value) : [{ label: "", value: group.value,
    mark: group.mark }]);
  const sumOf = (group, isUp) => partsOf(group).filter(part => (part.value > 0) === isUp).reduce((sum, part) => sum + part.value, 0);
  const isSide = look.stack === "side";
  const isShare = look.stack === "share" && numbers.some(group => group.parts.length);
  const values = isShare ? [1] : isSide ? numbers.flatMap(group => partsOf(group).map(part => part.value))
    : numbers.flatMap(group => [sumOf(group, true), sumOf(group, false)]);
  const field = createField(numbers, scaleOf([...values, ...(look.goal ? [look.goal.value] : [])]), { ...look, isShare });
  const { svg, isAcross, room } = field;
  const total = numbers.reduce((sum, group) => sum + Math.max(0, group.value), 0);
  const texts = [];
  field.addBands();
  numbers.forEach((group, index) => {
    const parts = partsOf(group);
    const count = isSide ? parts.length : 1;
    const size = Math.max(2, Math.min(THICKEST_BAR, room * 0.76 / count - (count > 1 ? GAP : 0)));
    const reach = { true: 0, false: 0 };
    parts.forEach((part, order) => {
      const isUp = part.value > 0;
      const value = isShare ? Math.abs(part.value) / (sumOf(group, true) - sumOf(group, false) || 1) : part.value;
      const from = isSide ? 0 : reach[isUp];
      reach[isUp] = from + value;
      const [near, far] = [field.at(from), field.at(from + value)];
      const middle = field.middle(index) + (isSide ? (order - (count - 1) / 2) * (size + GAP) : 0);
      const isLast = isSide || !parts.slice(order + 1).some(entry => (entry.value > 0) === isUp);
      const long = Math.max(1, Math.abs(far - near) - (isLast ? 0 : GAP));
      const start = isAcross ? (isUp ? near : near - long) : isUp ? near - long : near;
      const place = isAcross ? { x: start, y: middle - size / 2, width: long, height: size } : { x: middle - size / 2, y: start,
        width: size, height: long };
      svg.append(draw("path", { d: isLast ? barPath(place, isAcross, !isUp)
        : `M${place.x} ${place.y}h${place.width}v${place.height}h${-place.width}Z`,
        class: `chart-mark ${part.mark}`, "data-group": index, "data-part": group.parts.length ? part.label : undefined }));
      const words = group.parts.length && (look.labels || isSide) ? labelOf(look, part.label, part.value, isSide ? total : group.value)
        : "";
      const isFit = isAcross ? long > words.length * LETTER + 10 && size > 15 : size > words.length * LETTER + 6 && long > 16;
      if (words && isSide) {
        texts.push(isAcross ? { x: far + 5, y: middle + 4, words, anchor: "start" } : { x: middle, y: far - 5, words, anchor: "middle",
          most: size + GAP * 3 });
      } else if (words && isFit) {
        texts.push({ x: place.x + place.width / 2, y: place.y + place.height / 2 + 4, words, anchor: "middle", name: "chart-inside" });
      }
    });
    const words = isSide && group.parts.length ? "" : labelOf(look, group.label, group.value, total);
    if (words && !isShare) {
      const isDown = group.value < 0;
      const far = field.at(isDown ? reach.false : reach.true);
      texts.push(isAcross ? { x: isDown ? far - 5 : far + 5, y: field.middle(index) + 4, words, anchor: isDown ? "end" : "start" }
        : { x: field.middle(index), y: isDown ? far + 14 : far - 6, words, anchor: "middle", most: room });
    }
  });
  field.addGoal();
  // A number that is wider than its place would lie on its neighbour: it stays in the hint.
  texts.filter(text => !text.most || text.words.length * LETTER <= text.most).forEach(text =>
    svg.append(draw("text", { x: text.x, y: text.y, "text-anchor": text.anchor, class: text.name || "chart-value" }, text.words)));
  return svg;
}

export function drawLines(numbers, series, look) {
  const values = series.flatMap(entry => entry.values);
  const field = createField(numbers, scaleOf([...values, ...(look.goal ? [look.goal.value] : [])]), look);
  const { svg, edge, down } = field;
  const place = (value, index) => [Math.round(field.middle(index) * 10) / 10, Math.round(field.at(value) * 10) / 10];
  // Handles lie level, so a smooth line never goes higher than its points.
  const pathOf = list => list.map((value, index) => {
    const [x, y] = place(value, index);
    if (!index || !look.isSmooth) {
      return `${index ? "L" : "M"}${x} ${y}`;
    }
    const [fromX, fromY] = place(list[index - 1], index - 1);
    return `C${(fromX + x) / 2} ${fromY} ${(fromX + x) / 2} ${y} ${x} ${y}`;
  }).join("");
  field.addBands();
  field.addGoal();
  svg.append(draw("line", { x1: 0, x2: 0, y1: edge.top, y2: edge.top + down, class: "chart-cross", visibility: "hidden" }));
  const total = values.reduce((sum, value) => sum + value, 0);
  const isFew = numbers.length <= 45;
  const taken = [];
  series.forEach(entry => {
    if (look.isArea) {
      const base = field.at(0);
      svg.append(draw("path", { d: `${pathOf(entry.values)}L${place(0, numbers.length - 1)[0]} ${base}L${place(0, 0)[0]} ${base}Z`,
        class: `chart-area ${entry.mark}` }));
    }
    svg.append(draw("path", { d: pathOf(entry.values), class: `chart-stroke ${entry.mark}` }));
    entry.values.forEach((value, index) => {
      const [x, y] = place(value, index);
      if (isFew || index === numbers.length - 1) {
        svg.append(draw("circle", { cx: x, cy: y, r: 4, class: `chart-mark chart-dot ${entry.mark}`, "data-group": index,
          "data-part": entry.name || undefined }));
      }
      // Without a choice only the last and the highest point say their number.
      const isMain = index === numbers.length - 1 || (value && value === Math.max(...entry.values));
      const words = look.labels || isMain ? labelOf(look, entry.name || numbers[index].label, value, total) : "";
      const isFree = !taken.some(other => Math.abs(other.x - x) < words.length * LETTER && Math.abs(other.y - y) < 13);
      if (words && isFree) {
        taken.push({ x, y });
        const half = words.length * LETTER / 2;
        svg.append(draw("text", { x: Math.min(look.width - half - 2, Math.max(half, x)), y: Math.max(12, y - 9), "text-anchor": "middle",
          class: "chart-value" }, words));
      }
    });
  });
  return svg;
}

export function drawRing(numbers, look) {
  const { size, radius, width } = RING;
  const svg = draw("svg", { viewBox: `0 0 ${size} ${size}`, class: `chart is-donut is-${look.height || "medium"}`, role: "img" });
  const positive = numbers.filter(group => group.value > 0);
  const total = positive.reduce((sum, group) => sum + group.value, 0);
  const round = 2 * Math.PI * radius;
  let done = 0;
  numbers.forEach((group, index) => {
    if (group.value > 0) {
      const long = group.value / total * round;
      svg.append(draw("circle", { cx: size / 2, cy: size / 2, r: radius, class: `chart-ring ${group.mark}`, "data-group": index,
        tabindex: 0, role: "button",
        "aria-label": `${group.label}: ${short(group.value)}`, "stroke-width": width,
        "stroke-dasharray": `${Math.max(1, long - (positive.length > 1 ? GAP : 0))} ${round}`, "stroke-dashoffset": -done,
          transform: `rotate(-90 ${size / 2} ${size / 2})` }));
      done += long;
    }
  });
  if (look.fit) {
    svg.style.maxWidth = `${look.fit}px`;
  }
  if (look.center !== "none") {
    svg.append(draw("text", { x: size / 2, y: size / 2 + 8, "text-anchor": "middle", class: "chart-total" }, short(total)));
  }
  return svg;
}
