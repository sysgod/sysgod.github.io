// Block "records": records: one set of rows with fields, shown as a table, a kanban, a time line, a matrix or a path; cards of tasks (spec
// BD-03)
import { setViewer, setWriter } from "./shared/draw_records.mjs";
import { mayBecomeData, mayBecomeRow } from "./shared/records_make.mjs";
import { anotherView, DATA_STARTS, dataFromWidget, newData, ownCopy, saveCsv } from "./data_actions.mjs";
import { dataFromFile, importRows } from "./data_files.mjs";
import { dataFocus } from "./data_focus.mjs";
import { dataHands, watchMarks } from "./data_hands.mjs";
import { fieldsWindow, lookWindow, sortWindow } from "./data_menus.mjs";
import { BoardPlace } from "./data_place.mjs";
import { isGuest } from "./api.mjs";
import { toast } from "./dom.mjs";
import { HomeData, linkElsewhere, mayEditHome } from "./home_data.mjs";
import { openRecord } from "./record_panel.mjs";
import { BoardScreen } from "./screen.mjs";
import { refreshLabel, refreshRows, TrackerWatch, trackerWindow } from "./tracker_watch.mjs";
import { isFromTracker } from "./shared/tracker_rows.mjs";
import { intoCards, manyEntries, mayBecomeCard, saveTasks, taskHands, taskTool } from "./task_hands.mjs";

const TILES = { table: "datatable", kanban: "datakanban", timeline: "datatimeline", matrix: "matrix", journey: "journey", story: "story" };

function viewEntriesOf(screen, view) {
  const place = BoardPlace.of(screen, view.id);
  const { store } = screen;
  if (place.data.isMissing) {
    return [];
  }
  return [
    ...(store.canEdit && !view.locked ? [
      { name: "data_fields", icon: "columns", label: "Поля", run: () => fieldsWindow(place) },
      { name: "data_sort", icon: "sort", label: "Порядок строк", run: () => sortWindow(place) },
      { name: "data_look", icon: "edit", label: "Настроить вид", run: () => lookWindow(place) },
      { name: "data_another", icon: "copy", label: "Ещё один вид тех же строк", run: () => anotherView(screen, view.id, view.view) },
      { name: "data_own", icon: "copy", label: "Своя копия, дальше отдельно", run: () => ownCopy(screen, view.id) },
      { name: "data_import", icon: "import", label: "Строки из файла CSV", run: () => importRows(place) },
      isFromTracker(place.data.set) ? { name: "data_refresh", icon: "undo", label: refreshLabel(place.data.set),
        run: () => refreshRows(store, place.data.set) } : null] : []),
    isGuest() || !store.canEdit ? null : { name: "data_link", icon: "link", label: "Поставить и на другую доску",
      run: () => linkElsewhere(screen, view) },
    { name: "data_csv", icon: "export", label: "Скачать CSV", run: () => saveCsv(store, view.id) },
    { name: "data_history", icon: "history", label: "Что менялось в таблице", run: async () => {
      const { openDataHistory } = await import("./data_history.mjs");
      openDataHistory(place);
    } },
  ];
}

function chosenEntries(screen, chosen) {
  const [first] = chosen;
  const { store } = screen;
  if (chosen.length === 1 && first.type === "dataview") {
    return viewEntriesOf(screen, first);
  }
  const all = test => chosen.length > 0 && chosen.every(test);
  return [
    all(mayBecomeCard) && store.canEdit ? { name: "to_task", icon: "taskcard", label: "Превратить в карточки задач",
      run: () => intoCards(screen, chosen) } : null,
    all(mayBecomeRow) && store.canEdit ? { name: "to_data", icon: "datatable", label: "Собрать в таблицу данных",
      run: () => newData(screen, "table", { things: chosen }) } : null,
    all(object => object.type === "task") ? { name: "tasks_csv", icon: "export", label: "Скачать CSV карточек",
      run: () => saveTasks(screen, chosen) } : null,
    chosen.length === 1 && mayBecomeData(first) && store.canEdit ? { name: "widget_to_data", icon: "datatable",
      label: "Сделать таблицей данных", run: () => dataFromWidget(screen, first) } : null,
  ];
}

// A row has no place on the board: whoever goes to it sees its window. Its talk goes there too.
function showThing(screen, object) {
  const id = object.type === "record" ? object.id : object.type === "comment" && object.part === "record" ? object.target : "";
  if (id) {
    openRecord(screen, id);
  }
  return !!id;
}

export const recordsBlock = {
  name: "records",
  icons: {
    dataview: "M4 5h16v14H4zM4 9.500h16M10 9.500V19M13 13h4M13 16h3",
    datatable: "M4 5h16v14H4zM4 9.500h16M10 9.500V19M13 13h4M13 16h3",
    datakanban: "M4 5h16v14H4zM9.500 5v14M14.500 5v14M6 8.500h1.500M11.500 8.500h1M16.500 8.500h1.500M6 11.500h1.500",
    datatimeline: "M4 5h16v14H4zM4 9h16M7 12h6M10 16h7",
    matrix: "M4 4h16v16H4zM12 4v16M4 12h16M7 7h2M15 15h2",
    journey: "M4 16c3 0 3-8 6-8s3 6 5 6 2-5 5-5M4 20h16",
    story: "M4 4h16v4H4zM4 11h4v4H4zM10 11h4v4h-4zM16 11h4v4h-4zM4 18h4M10 18h4",
    taskcard: "M4 5h16v14H4zM7 9h10M7 15l1.500 1.500L11 14M14 15h3",
    columns: "M4 5h16v14H4zM9.500 5v14M15 5v14",
    funnel: "M4 5h16l-6 7v6l-4 2v-8z",
    sort: "M8 5v14M8 19l-3-3M8 19l3-3M14 7h6M14 12h4M14 17h2",
    datafile: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
    trackerrows: "M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M11 6h9M11 12h9M11 18h9",
  },
  tools: { taskcard: taskTool },
  widgets: { dataview: dataHands, task: taskHands },
  focus: { dataview: { build: dataFocus } },
  insert: screen => [["Данные и задачи", [...Object.entries(DATA_STARTS).filter(([kind]) => kind !== "table").map(([kind,
    label]) => ({ name: TILES[kind], label,
    run: () => newData(screen, kind) })), { name: "datafile", label: "Данные из CSV или Excel", run: () => dataFromFile(screen) },
    { name: "trackerrows", label: "Записи трекера", run: () => trackerWindow(screen) }]]],
  objectMenu: chosenEntries,
  properties: (bar, chosen) => (chosen.length > 1 && chosen.every(object => object.type === "task" && !object.locked)
    && bar.screen.store.canEdit ? [bar.menuButton("taskcard", "Изменить все карточки", () => manyEntries(bar, chosen, () => {
      const box = bar.node.getBoundingClientRect();
      return { x: box.left, y: box.bottom + 4 };
    }))] : []),
  showThing,
  routes: [{ pattern: /^#\/(b_[0-9a-f]{12})\/row\/(o_[0-9a-f]{12})$/, open: async ([, board, id], page) => {
    const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
      document.title = `${title} · Доски`;
    } });
    await page.openScreen(screen);
    if (screen.store?.objects.has(id)) {
      openRecord(screen, id);
    } else if (screen.tools) {
      toast("Этой строки больше нет на доске");
    }
  } }],
  start(screen) {
    setViewer(screen.store.me.id);
    setWriter(view => screen.store.canEdit && mayEditHome(screen.store, view.home));
    screen.view.screen = screen;   // for the gates
    watchMarks(screen);
    screen.homeData = new HomeData(screen);
    return [screen.homeData, new TrackerWatch(screen)];
  },
};
