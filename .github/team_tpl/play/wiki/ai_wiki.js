// The common assistant of the studio inside the documents (SK-02): the panel at the side, what is open and picked here, how a change is
// taken back.
// The panel itself is Tools/ServiceKit/page/assistant_panel.mjs; the service part is Tools/Wiki/core/ai_wiki.mjs.
import { call, readToken, serviceAddress } from "./api.js";
import { button, iconButton, make, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { actions, addressOf, findPages, folderOf, go, isPhone, parts, problemText, state } from "./state.js";

const SCREENS = ["talk", "talks", "shared", "memory", "skills", "mates", "mate", "runs", "run", "timers", "meetings", "sound", "usage",
  "owner", "log", "servers"];
const SELECTION_LETTERS = 12000;
const ASKED_PARTS = { shared: "id", mate: "id", run: "id", sound: "id", talk: "talk" };
let panel = null;
let picked = { path: "", text: "" };
let lastRow = null;

// ---------------- what the person looks at ----------------
const screenOf = () => (state.screen?.editor ? state.screen : null);

function readPicked() {
  const screen = screenOf();
  if (!screen) {
    return "";
  }
  const chosen = screen.selection.selected();
  return (chosen.length ? screen.editor.markdownOf(chosen) : picked.path === screen.page.path ? picked.text : "").slice(0,
    SELECTION_LETTERS);
}

function place() {
  if (state.page && screenOf()) {
    return { kind: "page", id: state.page.path, title: state.page.title, picked: readPicked() };
  }
  const person = location.hash.match(/^#\/person\/([^/]+)/);
  return state.folder ? { kind: "folder", id: state.folder, title: state.folder.split("/").at(-1) }
    : person ? { kind: "person", id: decodeURIComponent(person[1]),
      title: state.people.find(entry => entry.id === decodeURIComponent(person[1]))?.name || "Человек" } : null;
}

// The words chosen on the page are remembered: a press into the panel takes the selection away.
function noteSelection() {
  const selection = getSelection();
  const holder = selection.anchorNode?.parentElement?.closest(".page");
  if (holder && screenOf()) {
    picked = { path: state.page.path, text: selection.toString().trim() };
    lastRow = screenOf().editor.activeRow() || lastRow;
  }
}

// ---------------- the way back ----------------
const TEXT_OPERATIONS = ["edit", "append", "block_add", "block_set", "block_move", "tick", "row_add", "row_set", "rows_set", "row_delete",
  "rows_delete", "row_from_template", "table_make",
  "table_define", "column_add", "column_set", "column_remove", "view_add", "view_set", "view_remove", "page_set", "block_remove",
    "calendar_row_set", "calendar_task_set"];
async function textBack({ path }) {
  const { rev } = path ? await call("outline", { path }) : {};
  return answer => (answer.rev && answer.rev !== rev ? [{ operation: "page_back",
    arguments: { path: answer.path || path, rev: answer.rev - 1, base: answer.rev } }] : []);
}
const removePage = async () => answer => [{ operation: "trash", arguments: { path: answer.path } }];
const EVENT_FIELDS = ["title", "start", "end", "all_day", "body", "place", "is_free", "colour", "rule"];

const BACK = {
  ...Object.fromEntries(TEXT_OPERATIONS.map(name => [name, textBack])),
  create: removePage, duplicate: removePage,
  comment: async () => answer => [{ operation: "comment_delete", arguments: { id: answer.id } }],
  suggest: async () => answer => [{ operation: "suggestion_decide", arguments: { id: answer.id, accept: false } }],
  move: async ({ path }) => answer => [{ operation: "move", arguments: { path: answer.path, to: path } }],
  trash: async ({ path }) => () => [{ operation: "restore", arguments: { path } }],
  favourite: async ({ path, on }) => () => [{ operation: "favourite", arguments: { path, on: !on } }],
  calendar_add: async () => answer => [{ operation: "calendar_remove", arguments: { id: answer.id } }],
  async calendar_change({ id, key, scope }) {
    const { event } = await call("calendar_event", { id, ...(key ? { key } : {}) });
    const before = Object.fromEntries(EVENT_FIELDS.filter(name => event[name] !== undefined && event[name] !== null).map(name => [name,
      event[name]]));
    return () => [{ operation: "calendar_change", arguments: { id, ...(key ? { key } : {}), ...(scope ? { scope } : {}), ...before } }];
  },
  inbox_set: async given => () => [{ operation: "inbox_set",
    arguments: { ...given, ...(given.seen === undefined ? {} : { seen: !given.seen }),
    ...(given.archived === undefined ? {} : { archived: !given.archived }) } }],
};

const TITLES = { edit: "Поменять слова", append: "Дописать", create: "Новая страница", comment: "Комментарий", suggest: "Предложить правку",
  tracker_add: "Запись в трекере",
  row_add: "Новая строка таблицы", row_set: "Поменять строку", rows_set: "Поменять строки", trash: "Убрать страницу в корзину",
    move: "Перенести страницу", calendar_add: "Новая встреча" };
const LABELS = { path: "страница", text: "текст", old: "было", new: "станет", to: "куда", name: "таблица", values: "значения" };

// ---------------- papers ----------------
async function savePaperAs(kind, title, markdown) {
  const { saveAnswer } = await import("./ai_papers.js");
  await saveAnswer(kind, title, markdown);
}
const papers = Object.fromEntries([["Word", "docx"], ["PDF", "pdf"], ["Презентация PowerPoint", "pptx"]].map(([label, kind]) =>
  [label, (title, text) => savePaperAs(kind, title, text)]));

// ---------------- where to look, what to bring ----------------
async function pick(query) {
  const words = query.trim().toLowerCase();
  const people = state.people.filter(person => person.name.toLowerCase().includes(words)).slice(0, 3)
    .map(person => ({ kind: "person", id: person.id, title: `${person.name}, человек` }));
  const folders = state.folders.filter(folder => (folder.name || folder.path).toLowerCase().includes(words)).slice(0, 3)
    .map(folder => ({ kind: "folder", id: folder.path, title: `Папка ${folder.name || folder.path}` }));
  return [...(await findPages(query)).map(page => ({ kind: "page", id: page.path, title: page.title })), ...folders, ...people];
}
// The folder of the open page and every folder above it.
function scopes(at) {
  const folder = at?.kind === "folder" ? at.id : at?.kind === "page" ? folderOf(at.id) : "";
  const parts = folder.split("/").filter(Boolean);
  return parts.map((part, index) => [`folder:${parts.slice(0, index + 1).join("/")}`, `в папке «${part}»`]).reverse();
}
const placeTitle = key => key.replace(/^(page|folder):/, "").split("/").at(-1).replace(/\.md$/i, "");

// A sheet with its numbers, a scan as the pictures of its pages. Everything else is read by the common reader of words.
const MOST_ROWS = 2000;
async function readFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.(xlsx|xlsm|ods)$/i.test(file.name)) {
    const [{ readSheets }, { createGuard }] = await Promise.all([import("./sheets.js"), import("./unpack.js")]);
    const sheets = await readSheets(file.name, bytes, createGuard());
    return { text: sheets.map(({ name, rows }) => `Лист «${name}»\n${rows.slice(0, MOST_ROWS).map(row => row.join(" | ")).join("\n")}`)
      .join("\n\n") };
  }
  if (/\.pdf$/i.test(file.name)) {
    const { wordsOfFile } = await import("./ai_filewords.mjs");
    const text = await wordsOfFile(bytes, "application/pdf");
    const { picturesOfPdf } = await import("./ai_scan.js");
    return text?.trim() ? { text } : { pictures: await picturesOfPdf(bytes) };
  }
  return null;
}

// A long answer becomes a page: the numbers of its sources lead to the places they came from.
async function keepAnswer(title, text, sources = []) {
  const folder = state.page ? folderOf(state.page.path) : state.folder || "StudioDocs";
  const clean = title.replace(/[\\/:*?"<>|#[\]\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Ответ Мурки";
  const linkOf = ({ title: words, link }) => {
    const page = link.match(/^#\/page\/([^/]+\.md)(?:\/(.*))?$/i);
    const label = words.replace(/[[\]|]/g, " ").trim();
    return page ? `[[${decodeURIComponent(page[1])}${page[2] ? `#${decodeURIComponent(page[2])}` : ""}|${label}]]`
      : `[${label}](${link.startsWith("#") ? addressOf(link) : link})`;
  };
  const list = sources.length ? `\n\n## Источники\n\n${sources.map((source, index) => `${index + 1}. ${linkOf(source)}`).join("\n")}\n`
    : "\n";
  let made = null;
  for (let number = 1; !made && number < 20; number++) {
    made = await call("create", { path: `${folder}/${clean}${number > 1 ? ` ${number}` : ""}.md`,
      text: `# ${clean}\n\n${text.replace(/^# .*\n+/, "")}${list}` })
      .catch(error => (error.status === 409 ? null : Promise.reject(error)));
  }
  actions.loadSide();
  openLink(pageAddress(made.path));
}

// ---------------- helpers of this page, in «Доступ» ----------------
export async function drawMates(page, box) {
  const { mates } = await call("ai_mates", {}).catch(() => ({ mates: [] }));
  const above = [`page:${page.path}`, ...scopes({ kind: "page", id: page.path }).map(([key]) => key)];
  const levelOf = mate => {
    const near = above.find(key => mate.only.includes(key) || mate.looks.includes(key));
    return near ? mate.looks.includes(near) ? "только читает" : "читает и меняет"
      : mate.only.length ? "" : mate.looks.length ? "читает и меняет" : "";
  };
  const known = mates.map(mate => ({ mate, level: levelOf(mate) })).filter(entry => entry.level);
  box.hidden = !known.length;
  box.replaceChildren(make("h3", { text: "Помощники" }),
    ...known.map(({ mate, level }) => make("div", { class: "share-row", data: { mate: mate.id } },
    make("span", { text: `${mate.look} ${mate.name}: ${level}` }), mate.level === "ask" ? null : button("Изменить", () => {
      box.closest("dialog")?.close();
      openAssistant({ screen: "mate", id: mate.id });
    }, { class: "quiet small" }))), make("p", { class: "soft", text: "Помощник видит и меняет не больше, чем может его хозяин." }));
}

// ---------------- the panel ----------------
function openLink(link) {
  if (isPhone()) {
    panel.close();
  }
  if (link.startsWith("../")) {
    location.assign(link);
  } else {
    go(link.replace(/^#?/, "#"));
  }
}

function insert(text) {
  const screen = screenOf();
  if (!screen?.editor.root.querySelector("[contenteditable=true]")) {
    return false;
  }
  const { editor } = screen;
  const rows = editor.allRows();
  const row = rows.includes(lastRow) ? lastRow : editor.shownRows().at(-1);
  editor.remember();
  editor.addMarkdown(row, text);
  editor.changed();
  return true;
}

async function takePicture({ data, name, type }) {
  const path = state.page?.path;
  const { uploadFile } = await import("./uploads.js");
  const bytes = Uint8Array.from(atob(data), letter => letter.charCodeAt(0));
  const saved = await uploadFile(path, new File([bytes], name, { type }), state.page.images);
  insert(saved.block) || toast("Эту страницу вам менять нельзя");
}

// Words typed a second ago are saved before the assistant reads the page.
async function callSettled(operation, given) {
  if (["ai_say", "ai_run"].includes(operation)) {
    await state.screen?.save?.().catch(() => {});
  }
  return call(operation, given);
}

async function makePanel() {
  const [{ createAssistantPanel }, { openRoom }] = await Promise.all([import("./assistant_panel.mjs"), import("./live.mjs")]);
  return createAssistantPanel({
    call: callSettled, openRoom, api: serviceAddress(), token: readToken, person: state.me.person, place, openLink, insert, takePicture,
      papers, back: BACK,
    pick, scopes, placeTitle, keepAnswer, readFile,
    groups: () => state.groups.map(({ id, name }) => ({ id: String(id), name })),
    extraMenu: () => [["Свои источники ответов", async () => (await import("./ai_sources.js")).sourcesDialog()]],
    people: () => state.people.map(({ id, name }) => ({ id, name })),
    describe: proposal => TITLES[proposal.operation] || "", labels: LABELS,
    linkOf: (operation, given, answer) => (operation === "tracker_add" ? answer.link
      : operation.startsWith("calendar") ? `#/calendar/${String(given.start || "").slice(0, 10)}`
      : answer.path || given.path ? pageAddress(answer.path || given.path) : ""),
    thingsOf: (operation, given, answer) => [answer?.path || given.path].filter(Boolean),
    sharedLink: id => addressOf(`#/assistant/shared/${id}`), windowLink: () => addressOf("#/assistant"),
    keepSound: async id => {
      const { path, title } = await call("meeting_keep", { sound: id, with_words: true });
      actions.loadSide();
      toast(`Встреча «${title}» лежит в документах`, { label: "Открыть", run: () => go(pageAddress(path)) });
    },
    onDone: () => {
      actions.loadSide();
      state.screen?.takeNews?.({});
    },
  });
}

export async function openPanel() {
  panel ||= await makePanel();
  return panel;
}
export async function openAssistant(given = {}) {
  try {
    await openPanel();
    await panel.open(given);
  } catch (error) {
    toast(problemText(error));
  }
  return panel;
}
export const toggleAssistant = () => (panel?.isOpen ? panel.close() : openAssistant());

// "#/assistant", "#/assistant/shared/<id>", "#/assistant/run/12": from a link, a notice of the inbox, a window of its own.
export async function openAssistantRoute(value) {
  const [name, id = ""] = value.split("/");
  const screen = SCREENS.includes(name) ? name : "talk";
  await openAssistant({ screen, ...(id && ASKED_PARTS[screen]
    ? { [ASKED_PARTS[screen]]: ["mate", "run"].includes(screen) ? Number(id) : id } : {}) });
}
export const helperPlaceOf = thing => {
  const [name, id = ""] = String(thing || "").split(":");
  return `#/assistant/${name === "panel" ? id : `${name}/${id}`}`;
};

export function startAssistant() {
  if (["guest", "tester"].includes(state.me.role) || state.me.kind === "link") {
    return;
  }
  document.addEventListener("selectionchange", noteSelection);
  document.addEventListener("focusin", () => {
    lastRow = screenOf()?.editor.activeRow() || lastRow;
  });
  parts.actions.after(iconButton("murka", "Мурка (Ctrl+Shift+A)",
    toggleAssistant, { class: "assistant-open", data: { role: "assistant" } }));
  addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.code === "KeyA"
      && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      event.stopPropagation();   // Ctrl+A of the chosen blocks listens too
      toggleAssistant();
    }
  }, true);
  // A question about a recording, an answer that came while the panel was shut: the room of the person is heard from the start.
  makePanel().then(made => {
    panel ||= made;
    panel.listen();
  }).catch(() => {});
}

// ---------------- what the helper can do with the whole page ----------------
export const pageWishes = page => {
  const at = { kind: "page", id: page.path, title: page.title };
  const ask = question => () => openAssistant({ screen: "talk", place: at, question });
  return [
    { label: "Коротко о странице", icon: "text", run: ask("Расскажи кратко, о чём эта страница: главное и что из неё нужно сделать.") },
    { label: "Найти дела", icon: "check", run: ask("Выпиши из страницы дела: что, кто, к какому сроку. Предложи завести их в трекере.") },
    { label: "Предложить правки по одной", icon: "edit",
      run: ask("Прочитай страницу и предложи правки через suggest, каждую отдельно: ошибки, повторы, непонятное.") },
    { label: "Сделать показ слайдами", icon: "play",
      run: ask("Сделай из этой страницы показ слайдами: новая страница рядом, на слайд одна мысль, части разделены строкой ---.") },
    { label: "Перевести страницу", icon: "globe", run: async () => (await import("./ai_words.js")).translatePage(page) },
    { label: "Сделать умением", icon: "star", run: async () => {
      await call("ai_skill_save", { name: page.title.slice(0, 80), words: `по странице «${page.title}»`.slice(0, 300), page: page.path });
      toast("Умение готово: его берут в разговоре, в меню «Мурка» над текстом, и Мурка берёт его сама", { label: "Умения",
        run: () => openAssistant({ screen: "skills" }) });
    } },
    { label: "Взять как мои правила для Мурки", icon: "check", run: async () => {
      const { mine } = await call("ai_state", {});
      await call("ai_me", { page: page.path });
      toast("Мурка читает эту страницу перед каждым ответом вам", { label: "Вернуть", run: () => call("ai_me", { page: mine.page }) });
    } },
    { label: "Спросить своё", icon: "murka", run: () => openAssistant({ screen: "talk", place: at }) },
  ];
};
