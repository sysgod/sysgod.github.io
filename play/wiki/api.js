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

export const readToken = () => localStorage.getItem(TOKEN_KEY) || "";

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

async function send(path, options) {
  try {
    return await fetch(`${address}${path}`, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiError("Нет связи с вики", 0);
  }
}

export async function call(operation, given = {}, requestKey = "") {
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${readToken()}` };
  if (requestKey) {
    headers["X-Request-Key"] = requestKey;
  }
  const answer = await send(`/v1/${operation}`, { method: "POST", headers, body: JSON.stringify(given) });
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
    const answer = publicId ? await send(`/v1/public/${publicId}/${id}`, {})
      : await send(`/v1/file/${id}`, { headers: { Authorization: `Bearer ${readToken()}` } });
    if (!answer.ok) {
      throw new ApiError("Файл не загрузился", answer.status);
    }
    fileAddresses.set(id, URL.createObjectURL(await answer.blob()));
  }
  return fileAddresses.get(id);
}
export const imageAddress = fileAddress;

// ---------------- last seen data ----------------
function dropOldest() {
  const entries = Object.keys(localStorage).filter(key => key.startsWith(CACHE_PREFIX))
    .map(key => ({ key, time: JSON.parse(localStorage.getItem(key)).time })).sort((first, second) => first.time - second.time);
  entries.slice(0, Math.max(1, entries.length - CACHE_LIMIT)).forEach(entry => localStorage.removeItem(entry.key));
  return entries.length > 0;
}

export function remember(name, data) {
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

export function forgetAll() {
  Object.keys(localStorage).filter(key => key.startsWith(CACHE_PREFIX)).forEach(key => localStorage.removeItem(key));
}
