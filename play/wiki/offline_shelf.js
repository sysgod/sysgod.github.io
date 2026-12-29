// The wiki as an application and without a network: pages kept on this device, pages made and changed meanwhile, a newer version of the page.
// How things are kept: Tools/ServiceKit/page/offline.mjs. Gate: Tools/Wiki/test/offline_page_gate.mjs
//   record "page:<path>" = the answer of `open`, "file:<number>" = a picture, "pick:<path>" = { nested }: what a person has asked to keep
import { call, fetchFile, loginMark, readPlace, remember, shelfWays } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { manyDesks } from "./manydesks.js";
import { install, installHint, isInstalled, startApp } from "./install.mjs";
import { openOffline } from "./offline.mjs";
import { dropDraft, listDrafts, readDraft } from "./saving.js";
import { actions, folderOf, go, nestOf, parts, problemText, state } from "./state.js";
import { pageAddress } from "./render.js";

const OWNER = "wiki_shelf_owner";
const FIRST_LOOK_MS = 12000;
const AGAIN_MS = 30 * 60000;
const NESTED_MOST = 200;
const FAVOURITES_MOST = 30;
const FILE_MOST = 8 * 1024 * 1024;
const GONE = new Set([403, 404, 410]);
const NEEDS_NET = ".embed, video, audio";
const device = { canInstall: false, reload: null, waiting: [], isSending: null };

// ---------------- the shelf of this person ----------------
let shelf = null;
let shelfOwner = null;
function readOwner() {
  try {
    const { mark, person } = JSON.parse(localStorage.getItem(OWNER));
    return mark === loginMark() ? `${readPlace()}:${person}` : "";
  } catch {
    return "";
  }
}
async function openShelf() {
  const owner = readOwner();
  if (!owner) {
    return null;
  }
  if (shelfOwner !== owner) {
    shelfOwner = owner;
    shelf = openOffline({ service: "wiki", owner }).catch(error => {
      console.warn("offline", error.message);   // a private window may give no place: the wiki works as before
      return null;
    });
  }
  return shelf;
}
const quietly = work => work.catch(error => console.warn("offline", error.message));

// The first page after a sign-in comes before the wiki has said whose it is: it waits here for a moment.
const early = new Map();
shelfWays.keep = (name, data) => quietly((async () => {
  if (data instanceof Blob && data.size > FILE_MOST) {
    return;
  }
  if (!readOwner()) {
    early.set(name, data);
    return;
  }
  await (await openShelf())?.keep(name, data, { title: data.title || "" });
})());
shelfWays.read = async name => (await openShelf())?.read(name) || null;
shelfWays.lost = (operation, { path }) => operation === "open" && quietly((async () => (await openShelf())?.drop(`page:${path}`))());

// ---------------- pages made without a network ----------------
async function readWaiting() {
  device.waiting = await (await openShelf())?.waiting() || [];
}
const isWaiting = path => device.waiting.some(row => row.body.path === path && !row.problem);

// A page that waits must stand on the service before anything else is asked about it.
shelfWays.before = async (operation, { path }) => {
  if (operation !== "create" && path && isWaiting(path)) {
    await sendWaiting();
  }
};

shelfWays.instead = async (operation, given, requestKey) => {
  const opened = operation === "create" ? await openShelf() : null;
  if (!opened || device.isSending) {
    return null;
  }
  const { path, title = path } = given;
  const page = { path, title, folder: folderOf(path), rev: 1, text: `# ${title}\n\n`, author: state.me?.name || "", updated: Date.now(), links: {}, images: {},
    comments: [], suggestions: [], backlinks: [], children: [], marks: [], level: "full", can_edit: true, can_comment: true };
  await opened.keep(`page:${path}`, page, { title });
  await opened.put("create", { path, text: page.text }, `Новая страница «${title}»`, requestKey);
  await readWaiting();
  toast("Нет связи. Страница пока на этом устройстве, на сервер уйдёт сама");
  return page;
};

const sendRow = async (operation, body, requestKey) => {
  const answer = await call(operation, { ...body, text: readDraft(body.path)?.text ?? body.text }, requestKey);
  if (state.page?.path !== body.path) {
    dropDraft(body.path);
  }
  return answer;
};

export function sendWaiting() {
  device.isSending ||= (async () => {
    const opened = await openShelf();
    const { sent = [], refused = [] } = await opened?.send(sendRow) || {};
    await readWaiting();
    if (sent.length) {
      toast(sent.length === 1 ? `Отправлено: ${sent[0].words}` : `Отправлено страниц: ${sent.length}`);
      actions.loadSide();
    }
    if (refused.length) {
      toast(`Не принято: ${refused[0].words}. ${refused[0].problem}`, { label: "Посмотреть", run: openDevice });
    }
  })().finally(() => {
    device.isSending = null;
  });
  return device.isSending;
}

// Changes of a page that was closed before the network came back. When somebody has changed it meanwhile, the page itself asks which words stay.
async function sendDrafts() {
  let left = "";
  for (const path of listDrafts().filter(name => name !== state.page?.path && !isWaiting(name))) {
    const draft = readDraft(path);
    const base = draft?.rev ?? (typeof draft?.base === "number" ? draft.base : 0);
    const now = base ? await call("open", { path, known: base }) : null;
    if (now?.same) {
      await call("write", { path, base, text: draft.text, auto: true });
      dropDraft(path);
    } else {
      left ||= path;
    }
  }
  if (left) {
    toast("Правки без связи ждут вашего решения", { label: "Открыть", run: () => go(pageAddress(left)) });
  }
}

// ---------------- pages a person has picked ----------------
async function nestedPages(path) {
  const found = [];
  const folders = [nestOf(path)];
  while (folders.length && found.length < NESTED_MOST) {
    const folder = folders.shift();
    const inside = await call("tree", { folder });
    remember(`folder:${folder}`, inside);
    found.push(...inside.pages.map(page => page.path));
    folders.push(...inside.folders.map(folder => folder.path));
  }
  return found.slice(0, NESTED_MOST);
}

async function keepPage(opened, path, reason) {
  const name = `page:${path}`;
  const kept = await opened.read(name);
  let page;
  try {
    page = await call("open", { path, ...(kept ? { known: kept.data.rev } : {}) });
  } catch (error) {
    if (GONE.has(error.status)) {
      await opened.drop(name);
      return;
    }
    throw error;
  }
  await opened.keep(name, page.same ? { ...page, text: kept.data.text } : page, { title: page.title, reason });
  for (const id of Object.values(page.images || {})) {
    const known = await opened.read(`file:${id}`);
    const picture = known?.data || await fetchFile(id).catch(() => null);
    if (picture && picture.size <= FILE_MOST && known?.reason !== "picked") {
      await opened.keep(`file:${id}`, picture, { title: page.title, reason });
    }
  }
}

// Everything picked is brought up to date; what is not picked any more becomes an ordinary recent page.
async function refreshPicked() {
  const opened = await openShelf();
  if (!opened) {
    return;
  }
  const list = await opened.list();
  const wanted = new Set();
  for (const { key } of list.filter(row => row.key.startsWith("pick:"))) {
    const path = key.slice(5);
    wanted.add(path);
    if ((await opened.read(key)).data.nested) {
      (await nestedPages(path)).forEach(inside => wanted.add(inside));
    }
  }
  const files = new Set();
  for (const path of wanted) {
    await keepPage(opened, path, "picked");
    Object.values((await opened.read(`page:${path}`))?.data.images || {}).forEach(id => files.add(`file:${id}`));
  }
  const isWanted = key => key.startsWith("pick:") || files.has(key) || wanted.has(key.slice(5));
  for (const { key } of list.filter(row => row.reason === "picked" && !isWanted(row.key))) {
    await opened.unpick(key);
  }
}

async function keepFavourites() {
  const opened = await openShelf();
  if (!opened || navigator.connection?.saveData) {
    return;
  }
  const known = new Set((await opened.list()).map(row => row.key));
  for (const { path } of state.favourites.filter(page => !known.has(`page:${page.path}`)).slice(0, FAVOURITES_MOST)) {
    await keepPage(opened, path, "auto");
  }
}

export async function pickDialog(page) {
  const opened = await openShelf();
  if (!opened) {
    toast("Этот браузер не даёт хранить страницы. Обычно так в приватном окне");
    return;
  }
  const picked = await opened.read(`pick:${page.path}`);
  const isOn = make("input", { type: "checkbox", checked: !!picked, data: { role: "keep-page" } });
  const nested = make("input", { type: "checkbox", checked: picked ? !!picked.data.nested : true, data: { role: "keep-nested" } });
  const save = make("button", { type: "submit", class: "primary", text: "Готово" });
  const window_ = openDialog("Читать без интернета", make("form", { class: "dialog-body", onsubmit: async event => {
    event.preventDefault();
    save.disabled = true;
    save.textContent = "Сохраняю…";
    await (isOn.checked ? opened.keep(`pick:${page.path}`, { nested: nested.checked }, { title: page.title, reason: "picked" }) : opened.drop(`pick:${page.path}`));
    await refreshPicked().then(() => toast(isOn.checked ? "Сохранено на этом устройстве" : "Больше не хранится специально"),
      error => toast(problemText(error)));
    window_.close();
  } }, make("label", { class: "scope" }, isOn, make("span", { text: "Хранить эту страницу на устройстве, вместе с таблицами и картинками" })),
  make("label", { class: "scope" }, nested, make("span", { text: "И все страницы внутри неё" })),
  make("p", { class: "soft", text: "Недавние и избранные страницы сохраняются и без этого." }), make("div", { class: "actions" }, save)));
}

// ---------------- «На этом устройстве» ----------------
const sizeWords = bytes => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / 1048576).toFixed(1).replace(".", ",")} МБ`);

function appPart() {
  if (isInstalled()) {
    return make("p", { class: "soft", text: "Открыто как приложение. Чтобы вики запускалась вместе с компьютером: меню окна, «Настройки приложения», «Запускать при входе»." });
  }
  return device.canInstall ? button("Установить как приложение", async () => {
    device.canInstall = !await install();
  }, { class: "primary", icon: "plus", data: { role: "install" } })
    : make("p", { class: "soft", text: installHint() || "Чтобы открывать вики своим окном: меню браузера, «Установить» или «Добавить на главный экран»." });
}

export async function openDevice() {
  const box = make("div", { class: "dialog-body", data: { role: "device" } });
  openDialog("На этом устройстве", box, { wide: true });
  const draw = async () => {
    const opened = await openShelf();
    await readWaiting();
    const list = opened ? await opened.list() : [];
    const pages = list.filter(row => row.key.startsWith("page:"));
    const { used } = opened ? await opened.room() : { used: 0 };
    const waiting = device.waiting.map(row => make("div", { class: "share-row", data: { waiting: row.body.path } },
      make("span", {}, make("b", { text: row.words }), " ", make("small", { class: row.problem ? "problem" : "soft", text: row.problem || "уйдёт сама" })),
      row.problem ? button("Ещё раз", async () => {
        await opened.again(row.id);
        await sendWaiting();
        draw();
      }, { class: "quiet small" }) : null,
      button("Убрать", async () => {
        if (await confirmDialog("Убрать страницу?", "Она есть только на этом устройстве.", "Убрать", { danger: true })) {
          await opened.remove(row.id);
          await opened.drop(`page:${row.body.path}`);
          dropDraft(row.body.path);
          draw();
        }
      }, { class: "quiet small", icon: "trash" })));
    box.replaceChildren(...[appPart(), state.me?.role === "owner" ? manyDesks() : null, waiting.length ? make("h3", { text: "Написано без интернета" }) : null, ...waiting,
      make("h3", { text: pages.length ? `Страницы: ${pages.length}, место ${sizeWords(used)}` : "Сохранённых страниц нет" }),
      ...pages.map(row => make("div", { class: "kept-row", data: { kept: row.key.slice(5) } },
        make("a", { href: pageAddress(row.key.slice(5)), text: row.title || row.key.slice(5) }),
        make("small", { class: "soft", text: `${row.reason === "picked" ? "выбрана, " : ""}${sizeWords(row.bytes)}` }),
        iconButton("close", "Убрать с устройства", async () => {
          await opened.drop(`pick:${row.key.slice(5)}`);
          await opened.drop(row.key);
          draw();
        }))),
      pages.length ? button("Убрать всё", async () => {
        await opened.dropAll();
        draw();
      }, { class: "quiet", icon: "trash", data: { role: "drop-all" } }) : null].filter(Boolean));
  };
  await draw();
}

// ---------------- blocks that live on other sites ----------------
function markBlocks() {
  parts.view?.querySelectorAll(".needs-net").forEach(note => state.offlineSince || note.remove());
  if (state.offlineSince) {
    parts.view?.querySelectorAll(NEEDS_NET).forEach(element => {
      if (!element.previousElementSibling?.classList.contains("needs-net")) {
        element.before(make("p", { class: "needs-net" }, icon("globe"), make("span", { text: "Этот блок откроется, когда появится интернет" })));
      }
    });
  }
}

// ---------------- start ----------------
export function startDevice() {
  startApp({
    onInstallable(isPossible) {
      device.canInstall = isPossible;
    },
    onUpdate(reload) {
      parts.offline?.after(make("div", { class: "banner", role: "status", data: { role: "new-version" } }, make("span", { text: "Вышла новая версия вики" }),
        button("Обновить", async () => {
          await state.screen?.save();
          reload();
        }, { class: "primary small" })));
    },
  });
  new MutationObserver(() => state.offlineSince && markBlocks()).observe(parts.view, { childList: true, subtree: true });
  new MutationObserver(markBlocks).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const work = () => state.offlineSince || quietly((async () => {
    await sendWaiting();
    await sendDrafts();
    await refreshPicked();
    await keepFavourites();
  })());
  readWaiting().then(() => device.waiting.length && work());
  setTimeout(work, FIRST_LOOK_MS);
  setInterval(work, AGAIN_MS);
  addEventListener("wiki-online", work);
}

export function noteOwner(me) {
  localStorage.setItem(OWNER, JSON.stringify({ mark: loginMark(), person: me.person }));
  early.forEach((data, name) => shelfWays.keep(name, data));
  early.clear();
}
