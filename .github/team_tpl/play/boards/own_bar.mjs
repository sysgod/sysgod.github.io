// The bar of tools on the left as this person wants it: which tools, in which order. Kept in this browser. And tools that are dragged from
// the bar straight onto the board.
import { blockTool, toolsIn } from "./blocks.mjs";
import { element, iconButton, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { TOOL_LABEL } from "./tool_names.mjs";

const KEY = "boards.bar";
const ALWAYS = "select";
const DRAGGED = ["sticky", "text", "shape", "frame", "stack", "divider"];
const PHONE_ROOM = 7;
const LEAST_WAY = 8;

export const toolLabels = () => [...Object.keys(TOOL_LABEL),
  ...toolsIn("insert", "bar")].filter((name, index, all) => all.indexOf(name) === index)
  .filter(name => !["none", "menu"].includes(blockTool(name)?.place)).map(name => [name, TOOL_LABEL[name]]).filter(([, label]) => label);

function readOwn() {
  try {
    const own = JSON.parse(localStorage.getItem(KEY) || "null");
    return Array.isArray(own) ? own : null;
  } catch {
    return null;
  }
}

// The names for the bar: the person's own ones, or the usual ones.
export function barTools(usual, isPhone) {
  const known = new Set(toolLabels().map(([name]) => name));
  const own = readOwn()?.filter(name => known.has(name));
  return own?.length ? [ALWAYS, ...own.filter(name => name !== ALWAYS)].slice(0, isPhone ? PHONE_ROOM : 14) : usual;
}

export function openOwnBar(screen) {
  const usual = () => [...screen.bar.querySelectorAll("[data-tool]")].map(button => button.dataset.tool).filter(name => name !== "insert");
  let chosen = usual();
  const list = element("ul", { class: "rows ownbar" });
  const save = next => {
    chosen = next;
    localStorage.setItem(KEY, JSON.stringify(next));
    screen.showTools();
    show();
  };
  const move = (name, step) => {
    const next = chosen.filter(other => other !== name);
    next.splice(Math.max(1, chosen.indexOf(name) + step), 0, name);
    save(next);
    list.querySelector(`[data-own=${name}] [data-step="${step}"]`)?.focus();
  };
  const row = ([name, label]) => {
    const place = chosen.indexOf(name);
    return element("li", { "data-own": name }, element("label", { class: "check" },
      element("input", { type: "checkbox", checked: place >= 0,
      disabled: name === ALWAYS, onchange: event =>
        save(event.target.checked ? [...chosen, name] : chosen.filter(other => other !== name)) }),
    icon(name, 20), label.replace(/ \(.\)$/, "")),
    place > 0 ? element("span", { class: "steps" },
      iconButton("up", `Выше: ${label}`, () => move(name, -1), { "data-step": "-1", disabled: place < 2 }),
      iconButton("down", `Ниже: ${label}`, () => move(name, 1), { "data-step": "1", disabled: place === chosen.length - 1 })) : null);
  };
  const show = () => {
    const labels = new Map(toolLabels());
    list.replaceChildren(...chosen.filter(name => labels.has(name)).map(name => row([name, labels.get(name)])),
      ...[...labels].filter(([name]) => !chosen.includes(name)).map(row));
  };
  show();
  openDialog("Инструменты на панели", [element("p", { class: "muted" },
    "Отметьте, что держать под рукой. На телефоне помещаются первые семь"), list,
    element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-action": "bar-usual", onclick: () => {
      localStorage.removeItem(KEY);
      screen.showTools();
      chosen = usual();
      show();
    } }, "Как было"))]);
}

// Digits press the buttons of the bar from the top.
export const pressNth = (screen, number) => screen.bar.querySelectorAll("button")[number - 1]?.click();

export function startBarDrag(screen) {
  const { bar, tools, view, stop } = screen;
  bar.addEventListener("pointerdown", event => {
    const button = event.target.closest("[data-tool]");
    const name = button?.dataset.tool;
    if (!DRAGGED.includes(name) || event.button > 0) {
      return;
    }
    const watch = new AbortController();
    let ghost = null;
    const isOver = ({ clientX, clientY }) => document.elementFromPoint(clientX, clientY) === view.canvas;
    const end = () => {
      watch.abort();
      ghost?.remove();
    };
    addEventListener("pointermove", moved => {
      if (moved.pointerId !== event.pointerId) {
        return;
      }
      if (!ghost && Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) > LEAST_WAY && isOver(moved)) {
        ghost = element("div", { class: "barghost" }, icon(name, 28));
        document.body.append(ghost);
      }
      if (ghost) {
        ghost.style.transform = `translate(${moved.clientX - 24}px, ${moved.clientY - 24}px)`;
      }
    }, { signal: watch.signal });
    addEventListener("pointerup", moved => {
      const isPut = ghost && isOver(moved);
      end();
      if (isPut) {
        tools.create(name, view.toWorld(moved.clientX, moved.clientY),
          name === "stack" ? { color: tools.options.sticky.color || "yellow" } : {});
      }
    }, { signal: watch.signal });
    addEventListener("pointercancel", end, { signal: watch.signal });
  }, { signal: stop.signal });
}
