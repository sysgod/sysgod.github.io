// When something works by itself: "every 2 weeks on Пн, Ср at 10:00 from 2026-12-29 zone Europe/Lisbon". Fields for rules, templates,
// columns.
import { line } from "./asks.js";
import { make } from "./dom.js";
import { parseEvery, UNIT_WORDS, writeEvery } from "./schedule.js";
import { pick, typed } from "./tablesteps.js";

const DAY_NAMES = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const ZONES = ["", "Europe/Moscow", "Europe/Lisbon", "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Tokyo", "America/New_York",
  "America/Los_Angeles"];

// onchange gets the words of the plan each time.
export function scheduleFields(text, onchange) {
  let plan = { count: 1, unit: "week", days: [0], dates: [], yearDay: "", at: "09:00", from: "", zone: "" };
  try {
    plan = text ? parseEvery(text) : plan;
  } catch {
    // the words did not read: the fields start from the usual plan
  }
  const box = make("div", { class: "form-lines schedule" });
  const tell = () => onchange(writeEvery(plan));
  const put = name => value => {
    plan[name] = value;
    tell();
  };
  const fill = () => {
    const days = plan.unit === "week" ? make("div", { class: "day-choice", role: "group", "aria-label": "Дни недели" }, DAY_NAMES.map((name,
      index) =>
      make("label", {}, make("input", { type: "checkbox", checked: plan.days.includes(index), onchange: event => {
        plan.days = event.target.checked ? [...plan.days, index].sort() : plan.days.filter(day => day !== index);
        tell();
      } }), make("span", { text: name })))) : null;
    const date = plan.unit === "month" ? line("Числа месяца", typed("Числа месяца", plan.dates.join(", ") || "1", value => {
      plan.dates = value.split(",").map(Number).filter(number => number >= 1 && number <= 31);
      tell();
    }, { inputmode: "numeric" })) : plan.unit === "year" ? line("День года", typed("День года", plan.yearDay ? `2028-${plan.yearDay}`
      : "2028-01-01",
      value => put("yearDay")(value.slice(5)), { type: "date" })) : null;
    box.replaceChildren(...[make("div", { class: "date-pair" }, make("span", { text: "Каждые" }), typed("Сколько", plan.count,
      value => put("count")(Math.max(1, Math.round(Number(value)) || 1)), { type: "number", min: 1, max: 99, class: "small-number" }),
    pick("Чего", Object.entries(UNIT_WORDS), plan.unit, value => {
      Object.assign(plan, { unit: value, days: value === "week" ? [0] : [], dates: value === "month" ? [1] : [], yearDay: value === "year"
        ? "01-01" : "" });
      fill();
      tell();
    })), days, date, make("div", { class: "date-pair" }, line("Время", typed("Время", plan.at, put("at"), { type: "time",
      required: true })),
    line("Начиная с", typed("Начиная с", plan.from, put("from"), { type: "date" })))].filter(Boolean), line("Часовой пояс",
      pick("Часовой пояс",
      [...new Set([...ZONES, plan.zone])].map(name => [name, name ? name.split("/").pop().replace(/_/g, " ") : "Студии"]), plan.zone,
        put("zone"))));
  };
  fill();
  tell();
  return box;
}
