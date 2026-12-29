// Draw a rectangle over the board with a mouse or a finger: which part goes out as a picture (spec BD-03 §22).
import { element, toast } from "./dom.mjs";

const SMALLEST = 12;

// -> { x, y, width, height } on the board, or null when the person changed their mind (Escape).
export function pickArea(screen, words = "Проведите рамку по нужной части доски. Esc: отмена") {
  const { view, page } = screen;
  const mark = element("div", { class: "areamark", hidden: true });
  const cover = element("div", { class: "areapicker", tabindex: "-1", "data-part": "area-picker" }, mark,
    element("p", { class: "areahint" }, words));
  page.append(cover);
  cover.focus();
  return new Promise(resolve => {
    let from = null;
    const stop = new AbortController();
    const finish = area => {
      stop.abort();
      cover.remove();
      resolve(area);
    };
    const boxTo = event => {
      const [left, top] = [Math.min(from[0], event.clientX), Math.min(from[1], event.clientY)];
      return { left, top, width: Math.abs(event.clientX - from[0]), height: Math.abs(event.clientY - from[1]) };
    };
    const listen = (target, name, run) => target.addEventListener(name, run, { signal: stop.signal, capture: target === window });
    listen(cover, "pointerdown", event => {
      event.preventDefault();
      cover.setPointerCapture(event.pointerId);
      from = [event.clientX, event.clientY];
    });
    listen(cover, "pointermove", event => {
      if (from) {
        const { left, top, width, height } = boxTo(event);
        mark.hidden = false;
        Object.assign(mark.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      }
    });
    listen(cover, "pointercancel", () => finish(null));
    listen(cover, "pointerup", event => {
      if (!from) {
        return;
      }
      const { left, top, width, height } = boxTo(event);
      if (Math.min(width, height) < SMALLEST) {
        from = null;
        mark.hidden = true;
        toast("Проведите рамку больше: от угла до угла");
        return;
      }
      const [x, y] = view.toWorld(left, top);
      const { zoom } = view.camera;
      finish({ x: Math.round(x), y: Math.round(y), width: Math.round(width / zoom), height: Math.round(height / zoom) });
    });
    listen(window, "keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }
    });
  });
}
