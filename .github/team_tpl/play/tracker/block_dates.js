// Block «dates» of the page: dates, repeats, dependencies, the calendar and the time scale. The server's part:
// Tools/Tracker/core/block_dates.mjs.
import { html } from "tracker/base";
import { api } from "tracker/api";
import { cardNow, change, line, listInput, redrawCard, textInput } from "tracker/card";
import { CALENDAR_ACTIONS, calendarView, dropOnDay, projectSoon } from "tracker/calendar";
import { localDue, localStart, myZone } from "tracker/clock";
import { drawPlan } from "tracker/gantt";
import { chooseBar, isMovingBar } from "tracker/gantt_drag";
import { changePlan, editLink, PLAN_ACTIONS } from "tracker/gantt_tools";
import { loadPublicPlan, publicPlan, publicReady } from "tracker/plan_public";
import { viewOf } from "tracker/plan_view";
import { askRepeat, repeatOptions } from "tracker/repeat";
import { TIE_ACTIONS, tiesBlock } from "tracker/ties";
import { projectWorkdays, studioWorkdays, WORKDAY_ACTIONS, WORKDAY_FORMS } from "tracker/workdays";

const SIDES = { start_time: ["start_date", localStart], due_time: ["due_date", localDue] };

// An hour is shown by the clock of whoever looks. When it was written in another zone, the words under it say what was written.
function timeField(name, title, item) {
  const [dayName, readLocal] = SIDES[name];
  const { day, time } = readLocal(item);
  const isElsewhere = item[name] && item.time_zone && item.time_zone !== myZone();
  return line(title, html`<input type="time" data-hour="${name}" value="${time}" autocomplete="off">${isElsewhere
    ? html`<small class="muted zonehint">У тебя ${time}${day === item[dayName]
    ? "" : `, ${day.split("-").reverse().join(".")}`}. Записано ${item[name]}, ${item.time_zone}</small>` : ""}`);
}

// A new hour is written by the clock of whoever types it, so the other side of the record goes over to the same zone with it.
function hourChanges(item, name, value) {
  const zone = myZone();
  const isElsewhere = item.time_zone && item.time_zone !== zone && (item.start_time || item.due_time);
  const [start, due] = [localStart(item), localDue(item)];
  const moved = isElsewhere ? { start_date: start.day, start_time: start.time, due_date: due.day, due_time: due.time } : {};
  return { ...moved, [name]: value, time_zone: zone };
}

// The page may come out before the service: without the plan «Сроки» and «Обзор» still open, as they were before it.
const unlessOld = promise => promise.catch(error => error.message.startsWith("Нет операции") ? null : Promise.reject(error));

const loadPlan = ({ project }) => {
  const { snapshot } = viewOf(project);
  const given = project ? { project, ...(snapshot ? { snapshot } : {}) } : {};
  return unlessOld(api("plan", given)).then(plan => ({ plan }));
};

export default {
  tabs: {
    calendar: { title: "Календарь", order: 40, view: (items, options) => calendarView(items, options) },
    timeline: { title: "Сроки", order: 50, more: loadPlan, view: (items, options, extra) => drawPlan(items, { project: options.project,
      sections: options.sections, plan: extra?.plan }) },
  },
  pages: {
    plan: { title: "План", name: plan => plan?.title || "План", forGuests: true, printed: true, load: loadPublicPlan, view: publicPlan,
      outside: publicPlan, ready: publicReady },
  },
  overview: [{ order: 70, view: data => projectSoon(data) }, { order: 75, view: data => projectWorkdays(data) }],
  overviewData: async key => ({ plan_settings: await unlessOld(api("plan_settings", { project: key })) }),
  settings: [{ order: 45, view: data => studioWorkdays(data) }],
  settingsData: async () => ({ plan_settings: await unlessOld(api("plan_settings")) }),
  actions: { ...CALENDAR_ACTIONS, ...PLAN_ACTIONS, ...WORKDAY_ACTIONS },
  forms: WORKDAY_FORMS,
  dropped: (finished, shown) => dropOnDay(finished, shown),
  bulk: [{ order: 30, view: () => html`<button type="button" class="ghost" data-act="plan-chain">Связать цепочкой</button>` }],
  columns: {
    waits_for: { title: "Ждёт", value: item => (item.waits_for || []).join(", ") },
    holds: { title: "Держит", value: item => (item.holds || []).join(", ") },
  },
  fieldLabels: { start_time: "время начала", time_zone: "часовой пояс", planned_days: "длительность в днях", link: "связь" },
  cardMore: [
    { order: 40, view: item => line("Начало", textInput("start_date", item.start_date, "", "date")) },
    { order: 45, view: item => timeField("start_time", "Время начала", item) },
    { order: 50, view: item => line("Повтор", html`<select data-repeat>${repeatOptions(item.repeat_rule || "")}</select>`) },
    { order: 60, view: item => timeField("due_time", "Время срока", item) },
    { order: 80, view: item => line("Ждёт записи", listInput("blocked_by", item.blocked_by, "B-12, T-3")) },
  ],
  cardParts: [{ order: 43, view: whole => tiesBlock(whole) }],
  cardActions: TIE_ACTIONS,
  cardChange({ dataset, value }) {
    const item = cardNow()?.item;
    if (dataset.hour) {
      change(hourChanges(item, dataset.hour, value));
      return true;
    }
    if (dataset.repeat !== undefined) {
      (value === "custom" ? askRepeat(item.repeat_rule) : Promise.resolve(value)).then(rule => rule === null ? redrawCard()
        : change({ repeat_rule: rule }));
      return true;
    }
    return false;
  },
  click(event) {
    const link = event.target.closest("[data-link]");
    if (link) {
      editLink(...link.dataset.link.split(" "));
    }
    return !!link || chooseBar(event);
  },
  change: target => changePlan(target),
  help: [{ order: 40, view: () => html`<section class="panelbox"><h3>Сроки и связи</h3><p>Вкладка «Сроки»: тяни полосу, её край или кружок к
    другой полосе. По пустому месту рисуется новая запись,
    записи без дат лежат под кнопкой «Без дат». Ctrl и щелчок выбирают несколько полос: они двигаются вместе. Щелчок по линии меняет вид
      связи и запас.</p>
    <p>«Вид и план»: дорожки, цвет, столбцы, снимок плана, расстановка дат, ссылка наружу. Рабочие дни и праздники: «Обзор» проекта, для
      всей студии «Настройки».</p></section>` }],
  // A number of days that is being typed must not be drawn over by news either.
  isBusy: () => isMovingBar() || !!document.activeElement?.matches("[data-plan-days]"),
};

