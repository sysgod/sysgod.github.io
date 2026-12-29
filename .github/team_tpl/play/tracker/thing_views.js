// Own tabs of the goals and of a portfolio: a filter, an order and groups kept under a name; asking to be let into a closed goal or
// portfolio.
import { changed } from "tracker/hooks";
import { html, toast } from "tracker/base";
import { api, isGuest, personName } from "tracker/api";
import { ask } from "tracker/dialogs";
import { lineOf } from "tracker/access_kit";
import { placeWith } from "tracker/scale_parts";

const same = (settings, filter, kept) => {
  const names = new Set([...Object.keys(settings), ...Object.keys(filter).filter(name => !kept.includes(name))]);
  return [...names].every(name => String(settings[name] ?? "") === String(filter[name] ?? ""));
};

export const isViewOn = (view, filter, kept = []) => Object.keys(view.settings).length > 0 && same(view.settings, filter, kept);

// `kept`: settings of the address that say which thing it is and are no part of a view.
export const viewTabs = ({ views, page, filter, kept = [] }) => views.map(view => {
  const base = Object.fromEntries(kept.filter(name => filter[name]).map(name => [name, filter[name]]));
  const isOn = isViewOn(view, filter, kept);
  return html`<span class="viewtab"><a role="tab" aria-selected="${isOn}" class="${isOn ? "on"
    : ""}" href="${placeWith(page, { ...base, ...view.settings })}">${view.title}</a>${
    isOn && view.is_mine ? html`<button type="button" class="ghost icon small" data-act="thing-view-remove" data-id="${view.id}"
      aria-label="Убрать вид «${view.title}»">×</button>` : ""}</span>`;
});

const WORDS = { goal: "цель", portfolio: "портфель" };
const LEVEL = { view: "смотреть", edit: "менять" };

export const requestsBox = requests =>
  (requests.length ? html`<section class="panelbox"><h3>Просят
  доступ</h3>${requests.map(request => lineOf(html`<b>${personName(request.person)}</b>
  хочет ${LEVEL[request.level] || LEVEL.view}<br><span class="muted">${request.text || "без слов"}</span>`,
[["thing-decide", "Открыть", { id: request.id, agree: 1 }, "primary"], ["thing-decide", "Нет", { id: request.id }]]))}</section>` : "");

// What stands on the screen when a goal or a portfolio did not open. The server does not say whether there is one.
export function askInsteadOfThing({ page, filter }, problem) {
  const [kind, id] = page === "portfolio" ? ["portfolio", filter.id] : page === "goals" ? ["goal", filter.goal] : [];
  return id && problem?.status === 404 && !isGuest() ? html`<p>Такого места нет, или оно закрытое. Закрытое откроет тот, кто его ведёт.</p>
    <button type="button" class="primary" data-act="thing-ask" data-kind="${kind}" data-id="${id}">Попросить доступ</button>` : "";
}

export const THING_VIEW_ACTIONS = {
  async "thing-view-new"({ kind }, { route: { filter } }) {
    const { id, part: _part, goal: _goal, ...settings } = filter;
    const values = await ask({ title: "Сохранить вид",
      fields: [{ name: "title", title: "Название вкладки", required: true }, { name: "shared", title: "Видна всем", type: "flag" }] });
    if (values) {
      await api("thing_view_save",
        { kind, ...(kind === "portfolio" ? { thing: Number(id) } : {}), title: values.title, shared: values.shared, settings });
      changed();
    }
  },
  async "thing-view-remove"({ id }) {
    await api("thing_view_remove", { id: Number(id) });
    changed();
  },
  async "thing-ask"({ kind, id }) {
    const values = await ask({ title: `Попросить открыть ${WORDS[kind]}`, button: "Попросить",
      fields: [{ name: "level", title: "Что нужно", options: Object.entries(LEVEL) },
      { name: "text", title: "Зачем", type: "area", rows: 2 }] });
    if (values) {
      await api("thing_ask", { kind, id: Number(id), ...values });
      toast("Просьба отправлена. Ответ придёт во «Входящие»");
    }
  },
  async "thing-decide"({ id, agree }) {
    await api("thing_decide", { id: Number(id), agree: !!agree });
    changed();
  },
};
