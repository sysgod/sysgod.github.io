// The tab «Таблицы извне» (spec WK-07): tables that fill themselves from an address, GitHub, the Tracker, or by a command.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { dayOf, part, pick, say } from "./deskparts.js";
import { openPagePick } from "./dialogs.js";
import { button, confirmDialog, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { soft } from "./screens.js";

const TYPES = { text: "текст", number: "число", date: "дата", checkbox: "галочка", select: "выбор", multi: "несколько", link: "ссылка",
  person: "человек", email: "почта" };
const EVERY = { "": "Только по нажатию", "every 15 minutes": "Каждые 15 минут", "every 60 minutes": "Каждый час",
  "every 6 hours": "Каждые 6 часов", "every day": "Раз в день" };
const PLACES = { json: ["Адрес", "https://example.com/data.json"], csv: ["Адрес", "https://example.com/data.csv"],
  github: ["Репозиторий", "owner/name"], tracker: ["Проект Трекера", "Пусто: все проекты"], given: ["", ""] };

// First what comes from there, then which of it becomes columns.
function sourceDialog(kinds, gone, others, redraw) {
  const place = {};
  const page = make("b", { text: "не выбрана" });
  const name = make("input", { "aria-label": "Имя таблицы", required: true, maxlength: 80 });
  const address = make("input", { "aria-label": "Адрес" });
  const inside = make("input", { "aria-label": "Где в ответе список", placeholder: "data.items" });
  const header = make("input", { "aria-label": "Заголовок с ключом", placeholder: "Authorization", autocomplete: "off" });
  const value = make("input", { type: "password", "aria-label": "Значение ключа", autocomplete: "off" });
  const [addressLine, insideLine] = [line("Адрес", address), line("Где в ответе список", inside, "Пусто: найти самой")];
  const keyLine = make("details", { class: "more-settings" }, make("summary", { text: "Адрес открывается по ключу" }),
    make("div", { class: "form-lines" }, line("Заголовок", header), line("Значение", value, "Хранится у сервиса, никому не показывается")));
  const show = kind => {
    [address.placeholder] = [PLACES[kind][1]];
    addressLine.querySelector("span").textContent = PLACES[kind][0];
    addressLine.hidden = kind === "given";
    insideLine.hidden = kind !== "json";
    keyLine.hidden = !["json", "csv"].includes(kind);
  };
  const kind = pick("Откуда строки", kinds, "json", show);
  show("json");
  const given = () => ({ kind: kind.value, ...(address.value.trim() ? { address: address.value.trim() } : {}),
    ...(inside.value.trim() ? { list_path: inside.value.trim() } : {}),
    ...(header.value.trim() && value.value ? { secret: { header: header.value.trim(), value: value.value } } : {}) });
  formDialog("Таблица извне", [line("Откуда строки", kind), addressLine, insideLine, keyLine, line("Имя таблицы", name),
    make("div", { class: "form-line" }, make("span", { text: "На какой странице" }), page, button("Выбрать страницу", async () => {
    const found = await openPagePick("На какую страницу поставить таблицу?");
    if (found) {
      place.path = found.path;
      page.textContent = found.title;
    }
  }, { class: "quiet small", icon: "page", data: { role: "source-page" } }))], "Посмотреть, что придёт", async () => {
    if (!place.path) {
      throw new Error("Выберите страницу для таблицы");
    }
    const look = await call("source_look", given());
    columnsDialog({ ...given(), path: place.path, name: name.value.trim() }, look, { gone, others, redraw });
  });
}

function columnsDialog(given, look, { gone, others, redraw }) {
  const ready = new Map((look.columns || []).map(column => [column.field, column]));
  const fields = look.fields.length ? look.fields : (look.columns || []).map(column => ({ ...column, sample: "" }));
  const relations = Object.fromEntries(others.map(source => [`relation ${source.id}`, `связь с «${source.name}»`]));
  const rows = fields.map(field => {
    const mark = make("input", { type: "checkbox", checked: ready.size ? ready.has(field.field) : fields.length <= 12 || field.isKey,
      "aria-label": `Брать ${field.field}` });
    const column = make("input",
      { "aria-label": `Колонка для ${field.field}`, value: ready.get(field.field)?.column || field.field.split(".").pop() });
    const type = pick(`Вид ${field.field}`, { ...TYPES, ...relations }, ready.get(field.field)?.type || field.type);
    return { field, mark, column, type,
      element: make("div", { class: "column-pair is-source" },
      make("label", { class: "scope" }, mark,
      make("span", {}, make("b", { text: field.field }), make("small", { text: field.sample || "пусто" }))), column, type) };
  });
  const free = make("textarea", { "aria-label": "Поля через запятую", rows: 2, placeholder: "sku, name, price" });
  const keys = Object.fromEntries(fields.map(field => [field.field, field.field]));
  const key = fields.length ? pick("По какому полю узнавать строку", keys, look.key || fields.find(field => field.isKey)?.field
    || fields[0].field) : make("input", { "aria-label": "По какому полю узнавать строку", required: true, placeholder: "sku" });
  const every = pick("Как часто обновлять", EVERY, "");
  const vanished = pick("Что делать с исчезнувшими", gone, "keep");
  const dates = fields.filter(field => (ready.get(field.field)?.type || field.type) === "date");
  const days = make("input", { type: "number", min: 0, max: 3650, value: 0, "aria-label": "Держать записи, дней" });
  const dayField = pick("По какой дате", Object.fromEntries(dates.map(field => [field.field, field.field])), dates[0]?.field || "");
  const isOpen = !["tracker", "given"].includes(given.kind);
  formDialog(`Таблица «${given.name}»`,
    [soft(fields.length ? `Сейчас там записей: ${look.total}. Пришедшие колонки только для чтения, свои колонки рядом останутся вашими.`
    : "Строки будет приносить ваша программа командой source_give."),
    fields.length ? make("div", { class: "column-pairs" }, rows.map(row => row.element)) : line("Поля через запятую", free),
    line("По какому полю узнавать строку", key, "У каждой записи оно своё: номер, код, адрес"), isOpen ? line("Как часто обновлять", every)
      : null, line("Если запись исчезла", vanished), dates.length ? line("Держать записи, дней", days, "0: все") : null,
      dates.length > 1 ? line("По какой дате", dayField) : null], "Сделать таблицу", async () => {
    const chosen = fields.length ? rows.filter(row => row.mark.checked || row.field.field === key.value)
      .map(row => ({ field: row.field.field, column: row.column.value.trim(),
      ...(row.type.value.startsWith("relation ") ? { type: "relation", to: Number(row.type.value.split(" ")[1]) }
        : { type: row.type.value }) })) : free.value.split(/[\n,]+/).map(word => word.trim()).filter(Boolean).map(field => ({ field }));
    const made = await call("source_make",
      { ...given, key: key.value.trim(), columns: chosen, every: isOpen ? every.value : "", gone: vanished.value,
      ...(Number(days.value) ? { days: Number(days.value), day_field: dayField.value } : {}) });
    toast(made.first?.error ? `Таблица готова, но строки пока не пришли: ${made.first.error}` : "Таблица готова и наполнена");
    redraw();
  }, { wide: true });
}

function changeDialog(source, gone, redraw) {
  const every = pick("Как часто обновлять", { ...EVERY, ...(source.every ? { keep: "Как сейчас" } : {}) }, source.every ? "keep" : "");
  const known = Object.fromEntries(Object.entries(gone).filter(([name]) => name !== "mark" || source.gone === "mark"));
  const vanished = pick("Если запись исчезла", known, source.gone);
  const days = make("input", { type: "number", min: 0, max: 3650, value: source.days || 0, "aria-label": "Держать записи, дней" });
  formDialog(`Связь: ${source.name}`, [["json", "csv", "github"].includes(source.kind) ? line("Как часто обновлять", every) : null,
    line("Если запись исчезла", vanished), line("Держать записи, дней", days, "0: все")].filter(Boolean), "Сохранить", async () => {
    await call("source_set", { id: source.id, ...(every.value === "keep" ? {} : { every: every.value }), gone: vanished.value,
      ...(Number(days.value) !== (source.days || 0) ? { days: Number(days.value) } : {}) });
    toast("Сохранено");
    redraw();
  });
}

function sourceRow(source, gone, redraw) {
  const run = (operation, given, words) => async () => {
    try {
      const answer = await call(operation, { id: source.id, ...given });
      toast(answer.error || words);
      redraw();
    } catch (error) {
      say(error);
    }
  };
  const isPaused = source.state === "paused";
  const menu = event => openMenu(event.currentTarget,
    [{ label: "Изменить", icon: "edit", role: "source-set", run: () => changeDialog(source, gone, redraw) },
    { label: isPaused ? "Продолжить" : "Пауза", icon: "clock", role: "source-pause",
      run: run("source_set", { paused: !isPaused }, isPaused ? "Обновляется снова" : "На паузе") },
    { label: "Разорвать связь", icon: "close", role: "source-close", note: "Строки останутся обычной таблицей", run: async () => {
      if (await confirmDialog("Разорвать связь?", "Строки останутся, но обновляться перестанут.", "Разорвать", { danger: true })) {
        run("source_close", {}, "Теперь это обычная таблица")();
      }
    } }], { label: source.name });
  return make("div", { class: "list-row", data: { source: source.name } },
    make("div", { class: "desk-words" }, make("a", { href: pageAddress(source.path) }, make("b", { text: source.name })),
    make("small", { text: `${source.words}${source.address ? `: ${source.address}` : ""}, строк ${source.rows ?? 0}` }),
    make("small", { class: source.state === "error" ? "is-late-word" : null,
      text: [source.says, source.note, source.last ? `обновлено ${timeText(source.last)}` : "",
      source.due && !isPaused ? `следующий раз ${timeText(source.due)}` : ""].filter(Boolean).join(" · ") })),
  make("div", { class: "actions" }, source.kind === "given" ? null
    : button("Обновить", run("source_run", {}, "Обновлено"), { class: "quiet small", icon: "sync", data: { role: "source-run" } }),
    button("Ещё", menu, { class: "quiet small", data: { role: "source-menu" } })));
}

export async function drawSources(box, redraw) {
  const { sources, kinds, gone } = await call("sources");
  box.append(soft("Таблица сама берёт строки из открытого адреса, GitHub или Трекера. Пришедшее нельзя испортить рукой, а рядом живут ваши "
    + "колонки."), make("div", { class: "actions chips" },
    button("Новая таблица извне", () => sourceDialog(kinds, gone, sources, redraw),
      { class: "primary", icon: "plus", data: { role: "source-new" } })),
      make("div", { class: "rows" }, sources.length ? sources.map(source => sourceRow(source, gone, redraw))
      : soft("Таких таблиц пока нет.")));
}

// «Откуда строки»: from a cell or the head of a column that came from elsewhere.
export async function sourceInfo(id) {
  const { sources, gone } = await call("sources");
  const source = sources.find(entry => entry.id === id);
  if (!source) {
    toast("Связь этой таблицы разорвана");
    return;
  }
  const box = make("div", { class: "rows" });
  const opened = openDialog("Откуда строки",
    make("div", { class: "dialog-body" }, soft("Эти колонки приходят сами, рукой их не меняют. Свои колонки добавляйте рядом."), box,
    part("Что приходит", "", make("p", { text: source.columns.map(column => column.column).join(", ") })),
    make("small", { class: "soft",
      text: `Связь сделал ${source.author}${source.last ? `, последнее обновление ${dayOf(source.last)}` : ""}` })));
  box.append(sourceRow(source, gone, () => opened.close()));
}
