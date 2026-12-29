// Small things all screens of the assistant are built from. Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
import { isHerFace, MURKA_FACE } from "./murka.mjs";

export function el(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) {
    if (name.startsWith("on")) {
      node.addEventListener(name.slice(2), value);
    } else if (name === "class") {
      node.className = value;
    } else if (name in node && !["list", "form", "type"].includes(name)) {
      node[name] = value;
    } else if (value !== null && value !== undefined && value !== false) {
      node.setAttribute(name, value === true ? "" : value);
    }
  }
  node.append(...children.flat(3).filter(child => child !== null && child !== undefined && child !== false && child !== ""));
  return node;
}

const PATHS = {
  close: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14", clock: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
    more: "M6 12h.01M12 12h.01M18 12h.01", back: "M15 5l-7 7 7 7",
  send: "M4 12l16-8-5 16-3-7z", stop: "M7 7h10v10H7z",
    mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4",
      clip: "M8 12l6-6a3.5 3.5 0 0 1 5 5l-8 8a5 5 0 0 1-7-7l8-8",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1", good: "M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 5h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 1H7",
    bad: "M17 13V4h3v9zM17 13l-4 8a2 2 0 0 1-3-2l1-5H5a2 2 0 0 1-2-2l2-7a2 2 0 0 1 2-1h10",
  pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v7", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", share: "M12 15V4M8 8l4-4 4 4M5 13v7h14v-7",
    load: "M12 4v10M8 10l4 4 4-4M5 20h14", insert: "M4 6h16M4 11h16M4 16h8M17 14v7M13.5 17.5h7",
  again: "M19 12a7 7 0 1 1-2-5M19 4v4h-4", file: "M7 3h7l4 4v14H7zM14 3v4h4", page: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  wide: "M4 10V4h6M20 14v6h-6M4 4l6 6M20 20l-6-6",
    play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", murka: MURKA_FACE,
};
export function icon(name) {
  const space = "http://www.w3.org/2000/svg";
  const picture = document.createElementNS(space, "svg");
  const path = document.createElementNS(space, "path");
  Object.entries({ viewBox: "0 0 24 24", class: "ai-icon", "aria-hidden": "true" }).forEach(([key,
    value]) => picture.setAttribute(key, value));
  path.setAttribute("d", PATHS[name]);
  picture.append(path);
  return picture;
}
// The sign of who answers: the cat, or the sign somebody has chosen for a helper or for her.
export const faceOf = look => el("span", { class: "ai-look", "aria-hidden": "true" }, isHerFace(look) ? icon("murka") : look);
export const tool = (name, label, onclick, options = {}) => el("button", { type: "button", class: "ai-tool", title: label,
  "aria-label": label, onclick, ...options }, icon(name));
export const press = (label, onclick, options = {}) => el("button", { type: "button", class: "ai-button", onclick, ...options }, label);
export const chip = (label, onclick, options = {}) => el("button", { type: "button", class: "ai-chip", onclick, ...options }, label);
export const field = (label, control, hint = "") => el("label", { class: "ai-field" }, el("span", {}, label),
  control, hint && el("small", {}, hint));
export const row = (...children) => el("div", { class: "ai-row" }, ...children);
export const note = (...children) => el("p", { class: "ai-note" }, ...children);

export function choice(options, value, onchange = () => {}) {
  const list = el("select", { onchange: () => onchange(list.value) },
    ...options.map(([id, words]) => el("option", { value: String(id), selected: String(id) === String(value) }, words)));
  return list;
}
export const tick = (label, checked, onchange = () => {}, options = {}) => {
  const box = el("input", { type: "checkbox", checked, onchange: () => onchange(box.checked), ...options });
  return Object.assign(el("label", { class: "ai-tick" }, box, el("span", {}, label)), { box });
};
export const lines = (value, options = {}) => el("textarea", { value: value || "", rows: 3, ...options });
export const input = (value, options = {}) => el("input", { type: "text", value: value ?? "", ...options });

const two = number => String(number).padStart(2, "0");
export function when(time) {
  const date = new Date(time);
  const isToday = date.toDateString() === new Date().toDateString();
  return `${isToday ? "" : `${date.getDate()}.${two(date.getMonth() + 1)} `}${two(date.getHours())}:${two(date.getMinutes())}`;
}
export const clock = seconds => `${seconds >= 3600 ? `${Math.floor(seconds / 3600)}:`
  : ""}${two(Math.floor(seconds / 60) % 60)}:${two(Math.floor(seconds % 60))}`;
export const money = dollars => `${dollars < 0.01 && dollars > 0 ? "<0,01" : dollars.toFixed(2).replace(".", ",")} $`;

export function save(name, data, type = "text/plain;charset=utf-8") {
  const address = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  el("a", { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), 10000);
}
export const bytesOf = base64 => Uint8Array.from(atob(base64), letter => letter.charCodeAt(0));
export async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let start = 0; start < bytes.length; start += 30000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 30000));
  }
  return btoa(text);
}

// One small list of actions under its button. Escape and a press outside close it.
export function menu(anchor, entries) {
  document.querySelector(".ai-menu")?.remove();
  const box = el("div", { class: "ai-menu", role: "menu" },
    ...entries.filter(Boolean).map(([label, action]) => el("button", { type: "button", role: "menuitem", onclick: () => {
    close();
    action();
  } }, label)));
  const outside = event => !box.contains(event.target) && close();
  const keys = event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      anchor.focus();
    }
  };
  function close() {
    box.remove();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", keys, true);
  }
  const panel = anchor.closest(".ai-panel") || document.body;
  panel.append(box);
  const place = anchor.getBoundingClientRect();
  const frame = panel.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(place.left - frame.left, frame.width - box.offsetWidth - 8))}px`;
  const isBelow = place.bottom - frame.top + box.offsetHeight + 8 < frame.height;
  box.style.top = `${Math.max(8, isBelow ? place.bottom - frame.top + 4 : place.top - frame.top - box.offsetHeight - 4)}px`;
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", keys, true);
  box.querySelector("button")?.focus();
}
