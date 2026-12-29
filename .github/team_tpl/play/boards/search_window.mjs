// Search over all boards from any page, Ctrl + Shift + F (spec BD-03 §8b): what kind, whose, in which space.
import { call } from "./api.mjs";
import { element, openDialog } from "./dom.mjs";
import { choose, studioPeople } from "./page_parts.mjs";

const KINDS = [["", "Всё"], ["sticky", "Стикеры"], ["text", "Тексты"], ["shape", "Фигуры"], ["frame", "Рамки"], ["card", "Карточки"],
  ["doc", "Документы"], ["table", "Таблицы"],
  ["talk", "Обсуждения"], ["story", "Рассказы голосом"]];
const KIND_NAME = { sticky: "стикер", text: "текст", shape: "фигура", frame: "рамка", card: "карточка", doc: "документ", table: "таблица",
  comment: "обсуждение", reply: "обсуждение",
  mindmap: "карта мыслей", kanban: "канбан", picture: "картинка", link: "ссылка" };

// The words found are marked by nodes, never by markup.
function marked(text, query) {
  const place = text.toLowerCase().indexOf(query.toLowerCase());
  return place < 0 ? [text] : [text.slice(Math.max(0, place - 60), place), element("mark", {}, text.slice(place, place + query.length)),
    text.slice(place + query.length)];
}

export async function openSearch({ query = "" } = {}) {
  if (document.querySelector("[data-part=search-all]")) {
    return;
  }
  const given = { type: "", owner: "", space: "" };
  const found = element("div", { class: "stack", "aria-live": "polite" });
  const input = element("input", { type: "search", value: query, placeholder: "Слово с любой доски",
    "aria-label": "Искать на всех досках", oninput: () => {
    clearTimeout(input.timer);
    input.timer = setTimeout(find, 250);
  } });
  const pick = (name, options, label) => choose(options, "", value => {
    given[name] = value;
    find();
  }, { "data-filter": name, "aria-label": label });
  const [{ spaces }, { people }] = await Promise.all([call("spaces", {}).catch(() => ({ spaces: [] })), studioPeople()]);
  const filters = element("div", { class: "searchfilters" }, pick("type", KINDS, "Что искать"),
    pick("owner", [["", "Чьи угодно"], ["me", "Мои доски"], ...people.map(({ id, name }) => [id, name])], "Чьи доски"),
    spaces.length ? pick("space", [["", "Везде"], ...spaces.filter(space => space.level).map(space => [space.id, space.title])], "Где")
      : null);
  let asked = 0;
  async function find() {
    const words = input.value.trim();
    const mine = ++asked;
    if (!words) {
      found.replaceChildren();
      return;
    }
    const where = Object.fromEntries(Object.entries({ owner: given.owner, space: given.space }).filter(([, value]) => value));
    try {
      const [{ objects }, { boards }] = await Promise.all([call("find", { query: words, ...where,
        ...(given.type ? { type: given.type } : {}) }),
        given.type ? { boards: [] } : call("boards", { query: words, ...where })]);
      if (mine !== asked) {
        return;
      }
      const named = boards.filter(board => board.title.toLowerCase().includes(words.toLowerCase())).slice(0, 8);
      const row = (address, title, about) => element("li", {}, element("a", { class: "row", href: address, onclick: () => close() },
        element("b", {}, title), element("span", { class: "muted" }, about)));
      found.replaceChildren(...[named.length ? element("ul", { class: "rows", "data-part": "found-boards" },
        named.map(board => row(`#/${board.id}`, marked(board.title, words),
        [board.space_title || board.project, board.updated_by].filter(Boolean).join(" · ")))) : null,
      objects.length ? element("ul", { class: "rows", "data-part": "found-objects" },
        objects.map(object => row(`#/${object.board}/${object.id}`, marked(object.text, words),
        `${KIND_NAME[object.type] || "объект"} · ${object.board_title}`))) : null,
      named.length + objects.length ? null : element("p", { class: "muted" }, "Ничего не нашлось.")].filter(Boolean));
    } catch (error) {
      found.replaceChildren(element("p", { class: "problem" }, error.message));
    }
  }
  const close = openDialog("Поиск по доскам", element("div", { class: "stack searchall", "data-part": "search-all" }, input, filters,
    found), { wide: true });
  input.focus();
  find();
}
