// The bar of a chosen widget: what can be done with the chosen part of it and with the whole.
import { CHART_KINDS } from "./shared/objects.mjs";
import { cellField, linesOf, paintField, paintOf } from "./shared/cells.mjs";
import { addCard, addColumn } from "./shared/widget_kanban.mjs";
import { addBrother, addNode, foldNode, nodeOf, paintNode } from "./shared/widget_mind.mjs";
import { addLine, parseRows, pasteRows, removeLine, rowsOf, toCsv } from "./shared/widget_table.mjs";
import { addBar, addTimelineRow, barsOf, dayText, linkBars, moveBar } from "./shared/widget_timeline.mjs";
import { CODE_SIZES, LANGUAGES, layoutCode } from "./shared/widget_code.mjs";
import { sheetOf } from "./shared/cell_looks.mjs";
import { writeXlsx, XLSX_TYPE } from "./shared/xlsx.mjs";
import { moveTableLine, newLane } from "./widget_hands.mjs";
import { blockWidget } from "./blocks.mjs";
import { chartButtons } from "./extras_chart.mjs";
import { mindExtras } from "./extras_mind.mjs";
import { cellPanel, edgePanel, lineEntries, mergeButton } from "./extras_cells.mjs";
import { element, field, formDialog, openMenu, pickFiles, saveFile } from "./dom.mjs";

const DIRECTIONS = [["right", "Вправо"], ["left", "Влево"], ["both", "В обе стороны"], ["down", "Вниз"]];
const SCALES = [["day", "По дням"], ["week", "По неделям"], ["month", "По месяцам"], ["quarter", "По кварталам"],
  ["year", "По годам"]];

const checked = (isChosen, entry) => ({ icon: isChosen ? "check" : "", ...entry });

export function colorMenu(bar, current, scopes) {
  const button = element("button", { type: "button", class: "tool", title: "Цвет", "aria-label": "Цвет", "data-action": "color",
    onclick: () => {
    let [scope] = scopes;
    const row = scopes.length > 1 ? element("div", { class: "scopes" },
      scopes.map(entry => element("button", { type: "button", class: "chip",
      "data-scope": entry.name, "aria-pressed": String(entry === scope), onclick: event => {
        scope = entry;
        row.querySelectorAll(".chip").forEach(chip => chip.setAttribute("aria-pressed", String(chip === event.currentTarget)));
      } }, entry.label))) : null;
    const pick = color => {
      close();
      scope.run(color);
    };
    const close = openMenu(button, [row, bar.swatches(current, pick),
      element("button", { type: "button", class: "menuitem", "data-menu": "nocolor",
      onclick: () => pick("") }, element("i"), element("span", {}, "Без цвета"))]);
  } }, element("span", { class: "dot", style: `--swatch: ${bar.shade(current)}` }));
  return button;
}

const saveTable = async ({ screen }, object) => saveFile(`${screen.store.board.title}, таблица.xlsx`,
  new Blob([await writeXlsx([sheetOf(object)])], { type: XLSX_TYPE }));

function tableButtons(bar, object, spot) {
  const { tools, screen } = bar;
  const edit = set => tools.editInside(object, set);
  const cell = spot && [paintOf(object, spot.key, spot.name) || paintOf(object, spot.key) || paintOf(object, spot.name)];
  const line = (kind, key) => {
    const keys = linesOf(object, kind === "row" ? "rows" : "columns");
    const index = keys.indexOf(key);
    const isRow = kind === "row";
    return () => [
      { name: `${kind}_before`, icon: isRow ? "up" : "back", label: isRow ? "Вставить выше" : "Вставить слева",
        run: () => edit(addLine(object, kind, index)) },
      { name: `${kind}_after`, icon: isRow ? "down" : "next", label: isRow ? "Вставить ниже" : "Вставить справа",
        run: () => edit(addLine(object, kind, index + 1)) },
      index > 0 ? { name: `${kind}_back`, label: isRow ? "Передвинуть выше" : "Передвинуть влево",
        run: () => edit(moveTableLine(object, kind, key, -1)) } : null,
      index < keys.length - 1 ? { name: `${kind}_on`, label: isRow ? "Передвинуть ниже" : "Передвинуть вправо",
        run: () => edit(moveTableLine(object, kind, key, 1)) } : null,
      ...lineEntries(bar, object, kind, spot),
      keys.length > 1 ? { name: `${kind}_remove`, icon: "trash", label: isRow ? "Убрать строку" : "Убрать колонку", isBad: true,
        run: () => edit(removeLine(object, kind, key)) } : null,
    ];
  };
  const cells = tools.partCells;
  const paint = fieldOf => color => edit(Object.fromEntries(cells.map(entry => [fieldOf(entry), color || null])));
  return [
    spot ? colorMenu(bar, cell[0], [{ name: "cell", label: cells.length > 1 ? `Ячейки: ${cells.length}` : "Ячейка",
      run: paint(({ key, name }) => paintField(key, name)) },
      { name: "row", label: "Строка", run: paint(({ key }) => paintField(key)) },
      { name: "column", label: "Колонка", run: paint(({ name }) => paintField(name)) }]) : null,
    bar.panelButton("text", spot ? "Вид текста в ячейке" : "Вид текста в таблице", () => cellPanel(bar, object.id)),
    mergeButton(bar, object),
    spot?.style?.href ? bar.button("arrow_line", "Открыть ссылку", () => window.open(spot.style.href, "_blank", "noopener")) : null,
    spot ? bar.menuButton("row", "Строка", line("row", spot.key)) : null,
    spot ? bar.menuButton("column", "Колонка", line("column", spot.name)) : null,
    bar.button("header", object.header ? "Без строки заголовков" : "Первая строка заголовки", () => edit({ header: !object.header }),
      { "aria-pressed": String(!!object.header) }),
    bar.menuButton("chart", "График по таблице", () => Object.entries(CHART_KINDS)
      .map(([kind, label]) => ({ name: `chart_${kind}`, icon: `chart_${kind}`, label, run: () => tools.addChart(kind, object) }))),
    bar.panelButton("edges", "Цвет линий", () => edgePanel(bar, object.id)),
    bar.menuButton("export", "Таблица в файл и из файла", () => [
      { name: "xlsx_out", icon: "export", label: "Скачать Excel", run: () => saveTable(bar, object) },
      { name: "csv_out", icon: "export", label: "Скачать CSV", run: () => saveFile(`${screen.store.board.title}, таблица.csv`,
        new Blob([toCsv(rowsOf(object))], { type: "text/csv" })) },
      { name: "csv_in", icon: "import", label: spot ? "Вставить CSV с этой ячейки" : "Вставить CSV", run: async () => {
        const [file] = await pickFiles(".csv,.tsv,.txt,text/csv");
        const from = spot || { key: linesOf(object, "rows")[0], name: linesOf(object, "columns")[0] };
        if (file) {
          edit(pasteRows(object, from.key, from.name, parseRows(await file.text())));
        }
      } },
    ]),
  ];
}

function mindButtons(bar, object, spot) {
  const { tools } = bar;
  const node = spot && nodeOf(object, spot.key);
  return [
    spot && spot.key !== "root" ? colorMenu(bar, spot.color, [{ name: "branch", label: "Ветка",
      run: color => tools.editInside(object, paintNode(spot.key, color)) }]) : null,
    spot ? bar.button("child", "Ветка дальше (Tab)", () => tools.addAndType(object, addNode(object, spot.key), "node")) : null,
    spot && spot.key !== "root" ? bar.button("brother", "Ветка рядом (Enter)",
      () => tools.addAndType(object, addBrother(object, spot.key), "node"))
      : null,
    spot && spot.key !== "root" && node?.children.length ? bar.button(node.folded ? "plus" : "minus", node.folded ? "Развернуть ветку"
      : "Свернуть ветку", () => tools.editInside(object, foldNode(object, spot.key)), { "data-action": "fold" }) : null,
    spot ? bar.button("edit", "Изменить текст", () => tools.editSpot(object.id, spot)) : null,
    bar.menuButton("mindmap", "Куда растёт карта", () => DIRECTIONS.map(([direction, label]) => checked((object.direction
      || "right") === direction,
      { name: `to_${direction}`, label, run: () => tools.editInside(object, { direction }) }))),
    ...mindExtras(bar, object, spot),
  ];
}

function cardForm(tools, object, spot) {
  const value = name => object[cellField(spot.key, name)] || "";
  formDialog("Карточка", [
    field("Текст", element("textarea", { name: "text", rows: 4, maxlength: 2000, value: value("text") })),
    field("Кто делает", element("input", { name: "person", maxlength: 100, value: value("person") })),
    field("Номер в трекере", element("input", { name: "item", maxlength: 20, placeholder: "T-12", value: value("item") })),
  ], "Сохранить", given => {
    tools.editInside(tools.store.objects.get(object.id) || object, Object.fromEntries(["text", "person", "item"]
      .map(name => [cellField(spot.key, name), given[name].trim() || (name === "text" ? "" : null)])));
  });
}

function kanbanButtons(bar, object, spot) {
  const { tools, screen } = bar;
  const paint = key => color => tools.editInside(object, { [paintField(key)]: color || null });
  const column = spot?.kind === "card" ? spot.column : spot?.key || linesOf(object, "columns")[0];
  return [
    spot ? colorMenu(bar, spot.color, [{ name: "part", label: "Цвет", run: paint(spot.key) }]) : null,
    bar.button("newcard", "Новая карточка", () => tools.addAndType(object, addCard(object, column, ""), "card")),
    bar.button("column", "Новая колонка", () => tools.addAndType(object, addColumn(object, ""), "column")),
    spot?.kind === "card" ? bar.button("edit", "Карточка: текст, кто делает, номер", () => cardForm(tools, object, spot)) : null,
    spot?.kind === "column" ? bar.button("edit", "Название колонки", () => tools.editSpot(object.id, spot)) : null,
    spot?.kind === "card" && spot.item ? bar.button("task", `Открыть ${spot.item}`,
      () => screen.openLink({ type: "card", code: spot.item })) : null,
  ];
}

function barForm(tools, object, spot) {
  formDialog("Полоса плана", [
    field("Текст", element("input", { name: "text", maxlength: 2000, value: spot.text })),
    field("Первый день", element("input", { name: "start", type: "date", required: true, value: dayText(spot.bar.start) })),
    field("Последний день", element("input", { name: "end", type: "date", required: true, value: dayText(spot.bar.end) })),
  ], "Сохранить", ({ text, start, end }) => {
    if (end < start) {
      throw new Error("Последний день раньше первого");
    }
    tools.editInside(tools.store.objects.get(object.id) || object, { [cellField(spot.key, "text")]: text.trim(),
      ...moveBar(object, spot.key, { start: Date.parse(start) / 86400000, end: Date.parse(end) / 86400000 }) });
  });
}

function timelineButtons(bar, object, spot) {
  const { tools } = bar;
  const row = spot?.kind === "bar" ? spot.row : spot?.key || linesOf(object, "rows")[0];
  const bars = barsOf(object);
  const newBar = () => {
    const start = spot?.kind === "bar" ? spot.bar.end + 1 : Math.max(...bars.filter(entry => entry.row === row).map(entry => entry.end + 1),
      Math.floor(Date.now() / 86400000));
    tools.addAndType(object, addBar(object, row, { text: "", start: dayText(start), end: dayText(start + 4) }), "bar");
  };
  const others = spot?.kind === "bar" ? bars.filter(entry => entry.key !== spot.key) : [];
  return [
    spot?.kind === "bar" ? colorMenu(bar, spot.color || "blue", [{ name: "part", label: "Цвет",
      run: color => tools.editInside(object, { [paintField(spot.key)]: color || null }) }]) : null,
    bar.button("newbar", "Новая полоса", newBar),
    bar.button("row", "Новый ряд", () => tools.addAndType(object, addTimelineRow(object, ""), "row")),
    spot?.kind === "bar" ? bar.button("edit", "Текст и дни", () => barForm(tools, object, spot)) : null,
    spot?.kind === "row" ? bar.button("edit", "Название ряда", () => tools.editSpot(object.id, spot)) : null,
    others.length ? bar.menuButton("link", "Начинается после…", () => others.map(entry => checked(spot.bar.after.includes(entry.key),
      { name: "after", label: entry.text || dayText(entry.start), run: () => {
        const set = linkBars(object, entry.key, spot.key);
        if (Object.keys(set).length) {
          tools.editInside(object, set);
        } else {
          tools.emit("hint", { text: "Так получится круг: та полоса уже ждёт эту" });
        }
      } }))) : null,
    bar.menuButton("calendar", "Масштаб дней", () => SCALES.map(([scale, label]) => checked((object.scale || "week") === scale,
      { name: scale, label, run: () => tools.editInside(object, { scale }) }))),
  ];
}

function laneButtons(bar, object, spot) {
  const { tools } = bar;
  const isDown = object.direction === "down";
  return [
    spot ? colorMenu(bar, spot.color, [{ name: "part", label: "Цвет",
      run: color => tools.editInside(object, { [paintField(spot.key)]: color || null }) }])
      : null,
    bar.button("row", "Новая дорожка", () => tools.editInside(object,
      newLane(object, spot ? linesOf(object, "rows").indexOf(spot.key) + 1 : undefined))),
    spot ? bar.button("edit", "Название дорожки", () => tools.editSpot(object.id, spot)) : null,
    bar.button("lanes", isDown ? "Положить дорожки" : "Поставить дорожки",
      () => tools.editInside(object, { direction: isDown ? "right" : "down",
      width: object.height, height: object.width })),
  ];
}

function codeButtons(bar, object) {
  const { tools } = bar;
  const size = object.textSize || 14;
  // Another size of letters needs another height of the block.
  const change = set => tools.store.edit([{ id: object.id, set: { ...set, height: Math.round(layoutCode({ ...object,
    ...set }).height) } }]);
  return [
    bar.button("edit", "Писать", () => tools.edit(object.id)),
    bar.menuButton("code", "Язык", () => Object.entries(LANGUAGES).map(([language, label]) => checked((object.language || "") === language,
      { name: `language_${language}`, label, run: () => tools.change({ language: language || null }) }))),
    bar.menuButton("size", "Размер букв", () => CODE_SIZES.map(value => checked(value === size, { name: `codesize_${value}`,
      label: String(value), run: () => change({ textSize: value === 14 ? null : value }) }))),
    bar.button("numbers", object.noNumbers ? "Показать номера строк" : "Убрать номера строк", () => change({ noNumbers: object.noNumbers
      ? null
      : true }), { "aria-pressed": String(!object.noNumbers) }),
    bar.button("tag", object.noTitle ? "Показать название" : "Скрыть название", () => change({ noTitle: object.noTitle ? null : true }),
      { "data-action": "codetitle", "aria-pressed": String(!object.noTitle) }),
  ];
}

const BUTTONS = { table: tableButtons, mindmap: mindButtons, kanban: kanbanButtons, timeline: timelineButtons, lanes: laneButtons,
  chart: chartButtons, code: codeButtons };
const PART_NAME = { card: "Убрать карточку", column: "Убрать колонку", bar: "Убрать полосу", row: "Убрать ряд", node: "Убрать ветку",
  lane: "Убрать дорожку", person: "Убрать человека, подчинённые перейдут выше" };

export function widgetButtons(bar, object) {
  const spot = bar.tools.partSpot;
  return (blockWidget(object.type)?.buttons || BUTTONS[object.type])(bar, object, spot);
}

// The bin takes the chosen part; the whole widget goes through «Ещё» or when no part is chosen.
export function trashOf(bar, object) {
  const spot = bar.tools.partSpot;
  const label = spot && !(spot.kind === "node" && spot.key === "root") && PART_NAME[spot.kind];
  return label ? bar.button("trash", label, () => bar.tools.removePart()) : null;
}

