// «Разработка»: the teams, the queue of a team with the strip beside it, triage. The server's part: Tools/Tracker/core/develop_queue.mjs.
import { changed } from "tracker/hooks";
import { addDays, html, icon, isoDate, raw, toast } from "tracker/base";
import { api, attempt, canEdit, personName, projectTitle, state, vocabulary } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { askLevels } from "tracker/access_kit";
import { empty, PRIORITY_LABEL, row } from "tracker/views";
import { triageView } from "tracker/my_work";
import { day, openProjects, place, press, records, scopeOf, tagTint, TINTS } from "tracker/develop_kit";
import { cyclesView, loadCycles, loadReleases, releaseLine, releasesView } from "tracker/develop_releases";
import { agentsView, gitView, loadAgents, loadGit } from "tracker/develop_git";

const PAGE = 100;
const STRIP = ["release", "tag", "assignee", "priority"];

async function loadQueue(scope, filter) {
  const strip = Object.fromEntries(STRIP.filter(name => filter[name]).map(name => [name, filter[name]]));
  const [queue, counts, { releases }] = await Promise.all([api("queue",
    { ...scope, ...strip, limit: PAGE, offset: Number(filter.from || 0) }), api("queue_counts", scope), api("releases", scope)]);
  return { ...queue, counts, releases };
}

const PARTS = {
  queue: ["Очередь", loadQueue, queueView],
  triage: ["Разобрать", scope => api("list", { ...scope, status: "triage", awake: true, sort: "created", limit: 200 }),
    data => triageView(data.items)],
  releases: ["Выпуски", loadReleases, releasesView],
  cycles: ["Отрезки", loadCycles, cyclesView],
  git: ["GitHub", loadGit, gitView],
  agents: ["Агенты", loadAgents, agentsView],
};
const partOf = filter => (Object.hasOwn(PARTS, filter.part) ? filter.part : "queue");
const partsFor = extra => Object.entries(PARTS).filter(([name]) => extra.team || !["cycles", "git"].includes(name));

export async function loadDevelop({ id, filter }) {
  const { spaces } = await api("dev_spaces");
  if (!id) {
    return { spaces };
  }
  const scope = scopeOf(id);
  const team = scope.space ? spaces.find(space => space.id === scope.space) ||
    { id: scope.space, title: "", projects: [], people: [] } : null;
  const data = await PARTS[partOf(filter)][1](scope, filter, team);
  return { spaces, id, scope, team, data };
}

export const developName = extra => (extra?.id ? extra.team?.title || projectTitle(extra.scope.project) : "Разработка");

const teamTile = space => html`<a class="panelbox projecttile" href="${place(String(space.id))}"><h3>${space.title}</h3>${space.note ?
  html`<p class="lineclamp">${space.note}</p>` : ""}
  <p class="muted">${space.projects.map(project => project.title).join(", ") || "проектов пока нет"}</p></a>`;

function teamsView({ spaces }) {
  return html`<div class="overview wide">${canEdit() ? html`<div class="actions">${press("dev-team", html`${icon("plus", 16)} Команда`, {},
    "primary")}</div>` : ""}
    ${spaces.length ? html`<div class="projectgrid">${spaces.map(teamTile)}</div>` : empty("Команд пока нет",
      "Команда это несколько проектов с одной очередью работы, выпусками и отрезками по одной или две недели.")}
    <section class="panelbox"><h3>Очередь одного проекта</h3><p class="dev-chips">${openProjects().map(([key,
      title]) => html`<a class="chipbutton" href="${place(`p.${key}`)}">${title}</a>`)}</p></section></div>`;
}

export function developView(extra, { filter }) {
  if (!extra.id) {
    return teamsView(extra);
  }
  const { team, id } = extra;
  const part = partOf(filter);
  return html`<div class="overview wide dev-page"><p><a href="#/dev">Разработка</a> › ${developName(extra)}</p>
    ${team ? html`<div class="thingline"><span class="grow">${team.note ||
      html`<span class="muted">${team.projects.map(project => project.title).join(", ")}</span>`}</span>
      ${team.people.length ? html`<span class="muted">${team.people.map(({ person }) => personName(person)).join(", ")}</span>` : ""}
      ${team.is_mine && canEdit() ? html`<details class="tb-more"><summary class="ghost" aria-label="Настроить команду">⋯</summary><div class="tb-menu">${press("dev-team", "Изменить команду", { id: team.id })}
        ${press("dev-people", "Люди команды", { id: team.id })}${press("dev-stages", "Ступени билета",
          { id: team.id })}${press("dev-team-off", "Убрать команду", { id: team.id })}</div></details>` : ""}</div>` : ""}
    <div class="pageparts" role="tablist">${partsFor(extra).map(([name,
      [title]]) => html`<a role="tab" aria-selected="${part === name}" class="${part === name ? "on" : ""}"
      href="${place(id, { part: name === "queue" ? "" : name })}">${title}</a>`)}</div>
    ${PARTS[part][2](extra.data, extra, filter)}</div>`;
}

// ---------------------------------------------------------------- the queue

const stripName = (kind, name) => (kind === "assignee" ? personName(name) : kind === "priority" ? PRIORITY_LABEL[name] ||
  name : kind === "tag" ? `#${name}` : name);
const EMPTY_NAME = { release: "без выпуска", assignee: "никому" };

function strip({ counts }, { id }, filter) {
  const chip = (kind, { name, total }) => {
    const value = name || "none";
    const isOn = filter[kind] === value;
    return html`<span class="dev-chip"><a class="chipbutton ${isOn ? "on" : ""}" ${kind === "tag" ?
      html`data-tint="${tagTint(name)}"` : ""} href="${place(id, { ...filter, from: "", [kind]: isOn ? "" : value })}"
      aria-current="${isOn}">${name ? stripName(kind, name) : EMPTY_NAME[kind]} <b>${total}</b></a>${kind === "tag" && canEdit()
      ? html`<button type="button" class="ghost small dev-dot" data-act="dev-tag" data-tag="${name}" aria-label="Цвет метки ${name} и выпуск из неё">⋯</button>` : ""}</span>`;
  };
  const groups = [["release", "Выпуск"], ["assignee", "Кому"], ["priority", "Важность"],
    ["tag", "Метки"]].filter(([kind]) => counts[kind].length);
  return html`<details class="dev-strip panelbox" ${matchMedia("(min-width: 901px)").matches ||
    STRIP.some(name => filter[name]) ? raw("open") : ""}><summary>Отбор</summary>${groups.map(([kind,
      title]) => html`<div><h4>${title}</h4><div class="dev-chips">${counts[kind].map(entry => chip(kind,
        entry))}</div></div>`)}</details>`;
}

function queueLine(item, { extra, number, stuck }) {
  return html`<div class="dev-line ${stuck ? "stuck" : ""}" data-drop-field="queue" data-drop-value="${item.code}"><span class="dev-number">${number}</span>${row(item, { pick: false, project: !!extra.team })}
    ${stuck ? html`<span class="mark late" title="${stuck.is_guess ?
      "Своего прошлого мало, поэтому обычный срок взят за неделю" : `Обычно в этом состоянии ${stuck.usual} дн`}">стоит ${stuck.days} дн</span>` : ""}
    ${canEdit() ? html`<details class="tb-more"><summary class="ghost" aria-label="Что сделать с ${item.code}">⋯</summary><div class="tb-menu">${press("dev-move", "В начало очереди", { code: item.code, to: "first" })}
      ${press("dev-move", "Выше", { code: item.code, to: "up" })}${press("dev-move", "Ниже",
        { code: item.code, to: "down" })}${press("dev-move", "В конец", { code: item.code, to: "last" })}
      ${press("dev-put", "В выпуск", { code: item.code })}${press("dev-forecast", "Когда будет готово",
        { code: item.code })}</div></details>` : ""}</div>`;
}

function queueView(data, extra, filter) {
  const { items, order, total, stuck, releases } = data;
  const places = new Map(order.map((code, index) => [code, index + 1]));
  const stuckOnes = new Map(stuck.map(entry => [entry.code, entry]));
  const isWhole = !STRIP.some(name => filter[name]);
  const endsAt = code => (isWhole ? releases.filter(release => release.last_code === code) : []);
  const from = Number(filter.from || 0);
  const step = (words, start) => html`<a class="ghost" href="${place(extra.id, { ...filter, from: start || "" })}">${words}</a>`;
  return html`<div class="actions">${canEdit() ? html`${press("dev-many", html`${icon("plus", 16)} Несколько билетов`, {},
    "primary")}` : ""}
      <span class="muted">${records(total)}${stuck.length ? html` · <span class="dev-late">застряло ${stuck.length}</span>` : ""}</span></div>
    <div class="dev-two"><div class="dev-queue list">${items.length ?
      items.map(item => html`${queueLine(item, { extra, number: places.get(item.code), stuck: stuckOnes.get(item.code) })}
      ${endsAt(item.code).map(releaseLine)}`) : empty("Очередь пуста",
        isWhole ? "Заведи билеты или возьми их из «Разобрать»." : "С таким отбором ничего нет.")}
      ${total > PAGE ? html`<div class="actions">${from ? step("Раньше", from - PAGE) : ""}${from +
        PAGE < total ? step("Дальше", from + PAGE) : ""}</div>` : ""}</div>${strip(data, extra, filter)}</div>`;
}

async function moveTo(code, to, { extra }) {
  const { order } = extra.data;
  const at = order.indexOf(code);
  const given = { first: { first: true }, last: { last: true }, up: at > 0 && { before: order[at - 1] }, down: at < order.length - 1 &&
    { after: order[at + 1] } }[to] || (order.includes(to) && to !== code
    && (order.indexOf(to) < at ? { before: to } : { after: to }));
  if (given) {
    await api("queue_move", { code, ...extra.scope, ...given });
    changed();
  }
}

// The common dragging of the page (app.js) knows records and fields; a place in the queue is taken from it before it lets go.
let now = null;
export const keepShown = shown => {
  now = shown;
};
window.addEventListener("pointerup", () => {
  const zone = document.querySelector("[data-drop-field=queue].over");
  const source = document.querySelector(".dev-line .row.moving");
  if (zone && source && now?.extra?.data?.order) {
    attempt(() => moveTo(source.dataset.code, zone.dataset.dropValue, now));
  }
}, { capture: true });

// ---------------------------------------------------------------- what is done with it

const people = () => state.start.people.filter(person => person.active && person.role !== "guest");

async function teamWindow(team) {
  const values = await ask({ title: team ? "Изменить команду" : "Новая команда",
    fields: [{ name: "title", title: "Название", required: true, value: team?.title },
    { name: "note", title: "Правила команды", type: "area", rows: 3, value: team?.note,
      hint: "Что идёт первым, когда билет готов: это видно над очередью" },
    { name: "projects", title: "Проекты", type: "checks", options: openProjects(), value: team?.projects.map(project => project.key) ||
      [] },
    { name: "cycle_weeks", title: "Отрезок", value: team?.cycle_weeks || 2, options: [[1, "одна неделя"], [2, "две недели"]] },
    { name: "cycle_auto", title: "Новый отрезок наполняется сам в свой первый день", type: "flag", value: !!team?.cycle_auto }] });
  if (values) {
    const { id } = await api("dev_space_save", { ...values, ...(team ? { id: team.id } : {}), cycle_weeks: Number(values.cycle_weeks) });
    toast(team ? "Команда изменена" : "Команда заведена");
    if (team) {
      changed();
    } else {
      location.hash = place(String(id));
    }
  }
}

async function tagWindow(tag, { extra }) {
  const projects = extra.team?.projects.map(project => [project.key, project.title]) ||
    [[extra.scope.project, projectTitle(extra.scope.project)]];
  // The project where the tag really stands goes first.
  const home = extra.data.items.find(item => item.tags?.includes(tag))?.project || projects[0]?.[0];
  const values = await ask({ title: `Метка #${tag}`, fields: [{ name: "color", title: "Цвет", value: tagTint(tag), options: TINTS },
    { type: "section", title: "Сделать из метки выпуск" }, { name: "release", title: "Название выпуска", value: "",
      hint: "Открытые записи с этой меткой попадут в него. Пусто: только цвет" },
    { name: "project", title: "Проект", value: home, options: projects }, { name: "due_date", title: "Срок", type: "date" }] });
  if (values) {
    await api("tag_look", { tag, color: values.color });
    if (values.release) {
      const { codes } = await api("release_from_tag", { project: values.project, tag, name: values.release,
        ...(values.due_date ? { due_date: values.due_date } : {}) });
      toast(`В выпуск «${values.release}» попало: ${records(codes.length)}`);
    }
    await reloadLooks();
    changed();
  }
}

const reloadLooks = async () => {
  state.start.tag_looks = (await api("start")).tag_looks;
};

async function manyWindow({ extra }) {
  const projects = extra.team?.projects.map(project => [project.key, project.title]) ||
    [[extra.scope.project, projectTitle(extra.scope.project)]];
  const values = await ask({ title: "Несколько билетов", button: "Завести",
    text: "Каждая строка станет записью. В строке можно назвать человека, метку и важность: Починить кран @boris #звук !",
    fields: [{ name: "titles", title: "По одному на строке", type: "area", rows: 8, required: true },
      { name: "project", title: "Проект", value: projects[0]?.[0], options: projects },
      { name: "type", title: "Что это", value: "task", options: Object.entries(vocabulary().types).filter(([type]) => type !== "idea") },
        { name: "target", title: "Выпуск", value: "" }] });
  if (values) {
    const { items, failed } = await api("add_many", { project: values.project, type: values.type, titles: values.titles.split("\n"),
      fields: values.target ? { target: values.target } : {} });
    toast(failed.length ? `Заведено ${items.length}, не вышло ${failed.length}: ${failed[0].title}. ${failed[0].error}` : `Заведено: ${records(items.length)}`, { bad: !!failed.length });
    changed();
  }
}

export const TEAM_ACTIONS = {
  "dev-team": ({ id }, { extra }) => teamWindow(extra.spaces.find(space => String(space.id) === id)),
  async "dev-people"({ id }, { extra }) {
    const team = extra.spaces.find(space => String(space.id) === id);
    const levels = await askLevels({ title: "Люди команды", rows: people().filter(person => person.id !== team.owner).map(person =>
      [person.id, person.name,
      team.people.find(entry => entry.person === person.id)?.level || ""]),
        levels: [["", "–"], ["team", "в команде"], ["lead", "настраивает"]] });
    if (levels) {
      await api("dev_space_save", { id: team.id, title: team.title,
        people: Object.entries(levels).filter(([, level]) => level).map(([person, level]) => ({ person, level })) });
      changed();
    }
  },
  async "dev-stages"({ id }, { extra }) {
    const team = extra.spaces.find(space => String(space.id) === id);
    if (await ask({ title: "Ступени билета", button: "Включить",
      text: "Новые задачи в проектах команды пойдут по ступеням: Разобрать, Запас, В плане, В работе, На проверке, Сделано, Отменено. "
      + "Старые записи не меняются. Свои ступени добавляют в «Поля и виды», вид «Билет»." })) {
      await api("dev_space_save", { id: team.id, title: team.title, own_stages: true });
      toast("Ступени включены", { action: "Изменить их", onAction: () => {
        location.hash = "#/kinds";
      } });
      changed();
    }
  },
  async "dev-team-off"({ id }) {
    if (await askSure("Убрать команду?", "Проекты, записи и выпуски остаются. GitHub этой команды больше не слушаем.", "Убрать")) {
      await api("dev_space_remove", { id: Number(id) });
      location.hash = "#/dev";
    }
  },
  "dev-many": (_, shown) => manyWindow(shown),
  "dev-move": ({ code, to }, shown) => moveTo(code, to, shown),
  "dev-tag": ({ tag }, shown) => tagWindow(tag, shown),
};

// ---------------------------------------------------------------- triage: buttons beside «взять в план» (my_work.js)

export const triageButtons = item => html`<button type="button" class="ghost" data-act="dev-later" data-code="${item.code}">Отложить</button>
  <button type="button" class="ghost" data-act="dev-double" data-code="${item.code}">Двойник</button>`;

export const TRIAGE_ACTIONS = {
  async "dev-later"({ code }) {
    const tomorrow = addDays(isoDate(new Date()), 1);
    const values = await ask({ title: `${code}: отложить`, button: "Отложить", text: "Запись уйдёт из «Разобрать» и вернётся в этот день.",
      fields: [{ name: "until", title: "До какого дня", type: "date", value: addDays(isoDate(new Date()), 7), required: true }] });
    if (values) {
      await api("triage_decide", { code, decision: "later", until: values.until < tomorrow ? tomorrow : values.until });
      toast(`${code} вернётся ${day(values.until)}`);
      changed();
    }
  },
  async "dev-double"({ code }) {
    const { item } = await api("show", { code });
    const { similar } = await api("similar", { type: item.type, title: item.title, project: item.project });
    const values = await ask({ title: `${code}: двойник`, button: "Связать",
      fields: [{ name: "main", title: "Номер главной записи", required: true, value: similar.find(entry => entry.code !== code)?.code || "",
      hint: "Текст, файлы и слова двойника останутся видны в главной" }] });
    if (values) {
      await api("triage_decide", { code, decision: "duplicate", duplicate_of: values.main });
      changed();
    }
  },
};
