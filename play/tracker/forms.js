// Forms: the list of them and the page a person answers. A form with an open link works without signing in. The editor: form_edit.js.
import { changed } from "tracker/hooks";
import { html, icon, markdown, plural, raw, toast } from "tracker/base";
import { api, canEdit, projectTitle, state, toBase64 } from "tracker/api";
import { empty } from "tracker/views";
import { ask, askSure } from "tracker/dialogs";
import { editForm, newForm } from "tracker/form_edit";

const WHO = { link: "открыта всем, у кого есть ссылка", team: "для своих, после входа", domain: "для своих и почты названных доменов" };
const PICTURE_ASK = "image/*,video/mp4,video/webm,video/quicktime,audio/mpeg,application/pdf,application/zip,text/plain";
export const isEmbedded = () => window.top !== window.self;
const addressOf = id => `${location.origin}${location.pathname}#/form/${id}`;

function formLine(form) {
  const press = (act, words, look = "ghost") => html`<button type="button" class="${look}" data-act="${act}" data-id="${form.id}">${words}</button>`;
  return html`<section class="panelbox" data-form-row="${form.id}"><h3>${form.title}</h3><p class="muted">${projectTitle(form.project)}
      · ${plural(form.questions.filter(question => question.type !== "heading").length, "вопрос", "вопроса",
        "вопросов")} · ответов ${form.sent || 0} · ${WHO[form.access]}${form.enabled ? "" : " · закрыта"}</p>
    <div class="actions"><a class="ghost" href="#/form/${form.id}">Открыть</a>${press("form-link", "Скопировать ссылку")}
    ${canEdit() ? html`${press("form-edit", "Изменить")}${press("form-switch", form.enabled ? "Закрыть" : "Открыть снова")}
      <details class="frm-more"><summary class="ghost">Ещё</summary><div class="frm-menu">${press("form-copy", "Копия")}${press("form-move",
        "Перенести в проект")}
        ${form.access === "link" && form.settings?.embed ? press("form-embed", "Вставить на сайт") : ""}${press("form-remove", "Убрать",
          "ghost danger")}</div></details>` : ""}</div></section>`;
}

export function formsView({ forms }) {
  return html`<div class="overview">${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="form-new">${icon("plus", 16)} Новая форма</button>
      <button type="button" class="ghost" data-act="form-ready">Из готовых</button></div>` : ""}
    ${forms.length ? forms.map(formLine) : empty("Форм пока нет",
      "Форма это страница с вопросами: каждый ответ становится записью в проекте.")}</div>`;
}

// ---------------------------------------------------------------- the page of a form

function answerControl(question, index) {
  const name = `answer${index}`;
  const must = question.required ? raw("required") : "";
  const people = () => state.start?.people.filter(person => person.active && person.role !== "guest") || [];
  const controls = {
    area: () => html`<textarea name="${name}" rows="4" ${must}></textarea>`,
    select: () => html`<select name="${name}" ${must}><option value="">Выбери</option>${question.options.map(value =>
      html`<option>${value}</option>`)}</select>`,
    multi: () => html`<span class="checks">${question.options.map(value =>
      html`<label class="flag"><input type="checkbox" name="${name}" value="${value}"> ${value}</label>`)}</span>`,
    flag: () => html`<label class="flag"><input type="checkbox" name="${name}" value="да"> да</label>`,
    file: () => html`<input type="file" name="${name}" multiple accept="${PICTURE_ASK}" ${must}>`,
    period: () => html`<span class="two"><input type="date" name="${name}" aria-label="${question.name}, с" ${must}><input type="date" name="${name}" aria-label="${question.name}, по" ${must}></span>`,
    people: () => html`<select name="${name}" ${question.goes_to === "assignee" ?
      "" : raw("multiple size=\"5\"")} ${must}>${question.goes_to === "assignee" ? html`<option value="">Выбери</option>` : ""}
      ${people().map(person => html`<option value="${person.id}">${person.name}</option>`)}</select>`,
    sender: () => html`<input name="${name}" maxlength="60" autocomplete="name" value="${state.start?.me.name || ""}" ${must}>`,
    mail: () => html`<input type="email" name="${name}" maxlength="120" autocomplete="email" ${must}>`,
  };
  return controls[question.type]?.() || html`<input type="${question.type}" name="${name}" ${question.type === "number" ?
    raw("step=\"any\"") : ""} ${must} autocomplete="off">`;
}

const questionLine = (question, index) => (question.type === "heading" ?
  html`<div class="frm-part" data-question="${index}"><h3>${question.name}</h3>${question.hint ?
    html`<p class="muted">${question.hint}</p>` : ""}</div>`
  : html`<div class="fieldline" data-question="${index}"><span>${question.name}${question.required ?
    " *" : ""}</span>${answerControl(question, index)}
      ${question.hint ? html`<small>${question.hint}</small>` : ""}</div>`);

export function formPage(form, isInside, isPreview = false) {
  const { color = "", button = "" } = form.settings || {};
  const asksName = form.questions.some(question => question.type === "sender");
  return html`<form class="publicform panelbox" data-form="form-send" data-id="${form.id}" data-tint="${color}">${form.pictures?.cover ?
    html`<img class="frm-cover" data-form-picture="${form.pictures.cover}" alt="">` : ""}
    <div class="frm-head">${form.pictures?.logo ? html`<img class="frm-logo" data-form-picture="${form.pictures.logo}" alt="">` : ""}<h2>${form.title}</h2></div>
    ${form.intro ? html`<div class="text">${markdown(form.intro)}</div>` : ""}${form.enabled ?
      "" : html`<p class="late">Форма сейчас не принимает ответы.</p>`}
    ${form.questions.map(questionLine)}
    ${isInside || asksName ? "" : html`<div class="fieldline"><span>Как тебя зовут</span><input name="writer" maxlength="60" autocomplete="name"></div>`}
    <p class="bad" role="alert" data-form-problem></p><button class="primary" ${form.enabled &&
      !isPreview ? "" : raw("disabled")}>${button || "Отправить"}</button></form>`;
}

function answersOf(form, element) {
  const data = new FormData(element);
  const valueOf = (question, name) => {
    if (question.type === "file") {
      return [...(element.elements[name]?.files || [])];
    }
    const given = data.getAll(name).map(String).filter(Boolean);
    return ["multi", "people"].includes(question.type) ? given : question.type === "period" ?
      (given.length === 2 ? given.join("..") : given[0] || "") : given[0] || "";
  };
  return Object.fromEntries(form.questions.filter(question => question.type !== "heading").map(question => [question.name,
    valueOf(question, `answer${form.questions.indexOf(question)}`)]));
}

const matches = (given, value) => (Array.isArray(given) ? given.includes(value) : given === value);

// The same rules as in core/form_spec.mjs: a question under a hidden one is hidden, a heading rules over its part, an answer may lead
// further down.
function shownQuestions(questions, answers) {
  const shown = new Set();
  let isPart = true;
  let target = "";
  return new Set(questions.filter(question => {
    const wanted = question.show_if;
    const fits = !wanted || (shown.has(wanted.question) && matches(answers[wanted.question], wanted.value));
    if (question.type === "heading") {
      target = target === question.name ? "" : target;
      isPart = fits;
    }
    const isShown = fits && isPart && !target;
    if (isShown) {
      shown.add(question.name);
      target = Object.entries(question.jumps || {}).find(([option]) => matches(answers[question.name], option))?.[1] || "";
    }
    return isShown;
  }));
}

// Questions that depend on another answer appear when it fits.
export function refreshForm(form, element) {
  const shown = shownQuestions(form.questions, answersOf(form, element));
  form.questions.forEach((question, index) => {
    const place = element.querySelector(`[data-question="${index}"]`);
    place.hidden = !shown.has(question);
    place.querySelectorAll("input, select, textarea").forEach(control => {
      control.disabled = !shown.has(question);
    });
  });
  keepDraft(form, element);
}

// ------------------------------------------------ typed answers wait in this browser until they are sent

const draftName = form => `tracker-form-${form.id}`;
const storage = work => {
  try {
    return work(localStorage);
  } catch {
    return null;
  }
};
const controlsOf = element => [...element.elements].filter(control => control.name && control.type !== "file");

function keepDraft(form, element) {
  if (element.dataset.ready) {
    storage(store => store.setItem(draftName(form), JSON.stringify(controlsOf(element).map(control =>
      (control.type === "checkbox" ? control.checked : control.multiple ?
        [...control.selectedOptions].map(entry => entry.value) : control.value)))));
  }
}

function takeDraft(form, element) {
  const kept = storage(store => JSON.parse(store.getItem(draftName(form)) || "null"));
  const controls = controlsOf(element);
  if (kept?.length === controls.length) {
    controls.forEach((control, index) => {
      if (control.type === "checkbox") {
        control.checked = kept[index] === true;
      } else if (control.multiple) {
        [...control.options].forEach(entry => {
          entry.selected = kept[index]?.includes?.(entry.value);
        });
      } else {
        control.value = kept[index];
      }
    });
  }
}

export function formReady(form, root) {
  const element = root.querySelector(".publicform");
  element.querySelectorAll("[data-form-picture]").forEach(async picture => {
    const { type, data } = await api("form_image", { id: form.id, file: picture.dataset.formPicture });
    picture.src = `data:${type};base64,${data}`;
  });
  takeDraft(form, element);
  element.dataset.ready = "yes";
  refreshForm(form, element);
}

async function sendFormFile(form, question, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const started = await api("form_file_start", { id: form.id, question, name: file.name, type: file.type || "text/plain",
    size: bytes.length });
  for (let part = 0; part < started.parts; part += 1) {
    await api("form_file_part", { id: started.id, part, data: toBase64(bytes.subarray(part * started.part_size,
      (part + 1) * started.part_size)) });
  }
  return started.id;
}

const SENT_FILES = new WeakMap();

export async function sendForm(form, element) {
  const problem = element.querySelector("[data-form-problem]");
  const button = element.querySelector("button.primary");
  problem.textContent = "";
  button.disabled = true;
  try {
    const answers = answersOf(form, element);
    const shown = shownQuestions(form.questions, answers);
    for (const question of form.questions.filter(entry => entry.type === "file")) {
      const ids = [];
      for (const file of shown.has(question) ? answers[question.name] : []) {
        SENT_FILES.set(file, SENT_FILES.get(file) || await sendFormFile(form, question.name, file));
        ids.push(SENT_FILES.get(file));
      }
      answers[question.name] = ids;
    }
    const answer = await api("form_send", { id: form.id, answers, ...(isEmbedded() ? { embedded: true } : {}),
      ...(element.elements.writer?.value ? { name: element.elements.writer.value } : {}) });
    storage(store => store.removeItem(draftName(form)));
    element.innerHTML = html`<h2 class="form-sent">Отправлено</h2><p>${form.thanks ||
      "Спасибо, ответ записан."}</p>${answer.code ? html`<p><a href="#/item/${answer.code}">Открыть ${answer.code}</a></p>` : ""}
      ${form.settings?.again ? html`<button type="button" class="ghost" data-act="form-again">Отправить ещё</button>` : ""}`.text;
  } catch (error) {
    problem.textContent = error.message;
    button.disabled = false;
  }
}

// ---------------------------------------------------------------- presses

const formOf = (extra, id) => extra.forms.find(form => form.id === id);
const askProject = (title, button) => ask({ title, button, fields: [{ name: "project", title: "Проект",
  options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) }] });
const copyText = async (text, words) => {
  await navigator.clipboard.writeText(text);
  toast(words);
};

export const FORM_ACTIONS = {
  "form-new": (_, { route }) => editForm(null, route.project || route.filter.project || ""),
  "form-ready": (_, { route }) => newForm(route.project || route.filter.project || ""),
  "form-edit": ({ id }, { extra }) => editForm(formOf(extra, id)),
  "form-link": ({ id }) => copyText(addressOf(id), "Ссылка на форму скопирована"),
  async "form-embed"({ id }, { extra }) {
    const code = `<iframe src="${addressOf(id)}" title="${formOf(extra, id).title.replace(/[<>"&]/g,
      "")}" width="100%" height="720" style="border:0"></iframe>`;
    await copyText(code, "Код для сайта скопирован");
    await ask({ title: "Вставить форму на сайт", text: "Код уже скопирован. Поставь его на страницу сайта, форма откроется внутри.",
      button: "Понятно",
      fields: [{ name: "code", title: "Код", type: "area", value: code }] });
  },
  async "form-switch"({ id }, { extra }) {
    const isOpen = !!formOf(extra, id).enabled;
    await api("form_enable", { id, enabled: !isOpen });
    toast(isOpen ? "Форма закрыта, ответов больше не будет" : "Форма снова принимает ответы");
    changed();
  },
  async "form-copy"({ id }) {
    await api("form_copy", { id });
    toast("Копия готова. Она закрыта, пока её не откроют");
    changed();
  },
  async "form-move"({ id }) {
    const values = await askProject("Перенести форму", "Перенести");
    if (values?.project) {
      await api("form_move", { id, project: values.project });
      toast("Форма переехала, ссылка осталась прежней");
      changed();
    }
  },
  "form-again"(_, { extra }) {
    const place = document.querySelector(".publicform");
    place.outerHTML = formPage(extra, !!state.start && !isEmbedded()).text;
    formReady(extra, document);
  },
  async "form-remove"({ id }, { extra }) {
    if (await askSure(`Убрать форму «${formOf(extra, id).title}»?`, "Записи, которые из неё пришли, останутся. Ссылка перестанет работать.",
      "Убрать")) {
      await api("form_remove", { id });
      changed();
    }
  },
};
