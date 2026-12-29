// The gallery of templates (spec WK-06): sections, search, how often one was taken and what people think of it; a page of a template with
// its
// text to read before it is taken.
import { call } from "./api.js";
import { button, icon, iconButton, make, timeText, toast } from "./dom.js";
import { drawReader } from "./readonly.js";
import { pageAddress } from "./render.js";
import { put, soft } from "./screens.js";
import { drawCrumbs } from "./side.js";
import { drawSign, pathPicture } from "./signview.js";
import { actions, folderTitle, go, parts, problemText } from "./state.js";
import { COLOURS } from "./table.js";

const STARS = [1, 2, 3, 4, 5];
const LANGUAGES = { ru: "русский", en: "английский" };
const addressOf = template => `#/templates/${encodeURIComponent(template.id)}`;
const isOwn = template => template.id.includes("/");
const nameOf = template => make("b", {}, template.icon ? [drawSign(template.icon, template.id), " "] : null, template.title);
const usedWords = ({ used, stars, voices }) =>
  [used ? `брали: ${used}` : "", voices ? `оценка ${String(stars).replace(".", ",")}` : ""].filter(Boolean).join(" · ");
const take = (template, language) => actions.newPage(template.folder || "StudioDocs", template.id, language);

function drawPicture(template) {
  const isPicture = template.picture && !COLOURS.includes(template.picture);
  return make("div",
    { class: `template-picture ${COLOURS.includes(template.picture) ? `back-${template.picture}` : ""}`, "aria-hidden": "true" },
    isPicture ? pathPicture(template.picture, template.id) : template.icon ? drawSign(template.icon, template.id) : icon("page"));
}

export async function openGallery(id, isCurrent) {
  const { templates } = await call("template_gallery", {});
  if (!isCurrent()) {
    return;
  }
  if (id) {
    await openTemplate(templates.find(entry => entry.id === id), isCurrent);
    return;
  }
  document.title = "Шаблоны";
  drawCrumbs("", "Шаблоны");
  let query = "";
  let chosen = "";
  const list = make("div", { class: "cards" });
  const sections = ["", ...new Set(templates.map(template => template.section))];
  const tabs = make("div", { class: "screen-tabs", role: "toolbar", "aria-label": "Разделы" });
  const card = template => make("div", { class: "page-card is-template", data: { template: template.id } },
    make("a", { class: "template-link", href: addressOf(template) }, drawPicture(template), nameOf(template)),
    make("small",
      { text: template.about
        || (template.folder ? `для «${folderTitle(template.folder)}»` : isOwn(template) ? "шаблон студии" : "готовый") }),
    make("small", { class: "template-used", text: usedWords(template) }),
    make("div", { class: "actions" }, button("Создать страницу", () => take(template), { class: "quiet small", icon: "plus" })));
  const draw = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = templates.filter(template => (!chosen || template.section === chosen)
      && words.every(word => `${template.title} ${template.about} ${template.section}`.toLowerCase().includes(word)));
    tabs.replaceChildren(
      ...sections.map(name =>
        make("button", { type: "button", "aria-pressed": String(name === chosen), data: { section: name || "all" }, onclick: () => {
      chosen = name;
      draw();
    } }, name || "Все")));
    list.replaceChildren(...(found.length ? found.map(card) : [soft("Такого шаблона нет.")]));
  };
  const field = make("input", { type: "search", "aria-label": "Найти шаблон", placeholder: "Найти шаблон", oninput: () => {
    query = field.value.trim();
    draw();
  } });
  put(make("h1", { text: "Шаблоны" }), soft("Свой шаблон для всех: откройте любую страницу, «Ещё», «Сохранить как шаблон»."),
    make("div", { class: "library-tools" }, field), tabs, list);
  draw();
}

function drawStars(template) {
  const box = make("div", { class: "stars", role: "group", "aria-label": "Ваша оценка" });
  const draw = now => box.replaceChildren(make("span", { class: "soft", text: "Ваша оценка" }),
    ...STARS.map(number => iconButton("star", `Оценка ${number}`, async () => {
    try {
      const next = await call("template_star", { template: template.id, stars: now.mine === number ? 0 : number });
      Object.assign(template, next);
      draw(next);
    } catch (error) {
      toast(problemText(error));
    }
  }, { class: number <= now.mine ? "is-on" : "", "aria-pressed": String(number === now.mine), data: { stars: number } })),
    make("span", { class: "soft", data: { role: "template-used" }, text: usedWords(now) }));
  draw(template);
  return box;
}

async function openTemplate(template, isCurrent, language = template?.languages[0]) {
  if (!template) {
    throw Object.assign(new Error("Такого шаблона больше нет"), { status: 404 });
  }
  const [{ text }, page] = await Promise.all([call("template_text", { template: template.id, title: template.title, language }), isOwn(template)
    ? call("open", { path: template.id }) : {}]);
  if (!isCurrent()) {
    return;
  }
  document.title = template.title;
  drawCrumbs("", template.title);
  const other = template.languages.find(entry => entry !== language);
  const facts = [template.section, isOwn(template)
    ? `шаблон студии${template.author ? `, ${template.author}, ${timeText(template.updated)}` : ""}` : "готовый",
    template.languages.length > 1 ? `на двух языках, сейчас ${LANGUAGES[language]}` : LANGUAGES[language] || ""].filter(Boolean)
    .join(" · ");
  parts.view.replaceChildren(make("div", { class: "page template-page" },
    make("div", { class: "page-main" }, make("header", { class: "template-head" }, make("h1", {}, nameOf(template)),
    make("p", { text: template.about || "Описания у шаблона нет." }), soft(facts),
    make("div", { class: "actions" },
      button("Взять шаблон", () => take(template, language), { class: "primary", icon: "plus", data: { role: "take" } }),
      other ? button(other === "en" ? "Английский текст" : "Русский текст", () => openTemplate(template, isCurrent, other),
        { class: "quiet", icon: "globe", data: { role: "other-language" } }) : null,
      isOwn(template) ? button("Изменить", () => go(pageAddress(template.id)), { class: "quiet", icon: "edit" }) : null,
      make("a", { class: "quiet", href: "#/templates", text: "Все шаблоны" })),
    drawStars(template)),
    make("div", { class: "template-view", "aria-label": "Что внутри", role: "region" },
      drawReader(text.replace(/^---\n[\s\S]*?\n---\n/, ""), `${isOwn(template) ? template.id : "StudioDocs/Template.md"}`,
        { images: page.images || {}, links: page.links || {} }).root))));
}
