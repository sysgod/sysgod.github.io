// The common assistant of the studio at the side of the boards (SK-02): what is open and chosen here, how an offered change lands on the
// open board as one step of the person, how it is taken back. The panel itself is ServiceKit/page/assistant_panel.mjs, the server part is
// Tools/Boards/core/ai_boards.mjs.
import { isWidget, TYPE_LABEL } from "./shared/objects.mjs";
import { allWords } from "./shared/contents.mjs";
import { describeWidget } from "./shared/widgets.mjs";
import { addressOf, call, isGuest, readToken, uploadBlob } from "./api.mjs";
import { element, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { openRoom } from "./live.mjs";
import { mayMake, pictureOf, putSteps, runSteps, settled, showMade } from "./helper_work.mjs";
import { openHow, openMade, openWishes, useHelper } from "./helper_windows.mjs";
import { many } from "./page_parts.mjs";

const SCREENS = ["talk", "talks", "shared", "memory", "skills", "mates", "mate", "runs", "run", "timers", "meetings", "sound", "usage",
  "owner", "log", "servers"];
const NAMED = { shared: "id", mate: "id", run: "id", sound: "id", talk: "talk" };
const NUMBERED = ["mate", "run"];
const PICKED_LETTERS = 14000;
const MOST_PICTURES = 4;
// Asked of the service as they are: nothing of them can be tried on a board.
const PLAIN = /^(ai_|assist|take_back|items_remove|trial_run)/;

let panel = null;
let making = null;
let screen = null;     // the open board, or null: the list, a space
let place = null;      // what is open when no board is
let person = "";       // whose page this is
const titles = new Map();
const made = new WeakMap();   // answer of an operation -> how it can be taken back

export const setScreen = next => {
  screen = next;
};
export const setPlace = next => {
  place = next;
};
export const setPerson = id => {
  person = id || person;
};

// ---------------------------------------------------------------- what the person looks at

// The chip is read by a person: how many and the words, the numbers of things are for the model alone.
function pickedTitle() {
  const { selected } = screen.tools;
  const words = selected.map(object => object.text).find(text => text) || "";
  return selected.length > 1 ? `${selected.length}${words ? `, «${words}» и другое` : ""}` : words || "1 вещь";
}

function pickedWords() {
  const { store, tools } = screen;
  const chosen = tools.selected.filter(object => object.type !== "comment");
  if (!chosen.length) {
    return "";
  }
  const pictures = chosen.filter(object => object.type === "picture" && object.file).length;
  const held = new Set(chosen.map(object => object.id));
  const all = [...chosen, ...[...store.objects.values()].filter(object => held.has(object.frame) && !held.has(object.id))];
  const words = object => (isWidget(object) ? describeWidget(object, store.objects).join("\n") : allWords(object));
  return `${many(chosen.length, "вещь", "вещи", "вещей")}${pictures ? `, картинок: ${pictures}` : ""}\n${all.map(object =>
    `[${object.id}] ${TYPE_LABEL[object.type]}: ${words(object)}`).join("\n")}`.slice(0, PICKED_LETTERS);
}

function placeNow() {
  if (!screen) {
    return place;
  }
  const picked = pickedWords();
  titles.set(`board:${screen.boardId}`, screen.store.board.title);
  return { kind: "board", id: screen.boardId, title: screen.store.board.title, ...(picked ? { picked, picked_title: pickedTitle() } : {}) };
}

// ---------------------------------------------------------------- the operations of the panel

const isHere = board => !!screen && [screen.boardId, screen.store.board.title].includes(board);

async function callHere(operation, given = {}) {
  if (operation === "ai_say" && screen && given.place?.id === screen.boardId) {
    await settled(screen);
    // The chosen pictures go as pictures: the words around them are not enough.
    const pictures = given.place.picked ? screen.tools.selected.filter(object => object.type === "picture" && object.file) : [];
    const more = await Promise.all(pictures.slice(0, MOST_PICTURES - (given.pictures?.length || 0)).map(pictureOf));
    return call(operation, more.length ? { ...given, pictures: [...(given.pictures || []), ...more] } : given);
  }
  if (PLAIN.test(operation) || !isHere(given.board) || !mayMake(screen)) {
    const answer = await call(operation, given);
    screen?.store.hurry();
    return answer;
  }
  const { board, ...wanted } = given;
  const { answers: [answer], step, ids } = await runSteps(screen, [{ operation, arguments: wanted }]);
  showMade(screen, ids);
  made.set(answer, { board: screen.boardId, step, ids });
  return answer;
}

const RETURNS = {
  board_create: (given, answer) => [{ operation: "board_trash", arguments: { board: answer.id } }],
  board_copy: (given, answer) => [{ operation: "board_trash", arguments: { board: answer.id } }],
  board_star: given => [{ operation: "board_star", arguments: { ...given, on: given.on === false } }],
};
// Every change of the open board has the same way back; the panel asks for it by the name of the operation.
const back = new Proxy({}, { get: (_, operation) => async given => answer => {
  const known = made.get(answer);
  if (known?.step) {
    const { changes, inverse } = known.step;
    return [{ operation: "take_back", arguments: { board: known.board,
      steps: changes.map(({ id, set }, index) => ({ id, set: inverse[index].set, mine: set })) } }];
  }
  if (known?.ids.length) {
    return [{ operation: "items_remove", arguments: { board: known.board, items: known.ids } }];
  }
  return RETURNS[operation]?.(given, answer) || [];
} });

const TITLES = { add_notes: "Добавить стикеры", add: "Положить на доску", edit: "Поправить", remove: "Убрать с доски",
  move: "Перенести в рамку", doc: "Документ", scheme: "Схема",
  scheme_set: "Поправить схему", process: "Процесс с дорожками", mindmap: "Карта мыслей", table: "Таблица", table_edit: "Поправить таблицу",
    kanban: "Канбан", timeline: "План по датам",
  deck: "Слайды", slide_add: "Новый слайд", prototype: "Прототип", screen_put: "Экран прототипа", widget_put: "Свой виджет",
    activity_make: "Вопрос или тест",
  notes_sort: "Разложить стикеры на группы", texts_set: "Поправить слова", comment: "Комментарий",
    offer_add: "Предложить правки обсуждениями", tracker_add: "Запись в трекере",
  board_to_chat: "Написать в чат студии", chat_say: "Написать в разговор доски", webhook_send: "Послать через вебхук",
    board_create: "Новая доска",
  space_news_add: "Новость в пространстве", tag: "Поставить метку", arrange: "Навести порядок", chain_step: "Шаг цепочки",
    connect: "Соединить" };
const LABELS = { board: "доска", notes: "стикеры", frame: "рамка", text: "текст", title: "название", object: "что", objects: "вещи",
  rows: "строки", columns: "колонки",
  screens: "экраны", slides: "слайды", groups: "группы", texts: "слова", offers: "правки", color: "цвет", hook: "вебхук" };

// An offered change is read by a person: names instead of numbers, words instead of braces.
function sayValue(value) {
  const { objects } = screen?.store || {};
  if (typeof value === "string") {
    if (/^b_[0-9a-f]{12}$/.test(value)) {
      return titles.get(`board:${value}`) || (isHere(value) ? screen.store.board.title : "другая доска");
    }
    const object = /^o_[0-9a-f]{12}$/.test(value) ? objects?.get(value) : null;
    return object ? `«${(allWords(object) || TYPE_LABEL[object.type]).slice(0, 60)}»` : "";
  }
  const words = [value].flat().map(entry => (typeof entry === "string" ? sayValue(entry) || entry : entry && typeof entry === "object"
    ? Object.values(entry).filter(part => typeof part === "string" || Array.isArray(part)).map(part => sayValue(part)
    || String(part)).filter(Boolean).join(": ") : String(entry)));
  return words.join("; ");
}

// ---------------------------------------------------------------- an answer goes onto the board

const asSticky = text => text.length < 360 && !/^\s*[#|]/m.test(text);
async function insert(text) {
  if (!screen || !mayMake(screen)) {
    return false;
  }
  await putSteps(screen, [asSticky(text) ? { operation: "add",
    arguments: { type: "sticky", text: text.replace(/\*\*|`/g, "").replace(/\s*\[\d+\]/g, ""), color: "violet",
    width: 260, height: 260 } } : { operation: "doc", arguments: { title: "Ответ Мурки", text } }], { words: "Ответ на доске" });
  return true;
}

async function keepAnswer(title, text, sources = []) {
  const list = sources.length ? `\n\n## Источники\n\n${sources.map(({ title: words, link }, index) =>
    `${index + 1}. [${words.replace(/[[\]]/g, " ")}](${new URL(link, location.href).href})`).join("\n")}` : "";
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 100) || "Ответ Мурки";
  if (screen && mayMake(screen)) {
    await putSteps(screen, [{ operation: "doc", arguments: { title: clean, text: text + list } }], { words: "Документ на доске" });
    return;
  }
  const { id } = await call("board_create", { title: clean });
  await call("doc", { board: id, title: clean, text: text + list });
  location.hash = `#/${id}`;
}

async function takePicture({ data, name, type }) {
  if (!screen || !mayMake(screen)) {
    throw new Error("Откройте доску, на которую положить картинку");
  }
  const blob = new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type });
  const { width, height } = await createImageBitmap(blob);
  // As it is, not made smaller: the mark «сделано ИИ» lies in the bytes.
  const { file } = await uploadBlob(screen.boardId, blob, name);
  await putSteps(screen, [{ operation: "add", arguments: { type: "picture", file, name, width: 480,
    height: Math.round(480 * height / width) } }], { words: "Картинка на доске" });
}

async function pick(query) {
  const [{ boards }, { spaces }] = await Promise.all([call("boards", { query }), call("spaces", {}).catch(() => ({ spaces: [] }))]);
  const words = query.toLowerCase();
  const found = [...boards.slice(0, 6).map(({ id, title }) => ({ kind: "board", id, title })),
    ...spaces.filter(space => space.title.toLowerCase().includes(words)).slice(0, 3)
    .map(({ id, title }) => ({ kind: "space", id, title: `Пространство ${title}` }))];
  found.forEach(entry => titles.set(`${entry.kind}:${entry.id}`, entry.title));
  return found;
}

function scopes(at) {
  const space = screen?.store.about?.space;
  return [...(at?.kind === "board" ? [[`board:${at.id}`, "на этой доске"]] : []),
    ...(space ? [[`space:${space.id || space}`, "в этом пространстве"]] : []),
    ...(at?.kind === "space" ? [[`space:${at.id}`, "в этом пространстве"]] : [])];
}

function openLink(link) {
  if (matchMedia("(max-width: 700px)").matches) {
    panel.close();
  }
  if (link.startsWith("../")) {
    location.assign(link);
    return;
  }
  const [, board, object] = link.match(/^#?\/(b_[0-9a-f]{12})(?:\/(o_[0-9a-f]{12}))?$/) || [];
  const here = screen && board === screen.boardId ? screen.store.objects.get(object) : null;
  if (here) {
    screen.showObject(here);
  } else {
    location.hash = link.replace(/^#?/, "#");
  }
}

// ---------------------------------------------------------------- the panel

async function readPeople() {
  const [{ people = [] }, { groups = [] }] = await Promise.all([call("people", {}, { service: "tracker" }).catch(() => ({})),
    call("groups", {}).catch(() => ({}))]);
  return { people: people.map(({ id, person, name }) => ({ id: id || person, name })),
    groups: groups.map(({ id, name }) => ({ id: String(id), name })) };
}

async function makePanel() {
  person ||= (await call("spaces", {})).me;
  const [{ createAssistantPanel }, known] = await Promise.all([import("./assistant_panel.mjs"), readPeople()]);
  return createAssistantPanel({ call: callHere, openRoom, api: addressOf("api"), token: readToken, person, place: placeNow, pick, scopes,
    openLink, insert, takePicture,
    keepAnswer, back, sayValue, labels: LABELS, describe: ({ operation }) => TITLES[operation] || "", people: () => known.people,
      groups: () => known.groups,
    placeTitle: key => titles.get(key) || key.replace(/^\w+:/, ""),
    thingsOf: (operation, given, answer) => [answer?.board || given.board || answer?.id].filter(Boolean),
    linkOf: (operation, given, answer) => (operation === "tracker_add" ? answer.link : operation === "board_create"
      ? `#/${answer.id}` : answer?.board && answer.id
      ? `#/${answer.board}/${answer.id}` : given.board && /^b_/.test(given.board) && !isHere(given.board) ? `#/${given.board}` : ""),
    sharedLink: id => `${location.origin}${location.pathname}#/assistant/shared/${id}`,
      windowLink: () => `${location.origin}${location.pathname}#/assistant`,
    extraMenu: () => [["Готовые просьбы", () => openWishes(screen)], ["Как это сделать на досках", () => openHow({ screen, person })],
      ...(screen ? [["Что здесь сделала Мурка", () => openMade(screen)]] : [])],
    onOpen: isOpen => document.documentElement.classList.toggle("has-helper", isOpen), onDone: () => screen?.store.hurry() });
}

export async function helperPanel() {
  making ||= makePanel();
  panel ||= await making.catch(error => {
    making = null;
    throw error;
  });
  return panel;
}

export async function openHelper(given = {}) {
  try {
    await helperPanel();
    await panel.open(given);
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}
useHelper(openHelper);
export const toggleHelper = () => (panel?.isOpen ? panel.close() : openHelper());

// "#/assistant", "#/assistant/run/12", "#/assistant/shared/<id>": from a link, a notice, a window of its own.
export function openAddress(words) {
  const [name, id = ""] = words.split("/");
  const wanted = SCREENS.includes(name) ? name : "talk";
  return openHelper({ screen: wanted, ...(id && NAMED[wanted] ? { [NAMED[wanted]]: NUMBERED.includes(wanted) ? Number(id) : id } : {}) });
}

// A question about a recording, an answer that came while the panel was shut: the room of the person is heard from the start.
export const listen = () => helperPanel().then(ready => ready.listen()).catch(() => {});

export const helperOpener = (more = {}) => (isGuest()
  ? null : element("button", { type: "button", class: "tool helpertool", title: "Мурка (Ctrl + Shift + A)",
  "aria-label": "Мурка", "data-action": "assistant", onclick: () => toggleHelper(), ...more }, icon("helper")));
