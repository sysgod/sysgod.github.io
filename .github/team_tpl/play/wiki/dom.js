// Small helpers to build the page. Text always goes through textContent: nothing from a document can become a tag.
import { MURKA_FACE } from "./murka.mjs";
import { ownDate } from "./ownclock.js";

const ICONS = {
  menu: "M4 6h16M4 12h16M4 18h16",
  back: "M20 12H5M11 6l-6 6 6 6",
  forward: "M4 12h15M13 6l6 6-6 6",
  archive: "M4 5h16v4H4zM6 9v10h12V9M10 13h4",
  pin: "M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6",
  people: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 19c0-4 12-4 12 0M16 6a3 3 0 0 1 0 5M18 14c2 1 3 3 3 5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  star: "M12 4l2.4 5 5.6.7-4.100 3.800 1.100 5.500-5-2.800-5 2.800 1.100-5.500L4 9.700 9.600 9z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  folder: "M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
  page: "M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5M9 13h6M9 17h6",
  chevron: "M9 6l6 6-6 6",
  trash: "M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13M10 11v5M14 11v5",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  comment: "M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  copy: "M9 9h10v11H9zM5 15V4h10",
  edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  warning: "M12 4l9 16H3zM12 10v4M12 17h.01",
  check: "M5 12l5 5 9-10",
  move: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  undo: "M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10",
  table: "M4 5h16v14H4zM4 10h16M10 10v9",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  text: "M5 6h14M12 6v13M9 19h6",
  h1: "M4 6v12M12 6v12M4 12h8M16 10l3-2v10",
  h2: "M3 6v12M11 6v12M3 12h8M15 10a2.500 2.500 0 1 1 4 2l-4 6h5",
  h4: "M3 6v12M11 6v12M3 12h8M19 18V8l-5 7h7",
  h3: "M3 6v12M11 6v12M3 12h8M15 8h5l-3 4a3 3 0 1 1-2 5",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  number: "M10 6h10M10 12h10M10 18h10M4 5l1.500-1v5M4 14h2.500L4 18h3",
  quote: "M6 5v14M10 8h9M10 12h9M10 16h6",
  murka: MURKA_FACE,
  bulb: "M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 4H9c0-2 0-3-1-4z",
  minus: "M4 12h16",
  video: "M4 6h11v12H4zM15 11l5-3v8l-5-3",
  audio: "M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11",
  file: "M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5",
  bookmark: "M7 4h10v16l-5-4-5 4z",
  frame: "M4 5h16v14H4zM4 9h16M7 7h.01M10 7h.01",
  code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
  flow: "M4 4h6v5H4zM14 15h6v5h-6zM7 9v4h10v2",
  math: "M18 5H7l6 7-6 7h11",
  columns: "M4 5h7v14H4zM13 5h7v14h-7z",
  sync: "M5 12a7 7 0 0 1 12-5l2 2M19 5v4h-4M19 12a7 7 0 0 1-12 5l-2-2M5 19v-4h4",
  button: "M4 8h16v8H4zM9 12h6",
  board: "M4 4h16v13H4zM8 21l4-4 4 4M8 8h3v3H8zM14 11h2",
  person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c1-4 4-6 8-6s7 2 8 6",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  smile: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 10h.01M15 10h.01M8.500 14c1.500 2.500 5.500 2.500 7 0",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4",
  outside: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  share: "M12 15V4M8 8l4-4 4 4M5 12v8h14v-8",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  globe: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16",
  bold: "M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z",
  italic: "M10 5h8M6 19h8M14 5l-4 14",
  underline: "M7 5v6a5 5 0 0 0 10 0V5M6 20h12",
  strike: "M5 12h14M16 7c-1-2-7-3-8 0-.5 2 1 3 4 5M8 16c1 3 8 3 8 0",
  colour: "M6 16l6-12 6 12M8.500 12h7M5 20h14",
  clear: "M5 6h11M10.500 6v5M9 19l.7-4M4 4l16 16",
  download: "M12 4v11M8 11l4 4 4-4M5 20h14",
  eye: "M3 12c4-7 14-7 18 0-4 7-14 7-18 0zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z",
  filter: "M4 6h16l-6 7v6l-4-2v-4z",
  sort: "M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4.500v5M8 14.500v5",
  sidebar: "M4 5h16v14H4zM10 5v14",
  help: "M9 9.500a3 3 0 1 1 4.200 2.700c-.8.4-1.200 1-1.200 1.800M12 17.500h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  play: "M8 5l11 7-11 7z",
  flag: "M6 21V4h11l-2 4 2 4H6",
  redo: "M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10",
  chart: "M4 20h16M7 16v-4M12 16V7M17 16v-6",
  form: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h4",
  keyboard: "M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8",
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", ICONS[name]);
  svg.append(line);
  return svg;
}

// make("button", { class: "primary", text: "Да", onclick: work, data: { role: "yes" } }, child, child)
export function make(tag, options = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (name === "class") {
      element.className = value;
    } else if (name === "text") {
      element.textContent = value;
    } else if (name === "data") {
      Object.assign(element.dataset, value);
    } else if (name.startsWith("on")) {
      element.addEventListener(name.slice(2), value);
    } else if (name === "value" || name === "checked" || name === "disabled" || name === "hidden") {
      element[name] = value;
    } else {
      element.setAttribute(name, value === true ? "" : value);
    }
  }
  element.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return element;
}

export function button(label, onclick, options = {}) {
  const { icon: iconName, ...rest } = options;
  return make("button", { type: "button", onclick, ...rest }, iconName ? icon(iconName) : null,
    label ? make("span", { text: label }) : null);
}

export function iconButton(iconName, label, onclick, options = {}) {
  return make("button", { type: "button", "aria-label": label, title: label, onclick, ...options,
    class: `icon-button ${options.class || ""}` }, icon(iconName));
}

export function timeText(time) {
  if (!time) {
    return "";
  }
  const date = ownDate(time);
  const isThisYear = date.getFullYear() === new Date().getFullYear();
  const day = date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", ...(isThisYear ? {} : { year: "numeric" }) });
  return `${day}, ${date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
}

// One toast at a time; it says what happened and may carry one action.
let toastTimer = 0;
export function toast(text, action) {
  document.querySelector(".toast")?.remove();
  const note = make("div", { class: "toast", role: "status" }, make("span", { text }), action ? button(action.label, () => {
    note.remove();
    action.run();
  }) : null);
  (document.querySelector("dialog[open]") || document.body).append(note);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => note.remove(), action ? 8000 : 4000);
}

export function openDialog(title, body, { wide = false, onclose } = {}) {
  const dialog = make("dialog", { class: wide ? "dialog wide" : "dialog", "aria-label": title });
  const close = () => dialog.close();
  dialog.append(make("header", { class: "dialog-head" }, make("h2", { text: title }), iconButton("close", "Закрыть", close)), body);
  dialog.addEventListener("close", () => {
    // What a window says while it closes must outlive the window.
    const note = dialog.querySelector(":scope > .toast");
    dialog.remove();
    if (note) {
      (document.querySelector("dialog[open]") || document.body).append(note);
    }
    onclose?.();
  });
  dialog.addEventListener("pointerdown", event => {
    if (event.target === dialog) {
      close();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

export function confirmDialog(title, text, actionLabel, { danger = false } = {}) {
  return new Promise(resolve => {
    let isAgreed = false;
    const agree = () => {
      isAgreed = true;
      opened.close();
    };
    const body = make("div", { class: "dialog-body" }, make("p", { text }), make("div", { class: "actions" },
      button("Отмена", () => opened.close(), { class: "quiet" }),
        button(actionLabel, agree, { class: danger ? "danger" : "primary", data: { role: "agree" } })));
    const opened = openDialog(title, body, { onclose: () => resolve(isAgreed) });
  });
}

// A menu under a button (or at a point). entries: [{ label, icon, run, note, isActive }], { words } is a line that only says something.
// find: words of the field that narrows a long menu. Returns a close function.
export function openMenu(anchor, entries, { label = "Меню", className = "", find = "" } = {}) {
  document.querySelector(".menu")?.remove();
  const menu = make("div", { class: `menu ${className}`, role: "menu", "aria-label": label });
  const close = () => {
    menu.remove();
    document.removeEventListener("pointerdown", closeOutside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const closeOutside = event => {
    if (!menu.contains(event.target)) {
      close();
    }
  };
  const onKey = event => {
    const items = [...menu.querySelectorAll("button:not([hidden])")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Enter" && document.activeElement === field) {
      event.preventDefault();
      event.stopPropagation();
      items[0]?.click();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      close();
      anchor.focus?.();
    } else if (step) {
      event.preventDefault();
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    }
  };
  const field = find ? make("input", { type: "search", placeholder: find, "aria-label": find, oninput: () => {
    const typed = field.value.trim().toLowerCase();
    menu.querySelectorAll("button").forEach(item => {
      item.hidden = !item.textContent.toLowerCase().includes(typed);
    });
  } }) : null;
  if (field) {
    menu.append(field);
  }
  for (const entry of entries.filter(Boolean)) {
    if (entry.words !== undefined) {
      menu.append(make("p", { class: "menu-words", text: entry.words, data: entry.role ? { role: entry.role } : {} }));
      continue;
    }
    menu.append(make("button", { type: "button", role: "menuitem", class: entry.danger ? "is-danger" : "",
      data: entry.role ? { role: entry.role } : {}, onclick: () => {
      close();
      entry.run();
    } }, entry.icon ? icon(entry.icon) : null, entry.swatch === undefined ? null : make("i", { text: "А",
      class: `swatch ${/_bg$/.test(entry.swatch) ? `back-${entry.swatch.slice(0, -3)}` : entry.swatch ? `ink-${entry.swatch}` : ""}` }),
        make("span", { text: entry.label }), entry.note ? make("small", { text: entry.note }) : null,
    entry.isActive ? icon("check") : null));
  }
  (anchor.closest?.("dialog") || document.body).append(menu);
  placeNear(menu, anchor);
  document.addEventListener("pointerdown", closeOutside, true);
  document.addEventListener("keydown", onKey, true);
  menu.querySelector("input, button")?.focus();
  return close;
}

export function placeNear(box, anchor) {
  const target = anchor.getBoundingClientRect();
  const size = box.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, target.left), innerWidth - size.width - margin);
  // The keyboard of a phone covers the lower part of the screen: only the visible part counts.
  const bottom = visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight;
  const isBelow = target.bottom + size.height + margin < bottom || target.top < size.height;
  const top = isBelow ? Math.min(target.bottom + 4, bottom - size.height - margin) : target.top - size.height - 4;
  box.style.left = `${Math.max(margin, left)}px`;
  box.style.top = `${Math.max(margin, top)}px`;
}
