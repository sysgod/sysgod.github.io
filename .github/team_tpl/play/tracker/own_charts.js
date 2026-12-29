// What a person does with charts: makes them, changes, looks behind a column, takes a picture or a table, copies to another page.
import { changed } from "tracker/hooks";
import { csvLine, html, icon, isoDate, plural, saveFile, toast } from "tracker/base";
import { api, attempt, canEdit, label, vocabulary } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { headOf, showActions } from "tracker/access_kit";
import { chartPicture, pngOf } from "tracker/chart_image";
import { ABOUT_LABEL, colorsOf, fieldsOf, groupsOf, KIND_LABEL, measureName, measuresOf, nameOf, valueText } from "tracker/chart_words";
import { chartBody, seriesOf, typesOption } from "tracker/charts";
import { activeProjects, peoplePairs } from "tracker/health";
import { liveAddressOf } from "tracker/live_links";

const COLOR_NAME = ["по порядку", "синий", "оранжевый", "бирюзовый", "жёлтый", "розовый", "зелёный"];
const WIDTH_NAME = { 2: "треть", 3: "половина", 4: "две трети", 6: "во всю ширину" };
const MOST_MEASURES = 4;

const boardOf = extra => extra.charts ? extra : extra.board;
const chartOf = (extra, id) => boardOf(extra).charts.find(chart => chart.id === Number(id));
// A page of reports, a project or the whole studio: where a new chart goes. A portfolio gets its page with the first own chart.
async function placeOf({ extra, route }) {
  const { sheet } = boardOf(extra);
  if (sheet?.portfolio && !sheet.id) {
    return { sheet: (await api("sheet_save", { portfolio: sheet.portfolio })).id };
  }
  return sheet?.id ? { sheet: sheet.id } : { project: route.project || "" };
}

const queryOf = ({ query, kind, scope }) => ({ ...query, kind, filter: { ...scope, ...query.filter } });
const only = values => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined
  && value !== null));

// ---------------------------------------------------------------- the window of a chart

async function placesOf(route) {
  if (route.project) {
    return { portfolios: [], teams: [] };
  }
  const [{ portfolios }, { teams }] = await Promise.all([api("portfolios"), api("teams")]);
  return { portfolios, teams };
}

const anyOf = (words, options) => [["", words], ...options];

async function askChart(chart, { route }) {
  const { portfolios, teams } = await placesOf(route);
  const query = chart?.query || {};
  const { filter = {}, not = {}, mark, measures = [] } = query;
  const fields = fieldsOf(route.project);
  const people = peoplePairs().slice(1);
  const statuses = vocabulary().work_statuses.map(name => [name, label(name)]);
  const values = await ask({ title: chart ? "Изменить график" : "Новый график", redone: redraw(fields, query), fields: [
    { name: "title", title: "Название", required: true, value: chart?.title },
    { name: "about", title: "О чём", value: query.about || "items", options: Object.entries(ABOUT_LABEL) },
    { name: "kind", title: "Вид", value: chart?.kind || "bar", options: Object.entries(KIND_LABEL) },
    { name: "group", title: "Столбцы", value: query.group || "", options: groupsOf(query.about || "items", fields) },
    { name: "measure", title: "Что считать", value: measures[0] || query.measure || "count",
      options: measuresOf(query.about || "items", fields) },
    { type: "section", title: "Второе поле, несколько мер, линия цели", isOpen: !!(query.split || measures.length || mark) },
    { name: "split", title: "Части столбца", value: query.split || "",
      options: anyOf("не делить", groupsOf(query.about || "items", fields)) },
    { name: "second", title: "Вторая мера", value: measures[1] || "", options: anyOf("нет", measuresOf("items", fields)) },
    { name: "third", title: "Третья мера", value: measures[2] || "", options: anyOf("нет", measuresOf("items", fields)) },
    { name: "mark_value", title: "Линия цели: число", type: "number", value: mark?.value ?? "", hint: "Часы пиши в часах" },
    { name: "mark_title", title: "Линия цели: подпись", value: mark?.title },
    { type: "section", title: "Какие записи брать", isOpen: Object.keys(filter).length > 0 },
    { name: "status", title: "Состояние", value: filter.status,
      options: [["", "открытые"], ["closed", "закрытые"], ["all", "все"], ...statuses] },
    { name: "type", title: "Тип", value: filter.type, options: anyOf("все", typesOption()) },
    { name: "assignee", title: "Кому", value: filter.assignee, options: anyOf("всем", [["none", "никому"], ...people]) },
    { name: "tag", title: "Метка", value: filter.tag },
    { name: "subtasks", title: "Подзадачи", value: filter.subtasks || "",
      options: [["", "считать вместе"], ["none", "не считать"], ["only", "только их"]] },
    { name: "days", title: "За сколько дней", type: "number", value: query.days || 30 },
    { name: "until", title: "Закончить к (для «сколько осталось»)", type: "date", value: query.until },
    ...(route.project ? [] : [{ name: "projects", title: "Только эти проекты", type: "checks", options: activeProjects(),
      value: String(filter.projects || filter.project || "").split(",") },
      { name: "portfolio", title: "Проекты портфеля", value: filter.portfolio || "",
        options: anyOf("любого", portfolios.map(entry => [entry.id, entry.title])) },
      { name: "team", title: "Проекты группы людей", value: filter.team || "",
        options: anyOf("любой", teams.map(team => [team.id, team.name])) }]),
    { type: "section", title: "Какие не брать", isOpen: Object.keys(not).length > 0 },
    { name: "not_type", title: "Кроме типа", value: not.type, options: anyOf("–", typesOption()) },
    { name: "not_status", title: "Кроме состояния", value: not.status, options: anyOf("–", statuses) },
    { name: "not_assignee", title: "Кроме записей", value: not.assignee, options: anyOf("–", [["none", "ничьих"], ...people]) },
    { name: "not_tag", title: "Кроме метки", value: not.tag }] });
  return values && readChart(values, query);
}

function readChart(values, old) {
  const chosen = [values.measure, values.second, values.third].filter(Boolean).slice(0, MOST_MEASURES);
  const isItems = values.about === "items";
  const unit = /estimate|spent/.test(values.measure) ? 60 : 1;
  // What the window does not know (own words of an agent) stays as it was.
  const known = ["status", "type", "assignee", "tag", "subtasks", "projects", "project", "portfolio", "team"];
  const kept = Object.fromEntries(Object.entries(old.filter || {}).filter(([name]) => !known.includes(name)));
  const filter = only({ ...kept, status: values.status, type: values.type, assignee: values.assignee, tag: values.tag,
    subtasks: values.subtasks,
    projects: values.projects?.join(",") || "", portfolio: Number(values.portfolio) || "", team: values.team });
  const not = only({ type: values.not_type, status: values.not_status, assignee: values.not_assignee, tag: values.not_tag });
  return { title: values.title, kind: values.kind,
    query: only({ about: isItems ? "" : values.about, group: values.group, split: values.split,
    measure: chosen.length > 1 && isItems ? "" : values.measure, measures: chosen.length > 1 && isItems ? chosen : "",
      days: Number(values.days) || 30, until: values.until,
    filter, not: Object.keys(not).length ? not : "", mark: values.mark_value === "" ? ""
      : { value: Number(values.mark_value) * unit, title: values.mark_title },
    colors: old.colors, labels: old.labels }) };
}

// The lists of columns and measures follow what the chart speaks about.
function redraw(fields, query) {
  return (form, field) => {
    if (!field) {
      const { mark, measure, measures } = query;
      if (mark && /estimate|spent/.test(measures?.[0] || measure || "")) {
        form.elements.mark_value.value = mark.value / 60;
      }
      return;
    }
    if (field.name !== "about") {
      return;
    }
    const fill = (name, options) => {
      const select = form.elements[name];
      select.innerHTML = html`${options.map(([value, title]) => option(value, title))}`.text;
    };
    fill("group", groupsOf(field.value, fields));
    fill("split", anyOf("не делить", groupsOf(field.value, fields)));
    fill("measure", measuresOf(field.value, fields));
  };
}

const askWords = chart =>
  ask({ title: chart ? "Изменить текст" : "Текст на листе",
  fields: [{ name: "title", title: "Заголовок", required: true, value: chart?.title },
  { name: "text", title: "Слова", type: "area", rows: 6, value: chart?.query.text,
    hint: "Markdown: ## заголовок, - список, **жирно**" }] });

async function editChart(chart, shown) {
  if (chart.kind === "text") {
    const words = await askWords(chart);
    return words ? api("chart_save", { id: chart.id, title: words.title, kind: "text", query: { text: words.text } }) : false;
  }
  const values = await askChart(chart, shown);
  return values ? api("chart_save", { id: chart.id, ...values }) : false;
}

// Own colours and words of the columns or parts that stand on the chart now.
async function lookOf(chart) {
  const { query } = chart;
  const isParts = !!chart.splits;
  const isMeasures = query.measures?.length > 1;
  const speaks = isParts ? { ...query, group: query.split } : query;
  const names = isMeasures ? query.measures : (isParts ? chart.splits : chart.rows.map(entry => entry.name)).slice(0, 12);
  const colors = colorsOf({ ...speaks, colors: {} }, names);
  const fields = names.flatMap((name, index) => [
    { name: `color ${index}`, title: `${isMeasures ? measureName(query, name) : nameOf({ ...speaks, labels: {} }, name)}: цвет`,
      value: query.colors?.[name] || 0,
      options: COLOR_NAME.map((words, number) => [number,
        number ? words : `${words} (${COLOR_NAME[isMeasures ? index + 1 : colors.get(name)]})`]) },
    ...(isMeasures ? [] : [{ name: `label ${index}`, title: "подпись", value: query.labels?.[name] || "" }])]);
  const values = await ask({ title: "Цвета и подписи", fields });
  if (!values) {
    return false;
  }
  const pick = (word, read) => Object.fromEntries(names.map((name, index) => [name, read(values[`${word} ${index}`])])
    .filter(([, value]) => value));
  return api("chart_save", { id: chart.id, title: chart.title, kind: chart.kind,
    query: { ...query, colors: pick("color", Number), labels: pick("label", text => text || "") } });
}

// ---------------------------------------------------------------- behind a column

const PAGE = 50;

export async function openParts(chart, name) {
  const unit = chart.units?.[0] || "count";
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide partswindow" });
  const parts = chart.splits && name !== null ? chart.splits.filter(part => chart.rows.find(entry => entry.name === name)?.parts?.[part])
    : [];
  const flows = { burnup: ["", "closed"] }[chart.kind] || [];
  const load = (part, offset) => api("chart_items",
    { ...queryOf(chart), ...(name === null || chart.kind === "number" ? {} : { name }), ...(part === null ? {} : { part }), limit: PAGE,
    offset });
  const titleOf = part => (flows.length ? part ? "закрыто" : "заведено" : nameOf({ ...chart.query, group: chart.query.split }, part));
  const draw = async (part, offset = 0, before = []) => {
    const answer = await load(part, offset);
    const list = [...before, ...(answer.items || answer.things)];
    const buttons = [...(flows.length ? [] : parts.length ? [null] : []), ...(flows.length ? flows : parts)];
    window_.innerHTML = html`<form
      method="dialog">${headOf(html`${chart.title}${name === null || chart.kind === "number" ? "" : html`: ${nameOf(
      chart.kind.startsWith("burn") ? { group: "due_date" } : chart.query, name)}`}`)}
      <p class="partstotal"><b>${answer.total}</b> ${answer.items ? plural(answer.total, "запись", "записи", "записей").replace(/^\S+\s/,
        "") : ""}${unit === "count" ? "" : html` · ${measureName(chart.query, chart.query.measures?.[0]
        || chart.query.measure)}: <b>${valueText(unit, answer.value)}</b>`}</p>
      ${buttons.length > 1 ? html`<div
        class="filters flat">${buttons.map((entry, index) => html`<button type="button" class="chipbutton ${entry === part ? "on" : ""}"
        data-part="${index}">${entry === null ? "Все" : titleOf(entry)}</button>`)}</div>` : ""}
      <div class="partslist">${answer.items
        ? list.map(item => html`<a class="partline" href="#/item/${item.code}"><span class="code">${item.code}</span>
        <span class="grow">${item.title}</span><span class="muted">${label(item.status)}</span>${item.number === undefined ? ""
          : html`<b>${valueText(unit, item.number)}</b>`}</a>`)
        : list.map(thing => html`<a class="partline" href="${thing.link}"><span
          class="grow">${thing.title}</span>${thing.number === undefined || thing.number === null ? ""
          : html`<b>${valueText(unit, thing.number)}</b>`}</a>`)}</div>
      ${answer.total > list.length
        ? html`<button type="button" class="ghost" data-more>Ещё ${Math.min(PAGE, answer.total - list.length)}</button>` : ""}</form>`.text;
    window_.onclick = event => {
      const chip = event.target.closest("[data-part]");
      if (event.target.closest("[data-close], .partline")) {
        document.querySelectorAll("dialog.chartwindow").forEach(other => event.target.closest(".partline") && other.close());
        window_.close();
      } else if (chip) {
        attempt(() => draw(buttons[Number(chip.dataset.part)]));
      } else if (event.target.closest("[data-more]")) {
        attempt(() => draw(part, list.length, list));
      }
    };
  };
  await draw(flows.length ? "" : null);
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

const nameFrom = (chart, name) => (chart.kind === "number" ? null : name);

// ---------------------------------------------------------------- the whole screen, a picture, a table, a copy

function openWhole(chart) {
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog chartwindow" });
  window_.innerHTML = html`<form method="dialog">${headOf(chart.title)}${chartBody(chart, { isWide: true })}</form>`.text;
  window_.querySelector(".numberstable")?.setAttribute("open", "");
  window_.addEventListener("click", event => {
    const part = event.target.closest("[data-act=chart-part]");
    if (event.target.closest("[data-close]")) {
      window_.close();
    } else if (part) {
      attempt(() => openParts(chart, nameFrom(chart, part.dataset.name)));
    }
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

const fileName = (title, end) => `${title} ${isoDate(new Date())}.${end}`.replace(/[\\/:*?"<>|]/g, " ");

async function savePicture(chart) {
  const picture = chartPicture(document.querySelector(`.chart[data-chart="${chart.id}"]`), chart.title);
  saveFile(fileName(chart.title, "png"), await pngOf(picture), "image/png");
  return false;
}

// Minutes go out as hours: a table counts with them.
export function saveNumbers(chart) {
  const { rows, series } = seriesOf(chart);
  const isHours = chart.units?.[0] === "minutes";
  const cell = value => (value === null || value === undefined ? "" : String(Math.round((isHours ? value / 60 : value) * 100) / 100)
    .replace(".", ","));
  const lines = [["", ...series.map(entry => entry.title + (isHours ? ", ч" : ""))],
    ...rows.map(entry => [entry.title, ...entry.values.map(cell)])];
  saveFile(fileName(chart.title, "csv"), `\uFEFF${lines.map(csvLine).join("\r\n")}`, "text/csv");
  return false;
}

async function copyChart(chart, { route, extra }) {
  const { sheets } = await api("sheets");
  const here = boardOf(extra).sheet?.id;
  const places = [["here", "сюда же"], ...sheets.filter(sheet => sheet.level !== "view" && sheet.id !== here)
    .map(sheet => [`sheet ${sheet.id}`, `лист «${sheet.title}»`]),
    ["studio", "графики студии"],
      ...activeProjects().filter(([key]) => key !== route.project).map(([key, title]) => [`project ${key}`, `проект «${title}»`])];
  const values = await ask({ title: "Куда скопировать", button: "Скопировать",
    fields: [{ name: "place", title: "Место", options: places }] });
  if (!values) {
    return false;
  }
  const [what, ...rest] = values.place.split(" ");
  const place = { here: {}, studio: { project: "" }, sheet: { sheet: Number(rest[0]) }, project: { project: rest.join(" ") } }[what];
  await api("chart_copy", { id: chart.id, ...place });
  toast("График скопирован");
  return true;
}

function menuOf(chart, shown) {
  const { charts, sheet } = boardOf(shown.extra);
  const own = charts.filter(entry => entry.id > 0);
  const place = own.findIndex(entry => entry.id === chart.id);
  const isOwn = chart.id > 0 && canEdit() && sheet?.level !== "view";
  const isText = chart.kind === "text";
  const widths = Object.entries(WIDTH_NAME).filter(([width]) => Number(width) !== chart.width);
  return [
    ...(isText || chart.problem ? []
      : [["На весь экран", () => openWhole(chart) || false], ["Сохранить картинкой", () => savePicture(chart)],
      ["Сохранить числа, CSV", () => saveNumbers(chart)],
      ["Постоянный адрес для таблицы", () => liveAddressOf("chart", queryOf(chart), chart.title)]]),
    ...(isOwn ? [[isText ? "Изменить текст" : "Изменить график", () => editChart(chart, shown)],
      ...(isText || chart.kind === "number" ? [] : [["Цвета и подписи", () => lookOf(chart)]]),
      ...(place > 0 ? [["Поставить раньше", () => api("chart_place", { id: chart.id, before: own[place - 1].id })]] : []),
      ...(place < own.length - 1 ? [["Поставить дальше", () => api("chart_place", { id: chart.id, before: own[place + 2]?.id || 0 })]]
        : []),
      ...widths.map(([width, words]) => [`Ширина: ${words}`, () => api("chart_place", { id: chart.id, width: Number(width) })]),
      [chart.height === 2 ? "Обычная высота" : "Выше вдвое",
        () => api("chart_place", { id: chart.id, height: chart.height === 2 ? 1 : 2 })],
      ["Скопировать на другой лист", () => copyChart(chart, shown)],
      ["Убрать", async () => await askSure(`Убрать «${chart.title}»?`, "Записи останутся.", "Убрать")
        && api("chart_remove", { id: chart.id }), true]] : []),
  ];
}

// ---------------------------------------------------------------- ready charts

async function openGallery(shown) {
  const { presets } = await api("chart_presets");
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  const themes = [...new Set(presets.map(preset => preset.theme))];
  window_.innerHTML = html`<form
    method="dialog">${headOf("Готовые графики")}${themes.map(theme =>
    html`<h3>${theme}</h3><div class="presets">${presets.map((preset, index) =>
    preset.theme === theme ? html`<button type="button" class="ghost preset"
      data-preset="${index}">${icon("charts")}<span><b>${preset.title}</b><br><span class="muted">${
      KIND_LABEL[preset.kind]}</span></span></button>` : "")}</div>`)}</form>`.text;
  window_.addEventListener("click", event => {
    const chosen = event.target.closest("[data-preset]");
    if (chosen) {
      attempt(async () => {
        const { title, kind, query } = presets[Number(chosen.dataset.preset)];
        await api("chart_save", { title, kind, query, ...await placeOf(shown) });
        toast(`График «${title}» на странице`);
        changed();
      });
    }
    if (chosen || event.target.closest("[data-close]")) {
      window_.close();
    }
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

export const CHART_ACTIONS = {
  async "chart-new"(_, shown) {
    const values = await askChart(null, shown);
    if (values) {
      await api("chart_save", { ...values, ...await placeOf(shown) });
      changed();
    }
  },
  "chart-gallery": (_, shown) => openGallery(shown),
  async "chart-text"(_, shown) {
    const words = await askWords(null);
    if (words) {
      await api("chart_save", { title: words.title, kind: "text", query: { text: words.text }, width: 6, ...await placeOf(shown) });
      changed();
    }
  },
  "chart-menu"({ id }, shown) {
    const chart = chartOf(shown.extra, id);
    showActions(chart.title, "", menuOf(chart, shown));
  },
  "chart-part"({ chart: id, name }, { extra }) {
    const chart = chartOf(extra, id);
    return openParts(chart, nameFrom(chart, name));
  },
};
