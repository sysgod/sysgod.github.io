// «Сроки» for somebody outside: opens by an address without signing in, shows titles, dates and links and changes nothing.
import { html, shortDate } from "tracker/base";
import { api } from "tracker/api";
import { drawPlan } from "tracker/gantt";
import { SCALES, scaleName, setScale } from "tracker/plan_view";

let isListening = false;
let openPlan = null;

export const loadPublicPlan = ({ id }) => api("plan_open", { key: id || "" });

const itemOf = row => ({ ...row, type: "task", subtype: row.is_milestone ? "milestone" : "" });

export function publicPlan(plan) {
  const sections = [...new Set(plan.items.map(row => row.section).filter(Boolean))].map(title => ({ id: title, title }));
  const whole = { ...plan, away: [], days: {}, slack: {}, circles: [], snapshots: [] };
  return html`<div class="publicplan"><h1>${plan.title}</h1><p class="muted">${plan.end ? `Конец плана ${shortDate(plan.end)} ` : ""}Только
    просмотр, даты всегда свежие</p>
    ${plan.items.length ? drawPlan(plan.items.map(itemOf), { sections, plan: whole, isOutside: true }) : html`<p>В плане пока нет
      дат.</p>`}</div>`;
}

const toToday = root => root.querySelector(".timeline")?.scrollTo(Math.max(0, Number(root.querySelector(".timeline").dataset.today) - 160),
  0);

// Outside there are no actions of the tracker: the buttons of the scale are listened to here.
export function publicReady(plan, root) {
  openPlan = plan;
  toToday(root);
  if (isListening) {
    return;
  }
  isListening = true;
  root.addEventListener("click", event => {
    const button = event.target.closest(".publicplan [data-outside]");
    if (button) {
      setScale(SCALES[button.dataset.outside] ? button.dataset.outside : scaleName());
      root.querySelector(".publicplan").outerHTML = publicPlan(openPlan).text;
      toToday(root);
    }
  });
}
