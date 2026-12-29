// The page's way to the tracker service: token, calls, the shared state, files with the Authorization header.
import { toast } from "tracker/base";

const TOKEN_KEY = "studio_token";
// Which studio the page looks into: "" is the working one. Another studio has its own address and its own sign-in (core/spaces.mjs).
const SPACE_KEY = "studio_space";
const here = () => localStorage.getItem(SPACE_KEY) || "";
const tokenKey = () => (here() ? `${TOKEN_KEY}:${here()}` : TOKEN_KEY);
const PAGE_LIMIT = 200;
const MOST_ITEMS = 2000;
// Here 401 means «wrong code» or «start again» and not «your sign-in is over».
const WAYS_IN = new Set(["login", "login_second", "login_emergency", "invite_open", "confirm_me", "second_start", "second_finish", "passkey_start", "passkey_finish",
  "company_start", "company_finish", "login_password", "shared_project"]);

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
  get: () => localStorage.getItem(tokenKey()) || "",
  set: value => localStorage.setItem(tokenKey(), value),
  // Out of another studio means back in the working one.
  clear() {
    localStorage.removeItem(tokenKey());
    localStorage.removeItem(SPACE_KEY);
  },
};

// Not location.hash: it would draw «Мои» with the pass of one studio and the address of the other, and the refusal would throw the person out.
function startAnew() {
  history.replaceState(null, "", "#/my");
  location.reload();
}

export const space = {
  enter(id, pass) {
    localStorage.setItem(SPACE_KEY, id);
    token.set(pass);
    startAnew();
  },
  leave() {
    token.clear();
    startAnew();
  },
};

// Work without a network: offline_desk.js puts its functions here, so this file knows nothing about how things are kept.
export const offlineWays = { keep: () => {}, instead: async () => null, lost: () => {}, attach: async () => {} };

// The full address of the service for a program that comes by itself: calendars, people of the company, the journal.
export const serviceAddress = path => new URL(`${state.config.api}${path}`, location.href).href;

export async function loadConfig() {
  const response = await fetch(`config.json?t=${Date.now()}`);
  if (!response.ok) {
    // For a minute after a release the site does not find even its old files; index.html says so and opens the page again.
    if (window.partIsLate?.()) {
      await new Promise(() => {});
    }
    throw new Error(`config.json: ${response.status}`);
  }
  state.config = await response.json();
  window.partsAreHere?.();
  if (here()) {
    state.config.api += `/s/${here()}`;
  }
}

export async function api(operation, body = {}, requestKey = crypto.randomUUID()) {
  let response;
  try {
    response = await fetch(`${state.config.api}/v1/${operation}`, {
      method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", "X-Request-Key": requestKey, ...(token.get() ? { Authorization: `Bearer ${token.get()}` } : {}) },
    });
  } catch {
    setOffline(true);
    const instead = await offlineWays.instead(operation, body, requestKey);
    if (instead) {
      return instead;
    }
    throw new ApiError(0, { error: "Нет связи с трекером. Проверь интернет: запись не сохранена." });
  }
  setOffline(false);
  const answer = await response.json().catch(() => null);
  if (!answer && response.ok) {
    throw new ApiError(0, { error: "Ответ трекера пришёл не целиком. Обнови страницу и проверь, сохранилась ли запись." });
  }
  const data = answer || { error: `Трекер ответил ошибкой ${response.status}` };
  if (response.status === 401 && !WAYS_IN.has(operation) && token.get()) {
    token.clear();
    location.reload();
  }
  if (!response.ok) {
    offlineWays.lost(operation, body, response.status);
    throw new ApiError(response.status, data);
  }
  offlineWays.keep(operation, body, data);
  return data;
}

function setOffline(offline) {
  if (state.offline !== offline) {
    state.offline = offline;
    document.body.classList.toggle("offline", offline);
    window.dispatchEvent(new CustomEvent(offline ? "tracker:offline" : "tracker:online"));
  }
}

// Runs an action; an error always reaches the person as a message, never only the console.
// `onProblem` hears the error too, for a screen that wants to say more than a toast.
export async function attempt(action, onProblem = () => {}) {
  try {
    return await action();
  } catch (error) {
    onProblem(error);
    if (error instanceof ApiError && error.status === 409 && error.data.conflicts) {
      const [conflict] = error.data.conflicts;
      toast(`${authorWords(conflict.author)} только что поменял это поле на «${conflict.current}». Открыл свежую карточку.`, { bad: true });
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
    // The first page counts everything, the next ones do not have to (an older service does not know the word).
    const page = await api("list", { ...filter, limit: PAGE_LIMIT, offset: items.length, ...(items.length && state.start?.has_work ? { total } : {}) });
    items.push(...page.items);
    total = page.total;
    if (!page.items.length) {
      break;
    }
  } while (items.length < total && items.length < MOST_ITEMS);
  return { items, total };
}

const pictures = new Map();

// Big files, and files of letters and pages (`t-` before the number), come piece by piece.
async function readByParts(operation, id) {
  const pieces = [];
  let answer = null;
  do {
    answer = await api(operation, { id, part: pieces.length });
    pieces.push(Uint8Array.from(atob(answer.data), sign => sign.charCodeAt(0)));
  } while (pieces.length < answer.parts);
  return new Blob(pieces, { type: answer.type });
}

export async function readFile(id) {
  if (String(id).startsWith("t-")) {
    return readByParts("thing_file", String(id).slice(2));
  }
  const response = await fetch(`${state.config.api}/v1/file/${id}`, { headers: { Authorization: `Bearer ${token.get()}` } });
  if (response.status === 413) {
    return readByParts("file_read", id);
  }
  if (!response.ok) {
    throw new Error(`file ${response.status}`);
  }
  return response.blob();
}

export function fileUrl(id) {
  if (!pictures.has(id)) {
    const loading = readFile(id).then(blob => URL.createObjectURL(blob));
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

export function toBase64(bytes) {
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
export const isGuest = () => state.start.me.role === "guest";
export const canEdit = () => state.start.me.role !== "tester" && !isGuest();
export const isOwner = () => state.start.me.role === "owner";

export function personName(id) {
  const person = state.start.people.find(candidate => candidate.id === id);
  if (person) {
    return person.name;
  }
  // The assistant of the pages and the bot in Telegram are one Мурка; "assistant:12" is a helper somebody has made.
  return id === "murka" || id === "assistant" ? state.start.assistant?.name || "Мурка"
    : String(id).startsWith("assistant:") ? "помощник студии" : { claude: "Claude", codex: "Codex" }[id] || id;
}

// The author of a change as the service keeps it: "sergey", "claude@sergey", "assistant@sergey". Of Мурка it says by which way she did it.
export function authorWords(author) {
  const [agent, person] = String(author || "").split("@");
  if (agent === "murka") {
    return "Мурка, Telegram";
  }
  return !agent.startsWith("assistant") ? author : `${personName(agent)}, на странице${person ? ` · ${personName(person)}` : ""}`;
}

export function projectTitle(key) {
  const project = state.start.projects.find(candidate => candidate.key === key);
  return project ? project.title : key;
}

export function countOf(test, field = "total") {
  return state.start.counts.filter(test).reduce((sum, row) => sum + (row[field] || 0), 0);
}
