// What the whole page knows, and the small helpers every screen uses.
import { call, recall, remember, shelfWays } from "./api.js";
import { make, openDialog, timeText, toast } from "./dom.js";

export const readList = name => {
  try {
    return JSON.parse(localStorage.getItem(name)) || [];
  } catch {
    return [];
  }
};

export const state = { config: {}, me: null, folders: [], rootPages: [], treeVersion: "", folderPages: new Map(),
  expanded: new Set(readList("wiki_expanded")),
  favourites: [], side: { favourites: [], pins: [], recent: [], shared: [], private: [], spaces: [], sets: [] }, status: null, page: null, people: [], groups: [], offlineSince: 0, routeNumber: 0, unread: 0, folder: "", screen: null };
export const parts = {};
// Work that another module does: app.js fills it, so the modules do not import each other in a circle.
export const actions = {};

export const folderOf = path => path.split("/").slice(0, -1).join("/");
export const fileOf = path => path.split("/").pop();
// The pages inside "X.md" lie in the folder "X".
export const addressOf = hash => `${location.href.split("#")[0]}${hash}`;
export const nestOf = path => path.replace(/\.md$/i, "");
export const folderTitle = path => state.folders.find(folder => folder.path === path)?.name || path || "Корень студии";
export const isPhone = () => matchMedia("(max-width: 900px)").matches;
export const go = address => {
  location.hash = address;
};
export const problemText = error => (error.isOffline ? "Нет связи с вики. Проверьте интернет и повторите." : error.message);

export function relativePath(fromPath, toPath) {
  const from = fromPath.split("/").slice(0, -1);
  const to = toPath.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared].toLowerCase() === to[shared].toLowerCase()) {
    shared++;
  }
  return "../".repeat(from.length - shared) + to.slice(shared).join("/");
}
export const pageMark = page => `[[${page.path}|${page.title.replace(/[[\]|\n]/g, " ").trim()}]]`;

export async function copyText(text, words) {
  try {
    await navigator.clipboard.writeText(text);
    toast(words);
  } catch {
    const field = make("textarea", { class: "raw small", "aria-label": "Скопируйте" });
    field.value = text;
    openDialog("Скопируйте вручную", make("div", { class: "dialog-body" }, field));
    field.select();
  }
}

export function setOffline(time) {
  state.offlineSince = time;
  if (parts.offline) {
    parts.offline.hidden = !time;
    parts.offline.querySelector("span").textContent =
      `Нет связи. Показана копия от ${timeText(time)}. Правки сохраняются на этом устройстве.`;
  }
  document.body.classList.toggle("is-offline", !!time);
}

// Fresh data when there is a connection, the last seen copy with its time when there is none.
export async function load(operation, given = {}, cacheName = "") {
  try {
    const answer = await call(operation, given);
    setOffline(0);
    if (cacheName) {
      remember(cacheName, answer);
    }
    return answer;
  } catch (error) {
    const kept = error.isOffline && cacheName ? await shelfWays.read(cacheName) || recall(cacheName) : null;
    if (!kept) {
      throw error;
    }
    setOffline(kept.time);
    return kept.data;
  }
}

export function noteTitles(pages) {
  const known = new Map((recall("titles")?.data || []).map(page => [page.path, page]));
  pages.forEach(page => known.set(page.path, { path: page.path, title: page.title, ...(page.icon ? { icon: page.icon } : {}) }));
  remember("titles", [...known.values()].slice(-2000));
}

// Pages by the words of their title: the known ones at once, the rest from the service.
export async function findPages(words) {
  const typed = words.trim().toLowerCase();
  const known = (recall("titles")?.data || []).filter(page => page.title.toLowerCase().includes(typed));
  const starts = known.filter(page => page.title.toLowerCase().startsWith(typed));
  let found = typed ? [...starts, ...known.filter(page => !starts.includes(page))] : readList("wiki_visited");
  if (typed.length > 1 && found.length < 6) {
    const answer = await call("search", { query: typed, limit: 8, prefix: true, titles: true }).catch(() => ({ results: [] }));
    found = [...found, ...answer.results.filter(page => !found.some(entry => entry.path === page.path))];
  }
  return found.filter(page => page.path !== state.page?.path).map(page => ({ path: page.path, title: page.title, icon: page.icon || "",
    folder: folderTitle(folderOf(page.path)), relative: state.page ? relativePath(state.page.path, page.path) : page.path,
    markdown: pageMark(page) }));
}
