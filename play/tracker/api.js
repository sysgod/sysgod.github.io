// The page's way to the tracker service: token, calls, the shared state, files with the Authorization header.
import { toast } from "tracker/base";

const TOKEN_KEY = "studio_token";
const PAGE_LIMIT = 200;
const MOST_ITEMS = 2000;

export const state = {
  config: { api: "" }, start: null, items: new Map(), total: 0, route: null, selected: new Set(), offline: false,
};

export class ApiError extends Error {
  constructor(status, data) {
    super(data.error || `Ошибка ${status}`);
    this.status = status;
    this.data = data;
  }
}

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY) || "",
  set: value => localStorage.setItem(TOKEN_KEY, value),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export async function loadConfig() {
  const response = await fetch(`config.json?t=${Date.now()}`);
  state.config = await response.json();
}

export async function api(operation, body = {}) {
  let response;
  try {
    response = await fetch(`${state.config.api}/v1/${operation}`, {
      method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", "X-Request-Key": crypto.randomUUID(), ...(token.get() ? { Authorization: `Bearer ${token.get()}` } : {}) },
    });
  } catch {
    setOffline(true);
    throw new ApiError(0, { error: "Нет связи с трекером. Проверь интернет: запись не сохранена." });
  }
  setOffline(false);
  const answer = await response.json().catch(() => null);
  if (!answer && response.ok) {
    throw new ApiError(0, { error: "Ответ трекера пришёл не целиком. Обнови страницу и проверь, сохранилась ли запись." });
  }
  const data = answer || { error: `Трекер ответил ошибкой ${response.status}` };
  if (response.status === 401 && operation !== "login" && token.get()) {
    token.clear();
    location.reload();
  }
  if (!response.ok) {
    throw new ApiError(response.status, data);
  }
  return data;
}

function setOffline(offline) {
  if (state.offline !== offline) {
    state.offline = offline;
    document.body.classList.toggle("offline", offline);
  }
}

// Runs an action; an error always reaches the person as a message, never only the console.
export async function attempt(action) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.data.conflicts) {
      const [conflict] = error.data.conflicts;
      toast(`${conflict.author} только что поменял это поле на «${conflict.current}». Открыл свежую карточку.`, { bad: true });
      window.dispatchEvent(new CustomEvent("tracker:refresh"));
      return null;
    }
    toast(error.message, { bad: true });
    if (!(error instanceof ApiError)) {
      console.error(error);
    }
    return null;
  }
}

export async function loadStart() {
  state.start = await api("start");
}

export async function loadItems(filter) {
  const items = [];
  let total = 0;
  do {
    const page = await api("list", { ...filter, limit: PAGE_LIMIT, offset: items.length });
    items.push(...page.items);
    total = page.total;
    if (!page.items.length) {
      break;
    }
  } while (items.length < total && items.length < MOST_ITEMS);
  return { items, total };
}

const pictures = new Map();

export function fileUrl(id) {
  if (!pictures.has(id)) {
    const loading = fetch(`${state.config.api}/v1/file/${id}`, { headers: { Authorization: `Bearer ${token.get()}` } }).then(async response => {
      if (!response.ok) {
        throw new Error(`file ${response.status}`);
      }
      return URL.createObjectURL(await response.blob());
    });
    loading.catch(() => pictures.delete(id));
    pictures.set(id, loading);
  }
  return pictures.get(id);
}

const observer = new IntersectionObserver(entries => {
  for (const entry of entries.filter(candidate => candidate.isIntersecting)) {
    observer.unobserve(entry.target);
    fileUrl(entry.target.dataset.file).then(url => {
      entry.target.src = url;
    }).catch(() => entry.target.classList.add("lost"));
  }
}, { rootMargin: "300px" });

export function showPictures(root) {
  root.querySelectorAll("[data-file]:not([src])").forEach(element => observer.observe(element));
}

function toBase64(bytes) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  }
  return btoa(binary);
}

export async function upload(code, file, onProgress = () => {}) {
  const limit = state.start.vocabulary.limits.fileBytes;
  if (file.size > limit) {
    throw new Error(`«${file.name}» больше ${limit / 1048576} МБ. Положи ссылку на видео или сожми его.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const started = await api("file_start", { item: code, name: file.name || "снимок.png", type: file.type || "application/octet-stream", size: bytes.length });
  for (let part = 0; part < started.parts; part++) {
    await api("file_part", { id: started.id, part, data: toBase64(bytes.subarray(part * started.part_size, (part + 1) * started.part_size)) });
    onProgress((part + 1) / started.parts);
  }
  return started.id;
}

// ---------------------------------------------------------------- small readers of the state

export const vocabulary = () => state.start.vocabulary;
export const isClosed = status => vocabulary().closed.includes(status);
export const label = status => vocabulary().labels[status] || status;
export const statusesOf = type => type === "idea" ? vocabulary().idea_statuses : vocabulary().work_statuses;
export const canEdit = () => state.start.me.role !== "tester";
export const isOwner = () => state.start.me.role === "owner";

export function personName(id) {
  const person = state.start.people.find(candidate => candidate.id === id);
  return person ? person.name : { claude: "Claude", murka: "Мурка", codex: "Codex" }[id] || id;
}

export function projectTitle(key) {
  const project = state.start.projects.find(candidate => candidate.key === key);
  return project ? project.title : key;
}

export function countOf(test, field = "total") {
  return state.start.counts.filter(test).reduce((sum, row) => sum + (row[field] || 0), 0);
}
