// How a board stands inside of another page (spec BD-03 §22): all of it or one thing, what may be done there, who comes in, where it
// starts,
// whether its slides turn by themselves. Used by the window "Кому открыта доска".
import { isThing, shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { call } from "./api.mjs";
import { element, field } from "./dom.mjs";

const SHOWN_ALONE = ["frame", "doc", "table", "data", "diagram", "deck", "mindmap", "kanban", "timeline", "chart"];
const MOST = 200;
let opened = null;
// The board on the screen now: its place may become the start of the frame.
export const rememberScreen = screen => {
  opened = screen;
};

const choice = (name, options) => element("select", { "data-embed-option": name },
  options.map(([value, label]) => element("option", { value }, label)));

function placeWords(boardId, object) {
  if (opened?.boardId !== boardId || !opened.view) {
    return [];
  }
  return [["here", "с того места, что сейчас на экране"], ...(object ? [["thing", `с выбранного: ${shortText(object, 24)}`]] : [])];
}

export function embedOptions(boardId) {
  const [chosen] = opened?.boardId === boardId ? opened.tools?.selected || [] : [];
  const what = choice("what", [["", "всю доску"]]);
  const level = choice("level", [["view", "только смотреть"], ["comment", "смотреть и комментировать"], ["edit", "работать на доске"]]);
  const enter = choice("enter", [["", "всех, кто видит страницу"], ["login", "своих, со входом внутри рамки"]]);
  const start = choice("start", [["", "с вида на всю доску"], ...placeWords(boardId, chosen)]);
  const play = element("input", { type: "number", min: 1, max: 30, placeholder: "нет", "data-embed-option": "play" });
  const load = async () => {
    const objects = opened?.boardId === boardId ? [...opened.store.objects.values()] : (await call("open", { board: boardId })).objects;
    const known = objects.filter(object => isThing(object) && SHOWN_ALONE.includes(object.type)).slice(0, MOST);
    what.append(...known.map(object => element("option", { value: object.id },
      `${TYPE_LABEL[object.type] || object.type}: ${shortText(object, 40)}`)));
  };
  const node = element("details", { "data-part": "embed-options", ontoggle: () => {
    if (node.open && what.options.length === 1) {
      load().catch(() => {});
    }
  } }, element("summary", {}, "Что показывать, кого пускать, с чего начать"), element("div", { class: "stack" }, field("Показать", what),
    field("Можно", level),
    field("Пускать", enter), field("Начать", start), field("Листать слайды самой, раз в столько секунд (1–30)", play)));
  // One thing is only shown; behind a sign-in everybody has the rights of their own.
  const follow = () => {
    level.disabled = enter.value === "login" || !!what.value;
    if (what.value && level.value === "edit") {
      level.value = "view";
    }
  };
  what.addEventListener("change", follow);
  enter.addEventListener("change", follow);
  return {
    node,
    given: () => ({ ...(what.value ? { object: what.value } : {}), ...(level.value !== "view" && !level.disabled
      ? { level: level.value } : {}),
      ...(enter.value ? { enter: enter.value } : {}) }),
    tail: () => {
      const query = new URLSearchParams();
      if (start.value === "here") {
        const { camera, width, height } = opened.view;
        Object.entries({ x: Math.round(camera.x + width / 2 / camera.zoom), y: Math.round(camera.y + height / 2 / camera.zoom),
          zoom: Math.round(camera.zoom * 1000) / 1000 }).forEach(([name, value]) => query.set(name, value));
      } else if (start.value === "thing" && boundsOf(chosen)) {
        query.set("object", chosen.id);
      }
      if (play.value && play.checkValidity()) {
        query.set("play", play.value);
      }
      return query.size ? `?${query}` : "";
    },
  };
}
