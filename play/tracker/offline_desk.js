// The tracker without a network: the last screens stay readable, new records and comments wait on this device and leave by themselves.
// How things are kept: Tools/ServiceKit/page/offline.mjs. Gate: Tools/Tracker/test/app_page_gate.mjs
import { changed, redraw } from "tracker/hooks";
import { openOffline } from "tracker/offline";
import { toast } from "tracker/base";
import { api, offlineWays, token, upload } from "tracker/api";

const OWNER_KEY = "studio_offline_owner";
// Only what a person opens to read. A search for similar records or a list of keys is of no use without a network.
const READ = new Set(["start", "my", "list", "show", "inbox", "projects", "project", "messages", "message", "views", "directory", "teams", "goals",
  "portfolios", "account",
  "home", "hub", "pages", "page", "tag", "tags", "project_home", "project_browse", "project_activity", "project_updates", "person_page"]);
const WAITS = { add: body => `Новая запись «${body.title}»`, comment: body => `Комментарий к ${body.code}: ${body.text}` };
const REFUSED = new Set([403, 404, 410]);

export const desk = { waiting: [], shownFrom: 0 };

// The studio (the working one or another) is a part of the mark: two studios on one device are two people.
const ownerMark = person => `${localStorage.getItem("studio_space") || ""}:${person}`;
let store = null;
let storeOwner = "";

async function openStore() {
  const owner = token.get() ? localStorage.getItem(OWNER_KEY) || "" : "";
  if (storeOwner !== owner || !store) {
    storeOwner = owner;
    store = openOffline({ service: "tracker", owner }).catch(error => {
      console.warn("offline", error.message);   // a private window may give no place to keep things: the tracker works as before
      return null;
    });
  }
  return owner ? store : null;
}

const keyOf = (operation, body) => `${operation} ${JSON.stringify(body)}`;

export async function countWaiting() {
  const opened = await openStore();
  desk.waiting = opened ? await opened.waiting() : [];
}

offlineWays.keep = async (operation, body, data) => {
  if (operation === "start") {
    localStorage.setItem(OWNER_KEY, ownerMark(data.me.person));
  }
  if (!READ.has(operation)) {
    return;
  }
  desk.shownFrom = 0;
  const opened = await openStore();
  await opened?.keep(keyOf(operation, body), data).catch(error => console.warn("offline", error.message));
};

// Somebody has closed the access or erased the record: the copy here goes too.
offlineWays.lost = async (operation, body, status) => {
  if (READ.has(operation) && REFUSED.has(status)) {
    await (await openStore())?.drop(keyOf(operation, body));
  }
};

offlineWays.instead = async (operation, body, requestKey) => {
  const opened = await openStore();
  // A waiting row that is being sent has failed again: it is in the line already.
  if (!opened || desk.waiting.some(row => row.key === requestKey)) {
    return null;
  }
  if (WAITS[operation]) {
    const kept = await opened.put(operation, body, WAITS[operation](body), requestKey);
    await countWaiting();
    toast("Нет связи. Записано на этом устройстве, уйдёт само, когда появится сеть");
    redraw();
    return { kept, item: { code: "" }, similar: [] };
  }
  const row = READ.has(operation) ? await opened.read(keyOf(operation, body)) : null;
  if (row) {
    desk.shownFrom = Math.min(desk.shownFrom || row.time, row.time);
  }
  return row?.data || null;
};

offlineWays.attach = async (id, files) => {
  if (files.length) {
    await (await openStore()).attach(id, files);
  }
};

async function sendRow(operation, body, requestKey, { files = [] }) {
  const answer = await api(operation, body, requestKey);
  for (const file of files) {
    await upload(answer.item.code, file);
  }
  return answer;
}

export async function sendWaiting() {
  await countWaiting();
  if (!desk.waiting.some(row => !row.problem)) {
    return;
  }
  const { sent, refused } = await (await openStore()).send(sendRow);
  await countWaiting();
  if (sent.length) {
    toast(sent.length === 1 ? `Отправлено: ${sent[0].words}` : `Отправлено записей: ${sent.length}`);
    changed();
  }
  if (refused.length) {
    toast(`Не принято: ${refused[0].words}. ${refused[0].problem}`, { bad: true, action: "Посмотреть", onAction: () => {
      location.hash = "#/device";
    } });
  }
  redraw();
}

export async function loadDevice() {
  await countWaiting();
  const opened = await openStore();
  const kept = opened ? await opened.list() : [];
  return { kept: kept.length, bytes: kept.reduce((sum, row) => sum + row.bytes, 0), newest: kept[0]?.time || 0 };
}

export const againWaiting = async id => {
  await (await openStore()).again(id);
  await sendWaiting();
};

export const removeWaiting = async id => {
  await (await openStore()).remove(id);
  await countWaiting();
};

export const dropKept = async () => (await openStore())?.dropAll();

// Signed out: what was read here is erased at the next opening of the page; unsent words wait for the one who wrote them.
if (!token.get() && localStorage.getItem(OWNER_KEY)) {
  localStorage.removeItem(OWNER_KEY);
  openOffline({ service: "tracker", owner: "" }).then(opened => opened.close(), () => {});
}
