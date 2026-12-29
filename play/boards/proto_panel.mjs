// "Части экранов": the side panel with the ready parts, found by words, put by a press or pulled right onto a screen.
import { findParts, PART_GROUPS, PARTS } from "./shared/proto_parts.mjs";
import { drawPart } from "./shared/proto_draw.mjs";
import { usualPart } from "./shared/proto_make.mjs";
import { prototypeOf, skinOf } from "./shared/proto_skins.mjs";
import { element } from "./dom.mjs";
import { paintParts } from "./paint.mjs";
import { addPart, screenForNew } from "./proto_hands.mjs";

const [WIDE, HIGH, SHARP] = [132, 72, 2];
const PULL = 6;
let words = "";

export function partFace(name, skin, [wide, high] = [WIDE, HIGH]) {
  const usual = usualPart(name);
  const canvas = element("canvas", { width: wide * SHARP, height: high * SHARP, "aria-hidden": "true" });
  const context = canvas.getContext("2d");
  const scale = Math.min(wide / (usual.width + 24), high / (usual.height + 24), 1) * SHARP;
  context.fillStyle = skin.ground;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, (canvas.width - usual.width * scale) / 2, (canvas.height - usual.height * scale) / 2);
  paintParts(context, drawPart({ ...usual, x: 0, y: 0 }, skin), { zoom: scale, pictures: () => null, smallest: 0 });
  return canvas;
}

// A pull from the panel to the board; a press without a pull puts the part where there is room.
function beginPull(screen, name, tile, event) {
  if (event.button) {
    return;
  }
  const stop = new AbortController();
  const { signal } = stop;
  let ghost = null;
  const move = ({ clientX, clientY }) => {
    if (!ghost && Math.hypot(clientX - event.clientX, clientY - event.clientY) > PULL) {
      ghost = element("div", { class: "partghost", "aria-hidden": "true" }, partFace(name, skinHere(screen)));
      document.body.append(ghost);
      tile.dataset.pulled = "yes";
    }
    if (ghost) {
      ghost.style.transform = `translate(${Math.round(clientX - WIDE / 2)}px, ${Math.round(clientY - HIGH / 2)}px)`;
    }
  };
  const finish = ({ clientX, clientY, type }) => {
    stop.abort();
    ghost?.remove();
    if (ghost && type === "pointerup" && document.elementFromPoint(clientX, clientY) === screen.canvas) {
      addPart(screen, name, { point: screen.view.toWorld(clientX, clientY) });
    }
    setTimeout(() => delete tile.dataset.pulled);
  };
  addEventListener("pointermove", move, { signal });
  addEventListener("pointerup", finish, { signal });
  addEventListener("pointercancel", finish, { signal });
}

const skinHere = screen => skinOf(prototypeOf(screenForNew(screen), screen.store.objects));

export function partsPanel(side) {
  const { screen } = side;
  const skin = skinHere(screen);
  const list = element("div", { class: "partlist" });
  const goal = screenForNew(screen);
  const where = element("p", { class: "muted", "data-part-goal": "" }, goal ? `Нажатие положит часть на экран «${goal.text || "без названия"}»${matchMedia("(pointer: coarse)").matches ? "" : ", можно и перетащить"}`
    : "Выберите экран прототипа, часть ляжет на него");
  const fill = () => {
    const found = findParts(words);
    list.replaceChildren(...Object.entries(PART_GROUPS).map(([group, label]) => {
      const names = found.filter(name => PARTS[name].group === group);
      return names.length ? element("section", {}, element("h3", {}, label), element("div", { class: "parttiles" }, names.map(name => {
        const tile = element("button", { type: "button", class: "parttile", "data-put-part": name, title: PARTS[name].label, onclick: () =>
          tile.dataset.pulled || addPart(screen, name) }, partFace(name, skin), element("span", {}, PARTS[name].label));
        tile.addEventListener("pointerdown", event => event.pointerType === "mouse" && beginPull(screen, name, tile, event));
        return tile;
      }))) : "";
    }).filter(Boolean));
    found.length || list.append(element("p", { class: "empty" }, "Такой части нет. Попробуйте другое слово: кнопка, список, монеты"));
  };
  const input = element("input", { type: "search", value: words, placeholder: "Найти: кнопка, монеты, окно…", "aria-label": "Найти часть экрана",
    "data-part-search": "", oninput: event => {
      words = event.currentTarget.value;
      fill();
    } });
  fill();
  return [input, where, list];
}
