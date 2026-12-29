// How this person looks at boards: grid, authors, hidden things, sticking. Kept in this browser, the same for all boards.
import { element } from "./dom.mjs";
import { preferences } from "./preferences.mjs";

const KEY = "boards.view";
const USUAL = { grid: "dots", sticksToThings: true, sticksToGrid: false, showsHidden: false, showsAuthors: true, showsSizes: true, showsUndo: true };
const GRIDS = [["dots", "Точки"], ["lines", "Клетка"], ["none", "Чисто"]];
const SWITCHES = [["sticksToThings", "Прилипать к соседям"], ["sticksToGrid", "Прилипать к сетке"], ["showsAuthors", "Авторы на стикерах"],
  ["showsHidden", "Показать скрытое"], ["showsSizes", "Размеры при растягивании"], ["showsUndo", "Кнопки отмены сверху"]];
const POINTING = [["auto", "Сам"], ["mouse", "Мышь"], ["trackpad", "Тачпад"]];

export function readSettings() {
  try {
    return { ...USUAL, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...USUAL };
  }
}

export const saveSettings = set => localStorage.setItem(KEY, JSON.stringify({ ...readSettings(), ...set }));

export function applySettings(view, tools, settings) {
  view.grid = settings.grid;
  view.showsHidden = settings.showsHidden;
  view.hidesAuthors = !settings.showsAuthors;
  tools.sticks = { toThings: settings.sticksToThings, toGrid: settings.sticksToGrid };
  tools.screen?.page?.classList.toggle("has-no-undo", !settings.showsUndo);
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
      element("label", { class: "check" }, element("input", { type: "checkbox", checked: preferences.get("showsCursors"), "data-look": "showsCursors",
        onchange: event => preferences.set("showsCursors", event.target.checked) }), "Чужие курсоры"),
      element("label", { class: "check" }, element("input", { type: "checkbox", checked: !tools.screen.talk?.isHidden, "data-look": "showsTalks",
        onchange: event => tools.screen.talk.setHidden(!event.target.checked) }), "Комментарии"),
      element("h3", {}, "Колесо"),
      element("div", { class: "segments" }, POINTING.map(([name, label]) => element("button", { type: "button", "data-look": `pointing_${name}`,
        "aria-pressed": String(preferences.get("pointing") === name), onclick: () => {
          preferences.set("pointing", name);
          refresh();
        } }, label))),
      element("p", { class: "muted" }, "Мышь: колесо меняет масштаб. Тачпад: два пальца двигают доску, щипок меняет масштаб"),
    ];
  };
}
