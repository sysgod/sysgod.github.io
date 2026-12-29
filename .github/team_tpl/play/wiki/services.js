// The other services of the studio with the same login: titles and statuses of tracker records, boards. Without them the page still works.
import { placeAddress, readPlace, readToken } from "./api.js";

const TIMEOUT_MS = 8000;
const FRESH_MS = 60000;
const STATUS_WORDS = { triage: "разобрать", new: "новое", clarify: "ждёт уточнения", planned: "в плане", in_work: "в работе",
  check: "проверить",
  done: "готово", rejected: "отклонено", duplicate: "дубликат", analyzed: "оценена", prototype: "прототип", production: "в продакшене",
  parked: "отложена" };
const STATUS_COLOURS = { done: "green", production: "green", check: "yellow", clarify: "yellow", in_work: "blue", prototype: "blue",
  new: "gray" };
const addresses = {};
const items = new Map();

let ready = Promise.resolve();

// Nobody waits for it: whoever asks a service waits here.
export function loadServices(config) {
  ready = Promise.all(["tracker", "boards"].map(async name => {
    const place = config[name] || `../${name}/`;
    const answer = await fetch(`${place.replace(/\/?$/, "/")}config.json`, { cache: "no-cache" }).catch(() => null);
    const known = answer?.ok ? await answer.json().catch(() => ({})) : {};
    addresses[name] = config[`${name}_api`] || known.api || "";
  }));
  return ready;
}

// place: another studio than the open one, "" is the working studio.
export const askTracker = (operation, given, place) => ask("tracker", operation, given, place);

async function ask(name, operation, given, place = readPlace()) {
  await ready;
  if (!addresses[name]) {
    return null;
  }
  const answer = await fetch(`${addresses[name]}${placeAddress(place)}/v1/${operation}`,
    { method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify(given),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${readToken(place)}` } });
  const payload = await answer.json().catch(() => ({}));
  if (!answer.ok) {
    throw new Error(payload.error || "Сервис не ответил");
  }
  return payload;
}

// { code, title, status_label, colour } or null when the tracker does not answer.
export function readItem(code) {
  const kept = items.get(code);
  if (kept && Date.now() - kept.time < FRESH_MS) {
    return kept.answer;
  }
  const answer = ask("tracker", "show", { code }).then(card => {
    const item = card?.item || card;
    return item?.title ? { code, title: item.title, status_label: STATUS_WORDS[item.status] || item.status, assignee: item.assignee || "",
      colour: STATUS_COLOURS[item.status] || "gray" } : null;
  }).catch(() => null);
  items.set(code, { time: Date.now(), answer });
  return answer;
}

export const findItems = text => ask("tracker", "search", { text, limit: 6 }).then(answer => answer?.items || []).catch(() => []);
export const myItems = () => ask("tracker", "list", { assignee: "me", limit: 12 }).then(answer => answer?.items || []).catch(() => []);
export const listBoards = query => ask("boards", "boards", { query }).then(answer => answer?.boards || []);
export const statusWords = status => STATUS_WORDS[status] || status;

export async function addTicket(given) {
  const answer = await ask("tracker", "add", given);
  if (!answer) {
    throw new Error("Трекер не подключён");
  }
  return answer.item;
}
