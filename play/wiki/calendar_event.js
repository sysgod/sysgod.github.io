// The panel of one meeting: a new one, an existing one, a row of a table, a due date of the tracker (spec WK-04 «Встреча»).
// On a computer it stands beside the grid, on a phone it covers the screen. Nothing goes to the service until «Сохранить».
import { button, icon, iconButton, make, openMenu, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { copyText, findPages, state } from "./state.js";
import { ANSWERS, ask, askChoice, askScope, cal, CALLS, calendarOf, change, COLOURS, dayName, field, KINDS, lengthWords, personName, picker,
  problem, readZone, removeEntry, tick, untilWords,
  whenWords, zoneCity, zoneInput } from "./calendar_state.js";
import * as time from "./calendar_time.js";

const REMINDERS = { "": "Не напоминать", 0: "В начале", 5: "За 5 минут", 10: "За 10 минут", 15: "За 15 минут", 30: "За 30 минут",
  60: "За час", 120: "За 2 часа", 1440: "За день", 10080: "За неделю" };
const PRIVACY = { "": "Как у календаря", private: "Другим только «Занят»", open: "Другим видно название" };
const CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

// ---------------- repeats ----------------
function rulesFor(day) {
  const code = CODES[time.weekdayOf(day)];
  const date = Number(time.dayText(day).slice(8));
  const nth = Math.floor((date - 1) / 7) + 1;
  const isLast = time.dayText(day + 7).slice(0, 7) !== time.dayText(day).slice(0, 7);
  return { "": "Не повторять", "FREQ=DAILY": "Каждый день", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR": "По будням",
    [`FREQ=WEEKLY;BYDAY=${code}`]: `Каждую неделю, ${dayName(day)}`,
    [`FREQ=WEEKLY;INTERVAL=2;BYDAY=${code}`]: `Раз в две недели, ${dayName(day)}`,
      [`FREQ=MONTHLY;BYMONTHDAY=${date}`]: `Каждый месяц, ${date}-го`,
    [`FREQ=MONTHLY;BYDAY=${isLast ? -1 : nth}${code}`]: `Каждый месяц, ${isLast ? "последний" : `${nth}-й`} ${dayName(day)}`,
      "FREQ=YEARLY": "Каждый год" };
}

const withoutEnd = rule => rule.replace(/;?(COUNT|UNTIL)=[^;]*/g, "");

function repeatFields(form, rule, redraw) {
  const known = rulesFor(time.dayNumber(form.start));
  const base = withoutEnd(rule);
  const isOwn = base && !Object.hasOwn(known, base);
  const parsed = rule ? time.parseRule(rule) : null;
  const ends = parsed?.count ? "count" : parsed?.until ? "until" : "never";
  const set = (nextBase, end) => {
    form.rule = nextBase ? `${nextBase}${end}` : "";
    redraw();
  };
  const endOf = kind => (kind === "count" ? ";COUNT=10" : kind === "until"
    ? `;UNTIL=${time.dayText(time.dayNumber(form.start) + 90).replaceAll("-", "")}` : "");
  const choice = picker({ ...known, ...(isOwn ? { [base]: time.ruleWords(base, form.start) } : {}), custom: "Другое…" }, form.isCustom
    ? "custom" : base, { "aria-label": "Повтор", data: { role: "repeat" }, onchange: event => {
    form.isCustom = event.target.value === "custom";
    set(form.isCustom ? base || `FREQ=WEEKLY;INTERVAL=1;BYDAY=${CODES[time.weekdayOf(time.dayNumber(form.start))]}` : event.target.value,
      "");
  } });
  const rows = [field("Повтор", choice)];
  if (form.isCustom && parsed) {
    const write = part => set(withoutEnd(time.writeRule({ ...parsed, count: 0, until: null, ...part })), rule.slice(base.length));
    rows.push(make("div", { class: "cal-custom" }, make("span", { text: "Раз в" }),
      make("input", { type: "number", min: "1", max: "99", value: String(parsed.interval), "aria-label": "Раз в сколько",
      data: { role: "interval" },
      onchange: event => write({ interval: Math.max(1, Number(event.target.value) || 1) }) }),
        picker({ DAILY: "дней", WEEKLY: "недель", MONTHLY: "месяцев", YEARLY: "лет" }, parsed.frequency, { "aria-label": "Чего",
      onchange: event => set(`FREQ=${event.target.value}`, rule.slice(base.length)) })));
    if (parsed.frequency === "WEEKLY") {
      const chosen = new Set(parsed.days.map(({ day }) => day));
      rows.push(make("div", { class: "cal-weekdays" }, CODES.map((_, day) => button(time.WEEKDAYS[day], () => {
        if (chosen.has(day)) {
          chosen.delete(day);
        } else {
          chosen.add(day);
        }
        write({ days: [...chosen].sort().map(entry => ({ day: entry, nth: 0 })) });
      }, { class: chosen.has(day) ? "is-on" : "", "aria-pressed": String(chosen.has(day)) }))));
    }
  }
  if (rule) {
    rows.push(field("Конец повтора", picker({ never: "Никогда", count: "После числа раз", until: "До дня" }, ends,
      { "aria-label": "Конец повтора", data: { role: "repeat-end" },
      onchange: event => set(base, endOf(event.target.value)) }), ends === "count"
        ? make("input", { type: "number", min: "1", max: "999", value: String(parsed.count), "aria-label": "Сколько раз",
        data: { role: "repeat-count" },
      onchange: event => set(base, `;COUNT=${Math.max(1, Number(event.target.value) || 1)}`) }) : ends === "until"
        ? make("input", { type: "date", value: time.dayText(parsed.until.day), "aria-label": "Последний день",
      data: { role: "repeat-until" }, onchange: event => event.target.value
        && set(base, `;UNTIL=${event.target.value.replaceAll("-", "")}`) }) : ""));
  }
  return rows;
}

// ---------------- time ----------------
// The new time while the end keeps its distance from the beginning.
function moveStart(form, start) {
  if (form.all_day) {
    const length = time.dayNumber(form.end) - time.dayNumber(form.start);
    return { start: start.slice(0, 10), end: time.dayText(time.dayNumber(start) + length) };
  }
  const length = time.momentOf("UTC", form.end) - time.momentOf("UTC", form.start);
  return { start, end: time.addMinutes(start, Math.max(0, length) / 60000) };
}

function timeFields(form, redraw) {
  const set = more => {
    Object.assign(form, more);
    redraw();
  };
  const change = (name, part) => event => {
    const { value } = event.target;
    if (!value) {
      return;
    }
    const whole = part === "day" ? `${value}${form[name].slice(10)}` : `${form[name].slice(0, 11)}${value}`;
    set(name === "start" ? moveStart(form, whole) : { end: whole < form.start ? form.start : whole });
  };
  const day = (name, label) => make("input", { type: "date", value: form[name].slice(0, 10), "aria-label": label,
    data: { role: `${name}-day` }, onchange: change(name, "day") });
  const clock = (name, label) => (form.all_day ? ""
    : make("input", { type: "time", step: "300", value: form[name].slice(11), "aria-label": label, data: { role: `${name}-time` },
    onchange: change(name, "clock") }));
  const minutes = form.all_day ? 0 : (time.momentOf(cal.zone, form.end) - time.momentOf(cal.zone, form.start)) / 60000;
  return [make("div", { class: "cal-when" }, make("span", { text: "С" }), day("start", "День начала"), clock("start", "Время начала"),
    make("span", { text: "до" }), day("end", "День конца"), clock("end", "Время конца")),
    make("div", { class: "cal-line" },
      tick("Весь день", form.all_day,
      { data: { role: "all-day" }, onchange: event => set(event.target.checked
      ? { all_day: true, start: form.start.slice(0, 10), end: form.end.slice(0, 10) }
      : { all_day: false, start: `${form.start.slice(0, 10)} 10:00`,
        end: `${form.start.slice(0, 10)} ${time.clockText(600 + cal.data.settings.length)}` }) }),
    make("small", { text: form.all_day ? "" : `${lengthWords(minutes)}, ${zoneCity(cal.zone)}` }))];
}

// ---------------- people ----------------
function peopleFields(form, card, redraw) {
  const known = new Map((card?.people || []).map(entry => [entry.person, entry]));
  const rows = form.people.map(entry => {
    const answered = known.get(entry.person);
    const isHost = entry.person === (card?.event.organiser || cal.data.me);
    const warning = card?.warnings?.find(found => found.person === entry.person);
    return make("div", { class: `cal-person is-${answered?.answer || "silent"}`, data: { person: entry.person } }, icon("person"),
      make("span", {}, make("b", { text: personName(entry.person) }),
      make("small", { text: [isHost ? "зовёт" : entry.is_optional ? "не обязательно" : "", isHost ? "" : answered
        ? { yes: "будет", no: "не будет", maybe: "возможно" }[answered.answer] || "не ответил(а)" : "",
        answered?.note, warning ? warning.text.split(": ")[1] : ""].filter(Boolean).join(", ") })), form.canEdit && !isHost
          ? iconButton("more", `Участник ${personName(entry.person)}`, event => openMenu(event.currentTarget, [
      { label: entry.is_optional ? "Нужен обязательно" : "Не обязательно", icon: "check", run: () => {
        entry.is_optional = !entry.is_optional;
        redraw();
      } }, { label: "Убрать", icon: "close", danger: true, run: () => {
        form.people = form.people.filter(other => other !== entry);
        redraw();
      } }])) : null);
  });
  const free = state.people.filter(person => !form.people.some(entry => entry.person === person.id) && person.id !== cal.data.me);
  if (form.canEdit) {
    rows.push(picker({ "": "Позвать участника", ...Object.fromEntries(free.map(person => [person.id, person.name])) }, "",
      { "aria-label": "Позвать участника", data: { role: "add-person" }, onchange: event => {
      form.people.push({ person: event.target.value, is_optional: false });
      redraw();
    } }));
  }
  if (form.people.some(entry => entry.person !== cal.data.me)) {
    rows.push(button("Найти время, свободное у всех", () => cal.findCommon(form.people.map(entry => entry.person), form),
      { class: "quiet small", icon: "clock", data: { role: "common" } }));
  }
  return rows;
}

const mailFor = (form, card) => {
  const mails = [...form.guests, card?.event.booking?.email].filter(Boolean);
  return mails.length ? `mailto:${mails.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(form.title)}&body=${encodeURIComponent(whenWords(form))}` : "";
};

// ---------------- one's own answer ----------------
function answerRow(entry, card) {
  const mine = card.people.find(person => person.person === cal.data.me);
  if (!mine || entry.organiser === cal.data.me) {
    return null;
  }
  const note = make("input", { value: mine.note, placeholder: "Записка: опоздаю на 5 минут", "aria-label": "Записка к ответу",
    maxlength: "300", data: { role: "answer-note" } });
  const send = answer => async () => {
    const scope = entry.repeats ? await askScope("На какие встречи этот ответ?", { hasOne: true }) : undefined;
    if (scope !== "") {
      await change("calendar_answer", { id: entry.id, key: entry.key, answer, note: note.value,
        ...(scope ? { scope: scope === "following" ? "all" : scope } : {}) }, "Ответ отправлен");
      cal.closePanel();
    }
  };
  return make("div", { class: "cal-answer" }, make("div", { class: "cal-segment", role: "group", "aria-label": "Ваш ответ" },
    Object.entries(ANSWERS).map(([answer, text]) => button(text, send(answer), {
    class: mine.answer === answer ? "is-on" : "", "aria-pressed": String(mine.answer === answer), data: { answer } }))), note);
}

// ---------------- the form ----------------
function formOf(entry, card) {
  const { settings } = cal.data;
  const event = card?.event;
  return { title: event?.title === "Без названия" ? "" : event?.title || entry.title || "", kind: event?.kind || entry.kind || "meeting",
    start: (event || entry).start, end: (event || entry).end, all_day: (event || entry).all_day,
    rule: event?.rule || "", place: event?.place || "", body: event?.body || "", calendar: event?.calendar || entry.calendar || 0,
      room: event?.room || 0, colour: event?.colour || "", is_free: event?.is_free || false,
    privacy: event?.privacy || "", reminder: String((event ? event.reminders[0] : entry.all_day ? undefined : settings.reminders[0]) ?? ""),
      people: (card?.people || entry.people || []).map(({ person, is_optional: isOptional }) => ({ person, is_optional: !!isOptional })),
    guests: event?.guests || [], call: event ? event.call || "none" : "auto", call_url: event?.call_url || "", page: event?.page || "",
      zone: event?.zone || cal.zone, canEdit: !event || event.access === "edit" };
}

const PLAIN = ["title", "kind", "place", "body", "room", "colour", "is_free", "privacy", "page"];

function changesOf(form, before, isNew) {
  const given = {};
  PLAIN.filter(name => form[name] !== before[name] || (isNew && form[name])).forEach(name => {
    given[name] = form[name];
  });
  if (isNew || ["start", "end", "all_day"].some(name => form[name] !== before[name])) {
    Object.assign(given, { start: form.start, end: form.end, all_day: form.all_day, clock: cal.zone });
  }
  if (form.zone !== before.zone) {
    Object.assign(given, { zone: form.zone, clock: cal.zone });
  }
  if (form.rule !== before.rule) {
    given.rule = form.rule;
  }
  if (form.calendar !== before.calendar || (isNew && form.calendar)) {
    given.calendar = form.calendar;
  }
  if (JSON.stringify(form.people) !== JSON.stringify(before.people) || (isNew && form.people.length)) {
    given.people = form.people;
  }
  if (JSON.stringify(form.guests) !== JSON.stringify(before.guests)) {
    given.guests = form.guests;
  }
  if (form.reminder !== before.reminder || isNew) {
    given.reminders = form.reminder === "" ? [] : [Number(form.reminder)];
  }
  if (form.call !== "auto" && (form.call !== before.call || form.call_url !== before.call_url)) {
    given.call = form.call === "link" ? form.call_url : form.call;
  }
  return given;
}

export function openForm(entry, card, holder) {
  const isNew = !card;
  const form = formOf(entry, card);
  const before = structuredClone(form);
  let hasMore = false;
  const isChanged = () => Object.keys(changesOf(form, before, false)).length > 0;
  const words = name => event => {
    form[name] = event.target.value;
  };

  async function save() {
    const given = changesOf(form, before, isNew);
    const base = cal.data.calendars.find(calendar => calendar.id === form.calendar && calendar.kind === "base");
    if (base) {
      const answer = await change("calendar_row_add", { calendar: base.id, title: form.title || "Без названия", start: form.start,
        end: form.end, clock: cal.zone }, "Строка добавлена в таблицу");
      return answer && cal.closePanel(true);
    }
    if (isNew) {
      const answer = await change("calendar_add", given, "Встреча создана",
        ({ id }) => () => change("calendar_remove", { id, ...(form.rule ? { scope: "all" } : {}) }, "Встреча удалена"));
      return answer && cal.closePanel(true);
    }
    if (!Object.keys(given).length) {
      return cal.closePanel(true);
    }
    const isWhole = given.calendar || (given.rule !== undefined && !given.rule);
    const scope = entry.repeats ? isWhole ? "all" : await askScope("Какие встречи изменить?", { hasOne: given.rule === undefined })
      : undefined;
    if (scope === "") {
      return null;
    }
    const answer = await change("calendar_change", { id: entry.id, key: entry.key, ...(scope ? { scope } : {}), ...given }, "Сохранено");
    if (answer?.lost_changes) {
      toast(`Повтор изменился: ${answer.lost_changes} отдельно изменённых встреч убрано`);
    }
    return answer && cal.closePanel(true);
  }

  function headButtons() {
    if (isNew) {
      return [];
    }
    return [iconButton("more", "Действия со встречей", event => openMenu(event.currentTarget, entryActions(entry, card)),
      { data: { role: "event-menu" } })];
  }

  function callFields() {
    const values = { ...(isNew ? { auto: "Как в настройках" } : {}), ...CALLS };
    const url = form.call_url || (form.call === "studio" && !isNew ? "studio" : "");
    return [field("Звонок", picker(values, form.call, { disabled: !form.canEdit, "aria-label": "Звонок", data: { role: "call" },
      onchange: event => {
      form.call = event.target.value;
      form.call_url = form.call === "link" ? form.call_url : "";
      draw();
    } })), form.call === "link" && form.canEdit
      ? field("Ссылка", make("input", { type: "url", value: form.call_url, placeholder: "https://", "aria-label": "Ссылка на звонок",
      oninput: words("call_url") })) : null,
    url && !isNew ? button("Войти в звонок", () => cal.joinCall({ ...entry, call_url: card.event.call_url, call: card.event.call }),
      { class: "primary", icon: "video", data: { role: "join" } }) : null];
  }

  function moreFields() {
    const rooms = Object.fromEntries([["0", "Без переговорной"],
      ...cal.data.rooms.map(room => [String(room.id), room.seats ? `${room.title}, мест ${room.seats}` : room.title])]);
    return [cal.data.rooms.length
      ? field("Переговорная", picker(rooms, String(form.room || 0), { "aria-label": "Переговорная", data: { role: "room" },
      onchange: event => {
      form.room = Number(event.target.value);
    } })) : null, field("Напомнить",
      picker(REMINDERS, form.reminder, { "aria-label": "Напомнить", data: { role: "reminder" }, onchange: words("reminder") })),
    field("Вид", picker(KINDS, form.kind, { "aria-label": "Вид", data: { role: "kind" }, onchange: event => {
      form.kind = event.target.value;
      if (form.kind === "birthday") {
        Object.assign(form, { all_day: true, start: form.start.slice(0, 10), end: form.start.slice(0, 10), rule: "FREQ=YEARLY",
          is_free: true });
      }
      form.people = form.kind === "meeting" ? form.people : [];
      draw();
    } })), field("Цвет", picker({ "": "Как у календаря", ...COLOURS }, form.colour,
      { "aria-label": "Цвет", data: { role: "colour" }, onchange: words("colour") })),
    field("Кто видит", picker(PRIVACY, form.privacy, { "aria-label": "Кто видит", data: { role: "privacy" }, onchange: words("privacy") })),
    tick("В это время я свободен", form.is_free, { data: { role: "is-free" }, onchange: event => {
      form.is_free = event.target.checked;
    } }), field("Пояс встречи", zoneInput(form.zone, { "aria-label": "Пояс встречи", onchange: event => {
      form.zone = readZone(event.target.value) || form.zone;
      event.target.value = form.zone;
    } })), form.kind === "meeting"
      ? field("Гости по почте",
      make("input", { value: form.guests.join(", "), placeholder: "anna@example.com", "aria-label": "Гости по почте",
      data: { role: "guests" }, onchange: event => {
      form.guests = event.target.value.split(/[,;\s]+/).filter(Boolean);
      draw();
    } })) : null];
  }

  function pageFields() {
    if (form.page) {
      return [make("div", { class: "cal-line" }, make("a", { class: "cal-page", href: pageAddress(form.page), data: { role: "page" } },
        icon("page"), make("span", { text: form.page.split("/").pop().replace(/\.md$/, "") })),
        form.canEdit ? iconButton("close", "Убрать страницу", () => {
          form.page = "";
          draw();
        }) : null)];
    }
    if (!form.canEdit) {
      return [];
    }
    const found = make("div", { class: "cal-found" });
    const search = make("input", { placeholder: "Прикрепить страницу: начните писать название", "aria-label": "Прикрепить страницу",
      data: { role: "find-page" }, oninput: async event => {
      const pages = event.target.value.trim().length > 1 ? await findPages(event.target.value) : [];
      found.replaceChildren(...pages.slice(0, 6).map(page => button(page.title, () => {
        form.page = page.path;
        draw();
      }, { icon: "page" })));
    } });
    return [make("div", { class: "cal-line" }, search, isNew ? null : button("Заметки", async () => {
      try {
        const { path } = await ask("calendar_note", { id: entry.id, key: entry.key });
        location.hash = pageAddress(path);
      } catch (error) {
        problem(error);
      }
    }, { class: "quiet small", icon: "edit", title: "Создать страницу заметок к этой встрече", data: { role: "notes" } })), found];
  }

  function draw() {
    const focused = document.activeElement?.dataset?.role;
    const { canEdit } = form;
    const calendars = Object.fromEntries(cal.data.calendars.filter(calendar => calendar.can_write
      || (isNew && calendar.kind === "base")).map(calendar => [String(calendar.id), calendar.title]));
    const main = cal.data.calendars.find(calendar => calendar.id === cal.data.settings.calendar)
      || cal.data.calendars.find(calendar => calendar.kind === "main");
    form.calendar ||= before.calendar ||= main.id;
    const moment = entry.from && !form.all_day ? untilWords(entry.from) : "";
    const booking = card?.event.booking;
    const mail = mailFor(form, card);
    const room = card?.warnings?.find(warning => warning.kind === "room");
    holder.replaceChildren(make("header", { class: "cal-panel-head" }, make("strong",
      { text: isNew ? "Новая встреча" : canEdit ? "Встреча" : personName(card.event.organiser) }), ...headButtons(),
      iconButton("close", "Закрыть", () => cal.closePanel(), { data: { role: "close-panel" } })),
    make("form", { class: "cal-form", onsubmit: event => {
      event.preventDefault();
      save();
    } }, make("input", { class: "cal-title", value: form.title, placeholder: "Название", "aria-label": "Название", maxlength: "300",
      disabled: !canEdit, data: { role: "title" }, oninput: words("title") }),
    booking ? make("div", { class: "cal-note", data: { role: "booking" } }, make("b", { text: `Записался гость: ${booking.guest}` }),
      make("span", { text: booking.email }), booking.note ? make("p", { text: booking.note }) : null,
      booking.reason ? make("small", { text: `Причина переноса: ${booking.reason}` }) : null) : null,
    canEdit ? timeFields(form, draw) : make("p", { class: "cal-when-words", text: whenWords(card.event) }), moment
      ? make("small", { text: moment }) : null,
    ...(canEdit ? repeatFields(form, form.rule, draw) : card.event.rule_words
      ? [make("small", { text: `Повтор: ${card.event.rule_words}` })] : []),
    room ? make("p", { class: "cal-warning", role: "alert", text: room.text }) : null, isNew ? null : answerRow(entry, card),
    form.kind === "meeting" ? make("div", { class: "cal-people" }, peopleFields(form, card, draw)) : null, mail
      ? make("a", { class: "quiet small", href: mail, data: { role: "mail" } }, icon("comment"), make("span", { text: "Написать гостям" }))
      : null,
    ...(form.kind === "meeting" ? callFields() : []),
      field("Место", make("input", { value: form.place, disabled: !canEdit, "aria-label": "Место", maxlength: "500",
      data: { role: "place" }, oninput: words("place") })),
    make("textarea", { rows: "3", placeholder: "Описание", "aria-label": "Описание", disabled: !canEdit, value: form.body,
      data: { role: "body" }, oninput: words("body") }), ...pageFields(),
    canEdit ? field("Календарь", picker(calendars, String(form.calendar),
      { "aria-label": "Календарь", data: { role: "calendar" }, onchange: event => {
      form.calendar = Number(event.target.value);
    } })) : null, canEdit ? button(hasMore ? "Меньше" : "Ещё: напоминание, цвет, кто видит", () => {
      hasMore = !hasMore;
      draw();
    }, { class: "quiet small", icon: hasMore ? "up" : "down", data: { role: "more-fields" }, "aria-expanded": String(hasMore) }) : null,
      ...(hasMore ? moreFields() : []),
    canEdit ? make("div", { class: "cal-save" },
      make("button", { type: "submit", class: "primary", text: isNew ? "Создать" : "Сохранить", data: { role: "save" } }), isNew ? null
      : button("Удалить", async () => await removeEntry(entry) && cal.closePanel(true),
        { class: "quiet is-danger", icon: "trash", data: { role: "remove" } })) : null));
    if (isNew) {
      Object.assign(entry, { title: form.title, start: form.start, end: form.end, all_day: form.all_day });
      cal.redraw();
    }
    if (focused) {
      holder.querySelector(`[data-role="${focused}"]`)?.focus();
    }
  }
  draw();
  return { isChanged: () => (isNew ? !!(form.title || form.body || form.people.length) : isChanged()), save,
    focus: () => holder.querySelector(".cal-title")?.focus(), place: next => {
    Object.assign(form, next);
    draw();
  } };
}

// ---------------- what can be done with an event without opening it ----------------
export function entryActions(entry, card = null) {
  const isMine = entry.access === "edit" && !entry.is_feed;
  const targets = cal.data.calendars.filter(calendar => ["main", "own"].includes(calendar.kind) && calendar.id !== entry.calendar);
  const file = async () => {
    try {
      const { name, text } = await ask("calendar_ics", { id: entry.id });
      const link = make("a", { href: URL.createObjectURL(new Blob([text], { type: "text/calendar" })), download: name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (error) {
      problem(error);
    }
  };
  const block = async target => {
    const answer = await askChoice("Занять время в другом календаре", { busy: "Только «Занят»", details: "С названием встречи" },
      `В «${target.title}» появится то же время.`);
    if (answer) {
      await change("calendar_block", { event: entry.id, to: target.id, has_details: answer === "details" },
        `Время занято в «${target.title}»`);
    }
  };
  const copy = () => {
    const { start, end, all_day: isAllDay } = entry;
    return change("calendar_add", { title: entry.title, start, end, all_day: isAllDay, clock: cal.zone, place: entry.place || "",
      kind: entry.kind, calendar: calendarOf(entry)?.can_write ? entry.calendar : 0,
      ...(card?.event.body ? { body: card.event.body } : {}) }, "Копия создана",
        ({ id }) => () => change("calendar_remove", { id }, "Копия удалена"));
  };
  return [entry.call ? { label: "Войти в звонок", icon: "video", role: "join", run: () => cal.joinCall(entry) } : null,
    { label: "Создать копию", icon: "copy", note: "Ctrl D", role: "copy", run: copy },
      { label: "Скопировать ссылку", icon: "link", role: "copy-link", run: () => copyText(addressOf(entry),
      "Ссылка на встречу скопирована") },
    { label: "Скачать файлом .ics", icon: "download", role: "file", run: file },
      ...(isMine ? targets.map(target => ({ label: `Занять время в «${target.title}»`, icon: "lock", role: "block",
      run: () => block(target) })) : []),
    ...(isMine ? ["red", "green", "blue", "orange",
      "purple"].map(colour => ({ label: COLOURS[colour], swatch: colour, isActive: entry.colour === colour, role: `colour-${colour}`,
      run: () => change("calendar_many", { items: [{ id: entry.id, key: entry.key }], action: "colour", colour }, "Цвет изменён") })) : []),
    isMine ? { label: "Удалить", icon: "trash", danger: true, note: "Delete", role: "delete", run: async () => await removeEntry(entry)
      && cal.closePanel(true) } : null];
}

export const addressOf = entry =>
  `${location.origin}${location.pathname}#/calendar/event/${encodeURIComponent(entry.uid)}?start=${(entry.key || entry.start).slice(0, 10)}`;

// ---------------- a row of a table, a due date ----------------
export function openWork(entry, holder) {
  const form = { title: entry.title, start: entry.start, end: entry.end, all_day: entry.all_day };
  const values = {};
  const isRow = entry.source === "row";
  const calendar = calendarOf(entry);
  async function save() {
    const isMoved = ["start", "end", "all_day"].some(name => form[name] !== entry[name]);
    const isRenamed = form.title !== entry.title;
    const answer = await (isRow ? change("calendar_row_set", { calendar: entry.calendar, row: entry.row, title: entry.title,
      ...(isMoved ? { start: form.start, end: form.end, clock: cal.zone } : {}),
      values: { ...values, ...(isRenamed && !entry.target ? { [entry.first_column]: form.title } : {}) } }, "Строка изменена")
      : change("calendar_task_set", { code: entry.code, ...(isMoved ? { start: form.start, clock: cal.zone } : {}),
        ...(isRenamed ? { title: form.title } : {}) }, `${entry.code} изменена`));
    return answer && cal.closePanel(true);
  }
  function draw() {
    const link = isRow ? pageAddress(entry.path) : `${state.config.tracker || "../tracker/"}#/item/${entry.code}`;
    holder.replaceChildren(make("header", { class: "cal-panel-head" }, make("strong",
      { text: isRow ? calendar?.title || "Строка таблицы" : `Срок ${entry.code}` }),
      iconButton("close", "Закрыть", () => cal.closePanel(), { data: { role: "close-panel" } })),
      make("form", { class: "cal-form", onsubmit: event => {
        event.preventDefault();
        save();
      } }, make("input", { class: "cal-title", value: form.title, disabled: isRow && !!entry.target, "aria-label": "Название",
        data: { role: "title" }, oninput: event => {
        form.title = event.target.value;
      } }), timeFields(form, draw), ...(entry.values || []).map(({ name, type, value, options }) => field(name, options.length
        && type !== "multi" ? picker({ "": "Пусто", ...Object.fromEntries(options.map(option => [option, option])) },
        values[name] ?? value, { "aria-label": name, data: { column: name }, onchange: event => {
          values[name] = event.target.value;
        } }) : make("input", { value: values[name] ?? value, "aria-label": name, data: { column: name }, oninput: event => {
          values[name] = event.target.value;
        } }))), entry.status ? make("small", { text: `Статус в трекере: ${entry.status}` }) : null,
          make("a", { class: "quiet small", href: link }, icon(isRow ? "table" : "check"),
          make("span", { text: isRow ? "Открыть таблицу" : "Открыть в трекере" })),
      make("div", { class: "cal-save" }, make("button", { type: "submit", class: "primary", text: "Сохранить", data: { role: "save" } }),
        button("Убрать дату", () => change(isRow ? "calendar_row_set" : "calendar_task_set",
        isRow ? { calendar: entry.calendar, row: entry.row, title: entry.title, start: "" } : { code: entry.code, start: "" },
          "Дата убрана").then(answer => answer && cal.closePanel(true)), { class: "quiet" }))));
  }
  draw();
  return { isChanged: () => form.title !== entry.title || form.start !== entry.start || form.end !== entry.end
    || Object.keys(values).length > 0, save, focus: () => {} };
}

// Somebody else's meeting of which only the time is known.
export function openBusy(entry, holder) {
  holder.replaceChildren(make("header", { class: "cal-panel-head" }, make("strong",
    { text: entry.person ? personName(entry.person) : "Занятое время" }),
    iconButton("close", "Закрыть", () => cal.closePanel(), { data: { role: "close-panel" } })),
    make("div", { class: "cal-form" }, make("h3", { text: entry.title }), make("p", { text: whenWords(entry) }),
      make("small", { text: entry.source === "block" ? entry.from_calendar ? `Занято из календаря «${entry.from_calendar}»` : ""
      : "Видно только время" }),
      entry.source === "block" && entry.block ? button("Больше не занимать",
        () => change("calendar_unblock", { id: entry.block }, "Время свободно").then(answer => answer && cal.closePanel(true)),
        { class: "quiet", icon: "close", data: { role: "unblock" } }) : null));
  return { isChanged: () => false, save: async () => {}, focus: () => {} };
}
