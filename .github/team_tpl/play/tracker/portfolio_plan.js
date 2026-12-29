// The time line of a portfolio: a bar per project that is dragged and stretched, milestones on it, today.
import { changed } from "tracker/hooks";
import { addDays, dayNumber, fromIso, html, isoDate, shortDate, toast } from "tracker/base";
import { api, canEdit, isClosed } from "tracker/api";
import { ask } from "tracker/dialogs";
import { columnTitle, isNarrow, placeOf, strips } from "tracker/scale_parts";
import { onStripMoved } from "tracker/strip_drag";

const MOST_WEEKS = 20;
const monthStart = day => `${day.slice(0, 8)}01`;
const nextMonth = day => monthStart(addDays(monthStart(day), 32));
const weekStart = day => addDays(day, -((fromIso(day).getDay() + 6) % 7));
// Whether the dates of open records go along with the bar.
let isWithItems = false;

function columnsFor(first, last) {
  const isWeeks = dayNumber(last) - dayNumber(first) <= MOST_WEEKS * 7;
  const columns = [];
  for (let start = isWeeks ? weekStart(first) : monthStart(first); start <= last;) {
    const next = isWeeks ? addDays(start, 7) : nextMonth(start);
    columns.push({ start, end: addDays(next, -1) });
    start = next;
  }
  return { columns, scale: isWeeks ? "week" : "month" };
}

const startOf = project => project.start_date || project.first_day || project.due_date || project.last_day;
const endOf = project => project.due_date || project.last_day || startOf(project);

export function portfolioPlan({ projects }) {
  const dated = projects.filter(project => endOf(project));
  const without = projects.filter(project => !endOf(project));
  const today = isoDate(new Date());
  if (!dated.length) {
    return html`<p class="muted">Сроков в этих проектах пока нет. Нажми «⋯» у проекта и поставь даты.</p>`;
  }
  const days = [today, ...dated.flatMap(project => [startOf(project), endOf(project), ...project.milestones.map(item => item.due_date)])]
    .filter(Boolean).sort();
  const { columns, scale } = columnsFor(addDays(days[0], -7), addDays(days.at(-1), 14));
  const step = Math.ceil(columns.length / (isNarrow() ? 3 : 10));
  const barOf = project => {
    const [start, end] = [startOf(project), endOf(project)];
    return { id: project.key, start: start < end ? start : end, end, title: "", tone: `h-${project.update?.health || "none"}`,
      isLocked: !canEdit(),
      hint: `${project.title}: ${shortDate(start)} – ${shortDate(end)}` };
  };
  return html`<div class="lanes"><div class="planhead"><span></span><div
    class="lanedays">${columns.map((column, index) => (index % step ? "" : html`<span
      style="left:${index / columns.length * 100}%">${columnTitle(column, scale)}</span>`))}</div></div>
    ${dated.map(project => html`<div class="lane"><a href="#/project/${encodeURIComponent(project.key)}/timeline">${project.title}</a><div
      class="laneline">
      <i class="now" style="left:${placeOf(columns,
        today)}%"></i>${strips({ columns, bars: [barOf(project)], kind: "project", act: "portfolio-dates" })}
      ${project.milestones.filter(item => item.due_date)
        .map(item => html`<a class="diamond ${isClosed(item.status) ? "closed" : ""}" href="#/item/${item.code}"
        style="left:${placeOf(columns, item.due_date)}%" title="${item.title}, ${shortDate(item.due_date)}"
          aria-label="${item.title}, ${shortDate(item.due_date)}"></a>`)}
      </div></div>`)}</div>
    ${canEdit() ? html`<label class="flagline"><input type="checkbox" data-plan-items ${isWithItems ? "checked" : ""}> Двигать вместе с
      проектом сроки его открытых записей</label>` : ""}
    ${without.length ? html`<p class="muted">Без дат: ${without.map(project => project.title).join(", ")}</p>` : ""}`;
}

export function planChange(target) {
  if (target.matches("[data-plan-items]")) {
    isWithItems = target.checked;
    return true;
  }
  return false;
}

const tellDates = ({ start_date: start, due_date: due, shifted }) =>
  toast(`${start ? shortDate(start) : "…"} – ${due ? shortDate(due) : "…"}${shifted ? `, записей сдвинуто: ${shifted}` : ""}`);

onStripMoved("project", async (key, { start, end, isDated }) => {
  if (isDated) {
    tellDates(await api("project_dates", { key, start_date: start, due_date: end, with_items: isWithItems }));
    changed();
  }
});

export async function askDates(project) {
  const values = await ask({ title: `Даты: ${project.title}`,
    fields: [{ name: "start_date", title: "Начало", type: "date", value: project.start_date },
    { name: "due_date", title: "Срок", type: "date", value: project.due_date },
      { name: "with_items", title: "Сдвинуть и сроки открытых записей", type: "flag", value: isWithItems }] });
  if (!values) {
    return false;
  }
  tellDates(await api("project_dates", { key: project.key, ...values }));
  return true;
}
