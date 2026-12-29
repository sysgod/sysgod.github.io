// A format on the whole screen: a document, a table of records, slides. The board stays open underneath, one key brings it back.
// A block says how its type looks here: focus: { type: { build(host) -> { close(), changed(), menu() } } }, host = { screen, store, id,
// box, object (as it is now), openMenu(button, entries) }. The address "#/<board>/focus/<object>" opens a board right in this mode.
import { FORMAT_STATES } from "./shared/formats.mjs";
import { TYPE_LABEL } from "./shared/objects.mjs";
import { isGuest } from "./api.mjs";
import { blockFocus, collect } from "./blocks.mjs";
import { element, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

export const mayFocus = object => !!object && !!blockFocus(object.type);

export const focusAddress = (boardId, id) => `${location.href.split("#")[0]}#/${boardId}/focus/${id}`;

export async function copyAddress(address) {
  try {
    await navigator.clipboard.writeText(address);
    toast("Ссылка скопирована");
  } catch (error) {
    openDialog("Ссылка", element("input", { value: address, readonly: true, "aria-label": "Ссылка" }));
  }
}

export class Focus {
  constructor(screen, id, { isOnly = false } = {}) {
    this.screen = screen;
    this.store = screen.store;
    this.id = id;
    this.isOnly = isOnly;
    this.stop = new AbortController();
    this.title = element("button", { type: "button", class: "boardtitle", "data-action": "focus-title", onclick: () => this.rename() });
    this.state = element("button", { type: "button", class: "formatstate", "data-action": "format-state",
      onclick: event => this.chooseState(event.currentTarget) });
    this.bar = element("header", { class: "focusbar" },
      isOnly ? (isGuest() ? null : element("a", { class: "tool", href: "#/", title: "Все доски", "aria-label": "Все доски" }, icon("back")))
        : iconButton("back", "К доске (Esc)", () => this.close(), { "data-action": "focus-close" }), this.title, this.state,
      element("span", { class: "grow" }), this.tools = element("div", { class: "focustools" }),
      iconButton("link", "Ссылка на этот вид", () => copyAddress(focusAddress(screen.boardId, id)), { "data-action": "focus-link" }),
      iconButton("more", "Ещё", event => openMenu(event.currentTarget, this.menu()), { "data-action": "focus-menu" }));
    this.box = element("div", { class: "focusbox" });
    this.node = element("section", { class: "focus", "aria-label": "Во весь экран" }, this.bar, this.box);
    screen.page.append(this.node);
    screen.page.classList.add("is-focused");
    this.kind = this.object.type;
    this.part = blockFocus(this.kind).build(this);
    this.node.classList.toggle("is-board", !!this.part.isBoard);
    screen.page.classList.toggle("is-focusboard", !!this.part.isBoard);
    const { signal } = this.stop;
    this.store.addEventListener("objects", () => this.follow(), { signal });
    this.store.addEventListener("board", () => this.follow(), { signal });
    // Keys of the board must not work on what is hidden under this screen. Fields and windows stop their own keys earlier.
    addEventListener("keydown", event => this.key(event), { signal, capture: true });
    if (!isOnly) {
      history.replaceState(null, "", `#/${screen.boardId}/focus/${id}`);
    }
    this.showBar();
  }

  get object() {
    return this.store.objects.get(this.id) || this.last;
  }

  get canEdit() {
    return this.store.canEdit && !this.object.locked;
  }

  openMenu(button, entries) {
    return openMenu(button, entries);
  }

  key(event) {
    if (event.target.closest?.("input, textarea, select, [contenteditable], .menu, .layer") || document.querySelector(".layer, .menu")) {
      return;
    }
    if (this.part.isBoard && (event.key !== "Escape" || this.part.isBusy())) {
      return;
    }
    if (event.key === "Escape" && !this.part.key?.(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (!this.isOnly) {
        this.close();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyZ") {
      event.preventDefault();
      event.stopPropagation();
      this.store[event.shiftKey ? "redo" : "undo"]();
      return;
    }
    if (this.part.key?.(event)) {
      event.preventDefault();
    }
    event.stopPropagation();
  }

  follow() {
    const object = this.store.objects.get(this.id);
    if (!object) {
      if (!this.isGone) {
        this.isGone = true;
        this.box.replaceChildren(element("div", { class: "state" }, element("h1", {}, "Этого больше нет на доске"),
          element("p", {}, "Кто-то убрал его в корзину доски. Оттуда его можно вернуть."),
          this.isOnly ? null : element("button", { type: "button", class: "primary", onclick: () => this.close() }, "К доске")));
      }
      return;
    }
    if (this.isGone) {
      this.isGone = false;
      this.part.close?.();
      this.box.replaceChildren();
      this.part = blockFocus(this.kind).build(this);
    }
    this.last = object;
    this.showBar();
    this.part.changed?.();
  }

  showBar() {
    const { object } = this;
    this.last = object;
    const name = object.text || TYPE_LABEL[object.type];
    if (this.title.textContent !== name) {
      this.title.replaceChildren(element("b", {}, name));
    }
    this.title.disabled = !this.canEdit;
    this.title.title = this.canEdit ? "Название" : name;
    const state = FORMAT_STATES[object.formatState];
    this.state.hidden = !state && !this.canEdit;
    this.state.disabled = !this.canEdit;
    this.state.textContent = state ? state.label : "Состояние";
    this.state.dataset.state = object.formatState || "";
  }

  rename() {
    const input = element("input", { class: "focusname", value: this.object.text || "", maxlength: 300, "aria-label": "Название" });
    const save = () => {
      if (input.isConnected) {
        input.replaceWith(this.title);
        this.store.edit([{ id: this.id, set: { text: input.value.trim() } }]);
        this.showBar();
      }
    };
    input.addEventListener("blur", save);
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Escape") {
        input.value = event.key === "Escape" ? this.object.text || "" : input.value;
        save();
      }
    });
    this.title.replaceWith(input);
    input.focus();
    input.select();
  }

  chooseState(button) {
    openMenu(button, stateEntries(this.screen, this.object));
  }

  menu() {
    return [...(this.part.menu?.() || []), { name: "focus-link", icon: "link", label: "Ссылка на этот вид",
      run: () => copyAddress(focusAddress(this.screen.boardId, this.id)) }, ...collect("focusMenu", this)];
  }

  close() {
    if (this.stop.signal.aborted) {
      return;
    }
    this.stop.abort();
    this.part.close?.();
    this.node.remove();
    this.screen.page.classList.remove("is-focused", "is-focusboard");
    this.screen.focused = null;
    if (!this.screen.stop.signal.aborted && !this.isOnly) {
      history.replaceState(null, "", `#/${this.screen.boardId}`);
      const object = this.store.objects.get(this.id);
      if (object) {
        this.screen.tools.select([object.id], { isAlone: true });
      }
    }
    this.screen.view.invalidate();
  }
}

export function stateEntries(screen, object) {
  const choose = value => () => screen.store.edit([{ id: object.id, set: { formatState: value } }]);
  return [...Object.entries(FORMAT_STATES).map(([name, { label }]) => ({ name: `state_${name}`, icon: object.formatState === name ? "check"
    : "", label, run: choose(name) })), object.formatState ? { name: "state_none", icon: "close", label: "Без состояния",
      run: choose(null) }
    : null];
}

export function openFocus(screen, id, options) {
  const object = screen.store.objects.get(id);
  if (!mayFocus(object)) {
    return null;
  }
  screen.tools.commitText();
  screen.focused?.close();
  screen.focused = new Focus(screen, id, options);
  return screen.focused;
}
