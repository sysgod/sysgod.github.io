// A table of another program comes into a project: the file, a look with the columns and people, the loading, the result, one step back. And the
// other way: files a person takes along. Reading and making is the work of the service (Tools/Tracker/core/imports.mjs, exports.mjs).
import { changed, redraw } from "tracker/hooks";
import { ago, html, plural, raw, saveFile, toast } from "tracker/base";
import { api, attempt, projectTitle, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";

const STATE = { running: "заливается", done: "залита", stopped: "остановилась", undoing: "отменяется", undone: "отменена" };
const MOST_BYTES = 4 * 1048576;
// The table that is being prepared: it lives in the memory of the page until it is sent.
let draft = null;
let walking = 0;

// Words of an old Excel come in windows-1251: a letter that is not UTF-8 says so.
function wordsOf(bytes) {
  const wide = bytes[0] === 0xFF && bytes[1] === 0xFE ? "utf-16le" : bytes[0] === 0xFE && bytes[1] === 0xFF ? "utf-16be" : "";
  if (wide) {
    return new TextDecoder(wide).decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

function base64Of(bytes) {
  let text = "";
  for (let place = 0; place < bytes.length; place += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(place, place + 0x8000));
  }
  return btoa(text);
}

async function takeFile(file, project) {
  if (file.size > MOST_BYTES) {
    throw new Error("Файл больше 4 МБ: раздели его на части");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const content = bytes[0] === 0x50 && bytes[1] === 0x4B ? { data: base64Of(bytes) } : { text: wordsOf(bytes) };
  const look = await api("import_look", { project, ...content });
  draft = { project, content, title: file.name, look, map: look.columns.map(column => column.to), people: Object.fromEntries(look.people.map(entry => [entry.name, entry.person])) };
}

export async function loadImport({ id, filter }) {
  if (id) {
    const { import: job } = await api("import_show", { id: Number(id) });
    return { job };
  }
  const { imports } = await api("imports");
  return { imports, project: filter?.project || draft?.project || "" };
}

export const importTitle = extra => extra?.job?.title || "Залить таблицу";
const importLine = job => html`<a class="mt-line" href="#/import/${job.id}"><b>${job.title}</b><span class="muted">${projectTitle(job.project)}, ${STATE[job.state]}, записей ${job.made}${job.lost ? `, замечаний ${job.lost}` : ""}, ${ago(job.created)}</span></a>`;

// ---------------------------------------------------------------- before

function columnRow(column, index, { targets, own, kinds }) {
  const to = draft.map[index];
  const choice = (key, title) => html`<option value="${key}" ${key === to ? raw("selected") : ""}>${title}</option>`;
  return html`<div class="im-column ${to ? "" : "off"}"><div class="grow"><b>${column.name}</b><span class="muted">${column.samples.join(" · ") || "пусто"}</span></div><select data-import-column="${index}" aria-label="Куда колонку «${column.name}»">
    ${Object.entries(targets).map(([key, title]) => choice(key, title))}${own.length ? html`<optgroup label="Поля проекта">${own.map(name => choice(`custom:${name}`, name))}</optgroup>` : ""}
    <optgroup label="Новое поле проекта">${Object.entries(kinds).map(([key, title]) => choice(`new:${key}`, `новое: ${title}${key === column.kind ? " (похоже на это)" : ""}`))}</optgroup></select></div>`;
}

function draftView() {
  const { look, title, project } = draft;
  const titleColumn = draft.map.indexOf("title");
  const people = Object.keys(draft.people);
  return html`<section class="panelbox"><div class="ru-head"><h2>${title}</h2>${look.source ? html`<span class="ru-mark good">${look.source}</span>` : ""}</div><p>${plural(look.total, "строка", "строки", "строк")} в проект «${projectTitle(project)}». Пока ничего не создано.</p>
      ${titleColumn >= 0 ? html`<p class="muted">Первые: ${look.first.map(row => row[titleColumn]).filter(Boolean).slice(0, 3).map(words => `«${words}»`).join(", ")}</p>` : html`<p class="bad">Покажи, в какой колонке название записи.</p>`}</section>
    <section class="panelbox"><h3>Колонки</h3>${look.columns.map((column, index) => columnRow(column, index, look))}</section>
    ${people.length ? html`<section class="panelbox"><h3>Люди</h3>${people.map(name => html`<div class="im-column"><b class="grow">${name}</b><select data-import-person="${name}" aria-label="Кто такой ${name}"><option value="">нет в студии</option>${state.start.people.filter(person => person.active)
      .map(person => html`<option value="${person.id}" ${person.id === draft.people[name] ? raw("selected") : ""}>${person.name}</option>`)}</select></div>`)}<p class="muted">Кого нет в студии, останется словами в подробностях записи.</p></section>` : ""}
    <div class="actions im-go"><button type="button" class="primary" data-act="import-start" ${titleColumn < 0 ? raw("disabled") : ""}>Залить ${plural(look.total, "строку", "строки", "строк")}</button><button type="button" class="ghost" data-act="import-forget">Отмена</button></div>`;
}

// ---------------------------------------------------------------- while and after

function jobView(job) {
  const total = job.total;
  return html`<section class="panelbox"><div class="ru-head"><h2>${job.title}</h2><span class="ru-mark ${job.state === "done" ? "good" : ""}">${STATE[job.state]}</span></div>
      ${job.rest ? html`<progress max="${total}" value="${job.state === "undoing" ? job.made.length : job.ready}" aria-label="Сколько готово"></progress><p class="muted">Можно уйти со страницы: закончится само.</p>` : ""}
      <p>${job.state === "undone" ? "Все её записи в корзине." : `Записей ${job.made.length} из ${total} в проекте «${projectTitle(job.project)}»`}</p>
      ${["done", "stopped"].includes(job.state) ? html`<div class="actions"><a class="primary" href="#/project/${encodeURIComponent(job.project)}">Открыть проект</a><button type="button" class="ghost danger" data-act="import-undo" data-id="${job.id}">Отменить всю заливку</button></div>` : ""}</section>
    ${job.lost.length ? html`<section class="panelbox"><h3>Что не вошло или вошло не всё</h3>${job.lost.map(entry => html`<div class="linkline"><span class="grow">${entry.row ? `Строка ${entry.row}` : ""} ${entry.title ? `«${entry.title}»` : ""} <span class="muted">${entry.why}</span></span></div>`)}</section>` : ""}`;
}

export function importView({ job, imports = [], project }) {
  if (job) {
    return html`<div class="overview">${jobView(job)}</div>`;
  }
  if (draft) {
    return html`<div class="overview">${draftView()}</div>`;
  }
  const projects = state.start.projects.filter(entry => entry.status === "active");
  return html`<div class="overview"><section class="panelbox"><h3>Залить таблицу</h3><p>Выгрузка Asana, Jira, Trello, monday, ClickUp, Notion или файл Excel. Сначала покажу, что куда ляжет.</p>
      <label class="fieldline"><span>В какой проект</span><select id="import-project">${projects.map(entry => html`<option value="${entry.key}" ${entry.key === project ? raw("selected") : ""}>${entry.title}</option>`)}</select></label>
      <label class="primary im-file">Выбрать файл<input type="file" class="im-hidden" accept=".csv,.tsv,.txt,.xlsx,.json" data-import-file></label><p class="muted">CSV, TSV, Excel .xlsx или JSON доски Trello; до 2000 строк и 4 МБ.</p></section>
    ${imports.length ? html`<section class="panelbox"><h3>Прежние</h3>${imports.map(importLine)}</section>` : ""}</div>`;
}

// While this page is open it asks for the next rows itself.
export async function walkOn(extra, root) {
  const { job } = extra;
  if (!job?.rest || walking === job.id) {
    return;
  }
  walking = job.id;
  try {
    let now = job;
    while (now.rest && location.hash === `#/import/${job.id}` && root.isConnected) {
      now = (await api("import_step", { id: job.id })).import;
      const bar = root.querySelector("progress");
      if (bar) {
        bar.value = now.state === "undoing" ? now.made.length : now.ready;
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  } catch (error) {
    toast(error.message, { bad: true });
  }
  walking = 0;
  changed();
}

export function importChange(target) {
  const { importColumn, importPerson } = target.dataset;
  if (importColumn !== undefined) {
    const to = target.value;
    // One place takes one column: whoever stood there steps aside.
    if (to && !to.startsWith("new:") && !["body", "comment", "tags"].includes(to)) {
      draft.map = draft.map.map(old => (old === to ? "" : old));
    }
    draft.map[Number(importColumn)] = to;
    redraw();
    return true;
  }
  if (importPerson !== undefined) {
    draft.people[importPerson] = target.value;
    return true;
  }
  if (target.matches("[data-import-file]")) {
    attempt(async () => {
      const [file] = target.files;
      if (file) {
        await takeFile(file, document.getElementById("import-project").value);
        redraw();
      }
    });
    return true;
  }
  return false;
}

export const IMPORT_ACTIONS = {
  "import-forget"() {
    draft = null;
    redraw();
  },
  "import-start": () => attempt(async () => {
    const { project, content, title, map, people } = draft;
    const { id } = await api("import_start", { project, ...content, title, map, people });
    draft = null;
    location.hash = `#/import/${id}`;
  }),
  async "import-undo"({ id }, { extra: { job } }) {
    if (await askSure("Отменить всю заливку?", `${plural(job.made.length, "запись уйдёт", "записи уйдут", "записей уйдут")} в корзину, вместе с тем, что в них дописали.`, "Отменить заливку")) {
      await api("import_undo", { id: Number(id) });
      changed();
    }
  },
};

// ---------------------------------------------------------------- files to take along

const WHAT = [["my", "мои записи (таблица)"], ["list", "записи проекта (таблица)"], ["project", "проект целиком (JSON)"], ["portfolio", "портфель (таблица)"], ["people", "люди (таблица)"], ["tickets", "заявки (таблица)"]];
const EXPORT_STATE = { running: "готовится", done: "готова", stopped: "не вышла" };
export const loadExports = async () => ({ ...(await api("exports")), portfolios: (await api("portfolios")).portfolios });

export const exportsView = ({ exports }) => html`<div class="overview"><section class="panelbox"><h3>Выгрузки</h3><p>Большая готовится сама, о конце придёт весть. Файл открывается только тебе и живёт две недели. Денег в нём нет.</p>
  <button type="button" class="primary" data-act="export-new">Новая выгрузка</button></section>
  ${exports.length ? html`<section class="panelbox">${exports.map(job => html`<div class="linkline"><span class="grow"><b>${job.title}</b> <span class="${job.state === "stopped" ? "bad" : "muted"}">${job.state === "stopped" ? job.error : `${EXPORT_STATE[job.state]}, ${plural(job.amount, "строка", "строки", "строк")}, ${ago(job.created)}`}</span></span>
    ${job.state === "done" ? html`<button type="button" class="ghost small" data-act="export-take" data-id="${job.id}">Скачать</button>` : ""}<button type="button" class="ghost small" data-act="export-remove" data-id="${job.id}">Удалить</button></div>`)}</section>` : ""}</div>`;

async function takeExport(job) {
  const parts = [];
  for (let part = 0; part < job.part; part++) {
    parts.push((await api("export_part", { id: job.id, part })).data);
  }
  saveFile(job.name, `${job.what === "project" ? "" : "\uFEFF"}${parts.join("").replace(/^\uFEFF/, "")}`, job.what === "project" ? "application/json" : "text/csv");
}

export const EXPORT_ACTIONS = {
  "export-new": (_, { extra }) => attempt(async () => {
    const values = await ask({ title: "Что выгрузить", button: "Выгрузить", fields: [{ name: "what", title: "Что", options: WHAT }, { name: "project", title: "Проект, если нужен", options: [["", "все"], ...state.start.projects.map(entry => [entry.key, entry.title])] },
      ...(extra.portfolios.length ? [{ name: "portfolio", title: "Портфель, если нужен", options: extra.portfolios.map(entry => [String(entry.id), entry.title]) }] : [])] });
    if (values) {
      const { what, project, portfolio } = values;
      if (what === "project" && !project) {
        throw new Error("Выбери проект");
      }
      const { export: job } = await api("export_start", { what, ...(project && ["list", "my", "project"].includes(what) ? { project } : {}), ...(what === "portfolio" ? { portfolio: Number(portfolio) } : {}) });
      toast(job.state === "done" ? "Готово, файл можно скачать" : "Готовится, пришлю весть");
      changed();
    }
  }),
  "export-take": ({ id }, { extra }) => attempt(() => takeExport(extra.exports.find(job => job.id === Number(id)))),
  async "export-remove"({ id }) {
    await api("export_remove", { id: Number(id) });
    changed();
  },
};
