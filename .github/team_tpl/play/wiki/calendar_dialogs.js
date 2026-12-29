// Windows of the calendar: calendars, addresses, rooms, settings, zones, common free time, news (spec WK-04).
import { serviceAddress } from "./api.js";
import { button, confirmDialog, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { lookAtNotifications } from "./calendar_remind.js";
import { notifications } from "./install.mjs";
import { copyText, findPages, state } from "./state.js";
import { ask, cal, CALLS, change, clockWords, dayWords, field, lengthWords, personName, picker, problem, readZone, tick, zoneCity,
  zoneInput } from "./calendar_state.js";
import * as time from "./calendar_time.js";

// A window with a form: onsubmit returns false to stay open.
function formDialog(title, action, children, submit, options = {}) {
  const note = make("p", { class: "problem", role: "alert", hidden: true });
  const send = make("button", { type: "submit", class: "primary", text: action, data: { role: "submit" } });
  const form = make("form", { class: "dialog-body cal-dialog", onsubmit: async event => {
    event.preventDefault();
    send.disabled = true;
    note.hidden = true;
    try {
      if (await submit() !== false) {
        opened.close();
      }
    } catch (error) {
      note.textContent = error.message;
      note.hidden = false;
    }
    send.disabled = false;
  } }, ...children, note, make("div", { class: "actions" }, button("Отмена", () => opened.close(), { class: "quiet" }), send));
  const opened = openDialog(title, form, options);
  // Not the cross of the window: a person who opened it is going to type.
  form.querySelector("input:not([type=checkbox]):not([type=file])")?.focus();
  return opened;
}

const nameInput = (value, placeholder = "Название") => make("input", { value, placeholder, "aria-label": placeholder, maxlength: "120",
  required: true, data: { role: "name" } });
const reload = async words => {
  await cal.reload();
  toast(words);
};

export function listDialog(kind) {
  const name = nameInput("");
  formDialog(kind === "studio" ? "Общий календарь студии" : "Новый календарь", "Создать",
    [kind === "studio" ? make("p", { class: "soft", text: "Его видит и ведёт вся команда." }) : null, name].filter(Boolean), async () => {
    await ask("calendar_list_save", { title: name.value, kind });
    await reload("Календарь создан");
  });
}

export function renameDialog(calendar) {
  const name = nameInput(calendar.title);
  formDialog("Назвать иначе", "Сохранить", [name], async () => {
    await ask("calendar_list_save", { id: calendar.id, title: name.value });
    await reload("Название изменено");
  });
}

export function callDefault(calendar) {
  const { link: _, ...calls } = CALLS;
  const choice = picker({ "": "Как в настройках", ...calls }, calendar.call || "", { "aria-label": "Звонок по умолчанию" });
  formDialog(`Звонок для «${calendar.title}»`, "Сохранить", [choice], async () => {
    await ask("calendar_list_save", { id: calendar.id, call: choice.value });
    await reload("Сохранено");
  });
}

export function feedDialog() {
  const url = make("input", { type: "text", placeholder: "https://…/basic.ics", "aria-label": "Адрес календаря", required: true,
    inputmode: "url", data: { role: "feed-url" } });
  const name = make("input", { placeholder: "Как назвать, можно пусто", "aria-label": "Как назвать", maxlength: "120" });
  formDialog("Чужой календарь по адресу", "Подключить",
    [make("p", { class: "soft",
    text: "Подойдёт адрес, который кончается на .ics: из Google, Outlook, iCloud, расписания праздников. "
      + "Читается каждую ночь и по кнопке. Встречи только для просмотра, адрес никому не показывается." }), url, name], async () => {
    const { count, problems } = await ask("calendar_feed_add", { url: url.value, title: name.value });
    await reload(`Подключён, встреч: ${count}${problems.length ? `. ${problems[0]}` : ""}`);
  });
}

export function importDialog() {
  const targets = Object.fromEntries(cal.data.calendars.filter(calendar => calendar.can_write).map(
    calendar => [String(calendar.id), calendar.title]));
  const target = picker(targets, Object.keys(targets)[0], { "aria-label": "В какой календарь" });
  const file = make("input", { type: "file", accept: ".ics,text/calendar", "aria-label": "Файл .ics", required: true,
    data: { role: "ics-file" } });
  formDialog("Встречи из файла", "Загрузить", [file, field("В календарь", target)], async () => {
    const { count, problems } = await ask("calendar_ics_import", { text: await file.files[0].text(), calendar: Number(target.value) });
    await reload(`Загружено встреч: ${count}${problems.length ? `. ${problems[0]}` : ""}`);
  });
}

export function baseDialog() {
  const found = make("div", { class: "cal-found" });
  const choice = make("div", { class: "cal-dialog" });
  let chosen = null;
  const search = make("input", { placeholder: "Название страницы с таблицей", "aria-label": "Название страницы с таблицей",
    data: { role: "base-page" }, oninput: async event => {
    const pages = event.target.value.trim().length > 1 ? await findPages(event.target.value) : [];
    found.replaceChildren(...pages.slice(0, 8).map(page => button(page.title, () => pick(page), { icon: "page" })));
  } });
  async function pick(page) {
    try {
      const { path, tables } = await ask("calendar_bases", { path: page.path });
      found.replaceChildren();
      search.value = page.title;
      if (!tables.length) {
        choice.replaceChildren(make("p", { class: "soft", text: "На этой странице нет таблицы с колонкой «Дата»." }));
        chosen = null;
        return;
      }
      const table = picker(Object.fromEntries(tables.map(entry => [entry.name, `${entry.name}, строк ${entry.rows}`])), tables[0].name,
        { "aria-label": "Таблица", onchange: () => fill() });
      const column = make("select", { "aria-label": "Колонка даты" });
      const view = make("select", { "aria-label": "Вид" });
      const fill = () => {
        const own = tables.find(entry => entry.name === table.value);
        column.replaceChildren(...own.dates.map(name => make("option", { value: name, text: name })));
        view.replaceChildren(make("option", { value: "", text: "Все строки" }),
          ...own.views.map(name => make("option", { value: name, text: name })));
      };
      fill();
      choice.replaceChildren(field("Таблица", table), field("Дата", column), field("Вид", view));
      chosen = () => ({ path, table: table.value, column: column.value, view: view.value });
    } catch (error) {
      problem(error);
    }
  }
  formDialog("Таблица вики в календаре", "Показать",
    [make("p", { class: "soft", text: "Строки с датой встанут на свои дни. Перенесённая строка меняется и на странице." }), search, found,
    choice], async () => {
    if (!chosen) {
      throw new Error("Сначала выберите страницу с таблицей");
    }
    await ask("calendar_base_add", chosen());
    await reload("Таблица видна в календаре");
  });
}

export function blockDialog(calendar) {
  const targets = cal.data.calendars.filter(entry => ["main", "own"].includes(entry.kind) && entry.id !== calendar.id);
  if (!targets.length) {
    toast("Нужен второй свой календарь: занимать время будет он");
    return;
  }
  const target = picker(Object.fromEntries(targets.map(entry => [String(entry.id), entry.title])), String(targets[0].id),
    { "aria-label": "В каком календаре", data: { role: "block-target" } });
  const details = tick("С названиями встреч, иначе только «Занят»", false);
  const hide = tick(`Спрятать «${calendar.title}», чтобы время не показывалось дважды`, false);
  formDialog(`Занимать время по «${calendar.title}»`, "Занимать",
    [make("p", { class: "soft", text: "Все встречи этого календаря, и будущие тоже, займут то же время в другом." }),
    field("В календаре", target), details, hide], async () => {
    await ask("calendar_block", { calendar: calendar.id, to: Number(target.value), has_details: details.querySelector("input").checked });
    if (hide.querySelector("input").checked) {
      await ask("calendar_list_save", { id: calendar.id, is_hidden: true });
    }
    await reload("Время занимается само");
  });
}

export function addressDialog(calendar = null) {
  const details = tick("С названиями и подробностями, иначе только «Занят»", true);
  const label = make("input", { placeholder: "Для чего: телефон, почта", "aria-label": "Для чего", maxlength: "80" });
  formDialog(calendar ? `Адрес для «${calendar.title}»` : "Адрес моего календаря", "Дать адрес",
    [make("p", { class: "soft",
    text: "По этому адресу другая программа видит ваши встречи без входа. "
      + "Кто знает адрес, тот видит. Закрыть его можно в настройках в любой момент." }), label, details], async () => {
    const { path } = await ask("calendar_address", { calendar: calendar?.id || 0, has_details: details.querySelector("input").checked,
      label: label.value });
    await copyText(`${serviceAddress() || location.origin}${path}`, "Адрес скопирован. Он показан один раз");
  });
}

export function roomDialog() {
  const list = make("div", { class: "cal-dialog" });
  const draw = rooms => list.replaceChildren(
    ...(rooms.length ? rooms.map(room => make("div", { class: "cal-line" }, make("b", { text: room.title }),
    make("small", { text: [room.place, room.seats ? `мест ${room.seats}` : ""].filter(Boolean).join(", ") }),
    iconButton("trash", `Убрать ${room.title}`, async () => {
      if (await confirmDialog(`Убрать «${room.title}»?`, "Встречи останутся, но без переговорной.", "Убрать", { danger: true })) {
        draw((await ask("calendar_room_save", { id: room.id, is_removed: true })).rooms);
        await cal.reload();
      }
    }))) : [make("p", { class: "soft", text: "Переговорных пока нет" })]));
  draw(cal.data.rooms);
  const [name, place, seats] = [make("input", { placeholder: "Название", "aria-label": "Название переговорной", maxlength: "120",
    data: { role: "room-name" } }), make("input", { placeholder: "Где", "aria-label": "Где", maxlength: "200" }),
    make("input", { type: "number", min: "0", placeholder: "Мест", "aria-label": "Мест" })];
  formDialog("Переговорные", "Добавить", [list, name, place, seats], async () => {
    draw((await ask("calendar_room_save", { title: name.value, place: place.value, seats: Number(seats.value) || 0 })).rooms);
    [name, place, seats].forEach(input => {
      input.value = "";
    });
    await cal.reload();
    return false;
  });
}

// ---------------- zones ----------------
export const saveZones = zones => change("calendar_settings_save", { changes: { zones } });
const ownZones = () => (cal.data.settings.zones.length ? cal.data.settings.zones
  : [{ zone: cal.peek ? cal.data.zone : cal.zone, name: "" }]);

export function zoneMenu(anchor) {
  const zones = ownZones();
  openMenu(anchor, [...zones.slice(1).map(entry => ({ label: `Главный: ${entry.name || zoneCity(entry.zone)}`, icon: "star",
    role: "zone-main", run: () => saveZones([entry, ...zones.filter(other => other !== entry)]) })),
    { label: "Добавить пояс рядом", icon: "plus", role: "zone-add", run: () => zoneDialog("Ещё один пояс", "Добавить",
      zone => saveZones([...zones, { zone, name: "" }])) },
    { label: "Посмотреть из другого города", icon: "globe", note: "Z", role: "zone-peek", run: peekDialog },
    ...zones.map(entry => ({ label: `Имя для ${entry.name || zoneCity(entry.zone)}`, icon: "edit", role: "zone-name",
      run: () => zoneNameDialog(entry, zones) })),
    ...zones.slice(1).map(entry => ({ label: `Убрать ${entry.name || zoneCity(entry.zone)}`, icon: "close", danger: true,
      role: "zone-remove", run: () => saveZones(zones.filter(other => other !== entry)) }))], { label: "Часовые пояса" });
}

function zoneDialog(title, action, run) {
  const input = zoneInput("", { "aria-label": "Город или пояс", data: { role: "zone" } });
  formDialog(title, action, [input], async () => {
    const zone = readZone(input.querySelector("input").value);
    if (!zone) {
      throw new Error("Не знаю такого города. Попробуйте столицу страны");
    }
    await run(zone);
  });
}

function zoneNameDialog(entry, zones) {
  const name = make("input", { value: entry.name, placeholder: zoneCity(entry.zone), "aria-label": "Имя пояса", maxlength: "40",
    data: { role: "zone-name-input" } });
  formDialog("Имя пояса", "Сохранить", [name],
    () => saveZones(zones.map(other => (other === entry ? { ...entry, name: name.value } : other))));
}

export const peekDialog = () => zoneDialog("Посмотреть из другого города", "Посмотреть", async zone => {
  cal.peek = zone;
  await cal.reload();
});

// ---------------- common free time ----------------
export function commonDialog(people, { minutes = cal.data.settings.length, onPick }) {
  const names = [...new Set(people.length ? people : [cal.data.me])];
  const from = make("input", { type: "date", value: time.dayText(Math.max(cal.day, cal.today())), "aria-label": "С какого дня",
    onchange: () => search() });
  const length = picker(Object.fromEntries([15, 30, 45, 60, 90, 120].map(value => [String(value), lengthWords(value)])), String(minutes),
    { "aria-label": "Длина встречи", data: { role: "common-length" }, onchange: () => search() });
  const hours = picker({ work: "В рабочие часы", any: "В любое время" }, "work",
    { "aria-label": "В какие часы", onchange: () => search() });
  const chips = make("div", { class: "cal-chips" });
  const found = make("div", { class: "cal-slots", data: { role: "slots" }, "aria-live": "polite" });
  const drawChips = () => chips.replaceChildren(...names.map(person => button(personName(person), () => {
    if (names.length > 1) {
      names.splice(names.indexOf(person), 1);
      drawChips();
      search();
    }
  }, { class: "quiet small", icon: names.length > 1 ? "close" : "person" })),
    picker({ "": "Ещё человек",
    ...Object.fromEntries(state.people.filter(person => !names.includes(person.id)).map(person => [person.id, person.name])) }, "", {
    "aria-label": "Ещё человек", onchange: event => {
      names.push(event.target.value);
      drawChips();
      search();
    } }));
  let asked = 0;
  // The hours of the question before must not stand under the new names: a press on them would make a meeting in a taken hour.
  async function search() {
    asked += 1;
    const mine = asked;
    found.replaceChildren(make("p", { class: "soft", text: "Ищу общее время…" }));
    const start = time.dayNumber(from.value || time.dayText(cal.today()));
    const answer = await ask("calendar_free", { people: names, from: time.dayText(start), to: time.dayText(start + 13),
      minutes: Number(length.value), hours: hours.value, zone: cal.zone, limit: 200 }).catch(problem);
    if (mine !== asked) {
      return;
    }
    if (!answer) {
      found.replaceChildren(button("Искать ещё раз", search, { class: "quiet" }));
      return;
    }
    const days = new Map();
    answer.slots.forEach(slot => days.set(slot.start.slice(0, 10), [...(days.get(slot.start.slice(0, 10)) || []), slot]));
    found.replaceChildren(...(days.size
      ? [...days].slice(0, 5).map(([day, slots]) => make("section", {}, make("h3", { text: dayWords(time.dayNumber(day)) }),
      make("div", { class: "cal-chips" }, slots.slice(0, 16).map(slot =>
      button(clockWords(slot.start.slice(11)), () => {
        opened.close();
        onPick({ all_day: false, start: slot.start, end: slot.end }, names);
      }, { class: "quiet small", data: { slot: slot.start } })))))
        : [make("p", { class: "soft", text: "За две недели общего времени нет. Возьмите встречу короче или «В любое время»." })]),
        ...answer.notes.map(note => make("small", { text: note })));
  }
  const opened = openDialog("Свободное время", make("div", { class: "dialog-body" }, chips,
    make("div", { class: "cal-line" }, from, length, hours), found), { wide: true });
  drawChips();
  search();
}

export async function copyFreeText() {
  const [first, last] = cal.range();
  const start = Math.max(first, cal.today());
  const answer = await ask("calendar_free_text", { from: time.dayText(start), to: time.dayText(Math.max(start, Math.min(last, start + 13))),
    minutes: cal.data.settings.length, zone: cal.zone }).catch(problem);
  if (answer) {
    await copyText(answer.text, answer.days ? "Свободное время скопировано словами" : "В эти дни свободного времени нет");
  }
}

// ---------------- news ----------------
export async function newsDialog() {
  const { news } = await ask("calendar_news");
  const body = make("div", { class: "dialog-body" }, news.length
    ? news.map(entry => make("button", { type: "button", class: `list-row ${entry.seen ? "" : "is-new"}`, onclick: () => {
    opened.close();
    if (entry.event && entry.kind !== "removed") {
      cal.openById(entry.event);
    }
  } }, make("b", { text: entry.text }),
    make("small", { text: new Date(entry.created).toLocaleString("ru-RU",
    { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })))
    : make("p", { class: "soft", text: "Приглашений и переносов пока нет" }));
  const opened = openDialog("Новости календаря", body);
  await ask("calendar_news_seen");
  cal.data.news = 0;
  cal.redraw();
}

// ---------------- settings ----------------
const set = (name, value) => change("calendar_settings_save", { changes: { [name]: value } });

const NOTICE_WORDS = { on: "Приходят, даже когда документы закрыты", off: "Выключены: напоминание будет только на открытой странице",
  blocked: "Запрещены в настройках браузера", missing: "Этот браузер их не умеет" };

// Notifications of this device: reminders, invitations, bookings of guests. The service sends them (Tools/ServiceKit/push.mjs).
function noticeRow() {
  const about = make("small", { text: "Смотрю…" });
  const input = make("input", { type: "checkbox", role: "switch", disabled: true, data: { role: "notices" }, onchange: async () => {
    input.disabled = true;
    await (input.checked ? notifications.turnOn(ask) : notifications.turnOff(ask)).catch(problem);
    show();
  } });
  const show = async () => {
    const answer = await notifications.state().catch(() => "missing");
    input.checked = answer === "on";
    input.disabled = answer === "blocked" || answer === "missing";
    about.textContent = NOTICE_WORDS[answer];
    lookAtNotifications();
  };
  show();
  return make("label", { class: "cal-tick cal-notice" }, input, make("span", {}, "Уведомления на этом устройстве", about));
}

export function settingsDialog(first = "view") {
  const { settings } = cal.data;
  const number = (name, low, high) => make("input", { type: "number", min: String(low), max: String(high), value: String(settings[name]),
    "aria-label": name, data: { setting: name }, onchange: event => set(name, Number(event.target.value)) });
  const check = (label, name) => tick(label, settings[name], { data: { setting: name },
    onchange: event => set(name, event.target.checked) });
  const choose = (name, values) => picker(values, String(settings[name]),
    { data: { setting: name }, "aria-label": name, onchange: event => set(name, typeof settings[name] === "number"
    ? Number(event.target.value) : event.target.value) });
  const calls = { none: "Без звонка", personal: "Моя ссылка", studio: "Звонок студии" };
  const sections = {
    view: ["Вид", () => [field("Неделя начинается", choose("first_day", { 0: "С понедельника", 5: "С субботы", 6: "С воскресенья" })),
      field("Часы", picker({ false: "14:00", true: "2 PM" }, String(settings.is_12_hours),
      { data: { setting: "is_12_hours" }, "aria-label": "Часы",
      onchange: event => set("is_12_hours", event.target.value === "true") })), check("Показывать выходные", "has_weekends"),
        check("Номера недель", "has_week_numbers"), check("Показывать встречи, на которые я не иду", "shows_declined"),
        check("Прошедшее бледнее", "dims_past"),
    field("Несколько дней: сколько", number("days", 1, 14)), field("Высота часа",
      make("input", { type: "range", min: "32", max: "96", step: "8", value: String(settings.hour_height), "aria-label": "Высота часа",
      onchange: event => set("hour_height", Number(event.target.value)) }))]],
    meet: ["Новые встречи", () => [field("Длина",
      choose("length", Object.fromEntries([15, 25, 30, 45, 50, 60, 90].map(minutes => [minutes, lengthWords(minutes)])))),
      field("Напомнить", picker({ "": "Не напоминать", 0: "В начале", 5: "За 5 минут", 10: "За 10 минут",
      15: "За 15 минут", 30: "За 30 минут", 60: "За час" }, String(settings.reminders[0] ?? ""),
        { "aria-label": "Напомнить", data: { setting: "reminders" }, onchange: event => set("reminders", event.target.value === "" ? []
        : [Number(event.target.value)]) })),
    check("Со звуком", "has_sound"), noticeRow(),
      field("Звонок, когда кто-то приглашён", choose("call", calls)),
    field("Моя постоянная ссылка", make("input", { type: "url", value: settings.personal_call, placeholder: "https://meet.google.com/…",
      "aria-label": "Моя постоянная ссылка", data: { setting: "personal_call" },
      onchange: event => set("personal_call", event.target.value) })),
    field("Папка заметок", make("input", { value: settings.notes_folder, placeholder: "StudioDocs/Meetings", "aria-label": "Папка заметок",
      onchange: event => set("notes_folder", event.target.value) }))]],
    accounts: ["Подключённые", accountRows],
  };
  const holder = make("div", { class: "dialog-body cal-dialog" });
  const tabs = make("div", { class: "cal-segment", role: "tablist" });
  const open = async name => {
    tabs.replaceChildren(...Object.entries(sections).map(([key, [title]]) => button(title, () => open(key),
      { class: key === name ? "is-on" : "", role: "tab", "aria-selected": String(key === name), data: { tab: key } })));
    holder.replaceChildren(tabs, ...(await sections[name][1]()));
  };
  openDialog("Настройки календаря", holder, { wide: true });
  open(first).catch(problem);
}

// Everything that is connected, with its state: whose login, the tracker, others by address, tables, addresses given out, blocks.
async function accountRows() {
  const [{ calendars, blocks }, { addresses }] = await Promise.all([ask("calendar_lists"), ask("calendar_addresses")]);
  const titleOf = id => calendars.find(calendar => calendar.id === id)?.title || "все свои";
  const row = (name, note, ...actions) => make("div", { class: "cal-account", data: { account: name } },
    make("div", {}, make("b", { text: name }), make("small", { text: note })), ...actions);
  const stateOf = calendar => (calendar.kind === "feed" ? calendar.problem
    || `прочитан ${new Date(calendar.last_read).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}, ${calendar.site}`
    : calendar.kind === "tracker" ? cal.work.problems.find(entry => entry.calendar === calendar.id)?.text || "работает"
      : `страница ${calendar.path}`);
  return [make("p", { class: "soft", text: `Вход один на все сервисы студии: ${state.me.name}. Отдельного пароля у календаря нет.` }),
    ...calendars.filter(calendar => ["feed", "tracker", "base"].includes(calendar.kind)).map(
      calendar => row(calendar.title, stateOf(calendar), calendar.kind === "feed" ? button("Прочитать", async () => {
      await change("calendar_feed_refresh", { calendar: calendar.id }, "Прочитано");
    }, { class: "quiet small" }) : null)), make("h3", { text: "Адреса моего календаря" }),
    ...(addresses.length ? addresses.map(entry => row(entry.label || titleOf(entry.calendar),
      `${titleOf(entry.calendar)}, ${entry.has_details ? "с названиями" : "только «Занят»"}, ${entry.last_used ? `читали ${new Date(entry.last_used).toLocaleDateString("ru-RU")}` : "ещё не читали"}`,
      button("Закрыть", async event => {
        await ask("calendar_address_remove", { id: entry.id }).catch(problem);
        event.target.closest(".cal-account").remove();
      }, { class: "quiet small", data: { role: "close-address" } }))) : [make("p", { class: "soft", text: "Адресов не выдано" })]),
        button("Дать адрес всего календаря", () => addressDialog(), { class: "quiet", icon: "share" }),
    ...(blocks.length ? [make("h3", { text: "Занимается само" }),
      ...blocks.map(block => row(block.event ? `Одна встреча из «${block.source_title}»` : block.source_title,
      `в «${titleOf(block.target)}», ${block.has_details ? "с названием" : "только «Занят»"}`,
      button("Больше не занимать", async event => {
        await change("calendar_unblock", { id: block.id }, "Время свободно");
        event.target.closest(".cal-account")?.remove();
      }, { class: "quiet small" })))] : [])];
}
