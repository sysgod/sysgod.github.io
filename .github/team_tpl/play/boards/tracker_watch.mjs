// Records of the studio's tracker as rows on the board (shared/tracker_rows.mjs, core/record_tracker.mjs): the window that brings them, the
// quiet refresh while somebody who may edit looks at the board, the words of the tracker when it refuses a change.
import { call, hasService, isGuest } from "./api.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { isFromTracker, isLive, readQuery, trackerAddress } from "./shared/tracker_rows.mjs";
import { nameOfRecord, VIEW_KINDS } from "./shared/records.mjs";

const REFRESH_MS = 60000;
const ARRIVES_MS = 4000;
const TYPES = [["task", "Задача"], ["change", "Правка"], ["bug", "Баг"], ["idea", "Идея"]];
const select = (name, list) => element("select", { name }, list.map(([value, label]) => element("option", { value }, label)));

// What the service has written comes with the next exchange of the page.
export async function broughtHere(store, id) {
  const until = Date.now() + ARRIVES_MS;
  store.hurry();
  while (!store.objects.has(id) && Date.now() < until) {
    await new Promise(done => setTimeout(done, 60));
  }
}

export function trackerWindow(screen) {
  const { store } = screen;
  if (isGuest()) {
    toast("Записи трекера ставят на доску люди студии", { isBad: true });
    return;
  }
  const projects = element("datalist", { id: "trackerprojects" });
  if (hasService("tracker")) {
    call("projects", {}, { service: "tracker" }).then(answer => projects.replaceChildren(...answer.projects.map(project =>
      element("option", { value: project.key }, project.title))), () => {});
  }
  formDialog("Записи трекера на доску", [
    field("Проект целиком", element("input", { name: "project", value: store.board.project || "", placeholder: "RailEmpire",
      list: "trackerprojects", autocomplete: "off" })),
    projects,
    field("Какие", select("status", [["open", "Открытые"], ["all", "Все, и закрытые"]])),
    field("Или отдельные записи", element("input", { name: "codes", placeholder: "B-12, T-30", autocomplete: "off" })),
    field("Как показать", select("view", Object.entries(VIEW_KINDS))),
    element("p", { class: "muted" }, "Правка строки меняет запись в трекере, правка в трекере приходит сюда за минуту. Названия, сроки и"
      + " имена "
      + "увидят все, кому открыта доска."),
  ], "Поставить", async ({ project, status, codes, view }) => {
    const list = codes.split(/[\s,;]+/).filter(Boolean);
    const answer = await call("data_tracker", { board: store.boardId, view, ...(list.length ? { codes: list } : { project: project.trim(),
      status }) }).catch(error => {
      // The tracker answers an agent, with the name of its operation; a person needs only the fact.
      throw error.status === 404 && !list.length && project.trim()
        ? new Error(`Проекта «${project.trim()}» в трекере нет или он вам не открыт,`
        + " или в нём нет таких записей") : error;
    });
    await broughtHere(store, answer.id);
    if (store.objects.has(answer.id)) {
      screen.tools.select([answer.id], { isAlone: true });
      screen.tools.showWhole(store.objects.get(answer.id));
    }
    toast(answer.left ? `Записей: ${answer.rows}. Ещё ${answer.left} не поместились` : `Записей: ${answer.rows}`);
  });
}

export async function refreshRows(store, set) {
  try {
    const { added, changed } = await call("data_tracker", { board: store.boardId, table: set.id });
    await store.hurry();
    toast(added || changed ? `Из трекера: новых ${added}, изменилось ${changed}` : "Всё как в трекере");
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}

// Rows of a table become records of the tracker.
export function sendRowsWindow(screen, set, ids) {
  const { store } = screen;
  const rows = ids.map(id => store.objects.get(id)).filter(row => row && !row.item);
  if (!rows.length) {
    toast("У этих строк уже есть номера в трекере");
    return;
  }
  formDialog(rows.length === 1 ? "Завести в трекере" : `Завести в трекере: ${rows.length}`, [
    element("ul", { class: "rows" }, rows.slice(0, 8).map(row => element("li", {}, nameOfRecord(row)))),
    field("Что это", select("type", TYPES)),
    field("Проект", element("input", { name: "project", value: readQuery(set.tracker).project || store.board.project || "",
      placeholder: "RailEmpire" })),
  ], "Завести", async ({ type, project }) => {
    const { made } = await call("data_to_tracker", { board: store.boardId, table: set.id, rows: rows.map(row => row.id), type,
      project: project.trim() });
    await store.hurry();
    toast(`Заведено: ${made.map(entry => entry.code).join(", ")}`);
  });
}

// The lines in the window of a row: its number, or a way to give it one; what the tracker did not accept.
export function trackerLines(screen, record, set, canEdit) {
  const lines = [];
  const hasNumber = Object.keys(set).some(name => set[name] === "code" && name.endsWith(".tracker"));
  if (record.item && !hasNumber) {
    lines.push(element("a", { class: "ghost small trackerlink", href: trackerAddress(record.item), target: "_blank",
      rel: "noopener noreferrer" }, icon("arrow_line", 16), `${record.item} в трекере`));
  } else if (!record.item && canEdit && isFromTracker(set)) {
    lines.push(element("button", { type: "button", class: "ghost small", "data-action": "row-to-tracker",
      onclick: () => sendRowsWindow(screen, set, [record.id]) }, "Завести в трекере"));
  }
  if (record.itemProblem) {
    lines.push(element("p", { class: "problem recordproblem", role: "alert" }, record.itemProblem));
  }
  return lines;
}

export class TrackerWatch {
  constructor(screen) {
    this.screen = screen;
    this.store = screen.store;
    this.told = new Map();
    const { signal } = screen.stop;
    this.store.addEventListener("objects", ({ detail }) => this.tellRefusals(detail?.ids), { signal });
    const timer = setInterval(() => this.look(), REFRESH_MS);
    signal.addEventListener("abort", () => clearInterval(timer));
    this.look();
  }

  // Tables of whole projects and of single records alike; a table that nobody shows is not asked about.
  async look() {
    const { store } = this;
    if (this.isBusy || document.hidden || !store.canEdit || isGuest()) {
      return;
    }
    const shown = new Set([...store.objects.values()].filter(object => object.type === "dataview" && !object.home)
      .map(object => object.source));
    const sets = [...store.objects.values()].filter(object => object.type === "records" && shown.has(object.id) && isFromTracker(object));
    this.isBusy = true;
    for (const set of sets) {
      // No connection or no rights: the rows stay as they are, the menu of the table says why when it is asked.
      await call("data_tracker", { board: store.boardId, table: set.id }).catch(() => null);
    }
    this.isBusy = false;
  }

  tellRefusals(ids) {
    for (const id of ids || []) {
      const { itemProblem = "" } = this.store.objects.get(id) || {};
      if (itemProblem && this.told.get(id) !== itemProblem) {
        toast(itemProblem, { isBad: true });
      }
      this.told.set(id, itemProblem);
    }
  }
}

export const refreshLabel = set => (isLive(set) ? "Обновить из трекера" : "Обновить записи трекера");
