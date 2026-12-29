// The calendar screen (spec WK-04): toolbar, grid or month or list, the left column, the panel of a meeting. The pieces live in
// calendar_*.js;
// this file reads the data, keeps the address and holds what the pieces ask of each other in `cal`.
import { readToken, serviceAddress } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openMenu, toast } from "./dom.js";
import { openCall } from "./calendar_call.js";
import { commonDialog, copyFreeText, newsDialog, peekDialog, saveZones, settingsDialog, zoneMenu } from "./calendar_dialogs.js";
import { entryActions, openBusy, openForm, openWork } from "./calendar_event.js";
import { drawGrid, scrollToHour } from "./calendar_grid.js";
import { addKeys, openCommands, openKeys } from "./calendar_keys.js";
import { drawMarkingBar, linksDialog, markedEntries, markPlace } from "./calendar_links.js";
import { drawList, drawMonth } from "./calendar_month.js";
import { ownZone } from "./ownclock.js";
import { drawSide } from "./calendar_side.js";
import { allEntries, ask, askScope, cal, change, COLOURS, isNarrow, nameOfEntry, nowMoment, nowPlace, problem, removeEntry, shownDays,
  shownRange, stepDay, titleOfRange, VIEWS,
  zoneCity } from "./calendar_state.js";
import * as time from "./calendar_time.js";
import { drawCrumbs } from "./side.js";
import { parts, state } from "./state.js";

const AROUND_DAYS = 7;
const FRESH_MS = 60000;
const SIDE = "cal_side_closed";
const frame = {};
let covered = null;
let reading = 0;
let copied = [];

// ---------------- reading ----------------
const wantedPeople = () => [...new Set([...cal.people])];
const isCovered = () => {
  const [first, last] = shownRange();
  return !!covered && covered.zone === cal.peek && covered.from <= first && covered.to >= last && covered.people === wantedPeople().join();
};

function keepNames() {
  state.people.forEach(person => cal.names.set(person.id, person.name));
}

async function read() {
  const number = ++reading;
  const [first, last] = shownRange();
  const [from, to] = [first - AROUND_DAYS, last + AROUND_DAYS];
  const people = wantedPeople();
  const zone = cal.peek;
  const given = { from: time.dayText(from), to: time.dayText(to), ...(zone ? { zone } : {}) };
  const work = ask("calendar_work", given).catch(error => ({ entries: [], problems: [{ calendar: 0, title: "", text: error.message }] }));
  const data = await ask("calendar", { ...given, people });
  if (number !== reading) {
    return;
  }
  cal.data = data;
  cal.zone = data.zone;
  cal.clockShift = data.now - Date.now();
  if (!zone) {
    cal.homeZone = data.zone;
  }
  covered = { from, to, zone, people: people.join() };
  cal.work = await Promise.race([work, new Promise(resolve => setTimeout(() => resolve(cal.work), 150))]);
  work.then(found => {
    if (number === reading && cal.work !== found) {
      cal.work = found;
      redraw();
    }
  });
}

async function reload(isLoud = false) {
  try {
    await read();
    redraw();
    if (isLoud === true) {
      toast("Обновлено");
    }
  } catch (error) {
    problem(error);
  }
}

// ---------------- the frame ----------------
function drawToolbar() {
  const names = { day: "День", days: cal.days === 2 ? "2 дня" : cal.days < 5 ? `${cal.days} дня` : `${cal.days} дней`, week: "Неделя",
    month: "Месяц", list: "Список" };
  const counts = isNarrow() ? [2, 3] : [2, 3, 4, 5, 10, 14];
  const chooseView = event => openMenu(event.currentTarget,
    [...["day", "week", "month", "list"].map(view => ({ label: VIEWS[view], note: { day: "D", week: "W", month: "M", list: "L" }[view],
    isActive: cal.view === view, role: `view-${view}`, run: () => cal.show(view) })),
    ...counts.map(count => ({ label: count < 5 ? `${count} дня` : `${count} дней`, note: count < 10 ? String(count) : "",
      isActive: cal.view === "days" && cal.days === count, role: `days-${count}`, run: () => cal.showDays(count) })),
    { label: "Показывать выходные", isActive: cal.data.settings.has_weekends, icon: "calendar", role: "weekends",
      run: () => cal.toggleSetting("has_weekends") },
    { label: "Номера недель", isActive: cal.data.settings.has_week_numbers, icon: "number", role: "week-numbers",
      run: () => cal.toggleSetting("has_week_numbers") }], { label: "Вид" });
  const more = event => openMenu(event.currentTarget,
    [{ label: "Ссылки «выбери время»", icon: "link", note: "S", role: "links", run: linksDialog },
    { label: "Найти общее время", icon: "clock", note: "F", role: "find-common", run: () => cal.findCommon([...cal.people, cal.data.me]) },
    { label: "Скопировать моё свободное время", icon: "copy", note: "Shift C", role: "copy-free", run: copyFreeText },
    { label: cal.peek ? "Вернуться к своему поясу" : "Посмотреть из другого города", icon: "globe", note: "Z", role: "peek",
      run: () => cal.peekZone() },
    { label: "Команды и поиск", icon: "search", note: "Ctrl K", role: "commands", run: openCommands },
      { label: "Клавиши", icon: "keyboard", note: "?", role: "keys", run: openKeys },
    { label: "Настройки", icon: "settings", role: "settings", run: () => settingsDialog() }], { label: "Ещё" });
  const { news } = cal.data;
  frame.bar.replaceChildren(iconButton("list", "Календари и товарищи", () => cal.toggleSide(),
    { data: { role: "toggle-side" }, "aria-pressed": String(isSideShown()) }),
    make("h1", { text: titleOfRange(), data: { role: "range" } }),
    cal.data.settings.has_week_numbers && !["month", "list"].includes(cal.view)
      ? make("small", { class: "cal-week-name", text: `нед. ${time.weekNumber(shownDays()[0])}`, data: { role: "week-number" } }) : "",
    make("div", { class: "cal-step" }, iconButton("chevron", "Назад", () => cal.step(-1), { class: "is-back", data: { role: "back" } }),
      button("Сегодня", () => cal.show(cal.view, cal.today()), { class: "quiet", data: { role: "today" } }),
      iconButton("chevron", "Дальше", () => cal.step(1), { data: { role: "next" } })), make("i", { class: "cal-gap" }),
    make("button", { type: "button", class: "quiet", onclick: chooseView, data: { role: "view" } }, make("span", { text: names[cal.view] }),
      icon("down")),
    make("button", { type: "button", class: "icon-button cal-bell", "aria-label": news ? `Новости календаря: ${news}` : "Новости календаря",
      title: "Новости календаря", onclick: () => newsDialog().catch(problem), data: { role: "news" } }, icon("bell"), news
      ? make("b", { text: String(news) }) : null),
    iconButton("more", "Ещё", more, { data: { role: "more-menu" } }), button("Встреча", () => cal.startDraft(cal.nextFree()),
      { class: "primary cal-new", icon: "plus", data: { role: "new-event" } }));
}

function drawNotes() {
  const ownZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { settings, notes } = cal.data;
  const isMoved = !cal.peek && settings.new_zone && ownZone && time.isZone(ownZone)
    && time.zoneOffset(ownZone, nowMoment()) !== time.zoneOffset(cal.homeZone, nowMoment());
  const lines = [cal.peek ? make("div", { class: "cal-line-note", role: "status", data: { role: "peeking" } }, icon("globe"),
    make("span", { text: `Время в городе ${zoneCity(cal.peek)}, ${time.offsetText(cal.peek, nowMoment())}` }),
    button("Вернуться к своему", () => cal.peekZone(), { class: "quiet small" })) : null,
    isMoved ? make("div", { class: "cal-line-note", role: "status", data: { role: "new-zone" } }, icon("globe"),
      make("span", { text: `Вы сейчас в поясе ${zoneCity(ownZone)}, а календарь показывает ${zoneCity(cal.homeZone)}` }),
      button("Перейти на него",
        () => saveZones([{ zone: ownZone, name: "" }, ...(settings.zones.length ? settings.zones
        : [{ zone: cal.homeZone, name: "" }]).filter(entry => entry.zone !== ownZone)]),
        { class: "quiet small", data: { role: "take-zone" } }),
      button("Не спрашивать", () => change("calendar_settings_save", { changes: { new_zone: false } }), { class: "quiet small" })) : null,
    ...notes.map(text => make("div", { class: "cal-line-note is-soft" }, make("small", { text })))].filter(Boolean);
  frame.notes.replaceChildren(...lines);
}

function drawChosenBar() {
  const items = chosenEntries();
  if (cal.marking) {
    return drawMarkingBar();
  }
  if (!items.length) {
    return "";
  }
  const run = (action, more, words) => async () => {
    const answer = await change("calendar_many", { items: items.map(({ id, key }) => ({ id, key })), action, ...more }, "");
    if (answer) {
      toast(`${words}: ${answer.done}${answer.failed.length ? `. Не вышло: ${answer.failed.length}, ${answer.failed[0].text}` : ""}`);
      cal.chosen.clear();
      cal.redraw();
    }
  };
  const targets = cal.data.calendars.filter(calendar => calendar.can_write && calendar.kind !== "base");
  const own = cal.data.calendars.filter(calendar => ["main", "own"].includes(calendar.kind));
  const move = event => openMenu(event.currentTarget, [["На день раньше", -1], ["На день позже", 1], ["На неделю раньше", -7],
    ["На неделю позже", 7]].map(([label, days]) => ({ label, role: `move-${days}`, icon: days < 0 ? "up" : "down",
    run: run("move", { days }, "Перенесено") }))
    .concat([["На час раньше", -60],
      ["На час позже", 60]].map(([label, minutes]) => ({ label, role: `move-minutes-${minutes}`, icon: "clock",
      run: run("move", { minutes }, "Перенесено") }))));
  const paint = event => openMenu(event.currentTarget,
    Object.entries(COLOURS).map(([colour, label]) => ({ label, swatch: colour, role: `paint-${colour}`,
    run: run("colour", { colour }, "Перекрашено") })));
  const other = event => openMenu(event.currentTarget,
    [...targets.map(calendar => ({ label: `В «${calendar.title}»`, icon: "calendar",
    run: run("calendar", { calendar: calendar.id }, "Переложено") })),
    ...own.map(calendar => ({ label: `Занять время в «${calendar.title}»`, icon: "lock",
      run: run("block", { to: calendar.id }, "Занято") }))]);
  return make("div", { class: "cal-bar", role: "status", data: { role: "chosen" } }, make("span", { text: `Выбрано: ${items.length}` }),
    button("Передвинуть", move, { class: "quiet small", data: { role: "many-move" } }),
    button("Цвет", paint, { class: "quiet small", data: { role: "many-colour" } }),
      button("Календарь", other, { class: "quiet small", data: { role: "many-calendar" } }),
    button("Удалить", () => cal.removeChosen(), { class: "quiet small is-danger", icon: "trash", data: { role: "many-remove" } }),
      iconButton("close", "Снять выбор", () => cal.escape()));
}

let isWaiting = false;
function redraw() {
  if (!cal.data || !frame.element?.isConnected) {
    return;
  }
  if (cal.isPulled) {
    // Nothing is rebuilt under the pointer.
    if (!isWaiting) {
      isWaiting = true;
      addEventListener("pointerup", () => setTimeout(() => {
        isWaiting = false;
        redraw();
      }), { once: true });
    }
    return;
  }
  const old = frame.main.firstElementChild;
  const scroll = old ? { top: old.scrollTop, name: frame.viewName } : null;
  const focused = document.activeElement?.closest?.(".cal-main .cal-event")?.dataset.entry;
  if (cal.marking) {
    cal.data.entries = [...cal.data.entries.filter(entry => entry.source !== "mark"), ...markedEntries()];
  } else {
    cal.data.entries = cal.data.entries.filter(entry => entry.source !== "mark");
  }
  drawToolbar();
  drawNotes();
  const given = { openZones: zoneMenu, onSwipe: direction => cal.step(direction) };
  const surface = cal.view === "month" ? drawMonth(given) : cal.view === "list" ? drawList() : drawGrid(given);
  surface.addEventListener("contextmenu", event => {
    const { entry } = event.target.closest(".cal-event") || {};
    if (entry?.id) {
      event.preventDefault();
      openMenu({ getBoundingClientRect: () => new DOMRect(event.clientX, event.clientY, 1, 1) }, entryActions(entry));
    }
  });
  frame.main.replaceChildren(surface);
  frame.viewName = ["month", "list"].includes(cal.view) ? cal.view : "grid";
  if (scroll?.name === frame.viewName) {
    surface.scrollTop = scroll.top;
  } else if (frame.viewName === "grid") {
    scrollToHour(surface);
  }
  frame.side.replaceChildren(...drawSide(redraw));
  frame.foot.replaceChildren(drawChosenBar());
  if (focused) {
    surface.querySelector(`[data-entry="${CSS.escape(focused)}"]`)?.focus();
  }
  document.title = `${titleOfRange()}, календарь`;
}

const isSideShown = () => (isNarrow() ? frame.element.classList.contains("is-side") : !localStorage.getItem(SIDE));

// ---------------- the panel ----------------
function openPanel(entry, fill) {
  cal.open = entry;
  frame.panel.hidden = false;
  frame.element.classList.add("has-panel");
  cal.panel = fill(frame.panel);
}

async function closePanel(isSaved = false) {
  if (!cal.panel) {
    return true;
  }
  if (isSaved !== true && cal.panel.isChanged() && !await confirmDialog("Закрыть без сохранения?",
    "То, что вы изменили в этой встрече, пропадёт.", "Закрыть", { danger: true })) {
    return false;
  }
  Object.assign(cal, { open: null, panel: null, draft: null });
  frame.panel.hidden = true;
  frame.panel.replaceChildren();
  frame.element.classList.remove("has-panel");
  keepAddress();
  redraw();
  return true;
}

async function openEntry(entry, { isAdding = false, isMany = false } = {}) {
  if (entry.isDraft) {
    return;
  }
  if ((isAdding || isMany) && entry.source === "event" && entry.access === "edit") {
    const name = nameOfEntry(entry);
    if (cal.chosen.has(name)) {
      cal.chosen.delete(name);
    } else {
      cal.chosen.add(name);
    }
    redraw();
    return;
  }
  if (!await closePanel()) {
    return;
  }
  cal.chosen.clear();
  if (entry.source === "row" || entry.source === "task") {
    openPanel(entry, holder => openWork(entry, holder));
    redraw();
    return;
  }
  if (!entry.id || entry.access === "titles") {
    openPanel(entry, holder => openBusy(entry, holder));
    redraw();
    return;
  }
  openPanel(entry, holder => {
    holder.replaceChildren(make("header", { class: "cal-panel-head" }, make("strong", { text: entry.title }),
      iconButton("close", "Закрыть", () => closePanel(true), { data: { role: "close-panel" } })),
      make("p", { class: "soft cal-form", text: "Загружаю" }));
    return { isChanged: () => false, save: async () => {}, focus: () => {} };
  });
  redraw();
  try {
    const card = await ask("calendar_event", { id: entry.id, key: entry.key, zone: cal.zone });
    if (cal.open === entry) {
      cal.panel = openForm(entry, card, frame.panel);
      history.replaceState(null, "", `#/calendar/event/${encodeURIComponent(entry.uid)}?start=${(entry.key || entry.start).slice(0, 10)}`);
    }
  } catch (error) {
    problem(error);
    await closePanel(true);
  }
}

async function startDraft(place) {
  if (cal.marking) {
    markPlace(place);
    return;
  }
  if (cal.draft && cal.panel && !place.people) {
    cal.panel.place(place);
    return;
  }
  if (!await closePanel()) {
    return;
  }
  cal.draft = { title: "", kind: "meeting", access: "edit", ...place, isDraft: true };
  openPanel(cal.draft, holder => openForm(cal.draft, null, holder));
  redraw();
  cal.panel.focus();
}

const chosenEntries = () => allEntries().filter(entry => entry.source === "event" && cal.chosen.has(nameOfEntry(entry)));
const activeEntries = () => {
  const chosen = chosenEntries();
  return chosen.length ? chosen : cal.open?.id ? [cal.open] : [];
};

// ---------------- the address ----------------
function keepAddress() {
  if (!cal.open?.uid) {
    history.replaceState(null, "", `#/calendar/${cal.view === "days" ? `days${cal.days}` : cal.view}/${time.dayText(cal.day)}`);
  }
}

function readAddress(value) {
  const [first, second = ""] = value.split("/");
  const days = first.match(/^days(\d{1,2})$/);
  if (days) {
    cal.view = "days";
    cal.days = Math.min(14, Math.max(1, Number(days[1])));
  } else if (Object.hasOwn(VIEWS, first)) {
    cal.view = first;
  }
  if (time.isDay(second)) {
    cal.day = time.dayNumber(second);
  }
  return !!days || Object.hasOwn(VIEWS, first);
}

async function openByAddress(value) {
  const [uid, query = ""] = value.split(/\?(.*)/s);
  const asked = new URLSearchParams(query);
  const found = await ask("calendar_open", { ...(uid ? { uid } : {}), start: asked.get("start") || "", title: asked.get("title") || "" });
  await cal.goTo(found);
}

// ---------------- what the pieces ask of each other ----------------
Object.assign(cal, { redraw, reload, closePanel, openEntry, startDraft, openLinks: linksDialog, copyFree: copyFreeText,
  openSettings: settingsDialog,
  today: () => nowPlace().day,
  range: () => shownRange(),
  meName: () => state.me.name,
  async show(view, day = cal.day) {
    Object.assign(cal, { view, day });
    if (isNarrow()) {
      frame.element.classList.remove("is-side");
    }
    keepAddress();
    redraw();
    if (!isCovered()) {
      await reload();
    }
  },
  showDays(count) {
    cal.days = count;
    return cal.show(count === 1 ? "day" : "days");
  },
  step: direction => cal.show(cal.view, stepDay(direction)),
  toggleSetting: name => change("calendar_settings_save", { changes: { [name]: !cal.data.settings[name] } }),
  zoom: step => change("calendar_settings_save",
    { changes: { hour_height: Math.min(96, Math.max(32, cal.data.settings.hour_height + step)) } }),
  toggleSide() {
    if (isNarrow()) {
      frame.element.classList.toggle("is-side");
    } else {
      localStorage.setItem(SIDE, isSideShown() ? "1" : "");
      frame.element.classList.toggle("no-side", !isSideShown());
    }
    drawToolbar();
  },
  togglePerson(person) {
    if (cal.people.has(person)) {
      cal.people.delete(person);
    } else {
      cal.people.add(person);
    }
    localStorage.setItem("cal_people", JSON.stringify([...cal.people]));
    return reload();
  },
  // The next quarter of an hour where nothing stands yet: today when it is shown, else the first shown day.
  nextFree() {
    const now = nowPlace();
    const days = ["month", "list"].includes(cal.view) ? [cal.day] : shownDays();
    const day = days.includes(now.day) ? now.day : days[0];
    let start = time.wallText(day, day === now.day ? Math.min(1380, Math.ceil((now.minute + 1) / 30) * 30)
      : time.minuteOf(cal.data.hours.from));
    const { length } = cal.data.settings;
    const busy = cal.data.entries.filter(entry => !entry.all_day && !entry.is_free).sort((one, other) => (one.start < other.start ? -1
      : 1));
    busy.forEach(entry => {
      if (entry.start < time.addMinutes(start, length) && entry.end > start && entry.end.slice(0, 10) === start.slice(0, 10)) {
        start = entry.end;
      }
    });
    return { all_day: false, start, end: time.addMinutes(start, length) };
  },
  findCommon(people, form = null) {
    const minutes = form && !form.all_day ? (time.momentOf("UTC", form.end) - time.momentOf("UTC", form.start)) / 60000
      : cal.data.settings.length;
    commonDialog(people, { minutes, onPick: (place, names) => {
      if (form && cal.panel) {
        cal.panel.place({ ...place, people: names.map(person => form.people.find(entry => entry.person === person)
          || { person, is_optional: false }) });
        cal.show(cal.view, time.dayNumber(place.start));
        return;
      }
      cal.day = time.dayNumber(place.start);
      startDraft({ ...place, people: names.length > 1 ? names.map(person => ({ person })) : [] }).then(() => cal.show(cal.view, cal.day));
    } });
  },
  async peekZone() {
    if (cal.peek) {
      cal.peek = "";
      await reload();
      return;
    }
    peekDialog();
  },
  async goTo({ id, key, start }) {
    cal.day = time.dayNumber(start);
    if (!isCovered()) {
      await read();
    }
    redraw();
    const entry = allEntries().find(candidate => candidate.id === id && candidate.key === key)
      || { source: "event", id, key, start, end: start, title: "", access: "read", uid: "" };
    const chip = frame.main.querySelector(`[data-entry="${CSS.escape(`${id}|${key}`)}"]`);
    chip?.scrollIntoView({ block: "center" });
    await openEntry(entry);
  },
  async openById(id) {
    try {
      const { event } = await ask("calendar_event", { id });
      await cal.goTo({ id, key: event.key, start: event.start });
    } catch (error) {
      problem(error);
    }
  },
  focusPanel() {
    const [entry] = chosenEntries();
    if (entry) {
      cal.chosen.clear();
      openEntry(entry);
    } else {
      cal.panel?.focus();
    }
  },
  joinCall(entry) {
    if (entry.call === "studio") {
      openCall(entry.id, entry.title, state.me.name).catch(problem);
    } else if (entry.call_url) {
      open(entry.call_url, "_blank", "noopener,noreferrer");
    }
  },
  joinNext() {
    const now = nowMoment();
    const next = cal.data.entries.filter(entry => entry.call && entry.to > now).sort((one, other) => one.from - other.from)[0];
    if (next) {
      cal.joinCall(next);
    } else {
      toast("Впереди нет встреч со звонком");
    }
  },
  duplicate() {
    const [entry] = activeEntries();
    if (entry) {
      entryActions(entry).find(action => action?.role === "copy").run();
    } else {
      toast("Сначала откройте встречу");
    }
  },
  copyChosen() {
    copied = activeEntries();
    if (!copied.length) {
      return false;
    }
    toast(`Скопировано встреч: ${copied.length}. Ctrl V вставит на открытый день`);
    return true;
  },
  async pasteCopied() {
    if (!copied.length) {
      return;
    }
    const first = Math.min(...copied.map(entry => time.dayNumber(entry.start)));
    const goal = cal.view === "week" ? cal.day + (time.weekdayOf(first) - time.weekdayOf(cal.day)) : cal.day;
    const made = [];
    for (const entry of copied) {
      const shift = goal - first;
      const placed = text => time.dayText(time.dayNumber(text) + shift) + text.slice(10);
      made.push(await ask("calendar_add", { title: entry.title, start: placed(entry.start), end: placed(entry.end), all_day: entry.all_day,
        clock: cal.zone, place: entry.place || "", kind: entry.kind }).catch(problem));
    }
    await reload();
    toast(`Вставлено встреч: ${made.filter(Boolean).length}`);
  },
  async removeChosen() {
    const items = activeEntries().filter(entry => entry.access === "edit" && !entry.is_feed);
    if (!items.length) {
      return;
    }
    if (items.length === 1) {
      if (await removeEntry(items[0])) {
        cal.chosen.clear();
        await closePanel(true);
      }
      return;
    }
    if (await confirmDialog(`Удалить встреч: ${items.length}?`, "Участники узнают об этом в календаре.", "Удалить", { danger: true })) {
      const answer = await change("calendar_many", { items: items.map(({ id, key }) => ({ id, key })), action: "remove" });
      toast(answer ? `Удалено: ${answer.done}` : "Не удалилось");
      cal.chosen.clear();
      redraw();
    }
  },
  async answerOpen(answer) {
    const entry = cal.open;
    if (!entry?.id || entry.answer === undefined || entry.organiser === cal.data.me) {
      return;
    }
    const scope = entry.repeats ? await askScope("На какие встречи этот ответ?") : undefined;
    if (scope !== "") {
      await change("calendar_answer", { id: entry.id, key: entry.key, answer,
        ...(scope ? { scope: scope === "following" ? "all" : scope } : {}) }, "Ответ отправлен");
      await closePanel(true);
    }
  },
  escape() {
    if (cal.marking) {
      cal.marking = null;
      redraw();
    } else if (cal.chosen.size) {
      cal.chosen.clear();
      redraw();
    } else if (cal.panel) {
      closePanel();
    } else if (cal.peek) {
      cal.peekZone();
    } else if (frame.element.classList.contains("is-side")) {
      cal.toggleSide();
    } else {
      return false;
    }
    return true;
  },
  askDate() {
    const input = make("input", { type: "date", value: time.dayText(cal.day), "aria-label": "Перейти к дате", class: "cal-go",
      data: { role: "go-date" }, onchange: event => event.target.value && cal.show(cal.view, time.dayNumber(event.target.value)),
      onblur: event => event.target.remove(),
      onkeydown: event => ["Enter", "Escape"].includes(event.key) && event.target.blur() });
    frame.bar.append(input);
    input.focus();
  } });

// ---------------- the screen ----------------
async function listen() {
  const { openRoom } = await import("./live.mjs");
  let timer = 0;
  return openRoom({ api: serviceAddress(), token: readToken, room: `person:${state.me.person}`, onMessage: message => {
    if (message?.kind === "calendar") {
      clearTimeout(timer);
      timer = setTimeout(reload, 300);
    }
  } });
}

export async function openCalendar(value, isCurrent) {
  keepNames();
  Object.assign(cal, { zone: ownZone() || time.STUDIO_ZONE, peek: "", chosen: new Set(), open: null,
    panel: null, draft: null, marking: null, data: cal.data });
  cal.people = new Set(JSON.parse(localStorage.getItem("cal_people") || "[]").filter(
    person => state.people.some(entry => entry.id === person)));
  covered = null;
  cal.day = nowPlace().day;
  const isEvent = value.startsWith("event/");
  const hasView = !isEvent && readAddress(value);
  if (!hasView) {
    cal.view = "week";
  }
  await read();
  if (!isCurrent()) {
    return;
  }
  const { settings } = cal.data;
  if (!hasView) {
    cal.view = settings.view;
    cal.days = settings.days;
    if (isNarrow() && ["week", "days"].includes(cal.view)) {
      Object.assign(cal, { view: "days", days: Math.min(3, settings.view === "days" ? settings.days : 3) });
    }
    if (!time.isDay(value.split("/")[1] || "")) {
      cal.day = nowPlace().day;
    }
  }
  drawCrumbs("", "Календарь");
  parts.actions.replaceChildren();
  Object.assign(frame, { bar: make("div", { class: "cal-toolbar" }), notes: make("div", { class: "cal-notes" }),
    side: make("aside", { class: "cal-side", "aria-label": "Календари и товарищи" }), main: make("div", { class: "cal-main" }),
    panel: make("aside", { class: "cal-panel", hidden: true, "aria-label": "Встреча", data: { role: "panel" } }),
      foot: make("div", { class: "cal-foot" }) });
  frame.element = make("div", { class: `cal ${localStorage.getItem(SIDE) ? "no-side" : ""}`, data: { role: "calendar-screen" } }, frame.bar,
    frame.notes,
    make("div", { class: "cal-body-row" }, frame.side, make("div", { class: "cal-shade-side", onclick: () => cal.toggleSide() }),
      frame.main, frame.panel), frame.foot,
    button("", () => cal.startDraft(cal.nextFree()), { class: "primary cal-fab only-phone", icon: "plus", "aria-label": "Новая встреча",
      data: { role: "fab" } }));
  document.body.classList.add("is-calendar");
  parts.view.replaceChildren(frame.element);
  frame.viewName = "";
  redraw();
  if (!isCovered()) {
    await reload();
  }
  if (!isEvent) {
    keepAddress();
  }
  const removeKeys = addKeys();
  const minute = setInterval(() => !cal.panel && !document.querySelector("dialog[open], .menu") && redraw(), 60000);
  const fresh = setInterval(() => !document.hidden && !cal.isPulled && reload(), FRESH_MS);
  let room = null;
  let isClosed = false;
  listen().then(opened => {
    room = opened;
    if (isClosed) {
      opened.close();
    }
  }).catch(() => {});
  const onResize = () => redraw();
  addEventListener("resize", onResize);
  state.screen = { element: frame.element, save: async () => {}, find: openCommands, takeNews: () => reload(), scrollTo: () => {},
    async close() {
    isClosed = true;
    removeKeys();
    clearInterval(minute);
    clearInterval(fresh);
    removeEventListener("resize", onResize);
    room?.close();
    document.body.classList.remove("is-calendar");
    document.querySelector(".cal-ghost")?.remove();
  } };
  if (isEvent) {
    await openByAddress(value.slice(6)).catch(problem);
  }
}
