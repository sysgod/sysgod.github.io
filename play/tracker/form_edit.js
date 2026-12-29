// The editor of a form: questions, parts, branches, the look, what happens to an answer, a look before it is let out.
import { changed } from "tracker/hooks";
import { html, icon, raw, toast } from "tracker/base";
import { api, attempt, state, vocabulary } from "tracker/api";
import { PRIORITY_LABEL } from "tracker/views";
import { ask, option, peopleOptions, projectOptions } from "tracker/dialogs";
import { formPage, refreshForm } from "tracker/forms";

const QUESTION_TYPES = [["text", "строка"], ["area", "много слов"], ["select", "один вариант"], ["multi", "несколько вариантов"],
  ["number", "число"], ["date", "день"],
  ["period", "два дня: с и по"], ["flag", "да или нет"], ["file", "файл"], ["people", "люди студии"], ["sender", "имя отправителя"],
    ["mail", "почта отправителя"],
  ["heading", "заголовок раздела"]];
const GOES_TO = [["", "в описание"], ["title", "заголовок записи"], ["place", "где"], ["steps", "как повторить"],
  ["expected", "должно быть"], ["actual", "происходит"],
  ["device", "устройство"], ["found_in", "версия, где нашёл"], ["due_date", "срок"], ["start_date", "начало"], ["dates", "начало и срок"],
    ["link", "ссылка"], ["priority", "приоритет"],
  ["assignee", "кому"], ["followers", "наблюдатели"], ["tags", "метки"]];
const NEW_QUESTIONS = [{ name: "Что случилось?", type: "text", goes_to: "title", required: true },
  { name: "Подробности", type: "area", goes_to: "" }];
const COLOR_WORDS = [["", "обычный"], ["gray", "серый"], ["red", "красный"], ["orange", "оранжевый"], ["yellow", "жёлтый"],
  ["green", "зелёный"], ["teal", "бирюзовый"], ["blue", "синий"],
  ["purple", "сиреневый"], ["pink", "розовый"]];
const PICTURE_SIDE = { cover: 1200, logo: 256 };

function placesFor(question) {
  const fields = state.start.projects.flatMap(project => project.custom_fields ||
    []).filter(field => !["formula", "lookup", "id", "timer", "reference"].includes(field.type));
  const places = [...GOES_TO, ...[...new Set(fields.map(field => field.name))].map(name => [`custom:${name}`, `поле «${name}»`])];
  // A question of a table leads to a field no project has: it keeps its place.
  return question.goes_to && !places.some(([key]) => key === question.goes_to) ? [...places,
    [question.goes_to, `поле «${question.goes_to.slice(7)}»`]] : places;
}

function jumpLine(question, all) {
  const later = all.slice(all.indexOf(question) + 1).filter(entry => entry.type === "heading" && entry.name);
  const answers = question.type === "flag" ? ["да"] : question.options || [];
  const [chosen = "", target = ""] = Object.entries(question.jumps || {})[0] || [];
  return ["select", "flag"].includes(question.type) && answers.length ?
    html`<div class="two"><label class="fieldline"><span>После ответа</span>
      <select name="jump_value">${[option("", "идти подряд", chosen),
        ...answers.map(value => option(value, value, chosen))]}</select></label>
    <label class="fieldline"><span>перейти к</span><select name="jump_to">${[option("end", "концу формы", target),
      ...later.map(entry => option(entry.name, entry.name, target))]}</select></label></div>` : "";
}

function questionRow(question, all) {
  const earlier = all.slice(0, all.indexOf(question)).filter(entry => entry.options?.length || entry.type === "flag");
  const isHeading = question.type === "heading";
  return html`<fieldset class="questionrow"><label class="fieldline"><span>${isHeading ?
    "Раздел" : "Вопрос"}</span><input name="name" value="${question.name || ""}" required maxlength="200"></label>
    <div class="two"><label class="fieldline"><span>Ответ</span><select name="type">${QUESTION_TYPES.map(([key, title]) => option(key,
      title, question.type || "text"))}</select></label>
    <label class="fieldline" ${isHeading || question.type === "file" ?
      raw("hidden") : ""}><span>Куда записать</span><select name="goes_to">${placesFor(question).map(([key, title]) =>
      option(key, title, question.goes_to || ""))}</select></label></div>
    <label class="fieldline" ${["select", "multi"].includes(question.type) ?
      "" : raw("hidden")}><span>Варианты через запятую</span><input name="options" value="${(question.options || []).join(", ")}"></label>
    <label class="fieldline"><span>Подсказка</span><input name="hint" value="${question.hint || ""}" maxlength="300"></label>
    <div class="two"><label class="fieldline"><span>Показывать, если</span><select name="show_question">${[option("", "всегда", ""),
      ...earlier.map(entry =>
      option(entry.name, entry.name, question.show_if?.question))]}</select></label>
    <label class="fieldline"><span>ответили</span><input name="show_value" value="${question.show_if?.value ||
      ""}"></label></div>${jumpLine(question, all)}
    <div class="actions"><label class="flag" ${isHeading ? raw("hidden") : ""}><input type="checkbox" name="required" ${question.required ?
      raw("checked") : ""}> обязательно</label><span class="grow"></span>
    <button type="button" class="ghost small" data-row="up" aria-label="Выше">↑</button><button type="button" class="ghost small" data-row="remove">Убрать</button></div></fieldset>`;
}

const tick = (name, words, isOn) => html`<label class="flag"><input type="checkbox" data-set-form="${name}" ${isOn ?
  raw("checked") : ""}> ${words}</label>`;

const lookPart = (settings, pictures) => html`<details class="frm-look"><summary>Вид формы</summary>
  <div class="two"><label class="fieldline"><span>Цвет</span><select data-set-form="color">${COLOR_WORDS.map(([key, title]) => option(key,
    title, settings.color || ""))}</select></label>
  <label class="fieldline"><span>Слова на кнопке</span><input data-set-form="button" maxlength="40" placeholder="Отправить" value="${settings.button || ""}"></label></div>
  <div class="two">${[["cover", "Обложка"], ["logo", "Знак"]].map(([place,
    title]) => html`<label class="fieldline"><span>${title}${pictures[place] ? " · есть" : ""}</span>
    <input type="file" accept="image/*" data-picture-of="${place}">${pictures[place] ?
      html`<label class="flag"><input type="checkbox" data-picture-off="${place}"> убрать</label>` : ""}</label>`)}</div></details>`;

const answerPart = (settings, templates) => html`<details class="frm-look"><summary>Что дальше с ответом</summary>
  <label class="fieldline"><span>Шаблон записи</span><select data-set-form="template">${[option("", "без шаблона", ""),
    ...templates.map(entry => option(String(entry.id), entry.title, String(settings.template || "")))]}</select></label>
  ${tick("copy_all", "все ответы ещё и в описание записи", settings.copy_all)}${tick("follow", "отправивший наблюдает за записью",
    settings.follow)}${tick("again", "можно отправить ещё раз", settings.again)}</details>`;

const accessPart = (top, settings) => html`<label class="fieldline"><span>Кто может отвечать</span><select data-top="access">${option("team", "только свои, после входа", top.access)}
    ${option("domain", "свои и гости с почтой названных доменов", top.access)}${option("link",
      "любой, у кого есть ссылка (до 100 ответов в день)", top.access)}</select></label>
  <label class="fieldline" ${top.access === "domain" ? "" : raw("hidden")}><span>Домены почты через запятую</span><input data-set-form="domains" placeholder="partner.com" value="${(settings.domains || []).join(", ")}"></label>
  <div ${top.access === "link" ? "" : raw("hidden")}>${tick("embed", "можно вставить на чужой сайт", settings.embed)}</div>`;

function topOf(form, project) {
  return { title: form?.title || "", intro: form?.intro || "", thanks: form?.thanks || "", type: form?.type || "bug",
    project: form?.project || project, access: form?.access || "team",
    enabled: form ? !!form.enabled : true, assignee: form?.defaults?.assignee || "", priority: form?.defaults?.priority || "normal",
      section: form?.defaults?.section || "" };
}

function readRow(row) {
  const value = name => row.querySelector(`[name=${name}]`)?.value.trim() || "";
  const type = value("type");
  const hasPlace = !["file", "heading"].includes(type);
  return { name: value("name"), type, goes_to: hasPlace ? value("goes_to") : "", hint: value("hint"),
    options: ["select", "multi"].includes(type) ? value("options").split(",").map(entry => entry.trim()).filter(Boolean) : [],
      required: type !== "heading" && row.querySelector("[name=required]").checked,
    ...(value("show_question") ? { show_if: { question: value("show_question"), value: value("show_value") } } : {}),
    ...(value("jump_value") && ["select", "flag"].includes(type) ? { jumps: { [value("jump_value")]: value("jump_to") } } : {}) };
}

function readSettings(window_) {
  const settings = {};
  window_.querySelectorAll("[data-set-form]").forEach(control => {
    settings[control.dataset.setForm] = control.type === "checkbox" ? control.checked : control.value.trim();
  });
  return { ...settings, template: Number(settings.template) || 0,
    domains: (settings.domains || "").split(",").map(name => name.trim()).filter(Boolean) };
}

async function smallPicture(file, place) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Не открывается как картинка. Попробуй JPEG или PNG");
  });
  const scale = Math.min(1, PICTURE_SIDE[place] / Math.max(picture.width, picture.height));
  const canvas = Object.assign(document.createElement("canvas"),
    { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  const type = place === "logo" ? "image/png" : "image/jpeg";
  return { type, data: canvas.toDataURL(type, 0.85).split(",")[1] };
}

async function savePictures(id, window_, chosen) {
  for (const place of ["cover", "logo"]) {
    if (chosen[place]) {
      await api("form_picture", { id, place, ...(await smallPicture(chosen[place], place)) });
    } else if (window_.querySelector(`[data-picture-off=${place}]`)?.checked) {
      await api("form_picture", { id, place });
    }
  }
}

// How the form will look, before anybody else sees it. Nothing can be sent from here.
function showPreview(form) {
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide";
  window_.innerHTML = html`<header><h2>Так увидят форму</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>${formPage(form, form.access !== "link", true)}`.text;
  window_.addEventListener("click", ({ target }) => target.closest("[data-close]") && window_.close());
  window_.addEventListener("submit", event => event.preventDefault());
  window_.addEventListener("input", () => refreshForm(form, window_.querySelector(".publicform")));
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  refreshForm(form, window_.querySelector(".publicform"));
  window_.showModal();
}

export async function editForm(form, project) {
  const isKnown = !!form?.id;
  const [{ templates }, opened] = await Promise.all([api("templates"), isKnown ? api("form_open", { id: form.id }) : null]);
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide";
  const top = topOf(form, project);
  const chosen = {};
  let settings = { ...(form?.settings || {}) };
  let questions = (form?.questions || NEW_QUESTIONS).map(question => ({ ...question }));
  const pictures = opened?.form.pictures || {};
  function readAll() {
    questions = [...window_.querySelectorAll(".questionrow")].map(readRow);
    settings = readSettings(window_);
    window_.querySelectorAll("[data-top]").forEach(control => {
      top[control.dataset.top] = control.type === "checkbox" ? control.checked : control.value;
    });
  }
  function render() {
    const open = [...window_.querySelectorAll(".frm-look")].map(part => part.open);
    window_.innerHTML = html`<form method="dialog"><header><h2>${isKnown ?
      "Изменить форму" : "Новая форма"}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      <label class="fieldline"><span>Название</span><input data-top="title" value="${top.title}" required maxlength="120"></label>
      <label class="fieldline"><span>Текст сверху</span><textarea data-top="intro" rows="2">${top.intro}</textarea></label>
      <div class="two"><label class="fieldline"><span>Проект</span><select data-top="project" required>${projectOptions(top.project,
        "Выбери проект")}</select></label>
      <label class="fieldline"><span>Что создаётся</span><select data-top="type">${Object.entries(vocabulary().types).map(([key,
        title]) => option(key, title, top.type))}</select></label></div>
      <div class="two"><label class="fieldline"><span>Кому назначать</span><select data-top="assignee">${peopleOptions(top.assignee)}</select></label>
      <label class="fieldline"><span>Приоритет</span><select data-top="priority">${vocabulary().priorities.map(name => option(name,
        PRIORITY_LABEL[name], top.priority))}</select></label></div>
      <label class="fieldline"><span>В какой раздел проекта</span><input data-top="section" maxlength="80" placeholder="без раздела" value="${top.section}"></label>
      ${answerPart(settings, templates)}${lookPart(settings, pictures)}
      <h3>Вопросы</h3>${questions.map(question => questionRow(question,
        questions))}<div class="actions"><button type="button" class="ghost" data-row="add">+ Вопрос</button>
        <button type="button" class="ghost" data-row="heading">+ Раздел</button><button type="button" class="ghost" data-row="fields">+ Все поля проекта</button></div>
      <label class="fieldline"><span>Что показать после отправки</span><input data-top="thanks" value="${top.thanks}"></label>${accessPart(top, settings)}
      <label class="flag"><input type="checkbox" data-top="enabled" ${top.enabled ? raw("checked") : ""}> принимает ответы</label>
      <footer><button type="button" class="ghost" data-row="preview">Посмотреть</button><span class="grow"></span><button type="button" class="ghost" data-close>Отмена</button><button class="primary">Сохранить</button></footer></form>`.text;
    window_.querySelectorAll(".frm-look").forEach((part, index) => {
      part.open = !!open[index];
    });
  }
  function redraw() {
    const scroll = window_.scrollTop;
    render();
    window_.scrollTop = scroll;
  }
  const rowActions = {
    add: () => questions.push({ name: "", type: "text" }),
    heading: () => questions.push({ name: "", type: "heading" }),
    remove: index => questions.splice(index, 1),
    up: index => index > 0 && questions.splice(index - 1, 0, ...questions.splice(index, 1)),
    async fields() {
      const { fields } = await api("form_ready", { project: top.project });
      const missing = fields.filter(field => !questions.some(question => question.goes_to === field.goes_to ||
        question.name === field.name));
      questions.push(...missing);
      toast(missing.length ? `Добавлено вопросов: ${missing.length}` : "Все поля проекта уже в форме, или своих полей нет");
    },
  };
  window_.addEventListener("click", event => attempt(async () => {
    const button = event.target.closest("[data-row], [data-close]");
    if (!button) {
      return;
    }
    if (button.dataset.close !== undefined) {
      window_.close();
      return;
    }
    readAll();
    if (button.dataset.row === "preview") {
      showPreview({ ...top, id: "preview", questions, settings, pictures: {}, enabled: true });
      return;
    }
    await rowActions[button.dataset.row]([...window_.querySelectorAll(".questionrow")].indexOf(button.closest(".questionrow")));
    redraw();
  }));
  // What a question may have depends on its kind, who may answer opens other settings.
  window_.addEventListener("change", ({ target }) => {
    if (target.dataset.pictureOf) {
      [chosen[target.dataset.pictureOf]] = target.files;
    } else if (target.name === "type" || target.name === "options" || target.name === "name" || target.dataset.top === "access") {
      readAll();
      redraw();
    }
  });
  window_.addEventListener("submit", async event => {
    event.preventDefault();
    readAll();
    const { assignee, priority, section, ...fields } = top;
    const saved = await attempt(async () => {
      const { id } = await api("form_save", { ...fields, questions, settings,
        defaults: { ...(form?.defaults || {}), priority, assignee: assignee || undefined, section: section || undefined },
        ...(isKnown ? { id: form.id } : {}) });
      await savePictures(id, window_, chosen);
      return id;
    });
    if (saved) {
      window_.close();
      toast("Форма сохранена");
      changed();
    }
  });
  window_.addEventListener("close", () => window_.remove());
  render();
  document.body.append(window_);
  window_.showModal();
}

export async function newForm(project) {
  const { forms } = await api("form_ready");
  const values = await ask({ title: "Готовая форма", button: "Взять", text: "Вопросы и слова можно поменять перед сохранением.",
    fields: [{ name: "id", title: "Какая", options: forms.map(form => [form.id, form.title]) }] });
  const { id, ...sample } = forms.find(form => form.id === values?.id) || {};
  if (id) {
    await editForm({ ...sample, defaults: {}, access: "team", enabled: true, project }, project);
  }
}
