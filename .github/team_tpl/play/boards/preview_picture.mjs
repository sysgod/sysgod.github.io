// A board or a template as a small picture: the service sends it as a few boxes and lines, it needs no files.
import { fillColor } from "./shared/draw.mjs";

const SPACE = "http://www.w3.org/2000/svg";

function shape(tag, attributes) {
  const node = document.createElementNS(SPACE, tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
}

export function previewPicture(items) {
  const picture = shape("svg", { viewBox: "0 0 320 180", class: "preview", "aria-hidden": "true" });
  for (const [kind, x, y, width, height, color] of items) {
    if (kind === "line") {
      picture.append(shape("line", { x1: x, y1: y, x2: width, y2: height, class: "wire" }));
    } else if (kind === "frame") {
      picture.append(shape("rect", { x, y, width, height, rx: 2, class: "sheet" }));
    } else if (kind === "ellipse") {
      picture.append(shape("ellipse", { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2,
        fill: fillColor(color || "white"), class: "thing" }));
    } else if (kind === "diamond") {
      picture.append(shape("path",
        { d: `M${x + width / 2} ${y}l${width / 2} ${height / 2}l${-width / 2} ${height / 2}l${-width / 2} ${-height / 2}z`,
        fill: fillColor(color || "white"), class: "thing" }));
    } else if (kind === "text") {
      picture.append(shape("rect", { x, y, width, height, rx: 1, class: "words" }));
    } else {
      const isPlain = ["picture", "pen", "card", "wiki", "link"].includes(kind);
      picture.append(shape("rect", { x, y, width, height, rx: 1.5, class: isPlain ? "thing plain" : "thing",
        ...(isPlain ? {} : { fill: fillColor(color || (kind === "sticky" ? "yellow" : "white")) }) }));
    }
  }
  return picture;
}
