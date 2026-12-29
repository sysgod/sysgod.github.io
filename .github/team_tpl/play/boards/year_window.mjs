// The year of a person on the boards (server: core/person_year.mjs): how many boards, what was put on them, with whom. It is opened by the
// person; near the end of a year one line in the list of boards reminds of it, once.
import { call } from "./api.mjs";
import { element, iconButton, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { many } from "./page_parts.mjs";

const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const TOLD = "boards.year.told";
const tile = (count, words) => element("div", { class: "numbertile" }, element("b", {}, String(count)),
  element("span", { class: "muted" }, words));
const after = (count, words) => words.replace(/^\d+ /, "");
const word = (count, ...forms) => after(count, many(count, ...forms));

function monthsNode(months) {
  const most = Math.max(...months, 1);
  const best = months.indexOf(Math.max(...months));
  return element("div", { class: "yearmonths", role: "img", "aria-label": `Больше всего в месяце: ${MONTHS[best]}, ${months[best]}` },
    months.map((count, index) =>
    element("span", { title: `${MONTHS[index]}: ${count}`, class: index === best && count ? "is-best" : "" },
      element("i", { style: `height:${Math.round(count / most * 100)}%` }),
      element("small", {}, MONTHS[index]))));
}

export async function openYear(year = 0) {
  const box = element("div", { class: "stack", "data-part": "year" }, element("p", { class: "muted" }, "Считаю…"));
  const close = openDialog("Мой год на досках", box, { wide: true });
  try {
    const answer = await call("recap", year ? { year } : {});
    const list = (title, rows) => (rows.length ? element("section", {}, element("h3", {}, title),
      element("ul", { class: "rows" }, rows)) : null);
    box.replaceChildren(...(answer.things || answer.comments
      ? [element("div", { class: "numbertiles" }, tile(answer.boards, word(answer.boards, "доска", "доски", "досок")),
      tile(answer.things, word(answer.things, "вещь на них", "вещи на них", "вещей на них")),
        tile(answer.comments, word(answer.comments, "комментарий", "комментария", "комментариев")),
      tile(answer.boards_made, "начали сами")), monthsNode(answer.months),
    element("div", { class: "yearlists" }, list("Чаще всего ставили",
      answer.kinds.map(({ label, count }) => element("li", {},
        element("div", { class: "row" }, element("span", {}, label), element("b", {}, String(count)))))),
      list("Полнее всего", answer.top_boards.map(({ id, title, count }) =>
        element("li", {}, element("a", { class: "row", href: `#/${id}`, onclick: () => close() }, element("span", {}, title),
          element("b", {}, String(count)))))),
      list("Вместе с вами", answer.people.map(({ name, boards }) =>
        element("li", {}, element("div", { class: "row" }, element("span", {}, name),
          element("b", {}, many(boards, "доска", "доски", "досок"))))))),
    answer.only_last ? element("p", { class: "muted" }, `Посчитаны последние ${answer.only_last} досок.`) : null]
      : [element("p", { class: "empty" }, `За ${answer.year} на досках от вас пока ничего нет.`)]).filter(Boolean),
    element("p", { class: "muted" }, `Год ${answer.year}. Видите только вы. Удалённое не считается.`));
  } catch (error) {
    box.replaceChildren(element("p", { class: "problem" }, error.message));
  }
}

// From 20 December to 10 January: one strip over the list, until it is opened or closed.
export function yearStrip(now = new Date()) {
  const [month, date] = [now.getMonth(), now.getDate()];
  const year = month === 11 && date >= 20 ? now.getFullYear() : month === 0 && date <= 10 ? now.getFullYear() - 1 : 0;
  if (!year || localStorage.getItem(TOLD) === String(year)) {
    return null;
  }
  const done = () => {
    localStorage.setItem(TOLD, String(year));
    strip.remove();
  };
  const strip = element("aside", { class: "newsstrip", "data-part": "year-strip" }, icon("star", 18),
    element("div", { class: "grow" }, `Ваш ${year} год на досках: сколько и с кем`),
    element("button", { type: "button", class: "primary", "data-action": "year", onclick: () => {
      done();
      openYear(year);
    } }, "Посмотреть"), iconButton("close", "Скрыть", done, { class: "tool small" }));
  return strip;
}
