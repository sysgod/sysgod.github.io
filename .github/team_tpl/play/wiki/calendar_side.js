// The left column of the calendar: a small month, calendars, people, things without a date (spec WK-04 «Слева»).
import { button, confirmDialog, icon, iconButton, make, openMenu } from "./dom.js";
import { state } from "./state.js";
import { ask, cal, change, COLOURS, dateNumber, dayName, dayWords, monthOf, nameOfEntry, nowPlace, personName, picker,
  problem } from "./calendar_state.js";
import { addressDialog, baseDialog, blockDialog, callDefault, feedDialog, importDialog, listDialog, renameDialog,
  roomDialog } from "./calendar_dialogs.js";
import { placeUnder } from "./calendar_grid.js";
import * as time from "./calendar_time.js";

const KIND_ICONS = { feed: "globe", base: "table", tracker: "check", studio: "home" };
let month = null;
let undated = null;

// ---------------- the small month ----------------
function drawSmallMonth(redraw) {
  const shown = month ?? cal.day;
  const start = time.dayNumber(`${time.dayText(shown).slice(0, 7)}-01`);
  const first = time.weekStart(start, cal.data.settings.first_day);
  const today = nowPlace().day;
  const step = direction => () => {
    month = time.dayNumber(`${time.dayText(start + (direction > 0 ? 32 : -1)).slice(0, 7)}-01`);
    redraw();
  };
  const days = Array.from({ length: 42 }, (_, index) => first + index);
  return make("section", { class: "cal-small" },
    make("header", {}, make("b", { text: `${monthOf(start)} ${time.dayText(start).slice(0, 4)}` }),
    iconButton("chevron", "Прошлый месяц", step(-1), { class: "is-back" }), iconButton("chevron", "Следующий месяц", step(1))),
    make("div", { class: "cal-small-days" }, days.slice(0, 7).map(day => make("span", { text: dayName(day) })),
      days.map(day => make("button", { type: "button", "aria-label": time.dayText(day),
      class: [day === today ? "is-today" : "", day === cal.day ? "is-shown" : "", monthOf(day) === monthOf(start) ? ""
        : "is-outside"].join(" "), text: String(dateNumber(day)), onclick: () => {
        month = null;
        cal.show(cal.view, day);
      } }))));
}

// ---------------- calendars ----------------
const save = (calendar, given, words) => change("calendar_list_save", { id: calendar.id, ...given }, words);

function moveList(calendar, step) {
  const order = cal.data.calendars.map(entry => entry.id);
  const from = order.indexOf(calendar.id);
  const to = from + step;
  if (to < 0 || to >= order.length) {
    return null;
  }
  order.splice(from, 1);
  order.splice(to, 0, calendar.id);
  return change("calendar_list_order", { order });
}

function calendarMenu(anchor, calendar) {
  const isOwn = ["main", "own"].includes(calendar.kind);
  const isMain = cal.data.settings.calendar ? cal.data.settings.calendar === calendar.id : calendar.kind === "main";
  openMenu(anchor, [{ label: "Только этот", icon: "eye", role: "only", run: async () => {
    for (const other of cal.data.calendars.filter(entry => entry.is_hidden === (entry.id === calendar.id))) {
      await ask("calendar_list_save", { id: other.id, is_hidden: other.id !== calendar.id }).catch(problem);
    }
    await cal.reload();
  } }, calendar.can_write && !isMain ? { label: "Новые встречи сюда", icon: "check", role: "default",
    run: () => change("calendar_settings_save", { changes: { calendar: calendar.id } }, `Новые встречи идут в «${calendar.title}»`) }
    : null,
  calendar.kind === "tracker" ? null : { label: "Назвать иначе", icon: "edit", role: "rename", run: () => renameDialog(calendar) },
  isOwn ? { label: calendar.sharing === "titles" ? "Другим показывать только «Занят»" : "Другим показывать названия", icon: "eye",
    role: "sharing",
    run: () => save(calendar, { sharing: calendar.sharing === "titles" ? "busy" : "titles" }, calendar.sharing === "titles"
      ? "Другие видят только «Занят»" : "Другие видят названия и время") } : null,
  isOwn || calendar.kind === "feed" ? { label: calendar.takes_time ? "Не считать занятым временем" : "Считать занятым временем",
    icon: "clock", role: "takes-time", run: () => save(calendar, { takes_time: !calendar.takes_time }, "Сохранено") } : null,
  calendar.can_write ? { label: "Звонок по умолчанию", icon: "video", role: "call-default", run: () => callDefault(calendar) } : null,
  ["main", "own", "studio", "feed"].includes(calendar.kind) ? { label: "Занимать время в другом календаре", icon: "lock", role: "block-all",
    run: () => blockDialog(calendar) } : null,
  isOwn ? { label: "Адрес для другой программы", icon: "share", role: "address", run: () => addressDialog(calendar) } : null,
  calendar.kind === "feed" ? { label: "Прочитать сейчас", icon: "sync", role: "refresh",
    run: () => change("calendar_feed_refresh", { calendar: calendar.id }, "Прочитано") } : null,
  { label: "Выше", icon: "up", role: "up", run: () => moveList(calendar, -1) },
    { label: "Ниже", icon: "down", role: "down", run: () => moveList(calendar, 1) },
  ...Object.entries(COLOURS).map(([colour, label]) => ({ label, swatch: colour, isActive: calendar.colour === colour,
    role: `colour-${colour}`, run: () => save(calendar, { colour }, "") })),
  ["main", "tracker"].includes(calendar.kind) ? null : { label: "Убрать", icon: "trash", danger: true, role: "remove-list",
    run: async () => {
    const words = calendar.can_write ? "Календарь удалится вместе со всеми встречами в нём." : "Встречи из него больше не будут видны.";
    if (await confirmDialog(`Убрать «${calendar.title}»?`, words, "Убрать", { danger: true })) {
      await change("calendar_list_remove", { id: calendar.id }, "Календарь убран");
    }
  } }], { label: `Календарь ${calendar.title}` });
}

function drawCalendar(calendar) {
  const problem = calendar.problem || cal.work.problems.find(entry => entry.calendar === calendar.id)?.text || "";
  const box = make("input", { type: "checkbox", checked: !calendar.is_hidden, "aria-label": `Показывать ${calendar.title}`,
    onchange: () => save(calendar, { is_hidden: !calendar.is_hidden }, "") });
  return make("div", { class: `cal-list-row tone-${calendar.colour}`, data: { calendar: calendar.title } },
    make("label", {}, box, KIND_ICONS[calendar.kind] ? icon(KIND_ICONS[calendar.kind]) : null, make("span", { text: calendar.title })),
    problem ? make("span", { class: "cal-problem", title: problem, role: "img", "aria-label": problem }, icon("warning")) : null,
      iconButton("more", `Действия: ${calendar.title}`, event => calendarMenu(event.currentTarget, calendar)));
}

function addMenu(anchor) {
  openMenu(anchor, [{ label: "Новый календарь", icon: "calendar", role: "new-list", run: () => listDialog("own") },
    { label: "Общий календарь студии", icon: "home", role: "new-studio", run: () => listDialog("studio") },
    { label: "Чужой календарь по адресу", icon: "globe", role: "new-feed", run: feedDialog },
      { label: "Таблица вики с датами", icon: "table", role: "new-base", run: baseDialog },
    { label: "Встречи из файла .ics", icon: "download", role: "import", run: importDialog },
      { label: "Переговорные", icon: "board", role: "rooms", run: roomDialog },
    { label: "Все подключённые", icon: "list", role: "accounts", run: () => cal.openSettings("accounts") }],
      { label: "Добавить календарь" });
}

// ---------------- people ----------------
// A person is pulled onto the grid: a meeting for two at that place.
function addPull(row, person) {
  row.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.pointerType !== "mouse" || event.target.closest("button, input")) {
      return;
    }
    let ghost = null;
    const onMove = moved => {
      if (!ghost && Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) > 6) {
        ghost = document.body.appendChild(make("div", { class: "cal-ghost cal-pulled", text: row.dataset.pull }));
      }
      if (ghost) {
        Object.assign(ghost.style, { left: `${moved.clientX + 8}px`, top: `${moved.clientY + 8}px` });
      }
    };
    const onUp = async ended => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      if (ghost) {
        ghost.remove();
        const target = placeUnder(ended.clientX, ended.clientY);
        if (target) {
          person.drop(target);
        }
      }
    };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
  });
}

const placeOf = target => {
  const length = cal.data.settings.length;
  const start = time.wallText(target.day, target.minute === null ? 600 : Math.max(0, Math.round((target.minute - 7) / 15) * 15));
  return { all_day: false, start, end: time.addMinutes(start, length) };
};

export const meetPerson = (person, place = null) => cal.startDraft({ ...(place || cal.nextFree()),
  title: `${personName(cal.data.me) === "Вы" ? state.me.name : cal.data.me} и ${personName(person)}`,
  people: [{ person: cal.data.me }, { person }] });

function drawPerson(id) {
  const other = cal.data.others.find(entry => entry.person === id);
  const isAway = other?.away.some(period => nowPlace().day >= time.dayNumber(period.start) && nowPlace().day <= time.dayNumber(period.end));
  const isPinned = cal.data.settings.pinned.includes(id);
  const note = !other ? "" : isAway ? "в отпуске" : other.has_hours
    ? `${other.hours.from} - ${other.hours.to}, ${time.wallOf(other.zone, Date.now() + cal.clockShift).slice(11)}`
    : time.wallOf(other.zone, Date.now() + cal.clockShift).slice(11);
  const row = make("div", { class: "cal-list-row cal-mate", data: { mate: personName(id), pull: personName(id) } },
    make("label", {}, make("input", { type: "checkbox", checked: cal.people.has(id), "aria-label": `Календарь: ${personName(id)}`,
    onchange: () => {
    cal.togglePerson(id);
  } }), make("span", {}, personName(id), note ? make("small", { text: note }) : null)),
    iconButton("more", `Действия: ${personName(id)}`, event => openMenu(event.currentTarget, [
    { label: "Встреча вдвоём", icon: "calendar", role: "meet", run: () => meetPerson(id) },
      { label: "Найти общее время", icon: "clock", role: "common-with", run: () => cal.findCommon([cal.data.me, id]) },
    { label: isPinned ? "Открепить" : "Закрепить в списке", icon: "star", role: "pin",
      run: () => change("calendar_settings_save",
      { changes: { pinned: isPinned ? cal.data.settings.pinned.filter(entry => entry !== id) : [...cal.data.settings.pinned, id] } }) },
  ])));
  addPull(row, { drop: target => meetPerson(id, placeOf(target)) });
  return row;
}

// ---------------- without a date ----------------
async function loadUndated(redraw) {
  try {
    undated = undated ? null : await ask("calendar_work", { from: time.dayText(cal.day), to: time.dayText(cal.day), is_undated: true,
      zone: cal.zone });
  } catch (error) {
    problem(error);
  }
  redraw();
}

function drawUndated(entry) {
  const row = make("div", { class: `cal-loose tone-${cal.data.calendars.find(calendar => calendar.id === entry.calendar)?.colour || "gray"}`, data: { loose: entry.title, pull: entry.title, entry: nameOfEntry(entry) } }, icon(entry.source === "task" ? "check" : "table"),
    make("span", { text: entry.title }));
  const put = async place => {
    await (entry.source === "task" ? change("calendar_task_set", { code: entry.code, start: place.start, clock: cal.zone },
      `Срок ${entry.code} поставлен`)
      : change("calendar_row_set", { calendar: entry.calendar, row: entry.row, title: entry.title, start: place.start,
        ...(place.all_day ? {} : { end: place.end }), clock: cal.zone }, "Дата поставлена"));
    undated = null;
    await loadUndated(cal.redraw);
  };
  addPull(row, { drop: target => put(target.minute === null ? { all_day: true, start: time.dayText(target.day) } : placeOf(target)) });
  row.append(button("На сегодня", () => put({ all_day: true, start: time.dayText(nowPlace().day) }),
    { class: "small quiet", title: `Поставить на ${dayWords(nowPlace().day)}` }));
  return row;
}

export function drawSide(redraw) {
  const people = [...new Set([...cal.data.settings.pinned, ...cal.people])];
  const others = state.people.filter(person => person.id !== cal.data.me && !people.includes(person.id));
  return [drawSmallMonth(redraw), make("section", { class: "cal-lists" },
    make("header", {}, make("h3", { text: "Календари" }), iconButton("plus", "Добавить календарь", event => addMenu(event.currentTarget),
    { data: { role: "add-list" } })),
    cal.data.calendars.map(drawCalendar)),
  make("section", { class: "cal-mates" }, make("header", {}, make("h3", { text: "Товарищи" })), people.map(drawPerson), others.length
    ? picker({ "": "Показать календарь товарища", ...Object.fromEntries(others.map(person => [person.id, person.name])) }, "",
    { "aria-label": "Показать календарь товарища", data: { role: "add-mate" }, onchange: event => event.target.value
      && cal.togglePerson(event.target.value) }) : null),
  make("section", { class: "cal-undated" }, button("Без даты", () => loadUndated(redraw),
    { class: "cal-undated-open", icon: undated ? "down" : "chevron", "aria-expanded": String(!!undated), data: { role: "undated" } }),
    undated ? undated.entries.length ? undated.entries.slice(0, 60).map(drawUndated)
      : make("p", { class: "soft", text: "Строк и задач без даты нет" }) : null)];
}
