// Block "gallery" on the page (spec BD-03 §8a): the shelf over an open board, an own template from a board or a part of it, addresses.
import { call, isGuest } from "./api.mjs";
import { idsInFrames } from "./shared/frames.mjs";
import { ticksOfBoard } from "./closed_ticks.mjs";
import { element, field, formDialog } from "./dom.mjs";
import { choose, guarded } from "./page_parts.mjs";
import { preferences } from "./preferences.mjs";
import { putTemplate } from "./put_template.mjs";
import { openAuthor, openShelf, openTemplateAddress, makeBoard } from "./shelf.mjs";
import { section, switchRow } from "./settings_window.mjs";
import { TOPICS } from "./shared/template_shelf.mjs";
import { listTemplates } from "./shared/templates.mjs";

const OFFERED = ["brainstorm", "one_page", "core_loop", "retro", "screen_flow"];

// chosen: only these things and what they carry; empty = the whole board.
async function openPublish(screen, chosen = []) {
  const { boardId, store } = screen;
  const [{ templates, may_share: mayShare }, { spaces }] = await Promise.all([call("gallery",
    { author: store.me.person || store.me.id || "me" }), call("spaces", {})]);
  const pictures = [...store.objects.values()].filter(object => object.type === "picture" && object.file).slice(0, 30);
  const mine = templates.filter(template => template.may_change);
  const [first] = chosen;
  const inside = chosen.length ? idsInFrames(chosen.map(object => object.id), [...store.objects.values()]) : null;
  const ticks = ticksOfBoard(inside ? new Map([...store.objects].filter(([id]) => inside.has(id) || chosen.some(object => object.id === id)))
    : store.objects);
  formDialog(chosen.length ? "Шаблон из выбранного" : "Положить на полку", [
    mine.length ? field("Что сделать", choose([["", "Новый шаблон"], ...mine.map(template => [template.id,
      `Вместо «${template.title}»`])], "", id => {
      // Instead of an old one: its words stay unless they are changed here.
      const { elements } = document.querySelector(".dialog form");
      const known = mine.find(template => template.id === id);
      known && ["title", "about", "topic", "access"].forEach(name => {
        elements[name].value = known[name] || "";
      });
    }, { name: "template" })) : null,
    field("Название", element("input", { name: "title", maxlength: 80, value: chosen.length === 1 && first.text ? first.text.slice(0, 80)
      : store.board.title, required: true, autocomplete: "off" })),
    field("Для чего", element("textarea", { name: "about", rows: 2, maxlength: 1200 })),
    field("Тема", choose([["", "без темы"], ...Object.entries(TOPICS)], "", () => {}, { name: "topic" })),
    field("Кому", choose([["me", "только я"], ...spaces.filter(space => ["edit", "content",
      "manage"].includes(space.level)).map(space => [space.id, space.title]), ["studio", "вся студия"]],
      "me", () => {}, { name: "access" })),
    pictures.length ? field("Обложка", choose([["", "сама доска"], ...pictures.map((picture, index) => [picture.file,
      picture.alt || picture.name || `картинка ${index + 1}`])], "", () => {}, { name: "cover" })) : null,
    field("Когда", choose([...(mayShare ? [["on", "сразу на полку"]] : []), ["check", "после проверки"], ["draft", "черновик"]],
      mayShare ? "on" : "check", () => {}, { name: "state" })),
    element("p", { class: "muted" }, "Возьмётся то, что на доске сейчас. Комментарии, голоса и имена не войдут."),
    ticks.node,
  ].filter(Boolean), "Сохранить", async ({ template = "", cover = "", ...given }) => {
    const { template: made } = await call("gallery_publish", { board: boardId, ...given, ...(template ? { template } : {}),
      ...(cover ? { cover } : {}), closed: ticks.opened(),
      ...(chosen.length ? { objects: chosen.map(object => object.id) } : {}) });
    location.hash = `#/template/${made.id}`;
  });
}

// On an empty board: a few templates at once, the whole shelf one press away.
function emptyBoard(screen) {
  if (!screen.store.canEdit || isGuest() || !preferences.get("offersTemplates")) {
    return [];
  }
  const known = listTemplates();
  const offered = OFFERED.map(id => known.find(template => template.id === id)).filter(Boolean).slice(0, 4);
  const box = element("div", { class: "startshelf", "data-part": "start-shelf" },
    element("div", { class: "startcards" }, offered.map(template => element("button", { type: "button", class: "template",
    "data-start": template.id, onclick: event => guarded(() => putTemplate(screen, template))(event.currentTarget) },
      element("b", {}, template.title), element("span", { class: "muted" }, template.summary)))),
  element("label", { class: "check muted" }, element("input", { type: "checkbox", "data-action": "start-never", onchange: () => {
    preferences.set("offersTemplates", false);
    box.remove();
  } }), "Больше не предлагать"));
  return [box];
}

export const galleryBlock = {
  name: "gallery",
  routes: [
    { pattern: /^#\/templates$/, open: (_, page) => {
      page.showState("Полка шаблонов", "Возьмите готовое: откроется новая доска.", page.toList());
      return openShelf({ title: "Полка шаблонов", onTake: makeBoard });
    } },
    { pattern: /^#\/template\/([a-z0-9_]{2,40})$/, open: ([, id], page) => openTemplateAddress(page, id) },
    { pattern: /^#\/author\/([^/]{1,200})$/, open: ([, author], page) => openAuthor(page, decodeURIComponent(author)) },
  ],
  emptyBoard,
  settings: () => (isGuest() ? [] : [section("templates", "Шаблоны", [switchRow("offersTemplates",
    "Предлагать шаблоны на пустой доске")])]),
  boardMenu: screen => (isGuest() || !screen.store.objects.size || screen.store.may.copy === false ? []
    : [{ name: "publish", icon: "template", label: "Положить на полку шаблонов",
    run: guarded(() => openPublish(screen)) }]),
  objectMenu: (screen, chosen) => (isGuest() || !chosen.length || screen.store.may.copy === false ? []
    : [{ name: "publish-part", icon: "template", label: "Сделать шаблоном выбранное",
    run: guarded(() => openPublish(screen, chosen)) }]),
};
