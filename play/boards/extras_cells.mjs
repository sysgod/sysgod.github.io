// The look of the cells of a table: letters, upright words, colour of the lines, merged cells, equal sizes. The rules are in
// shared/cell_looks.mjs; this module only asks the hands (tools.partCells) which cells are meant and draws the panels.
import { linesOf } from "./shared/cells.mjs";
import { cellStyle, lookChange, mergeCells, rangeOf, splitCells } from "./shared/cell_looks.mjs";
import { evenLines } from "./shared/widget_table.mjs";
import { colorRow, letterRows, pick, row, title } from "./look_menus.mjs";
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";

const SCOPES = { cell: "Ячейка", row: "Строка", column: "Колонка", table: "Вся таблица" };

const chips = (entries, chosen, run) => element("div", { class: "scopes" }, Object.entries(entries).map(([name, label]) =>
  element("button", { type: "button", class: "chip", "data-scope": name, "aria-pressed": String(name === chosen),
    onclick: () => run(name) },
    label)));

// Letters of the chosen cells, of their rows or columns, or of the whole table. The panel stays open and shows the new state.
export function cellPanel(bar, id) {
  const { tools } = bar;
  let scope = tools.partCells.length ? "cell" : "table";
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    if (!object) {
      return [];
    }
    const cells = tools.partCells;
    const place = cells[0] || { key: linesOf(object, "rows")[0], name: linesOf(object, "columns")[0] };
    const spot = tools.partSpot;
    const seen = cellStyle(object, place.key, place.name);
    const isHeader = !!object.header && linesOf(object, "rows")[0] === place.key;
    const change = look => {
      // «Не жирный» in a row of titles has to be said, there nothing said means bold.
      const isPlainTitle = look.bold === null && isHeader;
      tools.editInside(object, lookChange(object, scope, cells.length ? cells : [place], isPlainTitle ? { ...look, bold: false } : look));
      refresh();
    };
    const upright = [["", "text", "Текст как обычно"], ["up", "turn_up", "Текст стоя, снизу вверх"],
      ["down", "turn_down", "Текст стоя, сверху вниз"]];
    return [
      cells.length ? chips(cells.length > 1 ? { ...SCOPES, cell: `Ячейки: ${cells.length}` } : SCOPES, scope, name => {
        scope = name;
        refresh();
      }) : null,
      row(upright.map(([turn, face, label]) => pick(`turn_${turn || "none"}`, label, icon(face), (seen.turn || "") === turn,
        () => change({ turn: turn || null })))),
      ...letterRows(bar, { type: "cell", ...seen, bold: seen.bold ?? isHeader }, change, { align: spot?.align || "left", valign: "top" }),
    ];
  };
}

export function edgePanel(bar, id) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    const change = set => {
      tools.editInside(object, set);
      refresh();
    };
    return object ? [
      title("Линии таблицы"),
      colorRow(object.strokeColor, { isStrong: true, theme, canBeNone: true, name: "edge",
        run: color => change({ strokeColor: color || null, stroke: null }) }),
      element("button", { type: "button", class: "menuitem", "data-menu": "noedge", "aria-pressed": String(object.stroke === "none"),
        onclick: () => change({ stroke: object.stroke === "none" ? null : "none" }) }, element("i"),
      element("span", {}, object.stroke === "none" ? "Показать линии" : "Без линий")),
    ] : [];
  };
}

// «Объединить» stands on the bar only when there is something to merge or to split.
export function mergeButton(bar, object) {
  const { tools } = bar;
  const cells = tools.partCells;
  if (tools.partSpot?.isMerged && cells.length <= 1) {
    return bar.button("split", "Разделить ячейки обратно", () => tools.editInside(object, splitCells(object, cells)));
  }
  return cells.length > 1 ? bar.button("merge", "Объединить ячейки", () => {
    const [first] = cells;
    tools.editInside(object, mergeCells(object, tools.partRange));
    tools.choosePart(object.id, { kind: "cell", ...first });
  }) : null;
}

// Entries of the menus «Строка» and «Колонка»: merge with the next one, sizes of all lines at once.
export function lineEntries(bar, object, kind, spot) {
  const { tools } = bar;
  const isRow = kind === "row";
  const keys = linesOf(object, isRow ? "rows" : "columns");
  const cells = rangeOf(object, spot, spot);
  const lastOfRange = cells[cells.length - 1];
  const next = keys[keys.indexOf(isRow ? lastOfRange.key : lastOfRange.name) + 1];
  const size = isRow ? spot.height : spot.width;
  const edit = set => () => tools.editInside(object, set);
  return [
    next && tools.partCells.length <= 1 ? { name: `merge_${kind}`, icon: "merge", label: isRow ? "Объединить с ячейкой ниже"
      : "Объединить с ячейкой справа", run: () => {
        const together = rangeOf(object, spot, isRow ? { ...lastOfRange, key: next } : { ...lastOfRange, name: next });
        edit(mergeCells(object, together))();
        tools.choosePart(object.id, { kind: "cell", ...together[0] });
      } } : null,
    keys.length > 1 ? { name: `${kind}s_same`, icon: "size", label: isRow ? "Все строки как эта" : "Все колонки как эта",
      run: edit(evenLines(object, kind, size)) } : null,
    keys.length > 1 ? { name: `${kind}s_even`, label: isRow ? "Все строки поровну" : "Все колонки поровну",
      run: edit(evenLines(object, kind)) } : null,
    isRow ? { name: "fixed", icon: object.fixedSize ? "" : "check", label: "Строка растёт от текста",
      run: edit({ fixedSize: object.fixedSize ? null : true }) } : null,
  ].filter(Boolean);
}
