// Small helpers to build the page. Text always goes through textContent: nothing from a document can become a tag.

const ICONS = {
  menu: "M4 6h16M4 12h16M4 18h16",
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
  const date = new Date(time);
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
    dialog.remove();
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

// A menu under a button (or at a point). entries: [{ label, icon, run, note, isActive }]. Returns a close function.
export function openMenu(anchor, entries, { label = "Меню", className = "" } = {}) {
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
    const items = [...menu.querySelectorAll("button")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      close();
      anchor.focus?.();
    } else if (step) {
      event.preventDefault();
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    }
  };
  for (const entry of entries.filter(Boolean)) {
    menu.append(make("button", { type: "button", role: "menuitem", class: entry.danger ? "is-danger" : "",
      data: entry.role ? { role: entry.role } : {}, onclick: () => {
      close();
      entry.run();
    } }, entry.icon ? icon(entry.icon) : null, make("span", { text: entry.label }), entry.note ? make("small", { text: entry.note }) : null,
    entry.isActive ? icon("check") : null));
  }
  (anchor.closest?.("dialog") || document.body).append(menu);
  placeNear(menu, anchor);
  document.addEventListener("pointerdown", closeOutside, true);
  document.addEventListener("keydown", onKey, true);
  menu.querySelector("button")?.focus();
  return close;
}

export function placeNear(box, anchor) {
  const target = anchor.getBoundingClientRect();
  const size = box.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, target.left), innerWidth - size.width - margin);
  const isBelow = target.bottom + size.height + margin < innerHeight || target.top < size.height;
  const top = isBelow ? Math.min(target.bottom + 4, innerHeight - size.height - margin) : target.top - size.height - 4;
  box.style.left = `${Math.max(margin, left)}px`;
  box.style.top = `${Math.max(margin, top)}px`;
}
