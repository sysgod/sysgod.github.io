// Cutting a picture where it lies: the whole picture stands over its place on the board, the box over it is moved and pulled. A turned or
// mirrored picture is cut in a window (crop_dialog.mjs), where it stands straight.
import { readPicture } from "./api.mjs";
import { openCrop } from "./crop_dialog.mjs";
import { element, toast } from "./dom.mjs";

const ROOM = 90;

function wholeOf(object) {
  const [left, top, wide, high] = object.crop || [0, 0, 1, 1];
  const [width, height] = [object.width / wide, object.height / high];
  return { x: object.x - left * width, y: object.y - top * height, width, height };
}

export async function cropHere(screen, object) {
  if (object.angle || object.flipX || object.flipY) {
    screen.cropPicture(object);
    return;
  }
  const { view, store, page } = screen;
  let blob;
  try {
    blob = await readPicture(object.file);
  } catch (error) {
    toast(`Не открылась: ${error.message}`, { isBad: true });
    return;
  }
  screen.cropping?.close();
  const whole = wholeOf(object);
  view.flyTo(view.cameraFor(whole, { margin: ROOM, bottom: ROOM, largest: Math.max(1.5, view.camera.zoom) }), { isInstant: true });
  const save = set => store.objects.has(object.id) && store.edit([{ id: object.id, set }]);
  openCrop(object, URL.createObjectURL(blob), save, (content, { onClose }) => {
    const [holder, ...more] = content;
    const bar = element("div", { class: "cropbar" }, ...more);
    const node = element("section", { class: "crophere", role: "group", "aria-label": "Обрезать картинку" }, holder, bar);
    const watch = new AbortController();
    const close = () => {
      watch.abort();
      node.remove();
      page.classList.remove("is-cropping");
      screen.cropping = null;
      onClose();
    };
    const place = () => {
      const [left, top] = view.toScreen(whole.x, whole.y);
      const [width, height] = [whole.width * view.camera.zoom, whole.height * view.camera.zoom];
      Object.assign(holder.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      const under = Math.min(view.height - bar.offsetHeight - 8, top + height + 30);
      bar.style.left = `${Math.max(8, Math.min(view.width - bar.offsetWidth - 8, left + width / 2 - bar.offsetWidth / 2))}px`;
      bar.style.top = `${Math.max(64, under)}px`;
    };
    screen.cropping = { place, close };
    page.append(node);
    page.classList.add("is-cropping");
    place();
    holder.querySelector(".cropbox").focus({ preventScroll: true });
    document.addEventListener("keydown", event => {
      const run = { Escape: close, Enter: () => node.querySelector("[data-action=crop-done]").click() }[event.key];
      if (run && !(event.key === "Enter" && event.target.closest("button"))) {
        event.stopPropagation();
        event.preventDefault();
        run();
      }
    }, { capture: true, signal: watch.signal });
    // A press beside the picture means "ready", like anywhere else on the board.
    view.canvas.addEventListener("pointerdown", event => {
      event.stopImmediatePropagation();
      node.querySelector("[data-action=crop-done]").click();
    }, { capture: true, signal: watch.signal });
    return close;
  });
}

export const cropPart = screen => ({ place: () => screen.cropping?.place() });
