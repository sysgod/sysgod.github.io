// Outlines of the shapes: basic, flowchart, BPMN, UML and screens for wireframes. Only geometry, colours are chosen in draw.mjs.
// A form = { path, inner: [left, top, width, height] as shares of the size, where the words fit, extra: lines over the fill,
// marks: small filled things, valign, anchor }.

export function roundedBox(x, y, width, height, radius) {
  const corner = Math.min(radius, width / 2, height / 2);
  return `M${x + corner} ${y}h${width - corner * 2}q${corner} 0 ${corner} ${corner}v${height - corner * 2}q0 ${corner} ${-corner} ${corner}`
    + `h${corner * 2 - width}q${-corner} 0 ${-corner} ${-corner}v${corner * 2 - height}q0 ${-corner} ${corner} ${-corner}z`;
}

export function ellipse(x, y, width, height) {
  return `M${x} ${y + height / 2}a${width / 2} ${height / 2} 0 1 0 ${width} 0a${width / 2} ${height / 2} 0 1 0 ${-width} 0z`;
}

export const circle = (centerX, centerY, radius) => ellipse(centerX - radius, centerY - radius, radius * 2, radius * 2);

const WHOLE = [0, 0, 1, 1];

// Corners as shares of the size -> a closed path.
function polygon(corners, inner = WHOLE) {
  return (x, y, width, height) => ({
    path: `M${corners.map(([shareX, shareY]) => `${x + width * shareX} ${y + height * shareY}`).join("L")}z`, inner });
}

function cloud(x, y, width, height) {
  const at = (shareX, shareY) => `${x + width * shareX} ${y + height * shareY}`;
  return `M${at(0.22, 0.95)}C${at(-0.06, 0.95)} ${at(-0.06, 0.5)} ${at(0.12, 0.47)}C${at(0.05, 0.12)} ${at(0.33, 0.02)} ${at(0.42, 0.18)}`
    + `C${at(0.52, -0.07)} ${at(0.86, -0.02)} ${at(0.83, 0.36)}C${at(1.06, 0.4)} ${at(1.05, 0.95)} ${at(0.78, 0.95)}z`;
}

function star(x, y, width, height) {
  const corners = [];
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 ? 0.21 : 0.5;
    const angle = Math.PI * (i / 5 - 0.5);
    corners.push(`${x + width * (0.5 + Math.cos(angle) * reach)} ${y + height * (0.52 + Math.sin(angle) * reach)}`);
  }
  return `M${corners.join("L")}z`;
}

function sheet(x, y, width, height) {
  const wave = height * 0.12;
  return `M${x} ${y}h${width}v${height - wave}q${-width / 4} ${-wave * 1.4} ${-width / 2} 0t${-width / 2} 0z`;
}

const box = (radius, more = {}) => (x, y, width, height) => ({ path: roundedBox(x, y, width, height, radius), inner: WHOLE, ...more });
const round = extra => (x, y, width, height) => {
  const side = Math.min(width, height);
  const [centerX, centerY] = [x + width / 2, y + height / 2];
  return { path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74],
    ...extra?.(centerX, centerY, side, { x, y, width, height }) };
};
const rhombus = sign => (x, y, width, height) => {
  const reach = Math.min(width, height) * 0.16;
  return { path: `M${x + width / 2} ${y}L${x + width} ${y + height / 2}L${x + width / 2} ${y + height}L${x} ${y + height / 2}z`,
    extra: sign(x + width / 2, y + height / 2, reach), inner: WHOLE, below: true };
};
const withIcon = icon => (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), extra: icon(x + 12, y + 10),
  inner: WHOLE });

// A curly bracket; the words stand on its open side. side: 1 = the tip looks left.
const brace = side => (x, y, width, height) => {
  const deep = Math.min(width / 2, 26) * side;
  const bow = Math.min(height * 0.2, 26);
  const open = side > 0 ? x + Math.abs(deep) * 2 : x + width - Math.abs(deep) * 2;
  const share = Math.min(0.5, Math.abs(deep) * 2 / width);
  return { path: "", inner: [side > 0 ? share : 0, 0, 1 - share, 1],
    extra: `M${open} ${y}q${-deep} 0 ${-deep} ${bow}V${y + height / 2 - bow}q0 ${bow} ${-deep} ${bow}q${deep} 0 ${deep} ${bow}`
      + `V${y + height - bow}q0 ${bow} ${deep} ${bow}` };
};

export const SHAPE_FORMS = {
  rectangle: box(1),
  rounded: box(18),
  pill: box(100000),
  ellipse: round(),
  diamond: polygon([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], [0.2, 0.22, 0.6, 0.56]),
  triangle: polygon([[0.5, 0], [1, 1], [0, 1]], [0.24, 0.48, 0.52, 0.5]),
  arrow: (x, y, width, height) => {
    const head = Math.min(width * 0.4, height * 0.7);
    return {
      path: `M${x} ${y + height * 0.2}L${x + width - head} ${y + height * 0.2}L${x + width - head} ${y}L${x + width} ${y + height / 2}`
        + `L${x + width - head} ${y + height}L${x + width - head} ${y + height * 0.8}L${x} ${y + height * 0.8}z`,
      inner: [0, 0.2, 1 - head / width / 2, 0.6],
    };
  },
  arrow_left: (x, y, width, height) => {
    const head = Math.min(width * 0.4, height * 0.7);
    return {
      path: `M${x + width} ${y + height * 0.2}L${x + head} ${y + height * 0.2}L${x + head} ${y}L${x} ${y + height / 2}`
        + `L${x + head} ${y + height}L${x + head} ${y + height * 0.8}L${x + width} ${y + height * 0.8}z`,
      inner: [head / width / 2, 0.2, 1 - head / width / 2, 0.6],
    };
  },
  arrow_both: (x, y, width, height) => {
    const head = Math.min(width * 0.3, height * 0.7);
    return {
      path: `M${x} ${y + height / 2}L${x + head} ${y}V${y + height * 0.2}H${x + width - head}V${y}L${x + width} ${y + height / 2}`
        + `L${x + width - head} ${y + height}V${y + height * 0.8}H${x + head}V${y + height}z`,
      inner: [head / width / 2, 0.2, 1 - head / width, 0.6],
    };
  },
  cylinder: (x, y, width, height) => {
    const lid = Math.min(height * 0.14, 24);
    return {
      path: `M${x} ${y + lid}a${width / 2} ${lid} 0 0 1 ${width} 0v${height - lid * 2}a${width / 2} ${lid} 0 0 1 ${-width} 0z`,
      extra: `M${x} ${y + lid}a${width / 2} ${lid} 0 0 0 ${width} 0`, inner: [0, 0.24, 1, 0.66],
    };
  },
  cloud: (x, y, width, height) => ({ path: cloud(x, y, width, height), inner: [0.14, 0.26, 0.72, 0.56] }),
  parallelogram: polygon([[0.18, 0], [1, 0], [0.82, 1], [0, 1]], [0.16, 0, 0.68, 1]),
  trapezoid: polygon([[0.18, 0], [0.82, 0], [1, 1], [0, 1]], [0.14, 0, 0.72, 1]),
  pentagon: polygon([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]], [0.16, 0.26, 0.68, 0.68]),
  hexagon: polygon([[0.2, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0.2, 1], [0, 0.5]], [0.12, 0, 0.76, 1]),
  octagon: polygon([[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]], [0.08, 0.08, 0.84, 0.84]),
  star: (x, y, width, height) => ({ path: star(x, y, width, height), inner: [0.27, 0.34, 0.46, 0.36] }),
  cross: polygon([[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67],
    [0, 0.33], [0.33, 0.33]], [0, 0.33, 1, 0.34]),
  chevron: polygon([[0, 0], [0.82, 0], [1, 0.5], [0.82, 1], [0, 1], [0.18, 0.5]], [0.18, 0, 0.64, 1]),
  speech: (x, y, width, height) => ({
    path: `${roundedBox(x, y, width, height * 0.8, 14)}M${x + width * 0.18} ${y + height * 0.79}L${x + width * 0.14} ${y + height}`
      + `L${x + width * 0.36} ${y + height * 0.79}`, inner: [0, 0, 1, 0.8] }),
  brace_left: brace(1),
  brace_right: brace(-1),
  container: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), inner: [0, 0, 1, Math.min(1, 44 / height)],
    valign: "top", isHollow: true }),

  document: (x, y, width, height) => ({ path: sheet(x, y, width, height), inner: [0, 0, 1, 0.86] }),
  documents: (x, y, width, height) => ({
    path: sheet(x, y + height * 0.12, width * 0.9, height * 0.88), inner: [0, 0.12, 0.9, 0.74],
    behind: `M${x + width * 0.05} ${y + height * 0.12}V${y + height * 0.06}H${x + width * 0.95}V${y + height * 0.86}H${x + width * 0.9}`
      + `M${x + width * 0.1} ${y + height * 0.06}V${y}H${x + width}V${y + height * 0.8}H${x + width * 0.95}` }),
  subprocess: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 1), inner: [0.08, 0, 0.84, 1],
    extra: `M${x + width * 0.08} ${y}v${height}M${x + width * 0.92} ${y}v${height}` }),
  manual_input: polygon([[0, 0.24], [1, 0], [1, 1], [0, 1]], [0, 0.22, 1, 0.78]),
  manual: polygon([[0, 0], [1, 0], [0.82, 1], [0.18, 1]], [0.14, 0, 0.72, 1]),
  delay: (x, y, width, height) => {
    const bow = Math.min(width / 2, height / 2);
    return { path: `M${x} ${y}h${width - bow}a${bow} ${height / 2} 0 0 1 0 ${height}h${bow - width}z`, inner: [0, 0, 0.88, 1] };
  },
  display: (x, y, width, height) => ({ path: `M${x} ${y + height / 2}L${x + width * 0.16} ${y}H${x + width * 0.84}`
    + `a${width * 0.16} ${height / 2} 0 0 1 0 ${height}H${x + width * 0.16}z`, inner: [0.12, 0, 0.76, 1] }),
  storage: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 1), inner: [0.1, 0.14, 0.9, 0.86],
    extra: `M${x + width * 0.1} ${y}v${height}M${x} ${y + height * 0.14}h${width}` }),
  stored_data: (x, y, width, height) => {
    const bow = width * 0.12;
    return { path: `M${x + bow} ${y}H${x + width}a${bow} ${height / 2} 0 0 0 0 ${height}`
      + `H${x + bow}a${bow} ${height / 2} 0 0 1 0 ${-height}z`,
      inner: [0.08, 0, 0.8, 1] };
  },
  offpage: polygon([[0, 0], [1, 0], [1, 0.62], [0.5, 1], [0, 0.62]], [0, 0, 1, 0.7]),
  merge: polygon([[0, 0], [1, 0], [0.5, 1]], [0.24, 0.02, 0.52, 0.5]),
  or_junction: round((centerX, centerY, side, area) => ({
    extra: `M${centerX} ${area.y}v${area.height}M${area.x} ${centerY}h${area.width}`, below: true })),
  sum_junction: round((centerX, centerY, side, { width, height }) => ({ below: true,
    extra: `M${centerX - width * 0.354} ${centerY - height * 0.354}L${centerX + width * 0.354} ${centerY + height * 0.354}`
      + `M${centerX + width * 0.354} ${centerY - height * 0.354}L${centerX - width * 0.354} ${centerY + height * 0.354}` })),
  punch_card: polygon([[0.16, 0], [1, 0], [1, 1], [0, 1], [0, 0.24]], WHOLE),
  loop_limit: polygon([[0.14, 0], [0.86, 0], [1, 0.26], [1, 1], [0, 1], [0, 0.26]], WHOLE),
  note: (x, y, width, height) => {
    const fold = Math.min(width, height) * 0.2;
    return { path: `M${x} ${y}H${x + width - fold}L${x + width} ${y + fold}V${y + height}H${x}z`, inner: WHOLE,
      extra: `M${x + width - fold} ${y}v${fold}h${fold}` };
  },

  event_start: round(() => ({ below: true })),
  event_middle: round((centerX, centerY, side, { width, height }) => ({ below: true,
    extra: ellipse(centerX - width * 0.42, centerY - height * 0.42, width * 0.84, height * 0.84) })),
  event_end: round(() => ({ below: true, thick: 3 })),
  event_message: round((centerX, centerY, side) => ({ below: true,
    extra: `M${centerX - side * 0.24} ${centerY - side * 0.16}h${side * 0.48}`
    + `v${side * 0.32}h${-side * 0.48}zl${side * 0.24} ${side * 0.18}l${side * 0.24} ${-side * 0.18}` })),
  event_timer: round((centerX, centerY, side) => ({ below: true,
    extra: `${circle(centerX, centerY, side * 0.3)}M${centerX} ${centerY - side * 0.2}v${side * 0.2}l${side * 0.14} ${side * 0.08}` })),
  gateway_one: rhombus((x, y, reach) => `M${x - reach} ${y - reach}L${x + reach} ${y + reach}`
    + `M${x + reach} ${y - reach}L${x - reach} ${y + reach}`),
  gateway_all: rhombus((x, y, reach) => `M${x} ${y - reach * 1.2}v${reach * 2.4}M${x - reach * 1.2} ${y}h${reach * 2.4}`),
  gateway_any: rhombus((x, y, reach) => circle(x, y, reach)),
  task_user: withIcon((x, y) => `${circle(x + 8, y + 5, 4)}M${x} ${y + 18}q0 -8 8 -8t8 8z`),
  task_service: withIcon((x, y) => `${circle(x + 9, y + 9, 3)}${circle(x + 9, y + 9, 6.5)}M${x + 9} ${y}v3M${x + 9} ${y + 15}v3`
    + `M${x} ${y + 9}h3M${x + 15} ${y + 9}h3`),

  // The words of a class: name, then «---», then fields, then «---», then methods.
  uml_class: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 1), inner: WHOLE, isSections: true }),
  actor: (x, y, width, height) => {
    const middle = x + width / 2;
    const head = height * 0.14;
    return { path: circle(middle, y + head, head), inner: WHOLE, below: true,
      extra: `M${middle} ${y + head * 2}V${y + height * 0.66}M${middle - height * 0.24} ${y + height * 0.42}h${height * 0.48}`
        + `M${middle - height * 0.2} ${y + height}L${middle} ${y + height * 0.66}L${middle + height * 0.2} ${y + height}` };
  },
  package: (x, y, width, height) => ({ path: `M${x} ${y}h${width * 0.4}v${height * 0.16}h${width * 0.6}v${height * 0.84}h${-width}z`,
    extra: `M${x} ${y + height * 0.16}h${width * 0.4}`, inner: [0, 0.16, 1, 0.84] }),
  component: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 2), inner: [0.04, 0, 0.92, 1],
    extra: `M${x + width - 30} ${y + 8}h20v16h-20zM${x + width - 35} ${y + 11}h9v4h-9zM${x + width - 35} ${y + 17}h9v4h-9z` }),
  lifeline: (x, y, width, height) => {
    const head = Math.min(50, height * 0.4);
    return { path: roundedBox(x, y, width, head, 2), inner: [0, 0, 1, head / height],
      dashed: `M${x + width / 2} ${y + head}V${y + height}` };
  },
  interface: (x, y, width, height) => ({ inner: WHOLE, below: true,
    path: circle(x + width / 2, y + height / 2, Math.min(width, height) / 2) }),

  browser: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 10), inner: [0, Math.min(0.4, 40 / height), 1, 0.5],
    valign: "top", extra: `M${x} ${y + 34}h${width}${circle(x + 18, y + 17, 4)}${circle(x + 34, y + 17, 4)}${circle(x + 50, y + 17, 4)}`
      + roundedBox(x + 68, y + 8, Math.max(20, width - 82), 18, 9) }),
  phone: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, Math.min(width, height) * 0.1), inner: [0.05, 0.08, 0.9, 0.3],
    valign: "top", extra: `M${x + width * 0.36} ${y + height * 0.035}h${width * 0.28}`
      + `M${x + width * 0.38} ${y + height * 0.97}h${width * 0.24}` }),
  button: box(10),
  input: box(6, { anchor: "left" }),
  dropdown: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 6), inner: [0, 0, 0.84, 1], anchor: "left",
    extra: `M${x + width - 24} ${y + height / 2 - 4}l6 7l6 -7` }),
  checkbox: (x, y, width, height) => {
    const side = Math.min(height, 24);
    const top = y + (height - side) / 2;
    return { path: roundedBox(x, top, side, side, 4), inner: [side / width, 0, 1 - side / width, 1], anchor: "left", isPlainText: true,
      extra: `M${x + side * 0.24} ${top + side * 0.52}l${side * 0.2} ${side * 0.2}l${side * 0.34} ${-side * 0.42}` };
  },
  radio: (x, y, width, height) => {
    const side = Math.min(height, 24);
    return { path: circle(x + side / 2, y + height / 2, side / 2), inner: [side / width, 0, 1 - side / width, 1], anchor: "left",
      isPlainText: true, marks: circle(x + side / 2, y + height / 2, side / 4) };
  },
  toggle: (x, y, width, height) => {
    const tall = Math.min(height, 26);
    const wide = Math.min(width, tall * 1.8);
    const top = y + (height - tall) / 2;
    return { path: roundedBox(x, top, wide, tall, 100), inner: [wide / width, 0, Math.max(0.01, 1 - wide / width), 1], anchor: "left",
      isPlainText: true, marks: circle(x + wide - tall / 2, y + height / 2, tall / 2 - 4) };
  },
  slider: (x, y, width, height) => ({ path: roundedBox(x, y + height / 2 - 3, width, 6, 3), inner: WHOLE, below: true,
    marks: circle(x + width * 0.6, y + height / 2, Math.min(10, height / 2)) }),
  search: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 100), inner: [Math.min(0.4, 34 / width), 0, 0.7, 1],
    anchor: "left",
    extra: `${circle(x + 20, y + height / 2 - 2, 6)}M${x + 24} ${y + height / 2 + 3}l6 6` }),
  image_box: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 2), inner: WHOLE,
    extra: `M${x} ${y}L${x + width} ${y + height}M${x + width} ${y}L${x} ${y + height}` }),
  avatar: round((centerX, centerY, side) => ({ below: true, extra: `${circle(centerX, centerY - side * 0.1, side * 0.16)}`
    + `M${centerX - side * 0.28} ${centerY + side * 0.34}q0 ${-side * 0.26} ${side * 0.28} ${-side * 0.26}`
    + `t${side * 0.28} ${side * 0.26}` })),
  text_lines: (x, y, width, height) => {
    const count = Math.max(1, Math.floor(height / 22));
    const rows = Array.from({ length: count }, (_, index) =>
      roundedBox(x, y + index * 22 + 6, index === count - 1 && count > 1 ? width * 0.6 : width, 10, 5));
    return { path: rows.join(""), inner: WHOLE, isBare: true };
  },
  progress: (x, y, width, height) => ({ path: roundedBox(x, y + height / 2 - 6, width, 12, 6), inner: WHOLE, below: true,
    marks: roundedBox(x, y + height / 2 - 6, width * 0.6, 12, 6) }),
};
