// How this person looks at boards: grid, authors, hidden things, sticking. Kept in this browser, the same for all boards.
import { element } from "./dom.mjs";

const KEY = "boards.view";
const USUAL = { grid: "dots", sticksToThings: true, sticksToGrid: false, showsHidden: false, showsAuthors: true };
const GRIDS = [["dots", "Точки"], ["lines", "Клетка"], ["none", "Чисто"]];
const SWITCHES = [["sticksToThings", "Прилипать к соседям"], ["sticksToGrid", "Прилипать к сетке"], ["showsAuthors", "Авторы на стикерах"],
  ["showsHidden", "Показать скрытое"]];

export function readSettings() {
  try {
    return { ...USUAL, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...USUAL };
  }
}

export function applySettings(view, tools, settings) {
  view.grid = settings.grid;
  view.showsHidden = settings.showsHidden;
  view.hidesAuthors = !settings.showsAuthors;
  tools.sticks = { toThings: settings.sticksToThings, toGrid: settings.sticksToGrid };
  view.sorted = null;
  view.drawn = new WeakMap();
  view.invalidate();
}

export function turnGrid(view, tools) {
  const settings = readSettings();
  const next = { ...settings, grid: settings.grid === "none" ? "dots" : "none" };
  localStorage.setItem(KEY, JSON.stringify(next));
  applySettings(view, tools, next);
}

export function settingsPanel(view, tools) {
  return ({ refresh }) => {
    const settings = readSettings();
    const change = set => {
      const next = { ...settings, ...set };
      localStorage.setItem(KEY, JSON.stringify(next));
      applySettings(view, tools, next);
      refresh();
    };
    return [
      element("h3", {}, "Сетка"),
      element("div", { class: "segments" }, GRIDS.map(([grid, label]) => element("button", { type: "button", "data-look": `grid_${grid}`,
        "aria-pressed": String(settings.grid === grid), onclick: () => change({ grid }) }, label))),
      ...SWITCHES.map(([name, label]) => element("label", { class: "check" },
        element("input", { type: "checkbox", checked: settings[name], "data-look": name,
          onchange: event => change({ [name]: event.target.checked }) }),
        label)),
    ];
  };
}
