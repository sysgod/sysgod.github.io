// The past of a table in a window: who changed what, one press takes a change back, brings the whole table to that moment or puts a copy
// of what it was beside it. The service does the work (core/record_history.mjs), so rows in the trash come back too.
import { nameOfRecord } from "./shared/records.mjs";
import { call } from "./api.mjs";
import { element, fullTime, openDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { wordsOfChange } from "./record_panel.mjs";

export function openDataHistory(place) {
  const { store } = place;
  const list = element("ul", { class: "rows journal datapast" });
  const more = element("button", { type: "button", class: "ghost", hidden: true, "data-action": "past-more", onclick: () => read() },
    "Раньше");
  const box = element("div", { class: "datawindow stack" }, list, more);
  let before = 0;

  const act = (change, how) => async () => {
    try {
      const { done } = await call("data_restore", { board: store.boardId, table: place.id, change: change.seq, how });
      place.hurry();
      toast(done);
      close();
      if (how === "copy") {
        place.leave();
      }
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  };

  const line = change => {
    const { byId, set } = place.data;
    const about = change.object === set.id ? "Поля таблицы" : byId.has(change.object) ? nameOfRecord(byId.get(change.object))
      : change.set.text || change.name || "Строка, которой уже нет";
    return element("li", { class: "pastline", "data-change": change.seq }, element("div", { class: "grow" }, element("div", {}, element("b",
      {},
      about), element("span", { class: "muted" }, ` ${change.author_name}, ${fullTime(change.created)}`)),
    element("p", {}, change.object === set.id ? wordsOfSet(change.set) : wordsOfChange(change.set, place.data))),
    place.canEdit ? element("button", { type: "button", class: "ghost small", "data-action": "past-menu", onclick: event => openMenu(
      event.currentTarget, [
        { name: "past_change", icon: "undo", label: "Отменить это изменение", run: act(change, "change") },
        { name: "past_table", icon: "history", label: "Вернуть всю таблицу к этому моменту", run: act(change, "table") },
        { name: "past_copy", icon: "copy", label: "Копия таблицы, какой она была", run: act(change, "copy") }]) }, icon("history", 16),
    "Вернуть") : null);
  };

  async function read() {
    more.disabled = true;
    try {
      const answer = await call("data_history", { board: store.boardId, table: place.id, before });
      list.append(...answer.changes.map(line));
      ({ before } = answer);
      more.hidden = !before;
      if (!list.children.length) {
        list.append(element("li", { class: "empty" }, "Изменений ещё нет"));
      }
    } catch (error) {
      list.append(element("li", { class: "problem" }, error.message));
    }
    more.disabled = false;
  }

  const close = openDialog("Что менялось в таблице", box, { wide: true });
  read();
}

const PARTS = { c: "поля", o: "варианты", w: "правила цвета", g: "этапы", m: "вехи" };
function wordsOfSet(set) {
  if (set.type) {
    return "Таблица появилась";
  }
  const parts = new Set(Object.keys(set).filter(name => name.startsWith("cell.")).map(name => PARTS[name[5]] || "название"));
  const titles = Object.entries(set).filter(([name, value]) => name.endsWith(".title") && value).map(([, value]) => `«${value}»`);
  return [`Изменилось: ${[...parts].join(", ") || "название таблицы"}`, titles.slice(0, 4).join(", ")].filter(Boolean).join(". ");
}
