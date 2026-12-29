// Diagrams and formulas on the page (spec WK-05, block B1): the picture, its text or both side by side, a large look, a formula that goes
// from the line into a block of its own and back.
import { formDialog, line } from "./asks.js";
import { button, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { drawMath } from "./math.js";
import { drawDiagram } from "./mermaid.js";
import { newRow } from "./rows.js";

const ZOOMS = [25, 50, 75, 100, 150, 200, 300, 400];
const DRAW_MS = 250;
const INLINE_FORMULA = /^\s*\$`([^`\n]+)`\$\s*$/;
const empty = (iconName, text) => make("div", { class: "widget-empty" }, icon(iconName), make("span", { text }));

function pictureOf(text) {
  try {
    const { svg, unknown } = drawDiagram(text);
    return [svg, unknown.length ? make("p", { class: "problem", text: `Не понял строку: ${unknown[0]}` }) : ""];
  } catch (error) {
    return [make("pre", { text }), make("p", { class: "soft", text: error.message })];
  }
}

// The large look: the size by buttons, by Ctrl and the wheel; the picture is pulled with the mouse.
function openLarge(text) {
  const { svg } = drawDiagram(text);
  const [wide, tall] = [Number(svg.getAttribute("width")), Number(svg.getAttribute("height"))];
  const area = make("div", { class: "diagram-large", tabindex: "0", "aria-label": "Схема крупно" }, svg);
  const shown = make("span", { class: "soft", data: { role: "zoom-now" } });
  let zoom = 100;
  const set = value => {
    zoom = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(ZOOMS[0], Math.round(value)));
    svg.setAttribute("width", wide * zoom / 100);
    svg.setAttribute("height", tall * zoom / 100);
    shown.textContent = `${zoom} %`;
  };
  const step = direction => set(direction > 0 ? ZOOMS.find(value => value > zoom)
    || zoom : [...ZOOMS].reverse().find(value => value < zoom) || zoom);
  const fit = () => set(Math.min((area.clientWidth - 24) / wide, (area.clientHeight - 24) / tall, 4) * 100);
  area.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      step(event.deltaY < 0 ? 1 : -1);
    }
  }, { passive: false });
  area.addEventListener("pointerdown", start => {
    if (start.pointerType === "touch") {
      return;
    }
    const from = { left: area.scrollLeft, top: area.scrollTop };
    area.setPointerCapture(start.pointerId);
    area.onpointermove = event => area.scrollTo(from.left - event.clientX + start.clientX, from.top - event.clientY + start.clientY);
    area.onpointerup = () => {
      area.onpointermove = null;
    };
  });
  openDialog("Схема", make("div", { class: "dialog-body" }, make("div", { class: "diagram-zoom" },
    iconButton("minus", "Мельче", () => step(-1), { data: { role: "zoom-out" } }), shown,
    iconButton("plus", "Крупнее", () => step(1), { data: { role: "zoom-in" } }),
    button("Целиком", fit, { class: "quiet small", data: { role: "zoom-fit" } })), area), { wide: true });
  fit();
}

export function drawDiagramBlock(row, host) {
  const view = row.attributes?.view || "";
  const picture = view === "code" ? null : make("div", { class: "diagram-box" }, ...pictureOf(row.value));
  const canType = !!view && host.canEdit() && !!host.changeRow;
  const code = view
    ? make(canType ? "textarea" : "pre", { class: "diagram-code raw small", spellcheck: "false", "aria-label": "Текст схемы",
    [canType ? "value" : "text"]: row.value }) : null;
  if (canType) {
    code.rows = Math.max(4, row.value.split("\n").length + 1);
    let timer = 0;
    code.addEventListener("input", () => {
      host.changeRow(row, { value: code.value });
      clearTimeout(timer);
      timer = setTimeout(() => picture?.replaceChildren(...pictureOf(row.value)), DRAW_MS);
    });
    code.addEventListener("keydown", event => event.stopPropagation());
  }
  const large = iconButton("search", "Показать крупно", () => openLarge(row.value),
    { class: "diagram-open", data: { role: "diagram-large" } });
  return make("div", { class: `diagram-view ${view === "both" ? "is-both" : ""}` }, code, picture,
    picture?.querySelector("svg") ? large : null);
}

export const drawFormula = row => (row.value.trim() ? make("div", { class: "math-box" }, drawMath(row.value, true))
  : empty("math", "Пустая формула"));

// What the menu of a block says about a diagram and a formula.
export function diagramEntries(editor, row) {
  if (row.kind === "widget" && row.name === "mermaid") {
    const now = row.attributes?.view || "";
    const set = view => {
      const { view: _, ...rest } = row.attributes || {};
      editor.view.change(row, { attributes: view ? { ...rest, view } : rest }, { isRedrawn: true });
    };
    return [["", "Показывать схему", "eye"], ["code", "Показывать текст схемы", "code"], ["both", "Схема и текст рядом", "columns"]]
      .map(([view, label, sign]) => ({ label, icon: sign, isActive: view === now, role: `diagram-${view || "picture"}`,
      run: () => set(view) }));
  }
  const isBlock = row.kind === "widget" && row.name === "math";
  const alone = row.kind === "paragraph" ? row.value.match(INLINE_FORMULA)?.[1] : "";
  if (!isBlock && !alone) {
    return [];
  }
  return [{ label: isBlock ? "Сделать формулой в строке" : "Сделать отдельной формулой", icon: "math", role: "math-turn", run() {
    const next = isBlock ? newRow({ kind: "paragraph" }, `$\`${row.value.replace(/\s+/g, " ").replace(/`/g, "'").trim()}\`$`)
      : newRow({ kind: "widget", name: "math", fence: "```", info: "math" }, alone);
    editor.remember();
    const rows = editor.allRows();
    rows.splice(rows.indexOf(row), 1, next);
    editor.arrange();
    editor.changed();
  } }];
}

// A press on a formula that stands in a line. place: { row, start, end } in letters.
export function formulaWindow(editor, place, source) {
  const field = make("input", { "aria-label": "Формула", value: source, data: { role: "formula" } });
  const preview = make("div", { class: "math-box" }, drawMath(source));
  field.addEventListener("input", () => preview.replaceChildren(drawMath(field.value)));
  const words = () => field.value.replace(/[`\n]/g, " ").trim();
  const opened = formDialog("Формула в строке", [preview, line("Формула", field)], "Готово", () => {
    editor.replaceRange(place.row, place.start, place.end, words() ? `$\`${words()}\`$` : "");
  }, { extra: button("Отдельным блоком", () => {
    if (!words()) {
      toast("Формула пустая");
      return;
    }
    opened.close();
    const { row } = place;
    editor.replaceRange(row, place.start, place.end, "");
    const next = newRow({ kind: "widget", name: "math", fence: "```", info: "math" }, words());
    const rows = editor.allRows();
    if (row.kind === "paragraph" && !row.value.trim()) {
      rows.splice(rows.indexOf(row), 1, next);
    } else {
      editor.insertAfter(row, next);
    }
    editor.arrange();
    editor.changed();
  }, { class: "quiet", icon: "math", data: { role: "formula-block" } }) });
}
