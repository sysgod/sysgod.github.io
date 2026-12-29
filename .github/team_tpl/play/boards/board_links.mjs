// Ways between things: a thing that leads to another thing of the board or to an address, the way back, the card of a pasted board address,
// the address for guests that other programs show with a name and a picture.
import { boundsOf } from "./shared/geometry.mjs";
import { isThing, shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { LEAD_SIZE, leadPlace } from "./shared/draw_canvas.mjs";
import { addressOf, call } from "./api.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const BOARD_ADDRESS = /^https?:\/\/[^\s#]*\/boards\/(?:index\.html)?#\/(b_[0-9a-f]{12})(?:\/(o_[0-9a-f]{12}))?$/;
const isObject = target => /^o_/.test(target);

// The name and the picture of a board whose address was pasted, or null: the address is not ours or the board is closed to this person.
export async function boardCard(url) {
  const [, board] = BOARD_ADDRESS.exec(url || "") || [];
  if (!board) {
    return null;
  }
  const { title, cover } = await call("board_info", { board });
  return { title, file: cover };
}

export const seeAddress = key => `${addressOf("api").replace(/\/(v1\/?)?$/, "")}/v1/see/${key}`;

// ---------------------------------------------------------------- a thing leads to a thing

export function nameOfTarget(store, target) {
  if (!isObject(target)) {
    return target.replace(/^https?:\/\//, "").slice(0, 60);
  }
  const object = store.objects.get(target);
  return object ? shortText(object, 40) || TYPE_LABEL[object.type] : "";
}

export function follow(screen, target) {
  if (!isObject(target)) {
    window.open(target, "_blank", "noopener,noreferrer");
    return;
  }
  const object = screen.store.objects.get(target);
  if (!object) {
    toast("Вещи, к которой вела ссылка, на доске уже нет", { isBad: true });
    return;
  }
  const { camera } = screen.view;
  offerReturn(screen, { ...camera });
  screen.showObject(object);
}

// The way back stays on the screen until it is used or another jump is made.
function offerReturn(screen, camera) {
  screen.root.querySelector("[data-action=lead-back]")?.remove();
  const button = element("button", { type: "button", class: "leadback", "data-action": "lead-back", onclick: () => {
    button.remove();
    screen.view.flyTo(camera);
  } }, icon("back", 20), "Вернуться");
  screen.root.append(button);
}

export function startLead(screen) {
  const { tools } = screen;
  tools.leadSource = tools.selected.filter(object => isThing(object) && !object.locked).map(({ id }) => id);
  tools.setTool("lead");
  toast("Нажмите на то, к чему вести");
}

export const leadTool = { label: "Ссылка на место доски", place: "menu", words: "Нажмите на то, к чему вести",
  begin: (tools, start) => {
    const pick = ({ world }) => {
      const target = tools.view.objectAt(...world, { accepts: object => !tools.leadSource?.includes(object.id) });
      const sources = (tools.leadSource || []).filter(id => tools.store.objects.has(id));
      tools.setTool("select");
      if (!target || !sources.length) {
        toast("Здесь ничего нет, ссылка не поставлена");
        return;
      }
      tools.store.edit(sources.map(id => ({ id, set: { leadsTo: target.id } })));
      tools.select(sources);
    };
    return { move: () => {}, click: pick, finish: () => pick(start) };
  } };

function askAddress(screen) {
  const { tools } = screen;
  const [first] = tools.selected;
  formDialog("Адрес у объекта", [field("Адрес страницы",
    element("input", { name: "url", type: "url", placeholder: "https://", required: true,
    value: first.leadsTo && !isObject(first.leadsTo) ? first.leadsTo : "" }))], "Поставить", ({ url }) => {
    if (!/^https?:\/\/\S+$/i.test(url.trim())) {
      throw new Error("Нужен адрес, который начинается с https://");
    }
    tools.change({ leadsTo: url.trim().slice(0, 2000) });
  });
}

export function leadEntries(screen, chosen) {
  const { tools, store } = screen;
  const things = chosen.filter(object => isThing(object) && !object.locked);
  const [first] = things;
  if (!first) {
    return [];
  }
  return [
    first.leadsTo && things.length === 1 ? { name: "lead_go", icon: "arrow_line",
      label: `Перейти: ${nameOfTarget(store, first.leadsTo) || "нет на доске"}`,
      run: () => follow(screen, first.leadsTo) } : null,
    { name: "lead", icon: "link", label: "Вести к другому объекту…", run: () => startLead(screen) },
    { name: "lead_url", icon: "link", label: "Вести на страницу…", run: () => askAddress(screen) },
    things.some(object => object.leadsTo) ? { name: "lead_off", icon: "unlock", label: "Убрать ссылку у объекта",
      run: () => tools.change({ leadsTo: null }) } : null,
  ];
}

// The round sign on a thing is pressed once, chosen or not. handleAt asks for it before anything under the hand is chosen or dragged.
export const withLeads = Base => class extends Base {
  handleAt(x, y, kind) {
    const handle = super.handleAt(x, y, kind);
    if (handle || this.tool !== "select") {
      return handle;
    }
    const world = this.view.toWorld(x, y);
    const { zoom } = this.view.camera;
    const object = this.view.objectAt(...world, { tolerance: LEAD_SIZE * zoom / 2 });
    if (!object?.leadsTo) {
      return null;
    }
    const [placeX, placeY] = leadPlace(boundsOf(object));
    const reach = Math.max(LEAD_SIZE / 2, (kind === "touch" ? 22 : 12) / zoom);
    if (Math.hypot(world[0] - placeX, world[1] - placeY) > reach) {
      return null;
    }
    const go = () => follow(this.screen, object.leadsTo);
    return { x, y, cursor: "pointer", begin: () => ({ move: () => {}, click: go, finish: go }) };
  }
};
