// How a portfolio goes: its news with the news of its projects, who is silent, letters, the goals it holds.
import { ago, html, icon, markdown } from "tracker/base";
import { api, canEdit, personName, projectTitle } from "tracker/api";
import { empty, HEALTH_LABEL } from "tracker/views";
import { ask, option } from "tracker/dialogs";
import { goalHead, goalLine } from "tracker/goals";
import { workers } from "tracker/access_kit";

const article = (update, title = "") => html`<article class="update h-${update.health}">${title}<b>${HEALTH_LABEL[update.health]}</b>
  <span class="muted">${update.author}, ${ago(update.created)}</span><div class="text">${markdown(update.text)}</div></article>`;

export const newsView = ({ news: { own, projects, silent, days } }) =>
  html`<section class="panelbox"><h3>Портфель целиком</h3>${own.map(update => article(update))}
    ${own.length ? "" : html`<p class="muted">Ещё никто не писал.</p>`}
    ${canEdit() ? html`<form data-form="portfolio-update" class="stack"><select name="health"
      aria-label="Состояние">${Object.entries(HEALTH_LABEL).map(([key, name]) =>
    option(key, name))}</select><textarea name="text" rows="3" required aria-label="Что происходит"
      placeholder="Что сделано, что мешает, что дальше"></textarea>
      <div class="actions"><button class="primary">Написать</button></div></form>` : ""}</section>
  <section class="panelbox"><h3>Давно молчат</h3>${silent.length
    ? silent.map(project => html`<div class="linkline"><a class="grow" href="#/project/${encodeURIComponent(project.key)}/overview">${
    project.title}</a><span class="muted">${project.owner ? personName(project.owner)
      : "никто не ведёт"}</span><span class="late">${project.last
    ? `писали ${ago(project.last)}` : "не писали ни разу"}</span></div>`)
      : html`<p class="muted">О каждом проекте писали за последние ${days} дней.</p>`}</section>
  <section class="panelbox"><h3>Новости
    проектов</h3>${projects.map(update => article(update, html`<a href="#/project/${encodeURIComponent(update.project)}/overview">${
    projectTitle(update.project)}</a> `))}${projects.length ? "" : html`<p class="muted">О проектах ещё не писали.</p>`}</section>`;

export const mailView = ({ portfolio, messages }) =>
  html`<div class="actions"><button type="button" class="primary" data-act="portfolio-letter" data-id="${portfolio.id}">${
  icon("plus", 16)} Написать</button></div>${messages.length
    ? html`<div class="list wide">${messages.map(message => html`<a class="notice seen" href="#/message?id=${message.id}">
    <span class="noticetext"><b>${message.title}</b><br><span class="muted">${message.author}:
      ${message.text.replace(/[*_`#>]/g, "")}</span></span>
    <span class="muted">${message.replies ? `ответов ${message.replies} · ` : ""}${ago(message.updated)}</span></a>`)}</div>`
  : empty("Писем пока нет", "Письмо портфеля получат те, кто его ведёт, и те, кого назовёшь. Ответы остаются рядом.")}`;

export const portfolioGoals = ({ goals, all, teams, portfolio }) =>
  html`${canEdit() ? html`<div class="actions"><button type="button" class="ghost" data-act="portfolio-goals"
    data-id="${portfolio.id}">Какие цели держит</button></div>` : ""}
  ${goals.map(goal => html`<section class="panelbox goal"><header><h3><a
    href="#/goals?goal=${goal.id}">${goal.title}</a></h3>${goalHead(goal)}</header>${goalLine(goal, all, teams)}</section>`)}
  ${goals.length ? "" : empty("Целей пока нет", "Свяжи портфель с целью, к которой он ведёт: будет видно, ради чего проекты.")}`;

export async function askLetter(id) {
  const values = await ask({ title: "Письмо портфеля", button: "Отправить",
    fields: [{ name: "title", title: "Тема", required: true }, { name: "text", title: "Текст", type: "area", rows: 5, required: true },
    { name: "people", title: "Кому точно сказать", type: "checks", options: workers().map(person => [person.id, person.name]) }] });
  return values ? api("portfolio_message", { id, ...values }) : false;
}

// Goals know their portfolios, so each changed goal is saved with its own list.
export async function askGoalsOf(portfolio, held, all) {
  const values = await ask({ title: "Какие цели держит портфель",
    fields: [{ name: "goals", title: "Цели", type: "checks", options: all.filter(goal => !goal.closed).map(goal => [goal.id, goal.title]),
    value: held.map(goal => String(goal.id)) }] });
  if (!values) {
    return false;
  }
  const wanted = values.goals.map(Number);
  for (const goal of all) {
    const isHeld = held.some(entry => entry.id === goal.id);
    if (isHeld !== wanted.includes(goal.id) && !goal.closed) {
      const others = (goal.portfolios || []).map(entry => entry.id ?? entry).filter(id => id !== portfolio.id);
      await api("goal_save", { id: goal.id, title: goal.title, portfolios: isHeld ? others : [...others, portfolio.id] });
    }
  }
  return true;
}
