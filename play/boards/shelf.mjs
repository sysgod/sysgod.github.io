// The shelf of templates: one window for a new board and for an open one, the page of a template, the page of an author (spec BD-03 §8a).
import { call } from "./api.mjs";
import { coverNode } from "./board_info.mjs";
import { confirmDialog, element, field, formDialog, iconButton, openDialog, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { collect } from "./blocks.mjs";
import { copyText } from "./manage.mjs";
import { button, choose, guarded, many, tick } from "./page_parts.mjs";
import { previewPicture } from "./preview_picture.mjs";
import { putPiece, putTemplate } from "./put_template.mjs";
import { TOPICS } from "./shared/template_shelf.mjs";

const PIECE_ICON = { sticky: "sticky", frames: "frame", table: "table", card: "card" };
export const STATE = { draft: "черновик", check: "ждёт проверки", on: "на полке", off: "снят" };

function templateFace(template) {
  const picture = previewPicture(template.preview || []);
  if (!template.cover) {
    return picture;
  }
  const cover = coverNode(template.cover);
  cover.addEventListener("error", () => cover.replaceWith(picture));
  return cover;
}

const numbers = template => [template.author_name, template.uses ? `взяли ${template.uses}` : "",
  template.likes ? `♥ ${template.likes}` : ""].filter(Boolean).join(" · ");

function templateCard(template, { onTake, onRead }) {
  return element("article", { class: "card shelfcard", "data-shelf": template.id },
    element("button", { type: "button", class: "cardface", "data-template": template.id,
    onclick: event => onTake(template, event.currentTarget) }, templateFace(template),
  element("b", {}, template.featured ? element("i", { class: "best", title: "Лучший" }, "★ ") : null, template.title),
  element("span", { class: "muted" }, template.own ? template.about || "" : template.summary),
  template.own ? element("span", { class: "muted" }, numbers(template), template.state === "on" ? "" : ` · ${STATE[template.state]}`)
    : null),
  iconButton("about", `Подробно: ${template.title}`, () => onRead(template), { class: "tool cardmenu", "data-action": "template-read" }));
}

// onTake(template, { filled }) does the work; screen = an open board, then small pieces are offered too.
export async function openShelf({ title = "Шаблоны", screen = null, onTake }) {
  const given = { query: "", topic: "", sort: "useful" };
  let isFilled = false;
  const search = element("input", { type: "search", placeholder: "Найти шаблон", "aria-label": "Найти шаблон", oninput: () => {
    clearTimeout(search.timer);
    search.timer = setTimeout(() => {
      given.query = search.value.trim();
      load();
    }, 250);
  } });
  const topics = element("nav", { class: "projects shelftopics", "aria-label": "Темы" });
  const grid = element("div", { class: "grid shelfgrid" });
  const pieces = element("div", { class: "actions", "data-part": "pieces" });
  const close = openDialog(title, element("div", { class: "stack shelf" }, element("div", { class: "searchfilters" }, search,
    choose([["useful", "Сначала полезные"], ["new", "Сначала новые"]], "useful", sort => {
      given.sort = sort;
      load();
    }, { "aria-label": "Порядок", "data-action": "shelf-sort" }), tick("С примером", false, isOn => {
      isFilled = isOn;
    }, { "data-action": "shelf-filled" }), ...collect("shelfParts", () => close())), topics, pieces, grid), { wide: true });
  const take = guarded(async template => {
    await onTake(template, { filled: isFilled && !!(template.own || template.has_example) });
    close();
  });
  async function load() {
    const { templates, pieces: small } = await call("gallery", Object.fromEntries(Object.entries(given).filter(([, value]) => value)));
    topics.replaceChildren(...[["", "Все"], ...Object.entries(TOPICS)].map(([id, name]) => element("button",
      { type: "button", class: "chip", "data-topic": id || "*",
      "aria-pressed": String(given.topic === id), onclick: () => {
        given.topic = id;
        load();
      } }, name)));
    const wanted = given.query.toLowerCase();
    const shown = screen && !given.topic ? small.filter(piece => piece.title.toLowerCase().includes(wanted)) : [];
    pieces.hidden = !shown.length;
    pieces.replaceChildren(...shown.map(piece => element("button", { type: "button", class: "ghost", "data-piece": piece.id,
      onclick: () => {
      close();
      putPiece(screen, piece.id);
    } }, icon(PIECE_ICON[piece.type] || "template", 18), piece.title)));
    grid.replaceChildren(...(templates.length ? templates.map(template => templateCard(template, { onTake: take,
      onRead: entry => openTemplate(entry.id, { onTake: async (chosen, look) => {
        await onTake(chosen, look);
        close();
      } }) })) : [element("p", { class: "muted" }, "Такого шаблона нет.")]));
  }
  await load();
}

export const shelfForBoard = screen => openShelf({ screen, onTake: (template, look) => putTemplate(screen, template, look) });
export const makeBoard = async (template, { filled = false, ...place } = {}) => {
  const { id } = await call("gallery_use", { template: template.id, filled, ...place });
  location.hash = `#/${id}`;
};

// ---------------------------------------------------------------- one template

function saysPart(says, act) {
  const line = say => element("article", { class: "newsline", "data-say": say.id },
    element("b", {}, say.name, say.kind === "report" ? " (жалоба)" : ""), element("p", {}, say.text),
    element("small", { class: "muted" }, timeAgo(say.created)), say.kind === "say" && !say.parent
      ? button("Ответить", "say-reply", () => formDialog("Ответ", [element("textarea",
      { name: "text", rows: 3, required: true, maxlength: 1000, "aria-label": "Ответ" })], "Ответить",
        ({ text }) => act("gallery_say", { text, parent: say.id }))) : null,
    say.may_remove ? iconButton("trash", "Убрать отзыв", guarded(() => act("gallery_say_remove", { say: say.id })),
      { class: "tool small" }) : null);
  const form = element("form", { class: "inline", onsubmit: event => {
    event.preventDefault();
    guarded(() => act("gallery_say", { text: form.text.value }))();
  } }, element("input", { name: "text", required: true, maxlength: 1000, placeholder: "Что получилось с этим шаблоном",
    "aria-label": "Отзыв" }),
  element("button", { type: "submit", class: "ghost" }, "Написать"));
  return element("section", { class: "stack", "data-part": "says" }, element("h3", {}, "Отзывы"),
    ...says.filter(say => !say.parent).flatMap(say => [line(say),
    ...says.filter(answer => answer.parent === say.id).map(answer => element("div", { class: "sayanswer" }, line(answer)))]), form);
}

function authorPart(template, mayCheck, act, onGone) {
  const set = given => guarded(() => act("gallery_set", given), "Сохранено")();
  const line = (name, label, control) => field(label, control({ name, onchange: event => set({ [name]: event.currentTarget.value }) }));
  const states = [["draft", "черновик, вижу я"], ["check", "отправить на проверку"], ["on", "на полке"], ["off", "снят с полки"]];
  const access = [["me", "только я"], ["studio", "вся студия"]];
  const box = element("details", { class: "fold", "data-fold": "template-edit" }, element("summary", {}, "Править"),
    element("div", { class: "stack" },
    line("title", "Название", more => element("input", { ...more, value: template.title, maxlength: 80 })),
    line("about", "Описание", more => element("textarea", { ...more, rows: 3, maxlength: 1200 }, template.about)),
    field("Тема", choose([["", "без темы"], ...Object.entries(TOPICS)], template.topic, topic => set({ topic }),
      { "data-action": "template-topic" })),
    field("Кому", choose(access, template.access, value => set({ access: value }), { "data-action": "template-access" })),
    field("Состояние", choose(states, template.state, state => set({ state }), { "data-action": "template-state" })),
    element("p", { class: "muted" }, "Чтобы поменять содержимое, откройте доску, «Положить на полку» и выберите «вместо этого»."),
    button("Удалить шаблон", "template-remove", () => confirmDialog("Удалить шаблон?", "Доски, которые из него сделали, останутся.",
      "Удалить", async () => {
      await call("gallery_remove", { template: template.id });
      onGone();
    }))));
  call("spaces", {}).then(({ spaces }) => box.querySelector("[data-action=template-access]")
    .append(...spaces.filter(space => space.level).map(space =>
    element("option", { value: space.id, selected: space.id === template.access }, space.title)))).catch(() => {});
  return element("div", { class: "stack" }, box, mayCheck ? tick("Лучший шаблон", template.featured, featured => set({ featured }),
    { "data-action": "template-best" }) : null,
    mayCheck && template.state === "check" ? element("div", { class: "askbox" }, `${template.author_name} просит поставить на полку.`,
      element("div", { class: "actions" },
      element("button", { type: "button", class: "primary", "data-action": "template-accept",
        onclick: () => set({ state: "on", access: "studio" }) }, "На полку"),
      button("Вернуть", "template-return", () => formDialog("Вернуть автору",
        [element("input", { name: "note", maxlength: 300, required: true, "aria-label": "Что поправить",
        placeholder: "Что поправить" })], "Вернуть", ({ note }) => act("gallery_set", { state: "draft", note }))))) : null);
}

export function templatePage(id, { onTake = makeBoard, onGone = () => {}, onTitle = () => {} } = {}) {
  const box = element("div", { class: "stack templatepage", "data-template-page": id }, element("p", { class: "muted" }, "Смотрю…"));
  const show = ({ template, says, may_check: mayCheck = false }) => {
    onTitle(template.title);
    const act = async (operation, given = {}) => show(await call(operation, { template: id, ...given }));
    const address = `${location.href.split(/[?#]/)[0]}#/template/${id}`;
    const take = filled => guarded(() => onTake(template, { filled }));
    box.replaceChildren(...[element("div", { class: "templatelook" }, templateFace(template)), element("h2", {}, template.title),
      element("p", {}, template.about || ""),
      element("p", { class: "muted" }, template.own ? element("a", { href: `#/author/${encodeURIComponent(template.author)}`,
        "data-author": template.author }, template.author_name) : template.author_name,
        template.own ? `, взяли ${template.uses}, ${STATE[template.state]}` : "", template.note ? `. ${template.note}` : ""),
      element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "template-take",
        onclick: event => take(false)(event.currentTarget) }, "Взять"),
        template.has_example ? button("С примером", "template-example", take(true)) : null,
        template.own ? button(`♥ ${template.likes}`, "template-like", guarded(() => act("gallery_like", { on: !template.liked })),
          { "aria-pressed": String(template.liked), "aria-label": "Нравится" }) : null,
        button("Ссылка", "template-link", () => copyText(address, "Ссылка скопирована")),
        template.own ? button("Пожаловаться", "template-report", () => formDialog("Жалоба",
          [element("textarea", { name: "text", rows: 3, required: true, maxlength: 1000, "aria-label": "Что не так",
          placeholder: "Увидит тот, кто отвечает за содержимое" })], "Отправить", async ({ text }) => {
          await act("gallery_say", { text, kind: "report" });
          toast("Жалоба отправлена");
        })) : null),
      template.own && template.may_change ? authorPart(template, mayCheck, act, onGone) : null,
      template.own ? saysPart(says, act) : null].filter(Boolean));
  };
  call("gallery_item", { template: id }).then(show).catch(error => box.replaceChildren(element("p", { class: "problem", role: "alert" },
    error.message),
    element("a", { class: "ghost", href: "#/templates" }, "Вся полка")));
  return box;
}

export function openTemplate(id, { onTake }) {
  const close = openDialog("Шаблон", templatePage(id, { onTake: async (template, look) => {
    await onTake(template, look);
    close();
  }, onGone: () => close() }), { wide: true });
  return close;
}

// ---------------------------------------------------------------- pages of their own address

const pageOf = (page, title, back, content) => {
  const heading = element("h1", {}, title);
  page.root.replaceChildren(element("div", { class: "listpage" }, element("header", { class: "listbar" },
    element("a", { class: "tool", href: back, title: "Назад", "aria-label": "Назад" }, icon("back")), heading),
    element("main", { class: "shelfpage" }, content)));
  return heading;
};

export function openTemplateAddress(page, id) {
  const heading = pageOf(page, "Шаблон", "#/templates", templatePage(id, { onGone: () => {
    location.hash = "#/templates";
  }, onTitle: title => {
    heading.textContent = title;
    document.title = `${title} · Доски`;
  } }));
}

export async function openAuthor(page, author) {
  const { templates } = await call("gallery", { author, sort: "new" });
  const total = name => templates.reduce((sum, template) => sum + template[name], 0);
  pageOf(page, templates[0]?.author_name || "Автор", "#/templates", element("div", { class: "stack" },
    element("p", { class: "muted", "data-part": "author" }, templates.length
    ? `${many(templates.length, "шаблон", "шаблона", "шаблонов")}, взяли ${total("uses")}, нравится ${total("likes")}`
      : "Открытых вам шаблонов нет."),
  element("div", { class: "grid shelfgrid" }, templates.map(template => templateCard(template, { onTake: entry => {
    location.hash = `#/template/${entry.id}`;
  }, onRead: entry => {
    location.hash = `#/template/${entry.id}`;
  } })))));
}
