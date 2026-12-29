// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// How the page of a row looks, one arrangement for all rows of a table (spec WK-03 «Страница строки»). Shared with the page.
//   layout heading: Статус, Срок            up to 15 fields under the title
//   layout panel: Цена, Метки; closed       a panel at the side
//   layout section Деньги: Цена, Счёт       a named part with its fields
//   layout tab Задачи: relation Задачи      a tab; layout block Имя: ... is the same thing without tabs
//   layout tab План: view [[X.md#Задачи]] Доска      layout tab Ещё: fields Метки
//   layout order: Срок, Статус              the order of the fields that stand nowhere else
//   layout options: wide; noicons; nocomments; nobacklinks
import { readWords, setExtra, writeWords } from "./table.js";

export const MOST_HEADING = 15;
const MOST_PARTS = 20;
export const LAYOUT_OPTIONS = { wide: "На всю ширину", noicons: "Без значков у полей", nocomments: "Без обсуждения",
  nobacklinks: "Без обратных ссылок" };
const PART = /^(section|tab|block)\s+(.+)$/i;
const MODULE = /^(relation|view|fields)\s+(.+)$/i;
const VIEW = /^\[\[([^\]#]*)#([^\]]*)\]\]\s*(.*)$/;

const same = (first, second) => String(first).trim().toLowerCase() === String(second).trim().toLowerCase();
const listOf = text => String(text || "").split(",").map(name => name.trim()).filter(Boolean);

function readModule(text) {
  const match = String(text).match(MODULE);
  if (!match) {
    throw new Error(`Непонятный блок «${text}». Пишется так: relation Задачи, view [[Страница.md#Таблица]] Вид, fields Цена, Метки`);
  }
  const kind = match[1].toLowerCase();
  if (kind === "fields") {
    return { kind, names: listOf(match[2]) };
  }
  if (kind === "relation") {
    return { kind, column: match[2].trim() };
  }
  const goal = match[2].match(VIEW);
  if (!goal) {
    throw new Error("Вид другой базы пишется так: view [[Страница.md#Таблица]] Вид");
  }
  return { kind, path: goal[1].trim(), table: goal[2].trim(), view: goal[3].trim() };
}
export const writeModule = part => (part.kind === "fields" ? `fields ${part.names.join(", ")}` : part.kind === "relation"
  ? `relation ${part.column}`
  : `view [[${part.path}#${part.table}]]${part.view ? ` ${part.view}` : ""}`);

// { isOwn, heading, panel: { names, isClosed }, parts: [{ place: section | tab | block, name, ... }], order, options, problems }
export function readLayout(table) {
  const result = { isOwn: false, heading: [], panel: { names: [], isClosed: false }, parts: [], order: [], options: {}, problems: [] };
  for (const extra of table.extras.filter(entry => entry.kind === "layout")) {
    result.isOwn = true;
    const word = extra.name.toLowerCase();
    const part = extra.name.match(PART);
    try {
      if (word === "heading") {
        result.heading = listOf(extra.text).slice(0, MOST_HEADING);
      } else if (word === "panel") {
        const [names, ...rest] = extra.text.split(";");
        result.panel = { names: listOf(names), isClosed: rest.some(entry => same(entry, "closed")) };
      } else if (word === "order") {
        result.order = listOf(extra.text);
      } else if (word === "options") {
        result.options = readWords(extra.text);
      } else if (part) {
        const place = part[1].toLowerCase();
        result.parts.push({ place, name: part[2].trim(), ...(place === "section" ? { kind: "fields", names: listOf(extra.text) }
          : readModule(extra.text)) });
      } else {
        throw new Error(`Нет такого места «${extra.name}». Есть: heading, panel, section Имя, tab Имя, block Имя, order, options`);
      }
    } catch (error) {
      result.problems.push(error.message);
    }
  }
  return result;
}

export function checkLayout(table, extra) {
  const { problems, heading, panel, order, parts } = readLayout({ extras: [extra] });
  if (problems.length) {
    throw new Error(problems[0]);
  }
  if (same(extra.name, "heading") && listOf(extra.text).length > MOST_HEADING) {
    throw new Error(`Под заголовком помещается до ${MOST_HEADING} полей`);
  }
  if (table.extras.filter(entry => entry.kind === "layout" && PART.test(entry.name)).length > MOST_PARTS) {
    throw new Error(`Частей на странице строки больше ${MOST_PARTS}`);
  }
  return [...heading, ...panel.names, ...order, ...parts.flatMap(part => part.names || [part.column])].filter(Boolean);
}

// Fields that stand nowhere else, in their order; the first column is the title of the page.
export function restOf(table, layout) {
  const placed = [...layout.heading, ...layout.panel.names, ...layout.parts.flatMap(part => part.names || (part.kind === "relation"
    ? [part.column] : []))];
  const rest = table.columns.slice(1).filter(column => !column.isDeleted && !placed.some(name => same(name, column.name)));
  const at = column => {
    const index = layout.order.findIndex(name => same(name, column.name));
    return index < 0 ? layout.order.length + table.columns.indexOf(column) : index;
  };
  return rest.sort((first, second) => at(first) - at(second));
}

// "always", "filled" (only while there is a value) or "never": the last two wait under «Ещё».
export const seenWhen = column => (["filled", "never"].includes(column.about?.visible) ? column.about.visible : "always");

export function writeLayout(raw, table, layout) {
  const cleared = table.extras.filter(extra => extra.kind === "layout").reduce((text, extra) => setExtra(text, "layout", extra.name, null),
    raw);
  if (!layout) {
    return cleared;
  }
  const lines = [layout.heading.length ? ["heading", layout.heading.join(", ")] : null,
    layout.panel.names.length ? ["panel", `${layout.panel.names.join(", ")}${layout.panel.isClosed ? "; closed" : ""}`] : null,
    ...layout.parts.map(part => [`${part.place} ${part.name}`, part.place === "section" ? part.names.join(", ") : writeModule(part)]),
    layout.order.length ? ["order", layout.order.join(", ")] : null, Object.values(layout.options).some(Boolean) ? ["options",
      writeWords(layout.options)] : null];
  return lines.filter(Boolean).reduce((text, [name, words]) => setExtra(text, "layout", name, { kind: "layout", name, text: words }),
    cleared);
}
