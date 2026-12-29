// The window of a date in a text: day, time, the end of a period, time zone, reminder, how it is written.
import { formDialog, line } from "./asks.js";
import { button, make } from "./dom.js";
import { dayText, remindWords } from "./datewords.js";
import { inlineTokens } from "./markdown.js";

export const REMINDERS = { "": "Без напоминания", "0m": "В это время", "15m": "За 15 минут", "1h": "За час", "1d": "За день", "7d": "За неделю" };
const LOOKS = { "": "Коротко: 30 дек.", full: "Полностью: 30 декабря 2026 г.", near: "Сколько осталось: через 3 дня" };
const ZONES = ["Europe/Kyiv", "Europe/Berlin", "Europe/London", "Europe/Istanbul", "Europe/Lisbon", "Asia/Dubai", "Asia/Almaty", "Asia/Tbilisi",
  "Asia/Tokyo", "America/New_York", "America/Los_Angeles", "America/Sao_Paulo", "UTC"];

const choice = (entries, value, label, name) => {
  const select = make("select", { "aria-label": label, data: { date: name } }, Object.entries(entries).map(([key, text]) => make("option", { value: key, text })));
  if (value && !Object.hasOwn(entries, value)) {
    select.append(make("option", { value, text: name === "remind" ? remindWords(value) : value }));
  }
  select.value = value;
  return select;
};

export function writeDate({ day, time, endDay, endTime, zone, remind, look }) {
  const start = `${day}${time ? ` ${time}` : ""}`;
  const last = endDay && endDay !== day ? `${endDay}${endTime ? ` ${endTime}` : ""}` : endTime && time ? endTime : "";
  return `@${start}${last ? ` → ${last}` : ""}${zone && time ? ` (${zone})` : ""}${remind ? ` ⏰${remind}` : ""}${look ? ` ~${look}` : ""}`;
}

// old: the date as it stands in the text, or empty. onSave gets the new words; onDelete is offered for a date that is there.
export function dateWindow(old, onSave, onDelete = null) {
  const token = (old && inlineTokens(old).find(entry => entry.kind === "date")) || { date: dayText(new Date()), end: "", zone: "", remind: "", look: "" };
  const [day, time = ""] = token.date.split(" ");
  const [endDay, endTime] = /^\d{4}-/.test(token.end) ? token.end.split(" ") : ["", token.end];
  const input = (type, value, label, name) => make("input", { type, value: value || "", "aria-label": label, data: { date: name } });
  const fields = { day: input("date", day, "День", "day"), time: input("time", time, "Время", "time"),
    endDay: input("date", endDay, "Последний день", "endDay"), endTime: input("time", endTime, "Время конца", "endTime"),
    zone: choice(Object.fromEntries([["", "Время студии"], ...ZONES.map(zone => [zone, zone])]), token.zone, "Часовой пояс", "zone"),
    remind: choice(REMINDERS, token.remind, "Напомнить", "remind"), look: choice(LOOKS, token.look, "Как показать", "look") };
  const more = make("details", { class: "more-settings" }, make("summary", { text: "Конец, часовой пояс, вид" }),
    line("Последний день", fields.endDay), line("Время конца", fields.endTime), line("Часовой пояс", fields.zone, "Каждый увидит дату и по своему времени"),
    line("Как показать", fields.look));
  more.open = !!(token.end || token.zone || token.look);
  const opened = formDialog("Дата", [line("День", fields.day), line("Время", fields.time),
    line("Напомнить", fields.remind, "Напоминание придёт во входящие вики"), more], old ? "Готово" : "Вставить", () => {
    const given = Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value]));
    if (!given.day) {
      return false;
    }
    onSave(writeDate({ ...given, time: given.time || (given.remind ? "10:00" : "") }));
    return true;
  }, onDelete ? { extra: button("Убрать", () => {
    opened.close();
    onDelete();
  }, { class: "quiet" }) } : {});
  return opened;
}
