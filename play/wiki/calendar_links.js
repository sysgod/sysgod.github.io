// Links «выбери время» (spec WK-04 «Ссылка для записи»): a person marks the hours, sends the address, a guest picks (calendar_book.js).
import { button, confirmDialog, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { copyText } from "./state.js";
import { ask, cal, dayWords, field, lengthWords, picker, problem, readZone, tick, zoneInput } from "./calendar_state.js";
import * as time from "./calendar_time.js";

const addressOf = link => `${location.origin}${location.pathname}#/book/${link.id}`;
const LENGTHS = Object.fromEntries([10, 15, 20, 30, 45, 60, 90, 120].map(minutes => [minutes, lengthWords(minutes)]));
const NOTICES = { 0: "Сразу", 1: "За час", 4: "За 4 часа", 12: "За 12 часов", 24: "За сутки", 48: "За двое суток" };

async function readLinks() {
  return (await ask("booking_links")).links;
}

export async function linksDialog() {
  const list = make("div", { class: "cal-dialog", data: { role: "links" } });
  async function draw() {
    const links = await readLinks();
    list.replaceChildren(...(links.length ? links.map(link => drawLink(link, draw))
      : [make("p", { class: "soft",
      text: "Гость без входа видит только свободное время и имя, которое вы напишете, "
        + "и сам выбирает час. Встреча встаёт в ваш календарь." })]));
  }
  openDialog("Ссылки «выбери время»", make("div", { class: "dialog-body" },
    make("div", { class: "actions is-start" }, button("По дням недели", () => editLink(null, draw),
    { class: "primary", icon: "plus", data: { role: "new-link" } }),
    button("Отметить время на сетке", startMarking, { class: "quiet", icon: "calendar", data: { role: "mark-link" } })), list),
      { wide: true });
  await draw().catch(problem);
}

function drawLink(link, draw) {
  const words = [lengthWords(link.minutes), link.kind === "once" || link.once ? "на одну запись" : "много раз", link.until
    ? `до ${dayWords(time.dayNumber(link.until))}` : "без срока", link.booked ? `записей впереди: ${link.booked}` : ""];
  const status = link.is_paused ? "выключена" : link.is_used && link.once ? "использована" : link.is_over ? "срок вышел" : "";
  const isOn = !status;
  return make("div", { class: `cal-account ${isOn ? "" : "is-off"}`, data: { link: link.title } },
    make("div", {}, make("b", { text: link.title }), make("small", { text: [status, ...words].filter(Boolean).join(", ") })),
    isOn ? button("Копировать", () => copyText(addressOf(link), "Ссылка скопирована, отправьте её гостю"),
      { class: "quiet small", icon: "copy", data: { role: "copy-link" } }) : null,
    iconButton("more", `Действия: ${link.title}`, event => openMenu(event.currentTarget,
      [{ label: "Изменить", icon: "edit", role: "edit-link", run: () => editLink(link, draw) },
      { label: "Посмотреть глазами гостя", icon: "eye", role: "see-link", run: () => open(addressOf(link), "_blank", "noopener") },
      { label: link.is_paused ? "Включить" : "Выключить", icon: link.is_paused ? "play" : "close", role: "switch-link", run: async () => {
        await ask("booking_link_state", { id: link.id, is_on: link.is_paused }).catch(problem);
        await draw();
      } }, { label: "Удалить", icon: "trash", danger: true, role: "remove-link", run: async () => {
        if (await confirmDialog(`Удалить ссылку «${link.title}»?`,
          "По ней больше никто не запишется. Встречи, которые уже есть, останутся.", "Удалить", { danger: true })) {
          await ask("booking_link_remove", { id: link.id }).catch(problem);
          await draw();
        }
      } }])));
}

// Several stretches of hours in one day: "10:00-13:00, 14:00-18:00".
const windowsText = windows => (windows || []).map(([from, to]) => `${from}-${to}`).join(", ");
function readWindows(text, day) {
  return text.split(",").map(part => part.trim()).filter(Boolean).map(part => {
    const match = part.replace(/[–—]/g, "-").match(/^(\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?$/);
    if (!match) {
      throw new Error(`${time.WEEKDAYS[day - 1]}: часы пишутся так: 10:00-13:00, 14:00-18:00`);
    }
    return [`${match[1].padStart(2, "0")}:${match[2] || "00"}`, `${match[3].padStart(2, "0")}:${match[4] || "00"}`];
  });
}

function editLink(link, onDone, slots = null) {
  const { hours, settings } = cal.data;
  const isOnce = link ? link.kind === "once" : !!slots;
  const own = Object.fromEntries(hours.days.map(day => [day, [[hours.from, hours.to]]]));
  const form = link || { title: "", minutes: settings.length, days: own, zone: cal.data.zone, place: "", description: "",
    call: settings.personal_call ? "personal" : "none", notice_hours: 4, ahead_days: 30, until: "", avoids_conflicts: true, gap_minutes: 0,
    per_day: 0, asks_phone: false, once: isOnce, shown_name: "", calendar: 0 };
  const input = (name, options) => make("input", { value: String(form[name] || ""), "aria-label": options.placeholder, ...options,
    data: { link: name } });
  const title = input("title", { placeholder: "Название, его увидит гость", maxlength: "120" });
  const name = input("shown_name", { placeholder: "Имя для гостя, без него ваше", maxlength: "80" });
  const minutes = picker(LENGTHS, String(form.minutes), { "aria-label": "Длина", data: { link: "minutes" } });
  const zone = zoneInput(form.zone, { "aria-label": "Пояс часов" });
  const days = isOnce ? []
    : time.WEEKDAYS.map((label,
    index) => ({ day: index + 1, input: make("input", { value: windowsText(form.days[index + 1]), placeholder: "не принимаю",
    "aria-label": `Часы, ${label}`, data: { day: String(index + 1) } }), label }));
  const call = picker({ none: "Без звонка", personal: "Моя ссылка", link: "Другая ссылка" }, /^https/.test(form.call) ? "link" : form.call,
    { "aria-label": "Звонок" });
  const callUrl = make("input", { type: "url", value: /^https/.test(form.call) ? form.call : "", placeholder: "https://",
    "aria-label": "Ссылка на звонок" });
  const place = input("place", { placeholder: "Место", maxlength: "300" });
  const description = make("textarea", { rows: "3", value: form.description, placeholder: "Описание для гостя",
    "aria-label": "Описание для гостя", maxlength: "2000" });
  const until = make("input", { type: "date", value: form.until, "aria-label": "Последний день" });
  const notice = picker(NOTICES, String(form.notice_hours), { "aria-label": "Не позже чем" });
  const ahead = make("input", { type: "number", min: "1", max: "90", value: String(form.ahead_days), "aria-label": "Дней вперёд" });
  const gap = picker({ 0: "Без перерыва", 5: "5 минут", 10: "10 минут", 15: "15 минут", 30: "30 минут" }, String(form.gap_minutes),
    { "aria-label": "Перерыв" });
  const perDay = make("input", { type: "number", min: "0", max: "50", value: String(form.per_day), "aria-label": "Встреч в день" });
  const [conflicts, phone, once] = [tick("Не давать время, которое занято в календаре", form.avoids_conflicts),
    tick("Спросить телефон", form.asks_phone), tick("На одну запись: потом ссылка закроется", form.once)];
  const calendar = picker(Object.fromEntries(cal.data.calendars.filter(entry => ["main", "own"].includes(entry.kind)).map(
    entry => [String(entry.id), entry.title])), String(form.calendar || cal.data.calendars.find(entry => entry.kind === "main").id),
    { "aria-label": "Календарь" });
  const isOn = box => box.querySelector("input").checked;
  const note = make("p", { class: "problem", role: "alert", hidden: true });
  const body = make("form", { class: "dialog-body cal-dialog", onsubmit: async event => {
    event.preventDefault();
    try {
      const week = Object.fromEntries(days.map(entry => [entry.day, readWindows(entry.input.value, entry.day)]).filter(
        ([, windows]) => windows.length));
      const hoursZone = readZone(zone.querySelector("input").value);
      if (!hoursZone) {
        throw new Error("Не знаю такого пояса");
      }
      await ask("booking_link_save", { ...(link ? { id: link.id } : { kind: isOnce ? "once" : "weekly" }), title: title.value
        || `Встреча, ${lengthWords(Number(minutes.value))}`, ...(name.value || link ? { shown_name: name.value || cal.meName() } : {}),
        minutes: Number(minutes.value),
        zone: hoursZone, ...(isOnce ? {} : { days: week }), ...(slots ? { slots } : {}), place: place.value, description: description.value,
          call: call.value === "link" ? callUrl.value : call.value, notice_hours: Number(notice.value),
        ahead_days: Number(ahead.value), until: until.value, avoids_conflicts: isOn(conflicts), gap_minutes: Number(gap.value),
          per_day: Number(perDay.value), asks_phone: isOn(phone), once: isOn(once), calendar: Number(calendar.value) });
      opened.close();
      if (!link) {
        await copyText(addressOf((await readLinks())[0]), "Ссылка готова и скопирована");
      } else {
        toast("Ссылка изменена, адрес прежний");
      }
      await onDone?.();
    } catch (error) {
      note.textContent = error.message;
      note.hidden = false;
      note.scrollIntoView({ block: "nearest" });
    }
  } }, title, make("div", { class: "cal-line" }, field("Длина", minutes), field("Имя", name)),
  isOnce ? make("ul", { class: "cal-marked" },
    (slots || link.slots).map(([start, end]) => make("li",
    { text: `${time.wallOf(cal.zone, start).replace(" ", ", ")} - ${time.wallOf(cal.zone, end).slice(11)}` })))
    : make("div", { class: "cal-week-hours" }, make("b", { text: "Когда принимаю" }), days.map(entry => field(entry.label, entry.input)),
      field("Пояс часов", zone)),
  field("Звонок", call), field("Ссылка, если другая", callUrl), place, description,
    make("details", {}, make("summary", { text: "Срок, перерывы, пределы" }), field("Последний день ссылки", until),
    field("Не позже чем", notice), field("Дней вперёд", ahead),
    field("Перерыв между встречами", gap), field("Встреч в день, 0 без предела", perDay), field("Записывать в", calendar), conflicts, phone,
      once), note,
  make("div", { class: "actions" }, button("Отмена", () => opened.close(), { class: "quiet" }),
    make("button", { type: "submit", class: "primary", text: link ? "Сохранить" : "Сделать ссылку", data: { role: "submit" } })));
  const opened = openDialog(link ? "Изменить ссылку" : isOnce ? "Ссылка на отмеченное время" : "Ссылка по дням недели", body,
    { wide: true });
}

// ---------------- hours marked on the grid ----------------
// While marking, every place pulled on the grid is a stretch of free time instead of a new meeting.
export function startMarking() {
  document.querySelector("dialog[open]")?.close();
  cal.marking = [];
  if (!["week", "days", "day"].includes(cal.view)) {
    cal.show("week", cal.day);
  }
  cal.redraw();
}

export function markPlace(place) {
  if (place.all_day) {
    toast("Отмечайте часы на сетке, а не весь день");
    return;
  }
  cal.marking.push([time.momentOf(cal.zone, place.start), time.momentOf(cal.zone, place.end)]);
  cal.redraw();
}

export function drawMarkingBar() {
  const stop = () => {
    cal.marking = null;
    cal.redraw();
  };
  return make("div", { class: "cal-bar", role: "status", data: { role: "marking" } },
    make("span", { text: cal.marking.length ? `Отмечено: ${cal.marking.length}` : "Потяните по сетке, когда вам удобно" }),
    cal.marking.length ? button("Стереть последнее", () => {
    cal.marking.pop();
    cal.redraw();
  }, { class: "quiet small" }) : null, button("Отмена", stop, { class: "quiet small" }), button("Сделать ссылку", () => {
    const slots = time.joinIntervals(cal.marking);
    stop();
    editLink(null, null, slots);
  }, { class: "primary", disabled: !cal.marking.length, data: { role: "marked" } }));
}

export const markedEntries = () => (cal.marking
  || []).map(([start, end]) => ({ source: "mark", isDraft: true, title: "Свободно для гостя", start: time.wallOf(cal.zone, start),
  end: time.wallOf(cal.zone, end), all_day: false, colour: "green" }));
