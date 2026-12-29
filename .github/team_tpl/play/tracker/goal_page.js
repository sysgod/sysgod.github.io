// One goal: how far it is, its line by days, what lies inside, the words about it, the talk, who changed what.
import { changed, partsOf } from "tracker/hooks";
import { ago, html, icon, markdown, shortDate } from "tracker/base";
import { api, authorWords, canEdit, personName, state } from "tracker/api";
import { avatar, HEALTH_LABEL } from "tracker/views";
import { TYPE_OF_GOAL } from "tracker/chart_words";
import { goalHead, goalLine, linksLine } from "tracker/goals";
import { amountText, isCounted, MEASURE_NAME, OUTCOME_NAME, UNIT_KIND, weightShare } from "tracker/goal_words";
import { healthMark, progressBar } from "tracker/health";
import { plot, plotTable } from "tracker/plots";
import { requestsBox } from "tracker/thing_views";

const FIELD_NAME = { title: "название", description: "зачем", owner: "ведущий", parent: "входит в цель", period: "период",
  start_date: "начало", due_date: "срок", measure: "как считать",
  unit: "единица", unit_kind: "чем меряем", start_value: "было", target_value: "нужно", value: "сейчас", weight: "вес", type: "вид",
    team: "группа", links: "по каким записям",
  health: "состояние", closed: "закончена", outcome: "чем кончилось", score: "оценка", closing: "что вышло", remind_days: "напоминать",
    field: "поле", created: "цель заведена" };

function dayLine(goal, days) {
  if (days.length < 2) {
    return html`<p class="muted">Линия появится, когда число поменяется хотя бы в два разных дня.</p>`;
  }
  const isOwnNumber = !isCounted(goal) && goal.unit_kind !== "yes";
  const format = value => (isOwnNumber ? amountText(goal, value) : `${value} %`);
  const rows = days.map(day => ({ name: day.day, title: shortDate(day.day), values: [isOwnNumber ? day.value : day.progress] }));
  const series = [{ title: isOwnNumber ? "Число" : "Пройдено" }];
  const limit = { value: isOwnNumber ? goal.target_value : 100, title: "Нужно" };
  return html`${plot({ title: goal.title, rows, series, kind: "line", format, limit: limit.value > 0 ? limit : null,
    isWide: true })}${plotTable({ rows, series, format, head: "День" })}`;
}

function wordOf(name, value, teams) {
  const readers = { owner: personName, health: key => HEALTH_LABEL[key], measure: key => MEASURE_NAME[key],
    unit_kind: key => UNIT_KIND[key], type: key => TYPE_OF_GOAL[key],
    outcome: key => OUTCOME_NAME[key], closed: () => "да", team: key => teams.find(team => team.id === key)?.name || "группа",
      start_date: shortDate, due_date: shortDate };
  return value ? readers[name]?.(value) || value : "пусто";
}

const innerRow = (goal, all) => html`<tr class="${goal.closed ? "done"
  : ""}"><td><a href="#/goals?goal=${goal.id}">${goal.title}</a></td><td class="progresscell">${
  progressBar(goal.progress, goal.health)}</td><td>${healthMark(goal.health) || "–"}</td><td>${goal.owner ? personName(goal.owner)
    : "–"}</td>
  <td>${goal.weight > 0 ? `${weightShare(goal, all)} %` : "не считается"}</td></tr>`;

export function goalPage({ one, all, teams, requests }) {
  const { goal, updates, days, comments, followers, liked_by: likedBy, history, portfolios } = one;
  const { person } = state.start.me;
  const inner = all.filter(entry => entry.parent === goal.id);
  const above = all.find(entry => entry.id === goal.parent);
  const [isFollowed, isLiked] = [followers.includes(person), likedBy.includes(person)];
  return html`<div class="overview wide goalpage"><p><a href="#/goals">Все цели</a>${above
    ? html` › <a href="#/goals?goal=${above.id}">${above.title}</a>` : ""}</p>
    <section class="panelbox goal ${goal.closed ? "done"
      : ""}"><header><h2>${goal.title}</h2>${goalHead(goal)}<span class="grow"></span>${goal.owner ? avatar(goal.owner) : ""}</header>
      ${goalLine(goal, all, teams)}${goal.description ? html`<div class="text">${markdown(goal.description)}</div>` : ""}${linksLine(goal)}
      ${portfolios.length ? html`<p class="muted">Держат портфели:
        ${portfolios.map((entry, index) => html`${index ? ", " : ""}<a href="#/portfolio?id=${entry.id}">${entry.title}</a>`)}</p>` : ""}
      ${goal.closed && goal.closing
        ? html`<article class="update"><b>Что вышло</b><div class="text">${markdown(goal.closing)}</div></article>` : ""}
      <div class="actions">${canEdit()
        ? html`<button type="button" class="primary" data-act="goal-update" data-id="${goal.id}">Как идёт</button>
        <button type="button" class="ghost" data-act="goal-new" data-parent="${goal.id}">Вложенная</button>` : ""}
        <button type="button" class="ghost ${isLiked ? "on" : ""}" data-act="goal-like" data-id="${goal.id}" aria-pressed="${isLiked}"
          title="${likedBy.map(personName).join(", ")}">
          ${icon("heart", 16)} ${likedBy.length || ""}</button>
        <button type="button" class="ghost" data-act="goal-follow" data-id="${goal.id}" aria-pressed="${isFollowed}">${isFollowed
          ? "Не следить" : "Следить"}</button>
        ${partsOf("aboutThing").map(part => part.view("goal", goal))}
        ${canEdit() ? html`<button type="button" class="ghost" data-act="goal-menu" data-id="${goal.id}"
          aria-label="Что ещё сделать с целью">⋯</button>` : ""}</div></section>
    ${requestsBox(requests)}
    <section class="panelbox"><h3>По дням</h3>${dayLine(goal, days)}</section>
    ${inner.length ? html`<section class="panelbox"><h3>Внутри</h3><div class="tablewrap"><table
      class="table"><thead><tr><th>Цель</th><th>Пройдено</th><th>Состояние</th><th>Кто ведёт</th>
      <th>Доля</th></tr></thead><tbody>${inner.map(entry => innerRow(entry, all))}</tbody></table></div></section>` : ""}
    <section class="panelbox"><h3>Как
      идёт</h3>${updates.map(update => html`<article class="update h-${update.health}"><b>${HEALTH_LABEL[update.health] || ""}</b>
      ${update.value === null ? "" : html`<b>${amountText(goal, update.value)}</b>`} <span class="muted">${authorWords(update.author)},
        ${ago(update.created)}</span><div class="text">${markdown(update.text)}</div></article>`)}
      ${updates.length ? "" : html`<p class="muted">Ещё никто не писал.</p>`}</section>
    <section class="panelbox"><h3>Разговор</h3>${comments.map(comment => html`<article class="comment"><b>${authorWords(comment.author)}</b>
      <span class="muted">${ago(comment.created)}</span>
      ${comment.author === person
        ? html`<button type="button" class="ghost small" data-act="goal-comment-remove" data-id="${comment.id}">Убрать</button>` : ""}
      <div class="text">${markdown(comment.text)}</div></article>`)}
      <form data-form="goal-comment" class="stack"><textarea name="text" rows="2" required placeholder="Написать. @имя позовёт человека"
        aria-label="Комментарий"></textarea>
        <button class="primary">Отправить</button></form>
      <p class="muted">Следят: ${followers.length ? followers.map(personName).join(", ") : "никто"}</p></section>
    <details class="panelbox goalhistory"><summary>История:
      ${history.length}</summary>${history.map(row => html`<div class="change"><span class="muted">${ago(row.created)}, ${authorWords(row.author)}</span>
      ${FIELD_NAME[row.field] || row.field}${row.field === "created" ? ""
        : html`: ${wordOf(row.field, row.old, teams)} → ${wordOf(row.field, row.new, teams)}`}</div>`)}</details></div>`;
}

const goalNow = shown => shown.extra.one;

export const GOAL_PAGE_ACTIONS = {
  async "goal-like"({ id }, shown) {
    await api("goal_like", { id: Number(id), on: !goalNow(shown).liked_by.includes(state.start.me.person) });
    changed();
  },
  async "goal-follow"({ id }, shown) {
    await api("goal_follow", { id: Number(id), on: !goalNow(shown).followers.includes(state.start.me.person) });
    changed();
  },
  async "goal-comment-remove"({ id }) {
    await api("goal_comment_remove", { id: Number(id) });
    changed();
  },
};

export const GOAL_FORMS = {
  async "goal-comment"(form, shown) {
    await api("goal_comment", { id: goalNow(shown).goal.id, text: form.elements.text.value });
    changed();
  },
};
