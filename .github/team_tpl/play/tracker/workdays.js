// Work days, holidays and the rule of moving: for a project on its «Обзор», for the whole studio in «Настройки».
import { changed } from "tracker/hooks";
import { html, raw, shortDate, toast } from "tracker/base";
import { api, canEdit, isOwner } from "tracker/api";
import { option } from "tracker/dialogs";
import { WEEKDAYS } from "tracker/repeat";
import { MODE_LABEL } from "tracker/gantt_tools";

const DAY_KIND = { off: "Не работаем", work: "Работаем, хотя выходной" };

function workdaysBox({ project, settings, mayChange }) {
  const days = settings.days.filter(row => project ? true : row.project === "");
  const lock = mayChange ? "" : raw("disabled");
  return html`<section class="panelbox workdays notpaper"><h3>${project ? "Рабочие дни и сдвиг дат" : "Рабочие дни студии"}</h3>
    <form data-form="plan-settings" data-id="${project}" class="stack"><div class="workweek" role="group"
      aria-label="Рабочие дни">${WEEKDAYS.map((name, index) =>
      html`<label class="workbox"><input type="checkbox" name="day" value="${index + 1}" ${settings.workdays.includes(index + 1)
        ? raw("checked") : ""} ${lock}> ${name}</label>`)}</div>
      <label class="fieldline"><span>Когда запись переносят, ждущие её</span><select name="mode"
        ${lock}>${Object.entries(MODE_LABEL).map(([name, title]) =>
        option(name, title, settings.shift_mode))}</select></label>
      <label class="flag"><input type="checkbox" name="both" ${settings.shift_both ? raw("checked") : ""} ${lock}> Двигать и тех, кого она
        ждёт</label>
      ${mayChange ? html`<button class="ghost">Сохранить</button>` : ""}</form>
    ${days.map(row => html`<div class="linkline"><span class="grow">${shortDate(row.start_date)}${row.end_date === row.start_date ? ""
      : ` – ${shortDate(row.end_date)}`}
      ${row.title || DAY_KIND[row.kind]}${row.kind === "work" && row.title ? html` <span class="muted">работаем</span>` : ""}${project
        && !row.project ? html` <span class="muted">вся студия</span>`
      : ""}</span>${mayChange && row.project === project ? html`<button type="button" class="ghost small" data-act="plan-day-remove"
      data-id="${row.id}">Убрать</button>` : ""}</div>`)}
    ${mayChange ? html`<form data-form="plan-day" data-id="${project}" class="inline"><input type="date" name="start_date" required
      aria-label="С какого дня"><input type="date" name="end_date"
      aria-label="По какой день"><input name="title" placeholder="Праздник" maxlength="80" aria-label="Что за день"><select name="kind"
        aria-label="Какой это день">${Object.entries(DAY_KIND)
        .map(([name, title]) => option(name, title, "off"))}</select><button class="ghost">Добавить день</button></form>` : ""}</section>`;
}

export const projectWorkdays = data => data.plan_settings ? workdaysBox({ project: data.project.key, settings: data.plan_settings,
  mayChange: canEdit() }) : "";
export const studioWorkdays = data => data.plan_settings ? workdaysBox({ project: "", settings: data.plan_settings, mayChange: isOwner() })
  : "";

export const WORKDAY_FORMS = {
  async "plan-settings"(form) {
    const workdays = [...form.querySelectorAll("[name=day]:checked")].map(box => Number(box.value));
    if (!workdays.length) {
      throw new Error("Оставь хотя бы один рабочий день");
    }
    await api("plan_settings_set", { project: form.dataset.id, workdays, mode: form.elements.mode.value, both: form.elements.both.checked
      ? "yes" : "no" });
    toast("Рабочие дни сохранены");
    changed();
  },
  async "plan-day"(form) {
    const values = Object.fromEntries(new FormData(form));
    await api("plan_day_add", { ...values, project: form.dataset.id });
    form.reset();
    changed();
  },
};

export const WORKDAY_ACTIONS = {
  async "plan-day-remove"({ id }) {
    await api("plan_day_remove", { id: Number(id) });
    changed();
  },
};
