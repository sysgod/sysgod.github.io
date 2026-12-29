// Ready looks of frames under the hands: a set of colours, a form, off again. The changes themselves: shared/frame_looks.mjs.
import { FRAME_FORMS, frameLooks, FRAME_PALETTES, plainFrames } from "./shared/frame_looks.mjs";
import { framesInOrder, PALETTE } from "./shared/objects.mjs";
import { element } from "./dom.mjs";
import { openPanel, row, title } from "./look_menus.mjs";

const isFree = frame => frame?.type === "frame" && !frame.locked && !frame.isStub;

// ids: these frames; none = every frame of the board.
export function openFrameStyles(screen, anchor, ids = []) {
  const { store } = screen;
  const choice = { palette: "calm", form: "edge" };
  const framesNow = () => (ids.length ? ids.map(id => store.objects.get(id)) : framesInOrder([...store.objects.values()])).filter(isFree);
  const apply = (refresh, set) => {
    Object.assign(choice, set);
    store.edit(frameLooks(framesNow(), choice));
    refresh();
  };
  openPanel(anchor, ({ refresh }) => [title(ids.length
    ? `Оформить рамки: ${framesNow().length}` : `Оформить все рамки: ${framesNow().length}`),
    element("div", { class: "framestyles" }, Object.entries(FRAME_PALETTES).map(([palette, { label, colors }]) => element("button", {
      type: "button", class: "ghost", "data-palette": palette, "aria-pressed": String(choice.palette === palette),
      onclick: () => apply(refresh, { palette }) }, element("span", { class: "paletteface" }, colors.map(color =>
      element("i", { style: `background: ${PALETTE[color].fill}; border-color: ${PALETTE[color].strong}` }))),
      element("span", {}, label)))),
    row(Object.entries(FRAME_FORMS).map(([form, { label }]) => element("button", { type: "button", class: "ghost small", "data-form": form,
      "aria-pressed": String(choice.form === form), onclick: () => apply(refresh, { form }) }, label))),
    element("button", { type: "button", class: "ghost", "data-action": "frames-plain",
      onclick: () => store.edit(plainFrames(framesNow())) },
      "Снять оформление")]);
}
