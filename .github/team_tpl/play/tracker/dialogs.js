// Dialogs: one general form window and the «new item» window with live duplicate search and pasted pictures.
import { debounce, durationText, html, icon, parseDuration, raw, toast } from "tracker/base";
import { api, attempt, canEdit, label, personName, projectTitle, state, upload, vocabulary } from "tracker/api";
import { EVENT_LABEL, PRIORITY_LABEL, SUBTYPE_LABEL, avatar, statusPill } from "tracker/views";

const layer = () => document.getElementById("layer");

export function option(value, title, chosen) {
  return html`<option value="${value}" ${String(value) === String(chosen ?? "") ? raw("selected") : ""}>${title}</option>`;
}

export function projectOptions(chosen, none = "Без проекта") {
  const known = state.start.projects.filter(project => project.status === "active" || project.key === chosen);
  return [option("", none, chosen), ...known.map(project => option(project.key, project.title, chosen))];
}

export function peopleOptions(chosen, none = "Никому") {
  const people = state.start.people.filter(person => person.active || person.id === chosen);
  return [option("", none, chosen), ...people.map(person => option(person.id, person.name, chosen)),
    ...state.start.agents.map(agent => option(agent, personName(agent), chosen))];
}

function field({ name, title, type = "text", value = "", options, required, hint, rows = 3 }) {
  const attributes = required ? raw("required") : "";
  let control;
  if (type === "checks") {
    return html`<fieldset class="fieldline checks"><legend>${title}</legend>${options.map(([key, text]) => html`<label class="flag"><input type="checkbox" name="${name}" value="${key}"
      ${(value || []).includes(key) ? raw("checked") : ""}> ${text}</label>`)}</fieldset>`;
  }
  if (options) {
    control = html`<select name="${name}">${options.map(([key, text]) => option(key, text, value))}</select>`;
  } else if (type === "area") {
    control = html`<textarea name="${name}" rows="${rows}" ${attributes}>${value}</textarea>`;
  } else if (type === "flag") {
    return html`<label class="flag"><input type="checkbox" name="${name}" ${value ? raw("checked") : ""}> ${title}</label>`;
  } else {
    control = html`<input type="${type}" name="${name}" value="${value ?? ""}" ${attributes} ${type === "number" ? raw("step=\"any\"") : ""} autocomplete="off">`;
  }
  return html`<label class="fieldline"><span>${title}</span>${control}${hint ? html`<small>${hint}</small>` : ""}</label>`;
}

// Shows a window with fields; gives the values, or null when it was closed.
export function ask({ title, text = "", fields = [], button = "Сохранить", danger = false }) {
  return new Promise(resolve => {
    const window_ = document.createElement("dialog");
    window_.className = "dialog";
    window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      ${text ? html`<p>${text}</p>` : ""}${fields.map(field)}
      <footer><button type="button" class="ghost" data-close>Отмена</button><button class="${danger ? "danger" : "primary"}">${button}</button></footer></form>`.text;
    document.body.append(window_);
    let result = null;
    window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
    window_.querySelector("form").addEventListener("submit", event => {
      const data = new FormData(event.target);
      result = Object.fromEntries(fields.map(({ name, type }) => [name, type === "flag" ? data.has(name) : type === "checks" ? data.getAll(name) : String(data.get(name) ?? "").trim()]));
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    window_.showModal();
    window_.querySelector("input, textarea, select")?.focus();
  });
}

const TYPE_HINT = { bug: "Что сломано?", change: "Что сделать иначе?", task: "Что сделать?", idea: "В чём идея?" };
let draft = null;

function draftText(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === "string"));
}

// The text typed here is never lost by a click past the window: it comes back the next time.
export function openNewItem(given = {}) {
  const start = { type: "bug", project: "", priority: "normal", ...(draft || {}), ...given };
  const files = [];
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide";
  document.body.append(window_);

  function render(values) {
    const bug = values.type === "bug";
    window_.innerHTML = html`<form method="dialog"><header><h2>Новая запись</h2>
      <button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      <div class="typepick" role="radiogroup" aria-label="Тип">${Object.entries(vocabulary().types).map(([type, name]) => html`<label class="t-${type}">
        <input type="radio" name="type" value="${type}" ${type === values.type ? raw("checked") : ""}><span>${icon(type)} ${name}</span></label>`)}</div>
      <label class="fieldline"><span>${TYPE_HINT[values.type]}</span><input name="title" value="${values.title || ""}" required maxlength="300" autocomplete="off"></label>
      <div class="similar" id="similar"></div>
      <div class="two"><label class="fieldline"><span>Проект</span><select name="project" ${values.type === "idea" ? "" : raw("required")}>${projectOptions(values.project,
        values.type === "idea" ? "Без проекта" : "Выбери проект")}</select></label>
        <label class="fieldline"><span>Приоритет</span><select name="priority">${vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], values.priority))}</select></label></div>
      ${bug ? html`<div class="two"><label class="fieldline"><span>Где</span><input name="place" value="${values.place || ""}" placeholder="экран, уровень"></label>
        <label class="fieldline"><span>Версия, где нашёл</span><input name="found_in" value="${values.found_in || ""}" placeholder="1.0.7 или 2026-12-28"></label></div>
        <label class="fieldline"><span>Как повторить</span><textarea name="steps" rows="2">${values.steps || ""}</textarea></label>` : ""}
      <label class="fieldline"><span>Подробности</span><textarea name="body" rows="3">${values.body || ""}</textarea></label>
      ${values.type === "idea" ? html`<label class="fieldline"><span>Ссылка</span><input name="link" type="url" value="${values.link || ""}" placeholder="https://"></label>
        <label class="flag"><input type="checkbox" name="reference" ${values.reference ? raw("checked") : ""}> Это референс</label>`
      : html`<div class="two"><label class="fieldline"><span>Кому</span><select name="assignee">${peopleOptions(values.assignee)}</select></label>
        <label class="fieldline"><span>Срок</span><input type="date" name="due_date" value="${values.due_date || ""}"></label></div>`}
      ${values.type === "task" ? html`<div class="two"><label class="fieldline"><span>Вид</span><select name="subtype">${vocabulary().subtypes.map(name =>
        option(name, SUBTYPE_LABEL[name], values.subtype))}</select></label><label class="fieldline"><span>Сколько займёт</span><input name="estimate" placeholder="1.5 ч"
        value="${typeof values.estimate === "number" ? durationText(values.estimate) : values.estimate || ""}"></label></div>` : ""}
      <label class="drop">${icon("clip")} <span id="fileNames">Снимок или видео: выбери, перетащи или вставь Ctrl+V</span><input type="file" multiple hidden></label>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button class="primary" id="create">Создать</button></footer></form>`.text;
    bind(values);
    showFiles();
  }

  function showFiles() {
    if (files.length) {
      window_.querySelector("#fileNames").textContent = files.map(file => file.name || "снимок.png").join(", ");
    }
  }

  const search = debounce(async () => {
    const form = window_.querySelector("form");
    if (!form) {
      return;
    }
    const values = draftText(form);
    const place = window_.querySelector("#similar");
    if ((values.title || "").trim().length < 6) {
      place.textContent = "";
      return;
    }
    const answer = await api("similar", { type: values.type, title: values.title, body: values.body || "", link: values.link || "",
      ...(values.project ? { project: values.project } : {}) }).catch(() => ({ similar: [] }));
    place.innerHTML = answer.similar.length ? html`<b>Похоже, уже есть:</b>${answer.similar.map(entry => html`<a href="#/item/${entry.code}" data-similar>
      <span class="code">${entry.code}</span> ${entry.title} ${statusPill(entry.status)}</a>`)}`.text : "";
  }, 400);

  function bind(values) {
    const form = window_.querySelector("form");
    window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
    window_.querySelectorAll("[name=type]").forEach(radio => radio.addEventListener("change", () => {
      render({ ...values, ...draftText(form), type: radio.value });
      window_.querySelector("[name=title]").focus();
      search();
    }));
    form.addEventListener("input", () => {
      draft = { ...draftText(form) };
      search();
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      create(form);
    });
    window_.querySelector("input[type=file]").addEventListener("change", event => {
      files.push(...event.target.files);
      showFiles();
    });
  }

  async function create(form) {
    const button = window_.querySelector("#create");
    button.disabled = true;
    const values = Object.fromEntries(Object.entries(draftText(form)).filter(([, value]) => value.trim()));
    const reference = form.elements.reference?.checked;
    const extra = Object.fromEntries(["parent", "status", "section", "tags", "brief", "custom", "due_time", "repeat_rule"].filter(name => given[name] !== undefined).map(name => [name, given[name]]));
    if (values.estimate) {
      values.estimate = await attempt(async () => parseDuration(values.estimate)) || undefined;
    }
    const answer = await attempt(() => api("add", { ...extra, ...values, ...(reference ? { reference: true } : {}) }));
    button.disabled = false;
    if (!answer) {
      return;
    }
    draft = null;
    for (const file of files) {
      button.textContent = `Загружаю ${file.name || "снимок"}…`;
      await attempt(() => upload(answer.item.code, file));
    }
    window_.close();
    window.dispatchEvent(new CustomEvent("tracker:changed"));
    toast(`${answer.item.code} создана`, { action: "Открыть", onAction: () => {
      location.hash = `#/item/${answer.item.code}`;
    } });
  }

  window_.addEventListener("paste", event => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length) {
      event.preventDefault();
      files.push(...pasted);
      showFiles();
    }
  });
  window_.addEventListener("dragover", event => event.preventDefault());
  window_.addEventListener("drop", event => {
    event.preventDefault();
    files.push(...event.dataTransfer.files);
    showFiles();
  });
  window_.addEventListener("click", event => {
    if (event.target.closest("[data-similar]")) {
      window_.close();
    }
  });
  window_.addEventListener("close", () => window_.remove());
  render(start);
  window_.showModal();
  window_.querySelector("[name=title]").focus();
}

export async function askClose(item) {
  if (item.type === "idea") {
    return ask({ title: `Закрыть ${item.code}`, button: "Закрыть", fields: [
      { name: "status", title: "Чем кончилось", options: [["parked", label("parked")], ["production", label("production")], ["rejected", label("rejected")]] },
      { name: "text", title: "Комментарий", type: "area" }] });
  }
  return ask({ title: `${item.code}: готово`, button: "Готово", fields: [
    ...(item.type === "bug" ? [{ name: "fixed_in", title: "Исправлено в версии", value: item.fixed_in || item.target || "",
      hint: "Пусто = версия, которая сейчас в работе" }] : []),
    { name: "text", title: "Комментарий", type: "area", rows: 2 }] });
}

export const askReopen = item => ask({ title: `${item.code}: открыть снова`, button: "Открыть снова", fields: [
  { name: "reason", title: "Что не так", type: "area", required: true }, { name: "version", title: "В какой версии видно", value: item.fixed_in || "" }] });

export const askCheck = item => ask({ title: `${item.code}: на проверку`, button: "На проверку", fields: [
  { name: "text", title: "Что именно посмотреть", type: "area", required: true }] });

export const askProject = (project = null) => ask({ title: project ? "Изменить проект" : "Новый проект", button: project ? "Сохранить" : "Создать", fields: [
  ...(project ? [] : [{ name: "key", title: "Имя папки или короткое имя", required: true, hint: "Например RailEmpire. Потом не меняется" }]),
  { name: "title", title: "Название", value: project?.title || "" },
  { name: "description", title: "О чём проект", type: "area", value: project?.description || "" },
  { name: "kind", title: "Что это", value: project?.kind || "game", options: [["game", "игра"], ["tool", "инструмент"], ["other", "другое"]] },
  ...(project ? [{ name: "status", title: "Состояние", value: project.status, options: [["active", "идёт"], ["archived", "в архиве"], ["template", "это шаблон для новых проектов"]] }]
    : [{ name: "copy_of", title: "Взять разделы, поля, правила и задачи из", options: [["", "ниоткуда"],
      ...[...state.start.projects].sort((first, second) => (second.status === "template") - (first.status === "template")).map(entry => [entry.key, `${entry.title}${entry.status === "template" ? " (шаблон)" : ""}`])] },
    { name: "start", title: "Когда начинаем", type: "date", hint: "Сроки задач из шаблона сдвинутся от этого дня" }, { name: "people", title: "Оставить исполнителей", type: "flag", value: true }]),
  { name: "custom_fields", title: "Свои поля", type: "area", rows: 2, value: (project?.custom_fields || []).map(entry =>
    `${entry.name}: ${entry.type}${entry.type === "formula" ? ` = ${entry.formula}` : ""}${entry.options.length ? ` (${entry.options.join(", ")})` : ""}`).join("\n"),
    hint: "По одному на строке: «Уровень: number», «Мир: select (лес, город)», «Сумма: formula = [Цена] * [Штук]». Типы: text, number, money, percent, select, multi, date, person, flag, link, formula" },
] });

export function parseCustomFields(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const counted = line.match(/^(.+?)\s*:\s*formula\s*=\s*(.+)$/);
    if (counted) {
      return { name: counted[1], type: "formula", formula: counted[2] };
    }
    const match = line.match(/^(.+?)\s*:\s*(\w+)\s*(?:\((.*)\))?$/);
    if (!match) {
      throw new Error(`Не понял строку «${line}». Пример: Мир: select (лес, город)`);
    }
    return { name: match[1], type: match[2], options: match[3] ? match[3].split(",").map(entry => entry.trim()).filter(Boolean) : [] };
  });
}

export async function askRule() {
  const any = ["", "любой"];
  const answer = await ask({ title: "Новое правило", button: "Создать", fields: [
    { name: "title", title: "Название", required: true },
    { name: "project", title: "Проект", options: [["", "все проекты"], ...state.start.projects.map(project => [project.key, project.title])] },
    { name: "event", title: "Когда", options: Object.entries(EVENT_LABEL) },
    { name: "if_type", title: "И тип", options: [any, ...Object.entries(vocabulary().types)] },
    { name: "if_priority", title: "И приоритет", options: [any, ...vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])] },
    { name: "if_status", title: "И статус", options: [any, ...[...new Set([...vocabulary().work_statuses, ...vocabulary().idea_statuses])].map(name => [name, label(name)])] },
    { name: "if_tag", title: "И метка" }, { name: "if_text", title: "И в тексте есть слово" },
    { name: "set_assignee", title: "Назначить", options: [["", "не менять"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name]),
      ...state.start.agents.map(agent => [agent, personName(agent)])] },
    { name: "set_status", title: "Поставить статус", options: [["", "не менять"], ...vocabulary().work_statuses.filter(name => !["done", "duplicate"].includes(name)).map(name => [name, label(name)])] },
    { name: "set_priority", title: "Поставить приоритет", options: [["", "не менять"], ...vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])] },
    { name: "comment", title: "Написать комментарий" }, { name: "subtasks", title: "Добавить подзадачи", type: "area", rows: 2, hint: "По одной на строке" },
    { name: "add_tags", title: "Добавить метки", hint: "Через запятую" }, { name: "add_projects", title: "Показать и в проектах", hint: "Через запятую" },
    { name: "notify", title: "Позвать", type: "checks", options: state.start.people.filter(person => person.active).map(person => [person.id, person.name]) }] });
  if (!answer) {
    return null;
  }
  const pick = prefix => Object.fromEntries(Object.entries(answer).filter(([name, value]) => name.startsWith(prefix) && value).map(([name, value]) => [name.slice(prefix.length), value]));
  const set = pick("set_");
  const listOf = (text, sign) => text.split(sign).map(entry => entry.trim()).filter(Boolean);
  const lists = { subtasks: listOf(answer.subtasks, "\n"), add_tags: listOf(answer.add_tags, ","), add_projects: listOf(answer.add_projects, ","), notify: answer.notify };
  return { title: answer.title, project: answer.project, event: answer.event, condition: pick("if_"),
    action: { ...(Object.keys(set).length ? { set } : {}), ...(answer.comment ? { comment: answer.comment } : {}),
      ...Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length)) } };
}

export { avatar, canEdit, layer, projectTitle };
