// The page where a guest without a login picks a free time, and later moves or cancels it (spec WK-04 «Ссылка для записи»).
// It asks only for public operations. Everything here goes in as text: neither the words of the host nor of the guest become markup.
import { call } from "./api.js";
import { button, icon, make } from "./dom.js";
import { zoneCity } from "./calendar_state.js";
import * as time from "./calendar_time.js";

const app = document.getElementById("app");
const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const dayTitle = (day, options = { weekday: "short", day: "numeric", month: "long" }) => new Date(`${day}T00:00:00Z`).toLocaleDateString(
  "ru-RU", { ...options, timeZone: "UTC" });
const DAYS_AT_ONCE = 7;

function frame(...children) {
  app.className = "book";
  app.replaceChildren(make("main", { class: "book-card" }, ...children.flat().filter(Boolean)));
}

function aboutHost(page) {
  const facts = [["clock", `${page.minutes} минут`], page.has_call ? ["video", "Звонок: ссылка придёт после записи"] : null, page.place
    ? ["flag", page.place] : null].filter(Boolean);
  return make("section", { class: "book-host" }, make("small", { text: page.name }), make("h1", { text: page.title }), page.description
    ? make("p", { class: "book-text", text: page.description }) : null,
    make("ul", {}, facts.map(([name, text]) => make("li", {}, icon(name), make("span", { text })))));
}

// Days with free times, a week at once. pick(moment)
function slotList(slots, zone, pick) {
  const byDay = new Map();
  slots.forEach(slot => {
    const day = time.wallOf(zone, slot).slice(0, 10);
    byDay.set(day, [...(byDay.get(day) || []), slot]);
  });
  const days = [...byDay.keys()];
  let first = 0;
  let chosenDay = days[0];
  const holder = make("div", { class: "book-slots" });
  function draw() {
    const step = direction => () => {
      first = Math.max(0, first + direction * DAYS_AT_ONCE);
      chosenDay = days[first];
      draw();
    };
    holder.replaceChildren(make("div", { class: "book-days", role: "tablist", "aria-label": "Дни" },
      days.slice(first, first + DAYS_AT_ONCE).map(day => make("button",
      { type: "button", role: "tab", "aria-selected": String(day === chosenDay), class: day === chosenDay ? "is-on" : "", data: { day },
      onclick: () => {
      chosenDay = day;
      draw();
    } }, make("small", { text: dayTitle(day, { weekday: "short" }) }), make("b",
      { text: dayTitle(day, { day: "numeric", month: "short" }) })))), make("div", { class: "book-steps" }, first
      ? button("Раньше", step(-1), { class: "quiet" }) : null,
    first + DAYS_AT_ONCE < days.length ? button("Позже", step(1), { class: "quiet", data: { role: "later" } }) : null),
    make("div", { class: "book-times" },
      (byDay.get(chosenDay) || []).map(slot => button(time.wallOf(zone, slot).slice(11), () => pick(slot),
      { class: "quiet", data: { slot: String(slot) } }))));
  }
  if (days.length) {
    draw();
  } else {
    holder.append(make("p", { class: "soft",
      text: "Сейчас свободного времени нет. Загляните позже или напишите тому, кто прислал ссылку." }));
  }
  return holder;
}

function zoneLine(zone, onChange) {
  const zones = [...new Set([ownZone(), zone, "Europe/Moscow", "Europe/London", "Europe/Berlin", "Asia/Tbilisi", "Asia/Dubai", "Asia/Tokyo",
    "America/New_York", "America/Los_Angeles", "UTC"])];
  return make("label", { class: "book-zone" }, icon("globe"), make("span", { text: "Время по поясу" }),
    make("select", { "aria-label": "Ваш часовой пояс", onchange: event => onChange(event.target.value) }, zones.map(name => {
    const option = make("option", { value: name, text: `${zoneCity(name)}, ${time.offsetText(name, Date.now())}` });
    option.selected = name === zone;
    return option;
  })));
}

const whenText = (start, minutes, zone) =>
  `${dayTitle(time.wallOf(zone, start).slice(0, 10), { weekday: "long", day: "numeric", month: "long" })}, ${time.wallOf(zone, start).slice(11)} - ${time.wallOf(zone, start + minutes * 60000).slice(11)}`;

// ---------------- a new booking ----------------
async function openLink(id) {
  let page = await call("booking_page", { id });
  let zone = ownZone();
  document.title = `${page.title}: выбрать время`;
  const note = make("p", { class: "problem", role: "alert", hidden: true });
  const say = text => {
    note.textContent = text;
    note.hidden = !text;
  };
  const drawSlots = () => frame(aboutHost(page), note, make("h2", { text: "Выберите время" }), zoneLine(zone, next => {
    zone = next;
    drawSlots();
  }), slotList(page.slots, zone, drawForm));

  function drawForm(slot) {
    say("");
    const input = (name, label, options = {}) => make("label", { class: "book-field" }, make("span", { text: label }),
      make("input", { name, "aria-label": label, ...options }));
    const send = make("button", { type: "submit", class: "primary", text: "Записаться", data: { role: "take" } });
    const form = make("form", { class: "book-form", onsubmit: async event => {
      event.preventDefault();
      const given = Object.fromEntries(new FormData(form));
      send.disabled = true;
      say("");
      try {
        const booking = await call("booking_take", { id, start: slot, ...given, zone });
        history.replaceState(null, "", `#/booking/${booking.key}`);
        await drawBooking(booking, booking.key, true);
      } catch (error) {
        if (error.status === 409) {
          page = await call("booking_page", { id });
          drawSlots();
        }
        say(error.isOffline ? "Нет связи. Проверьте интернет и повторите." : error.message);
        send.disabled = false;
      }
    } }, input("name", "Как вас зовут", { required: true, maxlength: "100", autocomplete: "name" }),
      input("email", "Почта", { type: "email", required: true, maxlength: "200", autocomplete: "email" }),
    page.asks_phone ? input("phone", "Телефон", { type: "tel", required: true, maxlength: "40", autocomplete: "tel" }) : null,
      make("label", { class: "book-field" }, make("span", { text: "О чём поговорим" }),
      make("textarea", { name: "note", rows: "3", maxlength: "1000", "aria-label": "О чём поговорим" })),
    make("div", { class: "actions" }, button("Другое время", drawSlots, { class: "quiet" }), send));
    frame(aboutHost(page), make("h2", { text: whenText(slot, page.minutes, zone) }), note, form);
    form.querySelector("input").focus();
  }
  drawSlots();
}

// ---------------- one's own booking ----------------
function saveFile(booking) {
  const link = make("a", { href: URL.createObjectURL(new Blob([booking.file], { type: "text/calendar" })), download: "meeting.ics" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

async function drawBooking(booking, key, isNew = false) {
  const zone = ownZone();
  document.title = booking.title;
  const note = make("p", { class: "problem", role: "alert", hidden: true });
  const reason = make("input", { placeholder: "Причина, её увидит хозяин встречи", "aria-label": "Причина", maxlength: "300",
    data: { role: "reason" } });
  const run = async (operation, given) => {
    try {
      const answer = await call(operation, { key, reason: reason.value, ...given });
      if (answer.key) {
        history.replaceState(null, "", `#/booking/${answer.key}`);
      }
      await drawBooking(answer, answer.key || key);
    } catch (error) {
      note.textContent = error.message;
      note.hidden = false;
    }
  };
  const isOn = booking.state === "booked";
  const page = { ...booking, minutes: Math.round((booking.end - booking.start) / 60000) };
  frame(aboutHost(page), make("div", { class: `book-state ${isOn ? "" : "is-off"}`, role: "status", data: { state: booking.state } },
    icon(isOn ? "check" : "close"), make("div", {}, make("b", { text: isOn ? isNew ? "Вы записаны" : "Ваша встреча" : "Встреча отменена" }),
    make("p", { text: whenText(booking.start, page.minutes, zone) }), booking.reason
      ? make("small", { text: `Причина: ${booking.reason}` }) : null)), note,
  isOn ? make("div", { class: "actions is-start" }, booking.call_url ? make("a",
    { class: "primary", href: booking.call_url, rel: "noopener noreferrer", target: "_blank", text: "Войти в звонок" }) : null,
    button("В мой календарь", () => saveFile(booking), { class: "quiet", icon: "download", data: { role: "file" } }),
      button("Скопировать ссылку на запись", () => navigator.clipboard?.writeText(location.href), { class: "quiet", icon: "copy" })) : null,
  isOn && isNew ? make("p",
    { class: "soft", text: "Сохраните эту страницу: по её адресу встречу можно перенести или отменить. Писем мы не шлём." }) : null,
  isOn && !booking.is_past ? make("details", { class: "book-change", data: { role: "change" } },
    make("summary", { text: "Перенести или отменить" }), reason, button("Отменить встречу", () => run("booking_cancel", {}),
    { class: "quiet is-danger", data: { role: "cancel" } }),
    booking.slots.length ? make("h2", { text: "Перенести на другое время" }) : null, booking.slots.length
      ? slotList(booking.slots, zone, slot => run("booking_move", { start: slot })) : null) : null);
}

export async function openBooking(name, value) {
  frame(make("p", { class: "soft", text: "Загружаю" }));
  try {
    if (name === "booking") {
      await drawBooking(await call("booking_show", { key: value }), value);
    } else {
      await openLink(value);
    }
  } catch (error) {
    frame(make("h1", { text: error.isOffline ? "Нет связи" : "Не открылось" }),
      make("p", { text: error.isOffline ? "Проверьте интернет и повторите." : error.message }),
      button("Повторить", () => openBooking(name, value), { class: "quiet" }));
  }
}
