// «Мои» in other shapes (block W): board, seven days, calendar, table, own tabs with a filter; the list of another person who opened it; whom mine is open to.
import { changed } from "tracker/hooks";
import { addDays, fromIso, html, icon, isoDate, raw, toast } from "tracker/base";
import { api, isGuest, loadItems, personName, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { askLevels, showActions } from "tracker/access_kit";
import { boardView, GROUPS, listView } from "tracker/list_view";
import { calendarView } from "tracker/calendar";
import { tableView } from "tracker/table";
import { askWhere, readWhere } from "tracker/list_tools";
import { editRule } from "tracker/rule_edit";
import { empty, tile } from "tracker/views";
import { drawChart } from "tracker/search_page";
import { newPage } from "tracker/pages_page";
import { WEEKDAYS } from "tracker/look";

const MODES = { "": ["Список", "list"], week: ["Неделя", "calendar"], board: ["Доска", "board"], calendar: ["Календарь", "calendar"], table: ["Таблица", "table"] };
const ELSEWHERE = [["#/all/timeline?assignee=me", "Сроки", "timeline"], ["#/all/gallery?assignee=me", "Картинки", "gallery"], ["#/files", "Файлы", "files"]];
const tabOf = id => (state.start.my_tabs || []).find(tab => String(tab.id) === String(id));

export async function loadMyPage({ filter }) {
  if (filter.of) {
    return { ...await api("my_of", { person: filter.of }), check: [], answer: [], blockers: [] };
  }
  const tab = tabOf(filter.tab);
  if (tab) {
    const { items } = await loadItems({ assignee: "me", ...(tab.filter.where ? { where: tab.filter.where } : {}), ...(tab.filter.sort ? { sort: tab.filter.sort } : {}) });
    return { todo: items, check: [], answer: [], blockers: [], sections: [], tab };
  }
  return api("my");
}

export function modesLine({ filter }, extra) {
  if (!state.start.has_work || isGuest()) {
    return "";
  }
  if (filter.of) {
    return html`<div class="filters flat"><p>Список «Мои»: <b>${personName(filter.of)}</b>${extra.level === "edit" ? ". Тебе дали его раскладывать" : ""}</p><a class="ghost" href="#/person/${filter.of}">Страница человека</a><a class="ghost" href="#/my">Мой список</a></div>`;
  }
  return html`<div class="filters flat wk-mymodes">${Object.entries(MODES).map(([mode, [title, look]]) => html`<a class="chipbutton ${mode === (filter.mode || "") && !filter.tab ? "on" : ""}" href="#/my${mode ? `?mode=${mode}` : ""}">${icon(look, 14)} ${title}</a>`)}
    ${(state.start.my_tabs || []).map(tab => html`<a class="chipbutton ${String(tab.id) === filter.tab ? "on" : ""}" href="#/my?tab=${tab.id}">${tab.icon} ${tab.title}</a>`)}<button type="button" class="ghost" data-act="my-more" aria-label="Ещё о «Моих»">Ещё…</button></div>`;
}

const inOrder = (first, second) => (first.my_position ?? Infinity) - (second.my_position ?? Infinity) || first.code.localeCompare(second.code);

// Seven days from today; what is late stands first, what has no day waits on the left.
function weekView(items) {
  const today = isoDate(new Date());
  const days = Array.from({ length: 7 }, (_, index) => addDays(today, index));
  const column = (title, day, list, more = "") => html`<section class="column ${more}" ${day === null ? "" : raw(`data-drop-field="due_date" data-drop-value="${day}" data-myday="${day}"`)}><h3>${title} <span class="count">${list.length || ""}</span></h3><div class="tiles">${list.sort(inOrder).map(item => tile(item))}</div></section>`;
  const late = items.filter(item => item.due_date && item.due_date < today);
  return html`<div class="board wk-myweek">${late.length ? column("Просрочено", null, late, "wk-late") : ""}${days.map((day, index) => column(index ? `${WEEKDAYS[fromIso(day).getDay()]}, ${Number(day.slice(8))}` : "Сегодня", day, items.filter(item => item.due_date === day)))}
    ${column("Без срока", "", items.filter(item => !item.due_date))}</div>`;
}

export function modeView(extra, { filter }) {
  const { todo, tab } = extra;
  const mode = tab ? tab.view : filter.mode;
  if (!todo.length) {
    return empty("Здесь пусто", tab ? "Под условия этой вкладки у тебя ничего нет." : "Тебе ничего не назначено.");
  }
  const group = tab?.filter.group || "";
  return { week: () => weekView(todo), board: () => boardView(todo, { group: group || "status", sections: [], project: "", filter: {} }), calendar: () => calendarView(todo, {}), table: () => tableView(todo, { project: "*", sections: [], group: group || "none", filter: {} }, null) }[mode]?.()
    || listView(todo, { group: group || "status", sections: [], project: "", filter: {} });
}

// The order inside a day belongs to the person, the day belongs to the record.
export async function placeInDay(code, besideCode, isLower, items) {
  const item = items.find(entry => entry.code === code);
  const beside = items.find(entry => entry.code === besideCode);
  const list = items.filter(entry => entry.due_date === beside.due_date && entry !== item).sort(inOrder);
  list.splice(list.indexOf(beside) + (isLower ? 1 : 0), 0, item);
  if (item.due_date !== beside.due_date) {
    await api("set", { code, changes: { due_date: beside.due_date } });
  }
  for (const [index, entry] of list.entries()) {
    if (entry.my_position !== (index + 1) * 1000) {
      await api("my_place", { code: entry.code, place: entry.my_place, position: (index + 1) * 1000 });
    }
  }
  changed();
}

async function askTab(tab = null) {
  const where = await askWhere({ where: tab?.filter.where ? readWhere({ where: JSON.stringify(tab.filter.where) }) : { all: [] } });
  if (where === null) {
    return;
  }
  const values = await ask({ title: tab ? "Вкладка «Моих»" : "Новая вкладка «Моих»", fields: [{ name: "title", title: "Название", value: tab?.title || "", required: true }, { name: "icon", title: "Значок", value: tab?.icon || "" }, { name: "view", title: "Вид", value: tab?.view || "list", options: [["list", "список"], ["board", "доска"], ["table", "таблица"], ["calendar", "календарь"]] },
    { name: "group", title: "Группы", value: tab?.filter.group || "status", options: Object.entries(GROUPS) }, { name: "sort", title: "Порядок", value: tab?.filter.sort || "", options: [["", "свежие сверху"], ["due", "по сроку"], ["priority", "по приоритету"], ["title", "по названию"]] }] });
  if (values) {
    const { id } = await api("tab_save", { title: values.title, icon: values.icon, view: values.view, filter: { ...(where ? { where } : {}), group: values.group, ...(values.sort ? { sort: values.sort } : {}) }, ...(tab ? { id: tab.id } : {}) });
    changed();
    location.hash = `#/my?tab=${id}`;
  }
}

async function share() {
  const { given } = await api("my_shares");
  const levels = await askLevels({ title: "Кому открыт мой список", text: "Человек увидит твои разделы и записи, которые ему и так открыты. «Раскладывает» двигает их по твоим разделам.", rows: state.start.people.filter(person => person.active && person.role !== "guest" && person.id !== state.start.me.person)
    .map(person => [person.id, person.name, given.find(entry => entry.person === person.id)?.level || ""]), levels: [["", "не видит"], ["view", "смотрит"], ["edit", "раскладывает"]] });
  if (levels) {
    for (const person of new Set([...given.map(entry => entry.person), ...Object.keys(levels)])) {
      if ((given.find(entry => entry.person === person)?.level || "") !== (levels[person] || "")) {
        await api("my_share", { person, level: levels[person] || "" });
      }
    }
    toast("Сохранено");
  }
}

export const MODE_ACTIONS = {
  "my-more"(_, { route }) {
    const tab = tabOf(route.filter.tab);
    showActions("Мои", "", [
      ["Новая вкладка со своим отбором", () => askTab().then(() => false)],
      tab && [`Изменить «${tab.title}»`, () => askTab(tab).then(() => false)],
      tab && [`Удалить «${tab.title}»`, async () => {
        await api("tab_remove", { id: tab.id });
        location.hash = "#/my";
      }],
      ...ELSEWHERE.map(([hash, title]) => [`Мои записи: ${title.toLowerCase()}`, () => { location.hash = hash; return false; }]),
      ["Мои записи: графиком", () => drawChart({ assignee: "me", status: "open" }).then(() => false)],
      ["Личные заметки", async () => {
        const { pages } = await api("pages", { kind: "own" });
        if (pages.length) {
          location.hash = `#/page/${pages[0].id}`;
        } else {
          await newPage({ kind: "own", title: "Мои заметки" });
        }
        return false;
      }],
      ["Своё правило: сделать само, когда ко мне пришло", () => editRule({ about: "my", when: [{ on: "assigned", to: state.start.me.person }] }).then(Boolean)],
      ["Чьи списки открыты мне", async () => {
        const { open } = await api("my_shares");
        if (!open.length) {
          toast("Пока никто не открывал тебе свой список");
        } else {
          showActions("Открыты тебе", "", open.map(entry => [`${personName(entry.person)}${entry.level === "edit" ? ": можно раскладывать" : ""}`, () => { location.hash = `#/my?of=${entry.person}`; return false; }]));
        }
        return false;
      }],
      ["Дать другому смотреть или раскладывать мой список", () => share().then(() => false)],
      ["Столбцы таблицы: открыть таблицу", () => { location.hash = "#/my?mode=table"; return false; }],
    ].filter(Boolean));
  },
};
