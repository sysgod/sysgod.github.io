// Tabs inside the wiki (spec WK-06), for a window without tabs of a browser and for several pages at hand: a new one, close, bring back,
// the
// order, pinned ones, groups. They live on this device, for each studio its own, and stay after the wiki is closed; each remembers where on
// its page the reader was. One page without tabs shows no strip at all.
import { readPlace } from "./api.js";
import { formDialog, line } from "./asks.js";
import { icon, iconButton, make, openMenu } from "./dom.js";
import { go, isPhone, parts } from "./state.js";

const NAME = "wiki_tabs";
const MOST = 40;
const MOST_CLOSED = 20;
const RETURN_MS = 1200;
const KEEP_MS = 400;
const COLOURS = ["blue", "green", "orange", "purple", "pink", "yellow", "red", "gray"];
const isTab = entry => !!entry && typeof entry.id === "string" && typeof entry.address === "string" && entry.address.startsWith("#");

let kept = { tabs: [], active: "", closed: [], folded: [] };
let wantedScroll = null;
let strip = null;

const newId = () => Math.random().toString(36).slice(2, 10);
const activeTab = () => kept.tabs.find(tab => tab.id === kept.active);
function readAll() {
  try {
    return JSON.parse(localStorage.getItem(NAME) || "{}") || {};
  } catch {
    return {};
  }
}
function save() {
  localStorage.setItem(NAME, JSON.stringify({ ...readAll(), [readPlace() || "main"]: kept }));
}
function loadTabs() {
  const own = readAll()[readPlace() || "main"] || {};
  kept = { tabs: (own.tabs || []).filter(isTab), active: own.active || "", closed: (own.closed || []).filter(isTab), folded: own.folded
    || [] };
}

// Pinned first, then the groups together, in the order in which a person put them.
function inOrder() {
  const groups = [...new Set(kept.tabs.map(tab => tab.group || ""))];
  return [...kept.tabs.filter(tab => tab.pin),
    ...groups.flatMap(group => kept.tabs.filter(tab => !tab.pin && (tab.group || "") === group))];
}
const isHome = () => /^(#\/?)?$/.test(location.hash);
const here = () => ({ address: location.hash || "#/", title: isHome() ? "Начало" : document.title.replace(/ · .*$/, "") });
function keepScroll() {
  const tab = activeTab();
  if (tab) {
    tab.scroll = Math.round(scrollY);
  }
}

// Pictures, tables and comments change the height of a page after it is drawn: for a moment the place is given again and again, until the
// reader moves by themselves.
let returning = new AbortController();
returning.abort();
const isReturning = () => !returning.signal.aborted;
function returnTo(place) {
  returning.abort();
  const stop = new AbortController();
  returning = stop;
  ["wheel", "touchmove", "pointerdown",
    "keydown"].forEach(name => addEventListener(name, () => stop.abort(), { signal: stop.signal, passive: true }));
  const [settled, latest] = [Date.now() + RETURN_MS, Date.now() + RETURN_MS * 3];
  const step = () => {
    if (stop.signal.aborted) {
      return;
    }
    if (Math.abs(scrollY - place) > 1) {
      scrollTo(0, place);
    }
    if (Date.now() < settled || (Date.now() < latest && Math.abs(scrollY - place) > 1)) {
      setTimeout(step, 80);
    } else {
      stop.abort();
    }
  };
  step();
}

// After every screen: the open tab goes along with the reader, as in a browser.
export function noteTab() {
  const tab = activeTab();
  if (tab) {
    Object.assign(tab, here());
    save();
    if (wantedScroll !== null) {
      returnTo(wantedScroll);
      wantedScroll = null;
    }
  }
  draw();
}

function show(tab) {
  keepScroll();
  kept.active = tab.id;
  wantedScroll = tab.scroll || 0;
  save();
  if ((location.hash || "#/") === tab.address) {
    noteTab();
  } else {
    go(tab.address);
  }
  draw();
}

export function openTab(address = "#/", { isBehind = false, title = "Начало" } = {}) {
  if (!kept.tabs.length) {
    const first = { id: newId(), ...here(), scroll: Math.round(scrollY) };
    kept.tabs.push(first);
    kept.active = first.id;
  }
  if (kept.tabs.length >= MOST) {
    return;
  }
  const tab = { id: newId(), address, title, group: activeTab()?.group || "" };
  kept.tabs.splice(kept.tabs.indexOf(activeTab()) + 1, 0, tab);
  save();
  if (isBehind) {
    draw();
  } else {
    show(tab);
  }
}

export function closeTab(tab = activeTab()) {
  if (!tab) {
    return;
  }
  const order = inOrder();
  const at = order.indexOf(tab);
  kept.tabs = kept.tabs.filter(entry => entry !== tab);
  kept.closed = [tab, ...kept.closed].slice(0, MOST_CLOSED);
  const next = order[at + 1] || order[at - 1];
  if (tab.id === kept.active && next) {
    kept.active = "";
    show(next);
    return;
  }
  save();
  draw();
}

export function reopenTab() {
  const tab = kept.closed.shift();
  if (tab) {
    if (!kept.tabs.length) {
      const first = { id: newId(), ...here(), scroll: Math.round(scrollY) };
      kept.tabs.push(first);
      kept.active = first.id;
    }
    kept.tabs.push(tab);
    show(tab);
  }
}
const step = by => {
  const order = inOrder();
  const next = order[(order.indexOf(activeTab()) + by + order.length) % order.length];
  if (next) {
    show(next);
  }
};
function move(tab, before) {
  kept.tabs = kept.tabs.filter(entry => entry !== tab);
  kept.tabs.splice(before ? kept.tabs.indexOf(before) : kept.tabs.length, 0, tab);
  if (before) {
    tab.group = before.group || "";
    tab.pin = !!before.pin;
  }
  save();
  draw();
}

// ---------------- groups ----------------
const groupNames = () => [...new Set(kept.tabs.filter(tab => tab.group && !tab.pin).map(tab => tab.group))];
const colourOf = group => COLOURS[Math.max(0, groupNames().indexOf(group)) % COLOURS.length];
function setGroup(tab, group) {
  tab.group = group;
  tab.pin = false;
  save();
  draw();
}
function nameGroup(tab) {
  const name = make("input", { "aria-label": "Имя группы вкладок", required: true, maxlength: 40 });
  formDialog("Группа вкладок", [line("Имя", name)], "Собрать", () => setGroup(tab, name.value.trim()));
}

function tabMenu(anchor, tab) {
  const order = inOrder();
  const at = order.indexOf(tab);
  openMenu(anchor, [{ label: tab.pin ? "Открепить" : "Закрепить", icon: "pin", role: "tab-pin", run: () => {
    tab.pin = !tab.pin;
    save();
    draw();
  } }, at > 0 ? { label: "Левее", icon: "back", role: "tab-left", run: () => move(tab, order[at - 1]) } : null,
  at < order.length - 1 ? { label: "Правее", icon: "forward", role: "tab-right", run: () => move(order[at + 1], tab) } : null,
  { words: "Группа" },
  ...groupNames().filter(group => group !== tab.group)
  .map(group => ({ label: group, icon: "folder", role: "tab-group", run: () => setGroup(tab, group) })),
  { label: "Новая группа", icon: "plus", role: "tab-group-new", run: () => nameGroup(tab) },
  tab.group ? { label: "Убрать из группы", icon: "close", role: "tab-ungroup", run: () => setGroup(tab, "") } : null,
  { words: "Закрыть" }, { label: "Закрыть", note: "Alt W", icon: "close", role: "tab-close", run: () => closeTab(tab) }, order.length > 1
  ? { label: "Закрыть остальные", icon: "close", role: "tab-others", run: () => {
    kept.closed = [...kept.tabs.filter(entry => entry !== tab && !entry.pin), ...kept.closed].slice(0, MOST_CLOSED);
    kept.tabs = kept.tabs.filter(entry => entry === tab || entry.pin);
    show(tab);
  } } : null, kept.closed.length
    ? { label: "Вернуть закрытую", note: "Alt Shift T", icon: "undo", role: "tab-back", run: reopenTab } : null], { label: tab.title });
}

// ---------------- the strip ----------------
let dragged = null;
function drawTab(tab) {
  const isActive = tab.id === kept.active;
  return make("div",
    { class: `open-tab ${isActive ? "is-active" : ""} ${tab.pin ? "is-pinned" : ""} ${tab.group && !tab.pin
      ? `ink-${colourOf(tab.group)}` : ""}`, draggable: isPhone() ? null : "true",
    data: { openTab: tab.title }, ondragstart: event => {
      dragged = tab;
      event.dataTransfer.effectAllowed = "move";
    }, ondragover: event => dragged && event.preventDefault(), ondrop: event => {
      event.preventDefault();
      if (dragged && dragged !== tab) {
        move(dragged, tab);
      }
      dragged = null;
    }, oncontextmenu: event => {
      event.preventDefault();
      tabMenu(event.currentTarget, tab);
    }, onauxclick: event => event.button === 1 && closeTab(tab) },
  make("button",
    { type: "button", "aria-current": isActive ? "page" : null, title: tab.title,
      onclick: event => (isActive ? tabMenu(event.currentTarget, tab) : show(tab)) }, tab.pin ? icon("pin") : null,
    make("span", { text: tab.title })),
    tab.pin ? null : iconButton("close", `Закрыть вкладку: ${tab.title}`, () => closeTab(tab), { class: "tab-x" }));
}
function draw() {
  if (!strip) {
    return;
  }
  // One tab that nobody pinned is the same as no tabs.
  if (kept.tabs.length === 1 && !kept.tabs[0].pin) {
    kept.tabs = [];
    kept.active = "";
    save();
  }
  strip.hidden = !kept.tabs.length;
  const order = inOrder();
  const seen = new Set();
  strip.replaceChildren(...order.flatMap(tab => {
    const isFolded = !tab.pin && tab.group && kept.folded.includes(tab.group);
    const head = !tab.pin && tab.group && !seen.has(tab.group)
      ? make("button",
        { type: "button", class: `tab-group back-${colourOf(tab.group)}`, "aria-expanded": String(!isFolded), data: { tabGroup: tab.group },
      onclick: () => {
        kept.folded = isFolded ? kept.folded.filter(group => group !== tab.group) : [...kept.folded, tab.group];
        save();
        draw();
      } }, tab.group,
        isFolded ? make("small", { text: String(order.filter(entry => entry.group === tab.group && !entry.pin).length) }) : null) : null;
    seen.add(tab.group);
    return [head, isFolded && tab.id !== kept.active ? null : drawTab(tab)].filter(Boolean);
  }), iconButton("plus", "Новая вкладка (Alt T)", () => openTab(), { data: { role: "tab-new" } }));
  strip.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// What was open when the wiki was closed: the tabs stand again and the last one opens. A link that brought the reader here gets its own
// tab.
function takeStart() {
  const tab = activeTab();
  if (!tab) {
    return "";
  }
  if (!location.hash || location.hash === tab.address) {
    wantedScroll = tab.scroll || 0;
    return tab.address;
  }
  const same = kept.tabs.find(entry => entry.address === location.hash);
  if (same) {
    kept.active = same.id;
  } else {
    const fresh = { id: newId(), address: location.hash, title: "Страница" };
    kept.tabs.push(fresh);
    kept.active = fresh.id;
  }
  return "";
}

// -> the address to begin with, or "".
export function startTabs() {
  loadTabs();
  const first = takeStart();
  strip = make("div", { class: "open-tabs", role: "toolbar", "aria-label": "Открытые вкладки", hidden: true });
  parts.view.parentElement.prepend(strip);
  draw();
  let timer = 0;
  addEventListener("scroll", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (wantedScroll === null && !isReturning() && activeTab()) {
        keepScroll();
        save();
      }
    }, KEEP_MS);
  }, { passive: true });
  // Alt and a press on a link opens it in a tab behind; Ctrl and the wheel stay with the browser.
  document.addEventListener("click", event => {
    const link = event.altKey && event.target.closest?.("a[href^='#/']");
    if (link) {
      event.preventDefault();
      openTab(link.getAttribute("href"), { isBehind: true, title: link.textContent.trim().slice(0, 80) || "Вкладка" });
    }
  }, true);
  addEventListener("keydown", event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || document.querySelector("dialog[open]")) {
      return;
    }
    const number = Number(event.code.match(/^Digit([1-9])$/)?.[1] || 0);
    const work = event.code === "KeyT" ? (event.shiftKey ? reopenTab : () => openTab()) : !kept.tabs.length ? null : event.code === "KeyW"
      ? () => closeTab()
      : event.code === "PageUp" ? () => step(-1) : event.code === "PageDown" ? () => step(1) : number && inOrder()[number - 1]
        ? () => show(inOrder()[number - 1]) : null;
    if (work) {
      event.preventDefault();
      event.stopImmediatePropagation();
      work();
    }
  }, true);
  return first;
}
