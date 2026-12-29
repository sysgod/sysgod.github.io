// What a person has set for themselves and what the owner has set for the whole wiki (core/settings.mjs). The page reads both once at the
// start and keeps the last seen copy, so the look of the side does not jump and works without a connection.
import { call, recall } from "./api.js";
import { load } from "./state.js";

const NAME = "settings";
const kept = recall(NAME)?.data || {};
export const settings = { own: kept.own || {}, studio: kept.studio || {} };
const followers = new Set();

// work() runs after every change of the settings: of this person here, of the owner for all, or when they came from the service.
export function onSettings(work) {
  followers.add(work);
  return () => followers.delete(work);
}
const tell = () => followers.forEach(work => work(settings));

export async function loadSettings() {
  Object.assign(settings, await load("settings", {}, NAME));
  tell();
  return settings;
}

const isPlain = value => !!value && typeof value === "object" && !Array.isArray(value);
// The same joining as json_patch of the database: null takes a name away, an object goes into an object.
function join(old, changes) {
  const next = isPlain(old) ? { ...old } : {};
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) {
      delete next[name];
    } else {
      next[name] = isPlain(value) ? join(next[name], value) : value;
    }
  }
  return next;
}

// The screen changes at once; when the service refuses, the old value comes back and the error goes to the caller.
export async function setOwn(changes) {
  const before = settings.own;
  settings.own = join(before, changes);
  tell();
  try {
    settings.own = (await call("settings_set", { changes })).own;
  } catch (error) {
    settings.own = before;
    tell();
    throw error;
  }
  localStorage.setItem(`wiki_cache:${NAME}`, JSON.stringify({ time: Date.now(), data: settings }));
  return settings.own;
}

export async function setStudio(changes) {
  settings.studio = (await call("studio_set", { changes })).studio;
  tell();
  return settings.studio;
}
