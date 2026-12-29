// "Проверено": who looked at the row and until when it holds. Only a person says so, the service leaves such a cell alone for agents.
import { formDialog, line } from "./asks.js";
import { button, icon, make } from "./dom.js";
import { dateWords } from "./render.js";
import { state } from "./state.js";
import { selectOf } from "./tablecolumns.js";
import { VERIFIED_CELL } from "./table.js";
import { studioMoment, verifiedState } from "./tabledata.js";

const TERMS = [["7", "На неделю"], ["30", "На месяц"], ["90", "На три месяца"], ["365", "На год"], ["", "Без срока"]];
const DAY_MS = 86400000;

export function showVerified(grid, cell) {
  const [, name = "", day = "", last = ""] = cell.match(VERIFIED_CELL) || [];
  if (!name) {
    return [];
  }
  const isPast = verifiedState(cell, grid.place.now) === "Истекло";
  return [make("span", { class: `verified ${isPast ? "is-past" : ""}`, title: `${name}, ${day}${last ? `, до ${last}` : ", без срока"}` },
    icon(isPast ? "warning" : "check"), isPast ? `Истекло ${dateWords(last)}` : `${name}${last ? ` до ${dateWords(last)}` : ""}`)];
}

export function editVerified(grid, row, column, cell, done) {
  const term = selectOf("На сколько", TERMS, "90");
  const save = () => {
    const now = Date.now();
    const day = studioMoment(now).slice(0, 10);
    const last = term.value ? ` → ${studioMoment(now + Number(term.value) * DAY_MS).slice(0, 10)}` : "";
    return grid.saveCell(row, column, `${state.me.name} ${day}${last}`);
  };
  const extra = cell ? button("Снять отметку", event => {
    grid.saveCell(row, column, "");
    event.currentTarget.closest("dialog").close();
  }, { class: "quiet" }) : null;
  formDialog(column.name, [make("p", { class: "soft",
    text: "Вы посмотрели эту строку, и всё в ней верно. Когда срок пройдёт, она попросит проверить её снова." }),
    line("На сколько", term)], "Проверено мной", save, { extra, onclose: done });
}
