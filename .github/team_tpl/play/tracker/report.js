// «Отчёт» of the studio and how a project goes, on the page and as slides.
import { changed } from "tracker/hooks";
import { ago, html, icon, isoDate, markdown, plural, saveFile, shortDate } from "tracker/base";
import { api, canEdit, isClosed, label, personName, projectTitle, state } from "tracker/api";
import { HEALTH_LABEL, TYPE_PLURAL } from "tracker/views";
import { option } from "tracker/dialogs";
import { presentation, slidesButton } from "tracker/slides";

export function projectNumbers(data) {
  const { project, counts } = data;
  const open = type => counts.filter(entry => entry.type === type && !isClosed(entry.status)).reduce((sum, entry) => sum + entry.total, 0);
  const done = counts.filter(entry => ["done", "production"].includes(entry.status)).reduce((sum, entry) => sum + entry.total, 0);
  return html`<div class="numbers">${Object.entries(TYPE_PLURAL).map(([type, name]) => html`<a class="number" href="#/project/${encodeURIComponent(project.key)}/list?type=${type}">
      <b>${open(type)}</b><span>${name} открыты</span></a>`)}
      <div class="number"><b>${done}</b><span>Сделано всего</span></div>
      <div class="number"><b>${data.days_to_close ?? "–"}</b><span>Дней до закрытия в среднем</span></div>
      <div class="number"><b>${data.reopened}</b><span>Открывали снова</span></div></div>`;
}

export function projectHealth({ updates }) {
  return html`<section class="panelbox"><h3>Как дела</h3>
      ${updates.map(update => html`<article class="update h-${update.health}"><b>${HEALTH_LABEL[update.health]}</b>
        <span class="muted">${update.author}, ${ago(update.created)}</span><div class="text">${markdown(update.text)}</div></article>`)}
      ${updates.length ? "" : html`<p class="muted">Ещё никто не писал.</p>`}
      ${canEdit() ? html`<form data-form="project-update" class="stack"><select name="health" aria-label="Состояние">
        ${Object.entries(HEALTH_LABEL).map(([key, name]) => html`<option value="${key}">${name}</option>`)}</select>
        <textarea name="text" rows="3" required placeholder="Что сделано, что мешает, что дальше"></textarea><div class="actions"><button class="primary">Написать</button>
        <button type="button" class="ghost" data-act="status-draft">Заполнить из записей</button></div></form>` : ""}
      ${updates.length > 2 ? html`<button type="button" class="ghost small" data-act="status-all">Вся история</button>` : ""}</section>`;
}

export function projectNews(data) {
  const most = Math.max(1, ...data.per_day.map(day => day.created));
  return html`<section class="panelbox"><h3>Новые записи за 30 дней</h3>${data.per_day.length ? html`<div class="bars">${data.per_day.map(day => html`<i
      style="height:${Math.round(day.created / most * 100)}%" title="${shortDate(day.day)}: заведено ${day.created}, из них закрыто ${day.closed}"></i>`)}</div>`
      : html`<p class="muted">За 30 дней ничего не заводили.</p>`}</section>`;
}

export function reportView({ days, done, reopened, left, late }, project) {
  const projects = [...new Set(left.map(entry => entry.project))].sort();
  const count = (key, test) => left.filter(entry => entry.project === key && test(entry)).reduce((sum, entry) => sum + entry.total, 0);
  return html`<div class="overview"><div class="numbers">
    <div class="number"><b>${done.length}</b><span>Сделано за ${plural(days, "день", "дня", "дней")}</span></div>
    <div class="number"><b>${left.reduce((sum, entry) => sum + entry.total, 0)}</b><span>Осталось открыто</span></div>
    <div class="number"><b>${reopened.length}</b><span>Вернулись после закрытия</span></div>
    <div class="number"><b>${late.length}</b><span>Просрочено</span></div></div>
    <p>${[7, 14, 30, 90].map(option => html`<a class="chipbutton ${option === days ? "on" : ""}" href="#/report?days=${option}${project ? `&project=${encodeURIComponent(project)}` : ""}">
      ${plural(option, "день", "дня", "дней")}</a>`)} ${slidesButton}</p>
    <section class="panelbox"><h3>Осталось по проектам</h3><table class="table"><thead><tr><th>Проект</th><th>Блокеры</th><th>Баги</th><th>Правки</th><th>Задачи</th>
      </tr></thead><tbody>${projects.map(key => html`<tr><td><a href="#/project/${encodeURIComponent(key)}/list">${projectTitle(key) || "Без проекта"}</a></td>
      <td>${count(key, entry => entry.priority === "blocker")}</td><td>${count(key, entry => entry.type === "bug")}</td>
      <td>${count(key, entry => entry.type === "change")}</td><td>${count(key, entry => entry.type === "task")}</td></tr>`)}</tbody></table></section>
    ${late.length ? html`<section class="panelbox"><h3>Просрочено</h3>${late.map(item => html`<a class="soon" href="#/item/${item.code}">
      <b class="late">${shortDate(item.due_date)}</b> ${item.title} <span class="muted">${item.assignee ? personName(item.assignee) : "никому"}</span></a>`)}</section>` : ""}
    <section class="panelbox"><h3>Сделано</h3>${done.map(item => html`<a class="soon" href="#/item/${item.code}"><span class="code">${item.code}</span> ${item.title}
      <span class="muted">${projectTitle(item.project)}${item.fixed_in ? `, ${item.fixed_in}` : ""}</span></a>`)}
      ${done.length ? "" : html`<p class="muted">Ничего не закрыто.</p>`}</section></div>`;
}

const healthText = update => update ? `${HEALTH_LABEL[update.health]}: ${update.text.replace(/[*_`#>]/g,
  "").split("\n").filter(Boolean).join(" ")}` : "Статус ещё не писали";

const itemLine = item => `${item.code} ${item.title}${item.assignee ? `, ${personName(item.assignee)}` : ""}${item.due_date
  ? `, срок ${shortDate(item.due_date)}` : ""}`;

const DECKS = {
  report({ days, done, reopened, left, late }) {
    const projects = [...new Set(left.map(entry => entry.project))].sort();
    const count = (key, test) => left.filter(entry => entry.project === key && test(entry)).reduce((sum, entry) => sum + entry.total, 0);
    return ["Отчёт студии", [{ title: "Отчёт студии", isCover: true,
      lines: [`За ${plural(days, "день", "дня", "дней")}, на ${shortDate(isoDate(new Date()))}`,
      `Сделано: ${done.length}, просрочено: ${late.length}, вернулись: ${reopened.length}`] },
      { title: "Осталось по проектам", table: { head: ["Проект", "Блокеры", "Баги", "Правки", "Задачи"],
        rows: projects.map(key => [projectTitle(key) || "Без проекта",
        ...[entry => entry.priority === "blocker", ...["bug", "change",
          "task"].map(type => entry => entry.type === type)].map(test => String(count(key, test)))]) } },
      ...(late.length ? [{ title: "Просрочено", health: "bad", lines: late.map(itemLine) }] : []),
        ...(done.length ? [{ title: "Сделано", health: "good", lines: done.map(itemLine) }] : [])]];
  },
  overview({ project, versions, counts, updates, soon, per_day: perDay }) {
    const open = counts.filter(entry => !state.start.vocabulary.closed.includes(entry.status));
    const sum = list => list.reduce((total, entry) => total + entry.total, 0);
    return [project.title, [{ title: project.title, isCover: true, health: updates[0]?.health, lines: [healthText(updates[0]),
      `Версия сейчас: ${project.current_version || versions[0]?.name || "не названа"}`] },
      { title: "Числа", lines: [`Открыто записей: ${sum(open)}`, `Блокеров: ${sum(open.filter(entry => entry.priority === "blocker"))}`,
        ...["bug", "change", "task"].map(type =>
        `${{ bug: "Баги", change: "Правки", task: "Задачи" }[type]}: ${sum(open.filter(entry => entry.type === type))}`),
          `Заведено за 30 дней: ${perDay.reduce((total, day) => total + day.created, 0)}`] },
      ...(versions.length ? [{ title: "Версии", table: { head: ["Версия", "Исправлено", "Найдено багов", "Осталось"],
        rows: versions.map(version => [version.name, version.fixed, version.found, version.left_open].map(String)) } }] : []),
      ...(soon.length ? [{ title: "Ближайшие сроки", lines: soon.map(itemLine) }] : []),
        ...(updates.length > 1 ? [{ title: "Как шли дела",
        lines: updates.map(update => `${shortDate(isoDate(new Date(update.created)))}. ${healthText(update)}`) }] : [])]];
  },
  portfolio({ portfolio, projects }) {
    return [portfolio.title, [{ title: portfolio.title, isCover: true, lines: [portfolio.description || "", plural(projects.length,
      "проект", "проекта", "проектов")].filter(Boolean) },
      { title: "Проекты", table: { head: ["Проект", "Готово", "Осталось", "Блокеры", "Опаздывают", "Последний срок"],
        rows: projects.map(project => [project.title,
        `${project.total ? Math.round(project.closed / project.total * 100) : 0} %`, String(project.total - project.closed),
          String(project.blockers), String(project.late), project.last_day ? shortDate(project.last_day) : "–"]) } },
      ...projects.map(project => ({ title: project.title, health: project.update?.health, lines: [healthText(project.update),
        ...project.milestones.map(item => `Веха: ${item.title}, ${shortDate(item.due_date)}, ${label(item.status)}`)] }))]];
  },
};

function saveSlides({ route, extra }) {
  const [title, slides] = DECKS[route.view === "overview" ? "overview" : route.page](extra);
  saveFile(`${title} ${isoDate(new Date())}.pptx`.replace(/[\\/:*?"<>|]/g, " "), presentation(slides));
}

export const REPORT_ACTIONS = {
  slides: (_, shown) => saveSlides(shown),
  async "status-draft"(_, { route }) {
    const draft = await api("project_draft", { key: route.project });
    const form = document.querySelector("[data-form='project-update']");
    form.elements.text.value = draft.text;
    form.elements.text.rows = 10;
    form.elements.health.value = draft.health;
  },
  async "status-all"(_, { route }) {
    const { updates } = await api("project_updates", { key: route.project });
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
    window_.innerHTML = html`<form method="dialog"><header><h2>Как шли дела</h2><button class="icon ghost" aria-label="Закрыть">${icon("close")}</button></header>
      ${updates.map(update => html`<article class="update h-${update.health}"><span class="muted">${update.author}, ${ago(update.created)}</span><div class="text">${markdown(update.text)}</div></article>`)}</form>`.text;
    window_.addEventListener("close", () => window_.remove());
    document.body.append(window_);
    window_.showModal();
  },
};

export const REPORT_FORMS = {
  async "project-update"(form, { route }) {
    await api("project_update", { key: route.project, health: form.elements.health.value, text: form.elements.text.value });
    changed();
  },
};
