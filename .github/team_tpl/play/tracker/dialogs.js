// Windows that ask: a list of fields, a new record, closing and reopening.
import { partsOf, told } from "tracker/hooks";
import { debounce, durationText, html, icon, parseDuration, raw, toast } from "tracker/base";
import { api, attempt, label, offlineWays, personName, state, upload, vocabulary } from "tracker/api";
import { PRIORITY_LABEL, statusPill, SUBTYPE_LABEL } from "tracker/views";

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

export function field({ name, title, type = "text", value = "", options, labels, required, hint, rows = 3 }) {
  const attributes = required ? raw("required") : "";
  let control;
  if (type === "checks") {
    return html`<fieldset class="fieldline checks"><legend>${title}</legend>${options.map(([key, text]) => html`<label class="flag"><input type="checkbox" name="${name}" value="${key}"
      ${(value || []).includes(key) ? raw("checked") : ""}> ${text}</label>`)}</fieldset>`;
  }
  // A row of small numbers: hours by days of the week, by days of a record.
  if (type === "numbers") {
    return html`<fieldset class="fieldline numbers"><legend>${title}</legend>${value.map((number, index) => html`<label><span>${labels[index]}</span><input type="number" name="${name}" value="${number}" min="0"
      step="any" inputmode="decimal"></label>`)}</fieldset>`;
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

// A field {type: "section", title} folds the fields after it, up to the next section.
function folded(fields) {
  const starts = fields.flatMap((entry, index) => entry.type === "section" ? [index] : []);
  const inside = (from, to) => fields.slice(from, to).map(field);
  return [...inside(0, starts[0] ?? fields.length), ...starts.map((start, index) => html`<details class="askmore" ${fields[start].isOpen ? raw("open") : ""}><summary>${fields[start].title}</summary>${
    inside(start + 1, starts[index + 1] ?? fields.length)}</details>`)];
}

// Shows a window with fields; gives the values, or null when it was closed. `redone(form, field)` is told of every choice in the window.
export function ask({ title, text = "", fields = [], button = "Сохранить", danger = false, redone = null }) {
  return new Promise(resolve => {
    const window_ = document.createElement("dialog");
    window_.className = "dialog";
    window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      ${text ? html`<p>${text}</p>` : ""}${folded(fields)}
      <footer><button type="button" class="ghost" data-close>Отмена</button><button class="${danger ? "danger" : "primary"}">${button}</button></footer></form>`.text;
    document.body.append(window_);
    let result = null;
    window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
    window_.querySelector("form").addEventListener("submit", event => {
      const data = new FormData(event.target);
      result = Object.fromEntries(fields.filter(({ type }) => type !== "section").map(({ name, type }) => [name, type === "flag" ? data.has(name) : type === "checks" ? data.getAll(name) : type === "numbers"
        ? data.getAll(name).map(Number) : String(data.get(name) ?? "").trim()]));
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    if (redone) {
      window_.addEventListener("change", event => redone(window_.querySelector("form"), event.target));
      redone(window_.querySelector("form"), null);
    }
    told("windowDrawn", window_);
    window_.showModal();
    window_.querySelector("input, textarea, select")?.focus();
  });
}

const TYPE_HINT = { bug: "Что сломано?", change: "Что сделать иначе?", task: "Что сделать?", idea: "В чём идея?" };

let draft = null;

function draftText(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === "string"));
}

// Own fields of the project in the window: `own.Имя` in the form, {Имя: value} for the service.
function ownValues(form) {
  const values = {};
  for (const control of form.querySelectorAll("[name^='own.']")) {
    const name = control.name.slice(4);
    if (control.type === "checkbox" && control.value !== "on") {
      values[name] = [...(values[name] || []), ...(control.checked ? [control.value] : [])];
    } else {
      values[name] = control.type === "checkbox" ? control.checked : control.type === "number" ? control.value && Number(control.value) : control.value.trim();
    }
  }
  return values;
}

// The text typed here is never lost by a click past the window: it comes back the next time.
export function openNewItem(given = {}) {
  const start = { type: "bug", project: "", priority: "normal", ...(draft || {}), ...given };
  const files = [];
  const own = { ...(given.custom || {}) };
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
        <label class="fieldline"><span>Срок</span><input type="date" name="due_date" value="${values.due_date || ""}"></label></div>
        ${given.start_date ? html`<label class="fieldline"><span>Начало</span><input type="date" name="start_date" value="${values.start_date || ""}"></label>` : ""}`}
      ${values.type === "task" ? html`<div class="two"><label class="fieldline"><span>Вид</span><select name="subtype">${vocabulary().subtypes.map(name =>
        option(name, SUBTYPE_LABEL[name], values.subtype))}</select></label><label class="fieldline"><span>Сколько займёт</span><input name="estimate" placeholder="1.5 ч"
        value="${typeof values.estimate === "number" ? durationText(values.estimate) : values.estimate || ""}"></label></div>` : ""}
      ${partsOf("newFields").map(part => part.view(values, own))}
      <label class="drop">${icon("clip")} <span id="fileNames">Снимок или видео: выбери, перетащи или вставь Ctrl+V</span><input type="file" multiple hidden></label>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button class="primary" id="create">Создать</button></footer></form>`.text;
    bind(values);
    showFiles();
    told("windowDrawn", window_);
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
    // Another project has other own fields; what is typed stays.
    form.elements.project.addEventListener("change", () => {
      Object.assign(own, ownValues(form));
      render({ ...values, ...draftText(form) });
      window_.querySelector("[name=project]").focus();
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
    const values = Object.fromEntries(Object.entries(draftText(form)).filter(([name, value]) => !name.startsWith("own.") && value.trim()));
    const custom = Object.fromEntries(Object.entries(ownValues(form)).filter(([, value]) => !["", false].includes(value) && !(Array.isArray(value) && !value.length)));
    const reference = form.elements.reference?.checked;
    const extra = Object.fromEntries(["parent", "status", "section", "tags", "brief", "custom", "start_time", "due_time", "time_zone", "repeat_rule"].filter(name => given[name] !== undefined).map(name => [name, given[name]]));
    if (values.kind === "auto") {
      delete values.kind;
    } else if (form.elements.kind) {
      values.kind = form.elements.kind.value;
    }
    if (values.estimate) {
      values.estimate = await attempt(async () => parseDuration(values.estimate)) || undefined;
    }
    const answer = await attempt(() => api("add", { ...extra, ...values, ...(Object.keys(custom).length ? { custom: { ...(extra.custom || {}), ...custom } } : {}), ...(reference ? { reference: true } : {}) }));
    button.disabled = false;
    if (!answer) {
      return;
    }
    draft = null;
    if (answer.kept) {
      await offlineWays.attach(answer.kept, files);
      window_.close();
      return;
    }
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

export const askSure = (title, text, button) => ask({ title, text, button, danger: true });

export function showOnce(title, text, value, link = "") {
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button class="icon ghost"
    aria-label="Закрыть">${icon("close")}</button></header><p>${text}</p>
    <input readonly value="${value}" class="secret" aria-label="${title}"><footer>${link
      ? html`<a class="ghost" href="${link}">Открыть в календаре этого устройства</a>` : ""}
    <button type="button" class="primary" data-copy>Скопировать</button></footer></form>`.text;
  window_.querySelector("[data-copy]").addEventListener("click", async () => {
    window_.querySelector(".secret").select();
    await navigator.clipboard.writeText(value);
    toast("Скопировано");
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}
