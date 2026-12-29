// More pieces of a screen for a wireframe: devices, bars, menus, windows, lists. Only outlines, as in shapes.mjs.
import { circle, roundedBox } from "./shapes.mjs";

const WHOLE = [0, 0, 1, 1];

const lineOf = (x, y, width) => `M${x} ${y}h${width}`;
const bars = (x, y, side) => [0.25, 0.5, 0.75].map(share => lineOf(x, y + side * share, side)).join("");
const cross = (x, y, side) => `M${x} ${y}l${side} ${side}M${x + side} ${y}l${-side} ${side}`;
const chevron = (x, y, side) => `M${x + side / 2} ${y}l${-side / 2} ${side / 2}l${side / 2} ${side / 2}`;

function starAt(centerX, centerY, reach) {
  const corners = Array.from({ length: 10 }, (_, index) => {
    const length = index % 2 ? reach * 0.42 : reach;
    const angle = Math.PI * (index / 5 - 0.5);
    return `${centerX + Math.cos(angle) * length} ${centerY + Math.sin(angle) * length}`;
  });
  return `M${corners.join("L")}z`;
}

const bar = (x, y, width, height, more) => ({ path: roundedBox(x, y, width, height, 0), inner: [0.15, 0, 0.7, 1], ...more });

export const WIRE_FORMS = {
  tablet: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, Math.min(width, height) * 0.05), inner: [0.05, 0.04, 0.9, 0.3],
    valign: "top", extra: `${lineOf(x + width * 0.42, y + height * 0.98, width * 0.16)}${circle(x + width / 2, y + height * 0.018, 3)}` }),
  laptop: (x, y, width, height) => ({ path: roundedBox(x + width * 0.07, y, width * 0.86, height * 0.9, 10), inner: [0.1, 0.04, 0.8, 0.3],
    valign: "top", extra: `M${x} ${y + height * 0.92}h${width}l${-width * 0.04} ${height * 0.08}h${-width * 0.92}z`
      + lineOf(x + width * 0.44, y + height * 0.95, width * 0.12) }),
  monitor: (x, y, width, height) => ({ path: roundedBox(x, y, width, height * 0.86, 10), inner: [0.05, 0.04, 0.9, 0.3], valign: "top",
    extra: `M${x + width * 0.44} ${y + height * 0.86}v${height * 0.12}M${x + width * 0.56} ${y + height * 0.86}v${height * 0.12}`
      + lineOf(x + width * 0.34, y + height * 0.99, width * 0.32) }),
  top_bar: (x, y, width, height) => bar(x, y, width, height, { extra: chevron(x + 14, y + height / 2 - 7, 14)
    + bars(x + width - 32, y + height / 2 - 9, 18) }),
  bottom_bar: (x, y, width, height) => {
    const side = Math.min(20, height * 0.4);
    const places = [0.125, 0.375, 0.625, 0.875].map(share => x + width * share);
    return bar(x, y, width, height, { below: true, extra: places.slice(1).map(centerX => roundedBox(centerX - side / 2,
      y + height / 2 - side / 2, side, side, 5)).join(""), marks: roundedBox(places[0] - side / 2, y + height / 2 - side / 2, side, side,
        5) });
  },
  tabs: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 0), inner: [0, 0, 1 / 3, 1],
    marks: roundedBox(x, y + height - 4, width / 3, 4, 2), extra: [1, 2].map(index => lineOf(x + width * (index / 3 + 0.08), y + height / 2,
      width * 0.17)).join("") }),
  side_menu: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 0), inner: [0, 0, 1, Math.min(0.5, 48 / height)],
    extra: Array.from({ length: Math.max(1, Math.floor((height - 60) / 38)) }, (_, index) => roundedBox(x + 14, y + 58 + index * 38, 14, 14,
      4)
      + lineOf(x + 38, y + 65 + index * 38, width * (index % 2 ? 0.35 : 0.5))).join("") }),
  menu_list: (x, y, width, height) => {
    const count = Math.max(2, Math.round(height / 38));
    const step = height / count;
    return { path: roundedBox(x, y, width, height, 8), inner: [0, 0, 1, 1 / count], anchor: "left",
      extra: Array.from({ length: count - 1 }, (_, index) => lineOf(x, y + step * (index + 1), width)
        + lineOf(x + 14, y + step * (index + 1.5), width * (index % 2 ? 0.4 : 0.6))).join("") };
  },
  window: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), inner: [0, 0, 0.85, Math.min(0.4, 44 / height)],
    anchor: "left", extra: cross(x + width - 28, y + 16, 12) + lineOf(x, y + 44, width)
      + roundedBox(x + width - 196, y + height - 46, 84, 32, 8) + roundedBox(x + width - 100, y + height - 46, 84, 32, 8),
    marks: roundedBox(x + width - 100, y + height - 46, 84, 32, 8) }),
  list_item: (x, y, width, height) => {
    const side = Math.min(height - 14, 44);
    return { path: roundedBox(x, y, width, height, 8), inner: [Math.min(0.5, (side + 14) / width), 0, 0.6, 1], anchor: "left",
      extra: roundedBox(x + 10, y + (height - side) / 2, side, side, 8)
        + `M${x + width - 22} ${y + height / 2 - 6}l6 6l-6 6` };
  },
  wire_table: (x, y, width, height) => {
    const count = Math.max(2, Math.round(height / 34));
    return { path: roundedBox(x, y, width, height, 4), inner: [0, 0, 1 / 3, 1 / count], extra: [
      ...Array.from({ length: count - 1 }, (_, index) => lineOf(x, y + height / count * (index + 1), width)),
      ...[1, 2].map(index => `M${x + width * index / 3} ${y}v${height}`)].join("") };
  },
  card_box: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 12), inner: [0, 0.55, 1, 0.2], anchor: "left",
    extra: `${lineOf(x, y + height * 0.55, width)}M${x} ${y + height * 0.5}`
      + `l${width * 0.3} ${-height * 0.28}l${width * 0.25} ${height * 0.2}`
      + `l${width * 0.15} ${-height * 0.1}l${width * 0.3} ${height * 0.18}${lineOf(x + 14, y + height * 0.84, width * 0.55)}` }),
  video_box: (x, y, width, height) => {
    const side = Math.min(width, height) * 0.16;
    return { path: roundedBox(x, y, width, height, 6), inner: [0, 0.02, 1, 0.25],
      marks: `M${x + width / 2 - side * 0.7} ${y + height / 2 - side}l${side * 1.7} ${side}l${-side * 1.7} ${side}z`,
      extra: lineOf(x + 14, y + height - 16, width - 28) + circle(x + 14 + (width - 28) * 0.3, y + height - 16, 5) };
  },
  map_box: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 6), inner: WHOLE, below: true,
    extra: `M${x} ${y + height * 0.7}L${x + width * 0.55} ${y + height * 0.35}L${x + width} ${y + height * 0.5}`
      + `M${x + width * 0.3} ${y}L${x + width * 0.55} ${y + height * 0.35}L${x + width * 0.62} ${y + height}`,
    marks: `M${x + width * 0.55} ${y + height * 0.35}q-14 -16 -14 -26a14 14 0 1 1 28 0q0 10 -14 26z` }),
  date_field: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 6), inner: [0, 0, 0.8, 1], anchor: "left",
    extra: `${roundedBox(x + width - 30, y + height / 2 - 8, 18, 17, 3)}${lineOf(x + width - 30, y + height / 2 - 2, 18)}` }),
  text_area: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 6), inner: WHOLE, anchor: "left", valign: "top",
    extra: `M${x + width - 14} ${y + height - 4}l10 -10M${x + width - 8} ${y + height - 4}l4 -4` }),
  stepper: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 8), inner: [0.3, 0, 0.4, 1],
    extra: `M${x + width * 0.3} ${y}v${height}M${x + width * 0.7} ${y}v${height}${lineOf(x + width * 0.15 - 6, y + height / 2, 12)}`
      + `${lineOf(x + width * 0.85 - 6, y + height / 2, 12)}M${x + width * 0.85} ${y + height / 2 - 6}v12` }),
  rating: (x, y, width, height) => {
    const reach = Math.min(width / 11, height / 2);
    const star = index => starAt(x + width * (index + 0.5) / 5, y + height / 2, reach);
    return { path: [0, 1, 2, 3, 4].map(star).join(""), inner: WHOLE, below: true, marks: [0, 1, 2, 3].map(star).join("") };
  },
  spinner: (x, y, width, height) => {
    const reach = Math.min(width, height) / 2 - 2;
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    return { inner: WHOLE, below: true, dashed: circle(centerX, centerY, reach),
      extra: `M${centerX} ${centerY - reach}a${reach} ${reach} 0 0 1 ${reach} ${reach}` };
  },
  bubble: (x, y, width, height) => {
    const body = height - Math.min(12, height * 0.2);
    return { path: `${roundedBox(x, y, width, body, 8)}M${x + width / 2 - 9} ${y + body}l9 ${height - body}l9 ${body - height}z`,
      inner: [0, 0, 1, body / height] };
  },
  switcher: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 100), inner: [0, 0, 1 / 3, 1],
    extra: roundedBox(x + 2, y + 2, width / 3, height - 4, 100)
      + [1, 2].map(index => lineOf(x + width * (index / 3 + 0.09), y + height / 2, width * 0.15)).join("") }),
  pages: (x, y, width, height) => {
    const side = Math.min(height, width / 6);
    const place = index => roundedBox(x + (width - side * 5.6) / 2 + index * side * 1.15, y + (height - side) / 2, side, side, 6);
    return { path: [0, 1, 2, 3, 4].map(place).join(""), inner: WHOLE, below: true, marks: place(1) };
  },
  keyboard: (x, y, width, height) => {
    const [across, down] = [width / 10, height / 4];
    const row = (count, line) => Array.from({ length: count }, (_, index) => roundedBox(x + (width - count * across) / 2 + index * across
      + 2,
      y + line * down + 3, across - 4, down - 6, 4)).join("");
    return { path: roundedBox(x, y, width, height, 4), inner: WHOLE, below: true, extra: row(10, 0) + row(9, 1) + row(7, 2)
      + roundedBox(x + across * 2.5, y + down * 3 + 3, across * 5, down - 6, 4) };
  },
};
