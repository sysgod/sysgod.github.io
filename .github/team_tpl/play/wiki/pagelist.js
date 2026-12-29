// A page in a list: its sign, name, place and marks (checked, often opened, in the archive); the same everywhere pages are named.
import { icon, make, timeText } from "./dom.js";
import { pageAddress } from "./render.js";
import { drawSign } from "./signview.js";
import { folderOf, state } from "./state.js";

export const lastPlaces = (path, count = 2) => folderOf(path).split("/").filter(Boolean).slice(-count).map(part => part.replace(/_/g, " ")).join(" / ");
export const dayWords = day => (day ? day.split("-").reverse().join(".") : "");

export const checkMark = page => (page.verified === undefined ? null : make("i", { class: `check-mark ${page.verified ? "" : "is-old"}`,
  title: page.verified ? "Проверенная страница" : "Срок проверки вышел: сведения могли устареть", "aria-label": page.verified ? "Проверена" : "Пора проверить" },
icon(page.verified ? "check" : "clock")));

// Short words after the name: why this page stands out.
export function pageMarks(page) {
  return [checkMark(page), page.popular ? make("span", { class: "mark-word", text: "часто открывают" }) : null,
    page.week ? make("span", { class: "mark-word", text: "на этой неделе" }) : null,
    page.archived ? make("span", { class: "mark-word is-archive", text: "в архиве" }) : null].filter(Boolean);
}

export const pageName = page => make("span", { class: "page-name" }, page.icon ? drawSign(page.icon, page.path) : icon("page"),
  make("b", { text: page.title }), pageMarks(page));

export const pageLink = (page, options = {}) => make("a", { class: "page-line", href: pageAddress(page.path), title: page.path, data: { path: page.path }, ...options },
  pageName(page), make("small", { text: lastPlaces(page.path) }));

export const peopleList = (label, value, onPick, { any = "Кто угодно", list = state.people } = {}) => {
  const field = make("select", { "aria-label": label, onchange: () => onPick(field.value) }, make("option", { value: "", text: any }),
    list.map(person => make("option", { value: person.name, text: person.name })));
  field.value = value;
  return field;
};
export const choice = (label, value, words, onPick) => {
  const field = make("select", { "aria-label": label, onchange: () => onPick(field.value) }, Object.entries(words).map(([key, text]) => make("option", { value: key, text })));
  field.value = value;
  return field;
};
export const whenAndWho = (time, who) => [who, timeText(time)].filter(Boolean).join(", ");
