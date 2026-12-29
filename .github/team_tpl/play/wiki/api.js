// Calls to the wiki service, the login key of the Tracker, and the last seen data for work without a connection.

const TOKEN_KEY = "studio_token";
const CACHE_PREFIX = "wiki_cache:";
const CACHE_LIMIT = 40;
const TIMEOUT_MS = 20000;
const IS_LOCAL = ["127.0.0.1", "localhost"].includes(location.hostname);
const fileAddresses = new Map();
let publicId = "";
let address = "";

export class ApiError extends Error {
  constructor(message, status, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
    this.isOffline = status === 0;
  }
}

// Several studios, each with a base of its own (spec WK-06): "" is the working one, another one has its own key and its own address.
const PLACE_KEY = "wiki_place";
export const readPlace = () => localStorage.getItem(PLACE_KEY) || "";
export const usePlace = place => (place ? localStorage.setItem(PLACE_KEY, place) : localStorage.removeItem(PLACE_KEY));
const keyOf = place => (place ? `${TOKEN_KEY}:${place}` : TOKEN_KEY);
export const readToken = (place = readPlace()) => localStorage.getItem(keyOf(place)) || "";
export const useToken = (token, place = readPlace()) => (token ? localStorage.setItem(keyOf(place), token) : localStorage.removeItem(keyOf(place)));
export const placeAddress = (place = readPlace()) => (place ? `/s/${place}` : "");
// Whoever has come by a link without a login: "link:<number>:<name>" instead of a key (weblinks.mjs).
let visitor = "";
export const useVisitor = value => {
  visitor = value;
};
export const isVisitor = () => !!visitor;
const loginKey = () => visitor || readToken();

// ?api= works only on this PC: on the public site it would let a foreign link collect the login key.
export async function loadAddress() {
  const given = IS_LOCAL ? new URLSearchParams(location.search).get("api") : "";
  if (given) {
    address = given;
    return address;
  }
  const answer = await fetch("config.json", { cache: "no-cache" }).catch(() => null);
  const config = answer && answer.ok ? await answer.json().catch(() => ({})) : {};
  address = config.api || localStorage.getItem("wiki_api") || "";
  if (config.api) {
    localStorage.setItem("wiki_api", config.api);
  }
  return address;
}

async function send(path, options, place = readPlace()) {
  try {
    return await fetch(`${address}${placeAddress(place)}${path}`, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiError("Нет связи с вики", 0);
  }
}

// Work without a network: offline_shelf.js puts its functions here.
export const shelfWays = { keep: () => {}, read: async () => null, lost: () => {}, before: async () => {}, instead: async () => null };
export async function call(operation, given = {}, requestKey = "") {
  const key = requestKey || (operation === "create" ? newRequestKey() : "");
  await shelfWays.before(operation, given);
  try {
    return await ask(operation, given, key, readPlace(), loginKey());
  } catch (error) {
    const instead = error.isOffline ? await shelfWays.instead(operation, given, key) : null;
    if (instead) {
      return instead;
    }
    if ([403, 404, 410].includes(error.status)) {
      shelfWays.lost(operation, given);
    }
    throw error;
  }
}
// The same in another studio of this person, with the login of that studio.
export const callIn = (place, operation, given = {}) => ask(operation, given, "", place, readToken(place));
async function ask(operation, given, requestKey, place, key) {
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
  if (requestKey) {
    headers["X-Request-Key"] = requestKey;
  }
  const answer = await send(`/v1/${operation}`, { method: "POST", headers, body: JSON.stringify(given) }, place);
  const received = await answer.json().catch(() => null);
  if (!received && answer.ok) {
    throw new ApiError("Ответ вики пришёл не целиком", 0);
  }
  const payload = received || { error: `Сервис ответил ${answer.status}` };
  if (!answer.ok) {
    const { error, ...details } = payload;
    throw new ApiError(error || `Сервис ответил ${answer.status}`, answer.status, details);
  }
  return payload;
}

export const newRequestKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map(byte => byte.toString(16).padStart(2, "0")).join("");

// A page published for people without a login: its pictures are read through its own long number.
export function setPublicId(id) {
  publicId = id;
}

export const serviceAddress = () => address;

// A file goes through a request with the key in the header, never through an address with the key in it.
export async function fileAddress(id) {
  if (!fileAddresses.has(id)) {
    fileAddresses.set(id, URL.createObjectURL(await fetchFile(id)));
  }
  return fileAddresses.get(id);
}
export async function fetchFile(id) {
  let answer;
  try {
    answer = publicId ? await send(`/v1/public/${publicId}/${id}`, {})
      : await send(`/v1/file/${id}`, { headers: { Authorization: `Bearer ${loginKey()}` } });
  } catch (error) {
    const kept = await shelfWays.read(`file:${id}`);
    if (kept) {
      return kept.data;
    }
    throw error;
  }
  if (!answer.ok) {
    throw new ApiError("Файл не загрузился", answer.status);
  }
  const file = await answer.blob();
  if (!publicId) {
    shelfWays.keep(`file:${id}`, file);
  }
  return file;
}
// The bytes themselves, for an export: fetch() may not read a blob address here.
export async function fileBytes(id) {
  const answer = await send(`/v1/file/${id}`, { headers: { Authorization: `Bearer ${loginKey()}` } });
  if (!answer.ok) {
    throw new ApiError("Файл не загрузился", answer.status);
  }
  return new Uint8Array(await answer.arrayBuffer());
}
export const imageAddress = fileAddress;
export const isPublicView = () => !!publicId;

// An address that a player, a frame and a new tab can open by themselves: it is given for an hour to somebody who may read the file.
export async function fileLink(id) {
  const found = await call("file_link", { id });
  return { ...found, address: `${address || location.origin}${found.address}` };
}
export const playAddress = async id => (publicId ? fileAddress(id) : (await fileLink(id)).address);

// ---------------- last seen data ----------------
function dropOldest() {
  const entries = Object.keys(localStorage).filter(key => key.startsWith(CACHE_PREFIX))
    .map(key => ({ key, time: JSON.parse(localStorage.getItem(key)).time })).sort((first, second) => first.time - second.time);
  entries.slice(0, Math.max(1, entries.length - CACHE_LIMIT)).forEach(entry => localStorage.removeItem(entry.key));
  return entries.length > 0;
}

export function remember(name, data) {
  if (name.startsWith("page:")) {
    shelfWays.keep(name, data);
  }
  const value = JSON.stringify({ time: Date.now(), data });
  if (value.length > 600000) {
    return;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      localStorage.setItem(CACHE_PREFIX + name, value);
      if (Object.keys(localStorage).filter(key => key.startsWith(CACHE_PREFIX)).length > CACHE_LIMIT) {
        dropOldest();
      }
      return;
    } catch {
      if (!dropOldest()) {
        return;
      }
    }
  }
}

export function recall(name) {
  try {
    return JSON.parse(localStorage.getItem(CACHE_PREFIX + name));
  } catch {
    return null;
  }
}

// What this device keeps belongs to the person it was read by: after another login nothing of it is shown.
const OWNER = "wiki_cache_login";
const OWN_LISTS = ["wiki_visited", "wiki_expanded", "wiki_places", "wiki_side_tab", "wiki_side_folded", "wiki_tabs"];
// Only a mark of the key is kept, never the key: it must not stay behind after a sign-out.
const shortMark = words => String([...words].reduce((sum, letter) => Math.imul(sum ^ letter.codePointAt(0), 16777619) >>> 0, 2166136261));
export const loginMark = () => shortMark(`${readPlace()}:${loginKey()}`);
export function dropForeign() {
  const now = loginMark();
  const before = localStorage.getItem(OWNER);
  if (before !== null && before !== now) {
    forgetAll();
    OWN_LISTS.forEach(name => localStorage.removeItem(name));
  }
  localStorage.setItem(OWNER, now);
}

export function forgetAll() {
  Object.keys(localStorage).filter(key => key.startsWith(CACHE_PREFIX)).forEach(key => localStorage.removeItem(key));
}
