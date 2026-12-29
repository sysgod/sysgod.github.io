// Small helpers for the interface. Text always goes in as text, never as HTML, so nothing typed on a board can run.
import { icon } from "./icons.mjs";
import { mayTake } from "./take_guard.mjs";

const TOAST_MS = 5000;
const EDGE = 8;

// element("button", { class: "primary", onclick }, "Текст", child, [children])
export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith("on")) {
      node.addEventListener(name.slice(2), value);
    } else if (name === "value" || name === "checked" || name === "disabled") {
      node[name] = value;
    } else if (value !== undefined && value !== null && value !== false) {
      node.setAttribute(name, value === true ? "" : value);
    }
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false && child !== ""));
  return node;
}

export function iconButton(name, label, onclick, more = {}) {
  return element("button", { type: "button", class: "tool", title: label, "aria-label": label, onclick, ...more }, icon(name));
}

export function toast(message, { action = "", onAction = null, isBad = false } = {}) {
  const box = document.getElementById("toasts");
  const node = element("div", { class: `toast${isBad ? " bad" : ""}` }, element("span", {}, message));
  if (action) {
    node.append(element("button", { type: "button", onclick: () => {
      node.remove();
      onAction();
    } }, action));
  }
  box.append(node);
  while (box.children.length > 3) {
    box.firstChild.remove();
  }
  setTimeout(() => node.remove(), action ? TOAST_MS * 2 : TOAST_MS);
}

// A window over the page. Closes with the cross, Escape and a press beside it; the focus goes back where it was.
export function openDialog(title, content, { wide = false, onClose = () => {} } = {}) {
  const before = document.activeElement;
  // Old messages would lie over the window.
  document.getElementById("toasts").replaceChildren();
  const close = () => {
    if (!layer.isConnected) {
      return;
    }
    layer.remove();
    document.removeEventListener("keydown", onKey, true);
    onClose();
    if (before && before.isConnected) {
      before.focus({ preventScroll: true });
    }
  };
  const onKey = event => {
    // Of two windows one over another only the upper one hears the keys.
    if (layer !== [...document.querySelectorAll(".layer")].at(-1)) {
      return;
    }
    // A menu opened from the window lies over it and closes first.
    if (event.key === "Escape" && !document.querySelector(".menu")) {
      event.stopPropagation();
      event.preventDefault();
      close();
    }
    if (event.key === "Tab") {
      const stops = [...box.querySelectorAll("button, input, select, textarea, a[href]")].filter(node => !node.disabled
        && node.offsetParent);
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (stops.length && document.activeElement === edge) {
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
    }
  };
  const box = element("div", { class: `dialog${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title },
    element("header", {}, element("h2", {}, title), iconButton("close", "Закрыть", close)),
      element("div", { class: "dialogbody" }, content));
  const layer = element("div", { class: "layer", onpointerdown: event => event.target === layer && close() }, box);
  document.body.append(layer);
  document.addEventListener("keydown", onKey, true);
  const first = box.querySelector("[autofocus], .dialogbody input, .dialogbody textarea, .dialogbody button");
  if (first) {
    first.focus({ preventScroll: true });
  }
  return close;
}

export function confirmDialog(title, text, action, run) {
  const close = openDialog(title, [element("p", {}, text), element("div", { class: "actions" },
    element("button", { type: "button", class: "danger", onclick: () => {
      close();
      run();
    } }, action), element("button", { type: "button", class: "ghost", onclick: () => close() }, "Отмена"))]);
}

// A form that stays open and says what went wrong until it works.
export function formDialog(title, fields, action, submit, options) {
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const button = element("button", { type: "submit", class: "primary" }, action);
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    button.disabled = true;
    problem.hidden = true;
    try {
      await submit(Object.fromEntries(new FormData(form)));
      close();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
    button.disabled = false;
  } }, fields, problem, element("div", { class: "actions" }, button));
  const close = openDialog(title, form, options);
  return close;
}

export function field(label, control) {
  return element("label", { class: "field" }, element("span", {}, label), control);
}

let closeOpenMenu = null;

export function closeMenu() {
  if (closeOpenMenu) {
    closeOpenMenu();
  }
}

// content: nodes, or a list of { icon, label, hint, run, isBad }. Opens beside the anchor (an element or a point) and stays on the screen.
export function openMenu(anchor, content, { className = "", isBeside = false } = {}) {
  closeMenu();
  const items = content.filter(Boolean).map(entry => (entry instanceof Node ? entry : element("button", {
    type: "button", class: `menuitem${entry.isBad ? " bad" : ""}`, role: "menuitem", "data-menu": entry.name || entry.icon, onclick: () => {
      close();
      entry.run();
    } }, entry.icon ? icon(entry.icon, 18) : element("i"), element("span", {}, entry.label), entry.hint
      ? element("kbd", {}, entry.hint) : null)));
  const menu = element("div", { class: `menu ${className}`, role: "menu" }, items);
  document.body.append(menu);
  const place = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y,
    bottom: anchor.y };
  const { width, height } = menu.getBoundingClientRect();
  // isBeside: to the right of a standing toolbar, so the panel does not cover the tools.
  const goesAside = isBeside && place.right + width + EDGE * 3 <= innerWidth;
  const left = goesAside ? place.right + EDGE * 2 : Math.max(EDGE, Math.min(innerWidth - width - EDGE, place.left));
  const isBelow = place.bottom + height + EDGE <= innerHeight || place.top - height < EDGE;
  const top = goesAside ? Math.min(innerHeight - height - EDGE, place.bottom - height) : isBelow
    ? Math.min(place.bottom + 6, innerHeight - height - EDGE) : place.top - height - 6;
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(EDGE, top)}px`;
  const outside = event => {
    if (!menu.contains(event.target) && !(anchor instanceof Element && anchor.contains(event.target))) {
      close();
    }
  };
  const onKey = event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" }[event.key];
    const isField = event.target.closest?.("input, textarea, select") && menu.contains(event.target);
    if (!step || isField || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      return;
    }
    const stops = [...menu.querySelectorAll("button:not(:disabled), a[href], input")].filter(node => node.offsetParent);
    const index = stops.indexOf(document.activeElement);
    const next = step === "first" ? 0 : step === "last" ? stops.length - 1 : index < 0 ? (step > 0 ? 0 : stops.length - 1)
      : (index + step + stops.length) % stops.length;
    event.preventDefault();
    event.stopPropagation();
    stops[next]?.focus();
  };
  function close() {
    // Whoever walked the menu with keys goes back to the button that opened it.
    if (menu.contains(document.activeElement) && anchor instanceof HTMLElement && anchor.isConnected) {
      anchor.focus({ preventScroll: true });
    }
    menu.remove();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", onKey, true);
    if (closeOpenMenu === close) {
      closeOpenMenu = null;
    }
  }
  closeOpenMenu = close;
  menu.anchorElement = anchor;
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", onKey, true);
  return close;
}

// Every file made on the page goes out through here, so a board that must not be downloaded is closed for all blocks at once.
export function saveFile(name, blob) {
  if (!mayTake("export")) {
    toast("Эту доску нельзя скачивать: так решил её владелец или её метка", { isBad: true });
    return;
  }
  const address = URL.createObjectURL(blob);
  const link = element("a", { href: address, download: name.replace(/[<>:"/\\|?*]/g, "_") });
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 30000);
}

export function pickFiles(accept, isMany = false, more = {}) {
  return new Promise(resolve => {
    const input = element("input", { type: "file", accept, multiple: isMany, hidden: true, id: "filepicker", ...more, onchange: () => {
      resolve([...input.files]);
      input.remove();
    } });
    document.getElementById("filepicker")?.remove();
    document.body.append(input);
    input.click();
  });
}

const MINUTE = 60000;

export function timeAgo(moment) {
  const minutes = Math.round((Date.now() - moment) / MINUTE);
  if (minutes < 1) {
    return "только что";
  }
  if (minutes < 60) {
    return `${minutes} мин назад`;
  }
  if (minutes < 24 * 60) {
    return `${Math.round(minutes / 60)} ч назад`;
  }
  return new Date(moment).toLocaleDateString("ru", { day: "numeric", month: "short", year: "numeric" });
}

export const fullTime = moment => new Date(moment)
  .toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
