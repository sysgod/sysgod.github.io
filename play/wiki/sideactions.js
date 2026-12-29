// Quick ways from anywhere (spec WK-06): a new table, a meeting, a page for myself, my tasks. Each opens its window or its page at once.
import { call } from "./api.js";
import { make, openDialog, toast } from "./dom.js";
import { newBaseDialog } from "./newbase.js";
import { pageAddress } from "./render.js";
import { loadSettings } from "./settings.js";
import { setArchived } from "./shelf.js";
import { panelDialog } from "./sidebar.js";
import { applyWidth } from "./sideframe.js";
import { loadSide } from "./side.js";
import { actions, folderOf, go, problemText, state } from "./state.js";
import { parseTable } from "./table.js";

const say = error => toast(problemText(error));
const placeNow = () => (state.page ? folderOf(state.page.path) : state.folder || "StudioDocs");
const WAIT_MS = 100;
const WAITS = 80;

export const makePage = async (folder, name, text) => {
  const taken = new Set((await call("tree", { folder }).catch(() => ({ pages: [] }))).pages.map(page => page.path.toLowerCase()));
  const base = name.replace(/[\\/:*?"<>|#%\r\n]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "Page";
  let path = `${folder}/${base}.md`;
  for (let number = 2; taken.has(path.toLowerCase()); number++) {
    path = `${folder}/${base}_${number}.md`;
  }
  const page = await call("create", { path, text });
  await loadSide().catch(() => {});
  go(pageAddress(page.path));
  return page;
};

const newBase = () => newBaseDialog({ onDone: raw => {
  const { name } = parseTable(raw);
  makePage(placeNow(), name || "Таблица", `# ${name || "Таблица"}\n\n${raw.trim()}\n`).catch(say);
} });

async function newMeeting() {
  go("#/calendar");
  const { cal } = await import("./calendar_state.js");
  for (let count = 0; count < WAITS && !document.querySelector("[data-role=calendar-screen]"); count++) {
    await new Promise(resolve => setTimeout(resolve, WAIT_MS));
  }
  if (document.querySelector("[data-role=calendar-screen]")) {
    cal.startDraft(cal.nextFree());
  }
}

async function newPrivate() {
  try {
    const { folder } = await call("private_place", {});
    await loadSide();
    actions.newPage(folder);
  } catch (error) {
    say(error);
  }
}

async function showTasks() {
  const list = make("div", { class: "rows" }, make("p", { class: "soft", text: "Загружаю…" }));
  const opened = openDialog("Мои задачи", make("div", { class: "dialog-body" }, list));
  list.addEventListener("click", event => event.target.closest("a") && opened.close());
  try {
    const { tasks } = await call("my_tasks", { limit: 60 });
    list.replaceChildren(
      ...(tasks.length ? tasks.map(entry => make("a", { class: `list-row ${entry.isLate ? "is-late" : ""}`, data: { task: entry.title },
      href: pageAddress(entry.path, `row:${entry.table}/${entry.title}`) }, make("b", { text: entry.title }),
    make("small",
      { text: [entry.due ? entry.due.slice(0, 10).split("-").reverse().join(".") : "", entry.status, entry.page].filter(Boolean)
        .join(" · ") })))
      : [make("p", { class: "soft", text: "Задач в таблицах на вас нет." })]));
  } catch (error) {
    opened.close();
    say(error);
  }
}

Object.assign(actions, { newBase, newMeeting, newPrivate, showTasks, panelDialog, setArchived, applyWidth, loadSettings,
  newSpace: async from => (await import("./spacewindow.js")).newSpaceDialog(from),
  openSettings: async (part = "") => (await import("./settingswindow.js")).openSettings(part) });
