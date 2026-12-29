// The window "Профиль и настройки": what this person chose for this browser. The rows are brought by the blocks (blocks.mjs, `settings`).
import { collect } from "./blocks.mjs";
import { element, openDialog } from "./dom.mjs";
import { preferences } from "./preferences.mjs";

// A switch of one setting. about: one short line, only where the name does not say it all.
export function switchRow(name, label, about = "", { run = null } = {}) {
  const input = element("input", { type: "checkbox", role: "switch", checked: !!preferences.get(name), "data-setting": name,
    onchange: () => {
      preferences.set(name, input.checked);
      run?.(input.checked);
    } });
  return element("label", { class: "check settingrow" }, input,
    element("span", {}, label, about ? element("small", { class: "muted" }, about)
    : null));
}

// One of a few values as a row of buttons.
export function choiceRow(name, label, options, refresh) {
  return element("div", { class: "settingchoice" }, element("span", { id: `setting_${name}` }, label),
    element("div", { class: "segments", role: "group", "aria-labelledby": `setting_${name}` }, options.map(([value, text]) =>
      element("button", { type: "button", "data-choice": `${name}_${value}`, "aria-pressed": String(preferences.get(name) === value),
        onclick: () => {
          preferences.set(name, value);
          refresh();
        } }, text))));
}

// section(title, rows) -> one part of the window; empty parts are left out.
export const section = (name, title, rows) => {
  const shown = rows.filter(Boolean);
  return shown.length ? element("section", { "data-section": name }, element("h3", {}, title), shown) : null;
};

export function openSettings({ screen = null, only = "", title = "Профиль и настройки" } = {}) {
  const box = element("div", { class: `settings${only ? " single" : ""}` });
  const refresh = () => {
    const focused = document.activeElement?.dataset;
    const [name, value] = focused?.setting ? ["setting", focused.setting] : focused?.choice ? ["choice", focused.choice] : [];
    box.replaceChildren(...collect("settings", { screen, refresh, close: () => close() })
      .filter(part => !only || part.dataset.section === only));
    name && box.querySelector(`[data-${name}="${value}"]`)?.focus({ preventScroll: true });
  };
  refresh();
  const stop = new AbortController();
  const close = openDialog(title, box, { onClose: () => stop.abort() });
  // A setting may be changed by the system too, for example the theme in the evening.
  preferences.addEventListener("change", refresh, { signal: stop.signal });
  return close;
}
