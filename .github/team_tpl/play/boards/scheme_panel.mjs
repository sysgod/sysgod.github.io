// The side panel of a scheme: its text, linked with the board both ways, its order, theme and what can be done with it whole
// (spec BD-03 §21). What a hand changes on the board comes into the text at once, what is typed goes to the board after a short pause.
import { changeScheme, freeScheme, paintScheme, rowsOfSheet, sheetNow, textNow } from "./shared/graph_actions.mjs";
import { insideOf, nodeOf } from "./shared/graph_build.mjs";
import { USUAL_LAYOUT } from "./shared/graph_layout.mjs";
import { KIND_LABEL, LANGUAGES } from "./shared/graph_read.mjs";
import { mergeRows, scriptOf } from "./shared/graph_script.mjs";
import { GRAPH_THEMES, themeFrom } from "./shared/graph_themes.mjs";
import { WAY_LABEL } from "./shared/kinds_diagrams.mjs";
import { call } from "./api.mjs";
import { element, formDialog, iconButton, openMenu, saveFile, toast } from "./dom.mjs";
import { button, fold, guarded, tick } from "./page_parts.mjs";
import { ScriptField } from "./scheme_text.mjs";

const APPLY_MS = 900;
const FOLLOW_MS = 160;
const ENDING = { mermaid: "mmd", plantuml: "puml", sql: "sql", csv: "csv", arrows: "txt", cloud: "txt" };
const WAY_ICON = { down: "down", up: "up", right: "next", left: "back" };

// The row a message speaks of: "Строка 3: …" -> 2.
const rowIn = message => Number(/^Строка (\d+)/.exec(message)?.[1] || 0) - 1;

export function schemesOn(store) {
  return [...store.objects.values()].filter(object => object.type === "diagram" && !object.node);
}

// The scheme the chosen things belong to: the outermost one that is linked with a text, or the outermost one.
export function schemeOf(store, object) {
  let found = null;
  for (let at = object; at; at = store.objects.get(at.frame)) {
    if (at.type === "diagram") {
      found = at;
    }
  }
  return found;
}

export class SchemePanel {
  constructor(side, id) {
    this.side = side;
    this.screen = side.screen;
    this.store = side.store;
    this.id = id;
    this.stop = new AbortController();
    this.synced = this.boardText();
    this.field = new ScriptField({ value: this.synced, isLocked: !this.canEdit, onInput: () => this.typed(),
      onRow: row => this.light(row) });
    this.field.area.addEventListener("blur", () => this.apply(), { signal: this.stop.signal });
    this.said = element("p", { class: "scriptsaid muted", role: "status", "data-part": "scheme-state" });
    this.box = element("div", { class: "schemepanel" });
    const { signal } = this.stop;
    this.store.addEventListener("objects", () => this.follow(), { signal });
    this.screen.tools.addEventListener("selection", () => this.showChosen(), { signal });
    this.paint = context => this.drawLit(context);
    this.screen.view.overlays.push(this.paint);
    this.fill();
    this.showChosen();
  }

  get diagram() {
    return this.store.objects.get(this.id);
  }

  get canEdit() {
    return this.store.canEdit && !!this.diagram && !this.diagram.locked;
  }

  boardText() {
    return this.diagram ? textNow(this.diagram, this.store.objects).text : "";
  }

  // The panel is gone as soon as the side panel shows something else.
  isGone() {
    if (!this.box.isConnected && this.wasShown) {
      this.close();
      return true;
    }
    this.wasShown = this.wasShown || this.box.isConnected;
    return false;
  }

  close() {
    this.apply();
    this.stop.abort();
    clearTimeout(this.applying);
    clearTimeout(this.following);
    const { overlays } = this.screen.view;
    overlays.includes(this.paint) && overlays.splice(overlays.indexOf(this.paint), 1);
    this.screen.view.invalidate();
  }

  // ---------------------------------------------------------------- from the board into the text

  follow() {
    clearTimeout(this.following);
    this.following = setTimeout(() => {
      if (this.isGone()) {
        return;
      }
      if (!this.diagram) {
        this.close();
        this.side.close();
        return;
      }
      const now = this.boardText();
      if (now !== this.synced) {
        // Unsent words of mine stay beside the rows somebody else has changed.
        const mine = this.field.value;
        this.field.value = mine === this.synced ? now : mergeRows(this.synced, mine, now);
        this.synced = now;
      }
      if (this.shownState !== this.state()) {
        this.fill();
      }
      this.showChosen();
    }, FOLLOW_MS);
  }

  state() {
    const { way, nodeGap, layerGap, sameWidth, oneLine, theme, script, text, locked } = this.diagram || {};
    return JSON.stringify([way, nodeGap, layerGap, sameWidth, oneLine, theme, !!script, text, locked, this.store.canEdit]);
  }

  // ---------------------------------------------------------------- from the text onto the board

  typed() {
    clearTimeout(this.applying);
    this.say("Пишу…");
    this.applying = setTimeout(() => this.apply(), APPLY_MS);
  }

  apply() {
    clearTimeout(this.applying);
    const { value } = this.field;
    if (value === this.synced || !this.canEdit) {
      value === this.synced && this.sayKind();
      return;
    }
    if (!value.trim()) {
      this.say("Текст пустой: схема остаётся, какой была", { isBad: true });
      return;
    }
    try {
      const { changes, sheet } = changeScheme(this.diagram, this.store.objects, { script: value, isStrict: true });
      this.store.edit(changes);
      this.synced = this.boardText();
      this.field.mark({ bad: -1 });
      this.sayKind(sheet);
    } catch (error) {
      const row = rowIn(error.message);
      this.field.mark({ bad: row });
      this.field.showRow(row);
      this.say(`${error.message}. Схема на доске пока прежняя`, { isBad: true });
    }
  }

  say(text, { isBad = false } = {}) {
    this.said.textContent = text;
    this.said.classList.toggle("problem", isBad);
    this.said.classList.toggle("muted", !isBad);
  }

  sayKind(sheet = this.diagram && sheetNow(this.diagram)) {
    const { language, kind } = sheet?.read || {};
    this.say(!scriptOf(this.diagram || {}) ? "Схема не связана с текстом" : sheet
      ? `${LANGUAGES[language]}: ${KIND_LABEL[kind] || kind}. Связана с доской`
      : "В тексте ошибка", { isBad: !!scriptOf(this.diagram || {}) && !sheet });
  }

  // ---------------------------------------------------------------- a pair: a row and its thing

  rows() {
    const sheet = this.diagram && this.synced ? sheetOfText(this) : null;
    return sheet ? rowsOfSheet(sheet) : { rowOf: new Map(), nodesAt: () => [] };
  }

  showChosen() {
    if (this.isGone() || !this.diagram) {
      return;
    }
    const { rowOf } = this.rows();
    const rows = this.screen.tools.selected.filter(object => object.id !== this.id).map(object => rowOf.get(nodeOf(object)))
      .filter(row => row !== undefined);
    this.field.mark({ lit: new Set(rows) });
    if (rows.length && document.activeElement !== this.field.area) {
      this.field.showRow(rows[0]);
    }
  }

  light(row) {
    const nodes = new Set(this.rows().nodesAt(row));
    this.lit = this.diagram ? [...insideOf(this.diagram, this.store.objects).values()].filter(object => nodes.has(nodeOf(object)))
      .map(object => object.id) : [];
    this.screen.view.invalidate();
  }

  drawLit(context) {
    if (!this.lit?.length || !this.box.isConnected || document.activeElement !== this.field.area) {
      return;
    }
    const { view } = this.screen;
    context.save();
    context.strokeStyle = "#f08c00";
    context.lineWidth = 3;
    for (const id of this.lit) {
      const object = this.store.objects.get(id);
      const bounds = object && view.drawingOf(object).bounds;
      if (bounds) {
        const [left, top] = view.toScreen(bounds.x, bounds.y);
        context.strokeRect(left - 4, top - 4, bounds.width * view.camera.zoom + 8, bounds.height * view.camera.zoom + 8);
      }
    }
    context.restore();
  }

  // ---------------------------------------------------------------- order, look, the whole

  change(options, { isLaid = false } = {}) {
    try {
      this.apply();
      const { changes } = scriptOf(this.diagram) ? changeScheme(this.diagram, this.store.objects, { ...options, isLaid })
        : { changes: "theme" in options ? paintScheme(this.diagram, this.store.objects, options.theme) : [] };
      this.store.edit(changes);
      this.synced = this.boardText();
      this.field.value = this.synced;
      this.fill();
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  gap(label, name, least, most) {
    const input = element("input", { type: "range", min: least, max: most, step: 4, value: this.diagram[name] ?? USUAL_LAYOUT[name],
      "data-gap": name,
      "aria-label": label, onchange: () => this.change({ [name]: Number(input.value) }) });
    return element("label", { class: "field" }, element("span", {}, label), input);
  }

  order() {
    const { diagram } = this;
    const { kind, model } = sheetNow(diagram)?.read || {};
    const isTicked = name => tick({ sameWidth: "Фигуры одной ширины", oneLine: "Подписи связей в одну строку" }[name], diagram[name],
      isOn => this.change({ [name]: isOn || null }), { "data-order": name });
    return kind && !model ? [] : [fold("scheme-order", "Порядок",
      element("div", { class: "segments", role: "group", "aria-label": "Куда идёт схема" },
      Object.entries(WAY_LABEL).map(([way, label]) => iconButton(WAY_ICON[way], label, () => this.change({ way }), { "data-way": way,
        "aria-pressed": String((diagram.way || model?.way || "down") === way) }))),
    this.gap("Между фигурами", "nodeGap", 16, 160), this.gap("Между рядами", "layerGap", 40, 240), isTicked("sameWidth"),
      isTicked("oneLine"),
    button("Разложить заново", "scheme-again", () => this.change({}, { isLaid: true })))];
  }

  themes() {
    const { theme = "usual" } = this.diagram;
    const isOwn = theme.startsWith("{");
    const box = element("div", { class: "themerow" }, Object.entries(GRAPH_THEMES).map(([name, look]) => themeButton(name, look,
      theme === name,
      () => this.change({ theme: name }))), isOwn ? themeButton("own", JSON.parse(theme), true, () => {}) : null);
    const own = element("div", { class: "themerow", "data-part": "own-themes" });
    call("kits", { kind: "theme" }).then(({ kits }) =>
      own.replaceChildren(...kits.map(kit => element("button", { type: "button", class: "chip",
      "data-ownkit": kit.name, onclick: guarded(async () =>
        this.change({ theme: JSON.stringify((await call("kit", { kit: kit.id })).theme) })) },
    kit.name)))).catch(() => {});
    return fold("scheme-theme", "Оформление", box, own, button("Сохранить своё оформление", "scheme-theme-save", () => this.saveTheme()));
  }

  // Samples for an own theme: what is chosen inside, or the first thing, line and group of the scheme.
  saveTheme() {
    const inside = [...insideOf(this.diagram, this.store.objects).values()];
    const chosen = this.screen.tools.selected.filter(object => inside.includes(object));
    const sample = type => chosen.find(object => object.type === type) || inside.find(object => object.type === type) || {};
    formDialog("Своё оформление", [element("p", { class: "muted" },
      "Возьму цвета и линии у выбранной фигуры, связи и группы, а если ничего не выбрано,"
      + " у первых в схеме."), element("input", { name: "name", required: true, maxlength: 60, "aria-label": "Название",
        placeholder: "Например: наша игра" })],
    "Сохранить", async ({ name }) => {
      const theme = themeFrom(name, { node: sample("shape"), edge: sample("connector"), group: sample("diagram") });
      await call("kit_save", { kind: "theme", name, content: theme });
      this.change({ theme: JSON.stringify(theme) });
      toast("Оформление сохранено, оно есть у всех ваших схем");
    });
  }

  whole(node) {
    const { screen, store, diagram } = this;
    openMenu(node, [
      { name: "scheme-replace", icon: "edit", label: "Заменить другим текстом", run: () => this.replace() },
      { name: "scheme-copy", icon: "copy", label: "Сделать копию", run: () => {
        screen.tools.select([diagram.id], { isAlone: true });
        screen.tools.duplicate({ shift: Math.round(diagram.height + 60) });
      } },
      { name: "scheme-file", icon: "download", label: "Текст файлом",
        run: () => saveFile(`${diagram.text || "схема"}.${ENDING[diagram.scriptKind] || "txt"}`,
        new Blob([this.boardText()], { type: "text/plain" })) },
      scriptOf(diagram) ? { name: "scheme-free", icon: "ungroup", label: "Отвязать от текста", run: () => {
        store.edit(freeScheme(diagram, store.objects));
        toast("Теперь это обычные фигуры в рамке схемы", { action: "Вернуть", onAction: () => store.undo() });
      } } : null,
    ]);
  }

  replace() {
    const area = element("textarea", { name: "text", rows: 10, required: true, spellcheck: "false", "aria-label": "Новый текст" });
    formDialog("Другой текст этой схемы", [area], "Заменить", ({ text }) => {
      const { changes } = changeScheme(this.diagram, this.store.objects, { script: text, isLaid: true, isStrict: true });
      this.store.edit(changes);
      this.synced = this.boardText();
      this.field.value = this.synced;
      this.fill();
    });
  }

  fill() {
    const { diagram } = this;
    if (!diagram) {
      return;
    }
    this.shownState = this.state();
    const isLinked = !!scriptOf(diagram);
    const isWrapped = localStorage.getItem("boards.scriptwrap") === "on";
    this.field.area.readOnly = !this.canEdit;
    this.field.wrap(isWrapped);
    const bar = element("div", { class: "scriptbar" }, this.said, iconButton("rows", "Переносить длинные строки", event => {
      const isOn = localStorage.getItem("boards.scriptwrap") !== "on";
      localStorage.setItem("boards.scriptwrap", isOn ? "on" : "off");
      this.field.wrap(isOn);
      event.currentTarget.setAttribute("aria-pressed", String(isOn));
    }, { "data-action": "script-wrap", "aria-pressed": String(isWrapped) }), this.canEdit ? iconButton("more", "Ещё",
      event => this.whole(event.currentTarget), { "data-action": "scheme-more" }) : null);
    const isTyping = document.activeElement === this.field.area;
    if (!this.box.contains(this.field.node)) {
      this.tail = element("div", { class: "stack" });
      this.head = element("div");
      this.box.replaceChildren(this.head, this.field.node, this.tail);
    }
    this.field.node.hidden = !isLinked;
    this.head.replaceChildren(bar);
    this.tail.replaceChildren(...(this.canEdit ? [...(isLinked ? this.order() : []), this.themes()] : []));
    isTyping && this.field.area.focus();
    this.sayKind();
  }
}

// The sheet of the text that is on the board now: its rows are the rows of the field.
function sheetOfText(panel) {
  const { diagram, synced } = panel;
  if (panel.sheetText !== synced) {
    panel.sheetText = synced;
    panel.sheet = sheetNow({ ...diagram, script: synced });
  }
  return panel.sheet;
}

function themeButton(name, { label, node }, isOn, run) {
  const face = element("i", { class: "themeface" });
  const own = color => (String(color || "").startsWith("#") ? color : "#ffffff");
  face.style.background = own(node.color);
  face.style.borderColor = String(node.strokeColor || "").startsWith("#") ? node.strokeColor : "#868e96";
  return element("button", { type: "button", class: "themepick", "data-theme-name": name, "aria-pressed": String(isOn), onclick: run },
    face, label);
}
