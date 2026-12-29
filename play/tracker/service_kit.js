// What the pages of tickets, knowledge bases and clients share: buttons, windows about people, time in words, files.
import { changed } from "tracker/hooks";
import { html, icon, plural, toast } from "tracker/base";
import { api, state, toBase64 } from "tracker/api";
import { ask } from "tracker/dialogs";

export const press = (name, words, data = {}, look = "ghost") =>
  html`<button type="button" class="${look}" data-act="${name}" ${Object.entries(data).map(([key, value]) =>
  html` data-${key}="${value}"`)}>${words}</button>`;
export const addButton = (name, words, data = {}) => press(name, html`${icon("plus", 16)} ${words}`, data, "primary");
export const more = lines => html`<details class="tb-more"><summary class="ghost small" aria-label="Ещё">⋯</summary><div class="tb-menu">${lines}</div></details>`;
export const partTabs = (parts, chosen, address) => html`<nav class="pageparts" aria-label="Разделы">${parts.map(([name,
  title]) => html`<a href="${address(name)}" class="${name === chosen ? "on" : ""}">${title}</a>`)}</nav>`;
export const query = values => {
  const text = new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();
  return text ? `?${text}` : "";
};
export const TINTS = [["", "обычный"], ["blue", "синий"], ["teal", "бирюзовый"], ["green", "зелёный"], ["yellow", "жёлтый"],
  ["orange", "оранжевый"], ["red", "красный"], ["pink", "розовый"], ["purple", "фиолетовый"], ["gray", "серый"]];
export const insiders = () => state.start.people.filter(person => person.active &&
  person.role !== "guest").map(person => [person.id, person.name]);

// Working time: a day of a queue holds as many hours as its own hours say, so days are not named here.
export function timeWords(minutes) {
  if (minutes === null || minutes === undefined) {
    return "–";
  }
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return hours ? `${hours} ч${rest && hours < 10 ? ` ${rest} мин` : ""}` : `${rest} мин`;
}

export const copyLink = async (address, words) => {
  await navigator.clipboard.writeText(address);
  toast(words);
};
export const pageLink = hash => `${location.origin}${location.pathname}${hash}`;

// People with a level: two lists of ticks are quicker than a line per person. `levels` = [[level, title], [level, title]], the first is the
// higher one.
export async function askPeople(title, people, levels) {
  const [high, low] = levels;
  const having = level => people.filter(entry => entry.level === level).map(entry => entry.person);
  const values = await ask({ title, fields: [{ name: "high", title: high[1], type: "checks", value: having(high[0]), options: insiders() },
    { name: "low", title: low[1], type: "checks", value: having(low[0]), options: insiders() }] });
  return values && [...values.high.map(person => ({ person, level: high[0] })),
    ...values.low.filter(person => !values.high.includes(person)).map(person => ({ person, level: low[0] }))];
}

export async function sendParts(file, start, part) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const started = await start({ name: file.name || "снимок.png", type: file.type || "text/plain", size: bytes.length });
  for (let index = 0; index < started.parts; index++) {
    await part({ started, part: index, data: toBase64(bytes.subarray(index * started.part_size, (index + 1) * started.part_size)) });
  }
  return started.id;
}

// Sends the values of a window and draws the page again.
export async function save(operation, body, words = "") {
  const answer = await api(operation, body);
  if (words) {
    toast(words);
  }
  changed();
  return answer;
}
export const tickets = total => plural(total, "заявка", "заявки", "заявок");
