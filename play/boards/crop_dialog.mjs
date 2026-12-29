// Cutting a picture: the whole picture, a box over it with four corners, ready proportions. The file itself stays whole.
import { boundsOf, centerOf, turnPoint } from "./shared/geometry.mjs";
import { element, openDialog } from "./dom.mjs";

const SMALLEST = 0.05;
const STEP = 0.02;
const RATIOS = [["Свободно", 0], ["1:1", 1], ["4:3", 4 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16]];
const CORNERS = [["nw", "Левый верхний угол"], ["ne", "Правый верхний угол"], ["sw", "Левый нижний угол"], ["se", "Правый нижний угол"]];
const within = (value, least, most) => Math.max(least, Math.min(most, value));

// What the object becomes: the seen part keeps its scale and its place on the board.
export function cropChange(object, [left, top, wide, high]) {
  const [oldLeft, oldTop, oldWide, oldHigh] = object.crop || [0, 0, 1, 1];
  const full = { width: object.width / oldWide, height: object.height / oldHigh };
  const shift = (start, size, isFlipped) => (isFlipped ? 1 - start - size : start) + size / 2;
  const deltaX = (shift(left, wide, object.flipX) - shift(oldLeft, oldWide, object.flipX)) * full.width;
  const deltaY = (shift(top, high, object.flipY) - shift(oldTop, oldHigh, object.flipY)) * full.height;
  const [middleX, middleY] = centerOf(boundsOf(object));
  const [newX, newY] = turnPoint(object, middleX + deltaX, middleY + deltaY);
  const width = Math.max(1, Math.round(full.width * wide));
  const height = Math.max(1, Math.round(full.height * high));
  const isWhole = wide > 0.999 && high > 0.999;
  return { crop: isWhole ? null : [left, top, wide, high], width, height, x: Math.round(newX - width / 2),
    y: Math.round(newY - height / 2) };
}

// hold(content, { onClose }) -> close: where it all stands. Without it a window is opened; crop_here.mjs puts it over the picture.
export function openCrop(object, address, save, hold = (content, options) => openDialog("Обрезать", content, { wide: true, ...options })) {
  let box = [...(object.crop || [0, 0, 1, 1])];
  let ratio = 0;
  const picture = element("img", { src: address, alt: "", draggable: "false" });
  const frame = element("div", { class: "cropbox", tabindex: "0", role: "group", "aria-label": "Видимая часть. Стрелки двигают" },
    CORNERS.map(([corner, label]) => element("button", { type: "button", class: `corner ${corner}`, "data-corner": corner,
      "aria-label": label })));
  const stage = element("div", { class: "cropstage" }, picture, frame);

  const show = () => {
    ["left", "top", "width", "height"].forEach((side, index) => {
      frame.style[side] = `${box[index] * 100}%`;
    });
  };
  // Proportions of the box in shares of the picture: a square of a wide picture is not 1:1 in shares.
  const shareRatio = () => ratio * picture.naturalHeight / picture.naturalWidth;
  const setRatio = wanted => {
    ratio = wanted;
    if (ratio) {
      const wide = Math.min(1, shareRatio());
      const high = wide / shareRatio();
      box = [(1 - wide) / 2, (1 - high) / 2, wide, high];
    }
    show();
  };
  const move = (x, y) => {
    box = [within(x, 0, 1 - box[2]), within(y, 0, 1 - box[3]), box[2], box[3]];
    show();
  };
  const pull = (corner, x, y) => {
    const right = box[0] + box[2];
    const bottom = box[1] + box[3];
    const isLeft = corner.endsWith("w");
    const isTop = corner.startsWith("n");
    const mostWide = isLeft ? right : 1 - box[0];
    const mostHigh = isTop ? bottom : 1 - box[1];
    let wide = within(isLeft ? right - x : x - box[0], SMALLEST, mostWide);
    let high = within(isTop ? bottom - y : y - box[1], SMALLEST, mostHigh);
    if (ratio) {
      wide = Math.min(wide, mostHigh * shareRatio());
      high = wide / shareRatio();
    }
    box = [isLeft ? right - wide : box[0], isTop ? bottom - high : box[1], wide, high];
    show();
  };

  frame.addEventListener("pointerdown", event => {
    event.preventDefault();
    const { corner } = event.target.dataset;
    const area = stage.getBoundingClientRect();
    const start = [event.clientX, event.clientY];
    const [left, top] = box;
    const held = new AbortController();
    addEventListener("pointermove", moved => (corner ? pull(corner, (moved.clientX - area.left) / area.width,
      (moved.clientY - area.top) / area.height)
      : move(left + (moved.clientX - start[0]) / area.width, top + (moved.clientY - start[1]) / area.height)), { signal: held.signal });
    ["pointerup", "pointercancel"].forEach(name => addEventListener(name, () => held.abort(), { signal: held.signal }));
  });
  frame.addEventListener("keydown", event => {
    const step = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key];
    if (step) {
      event.preventDefault();
      const { corner } = event.target.dataset;
      const point = corner && [corner.endsWith("w") ? box[0] : box[0] + box[2], corner.startsWith("n") ? box[1] : box[1] + box[3]];
      return corner ? pull(corner, point[0] + step[0], point[1] + step[1]) : move(box[0] + step[0], box[1] + step[1]);
    }
    return undefined;
  });

  show();
  const segments = element("div", { class: "segments" }, RATIOS.map(([label, value]) => element("button",
    { type: "button", "data-ratio": label,
    "aria-pressed": String(!value), onclick: event => {
      setRatio(value);
      [...segments.children].forEach(button => button.setAttribute("aria-pressed", String(button === event.currentTarget)));
    } }, label)));
  const close = hold([element("div", { class: "cropholder" }, stage), segments, element("div", { class: "actions" },
    element("button", { type: "button", class: "primary", "data-action": "crop-done", onclick: () => {
      save(cropChange(object, box));
      close();
    } }, "Готово"),
    object.crop ? element("button", { type: "button", class: "ghost", "data-action": "crop-whole", onclick: () => {
      save(cropChange(object, [0, 0, 1, 1]));
      close();
    } }, "Вернуть целиком") : null)], { onClose: () => URL.revokeObjectURL(address) });
}
