// Blocks that show something else than their words: diagrams, formulas, sites, films, sound, files, buttons, cards of the tracker.
import { drawAsk, drawRecord } from "./ai_blocks.js";
import { drawDiagramBlock, drawFormula } from "./diagramview.js";
import { button, icon, make } from "./dom.js";
import { bodyOf, drawFile, drawFilm, drawGallery, emptyBox as empty, fileOf } from "./mediaview.js";
import { drawMath } from "./math.js";
import { isWebAddress, itemAddress, pageAddress } from "./render.js";
import { drawCustom } from "./customblock.js";
import { drawMeeting } from "./meeting.js";
import { drawBookmark, drawEmbed, frameAddress, SITE_NAMES } from "./siteview.js";

export { bodyOf, openPicture } from "./mediaview.js";
export { frameAddress, SITE_NAMES } from "./siteview.js";


function drawContents(row, host) {
  const entries = host.outline().filter(entry => entry.text);
  const top = Math.min(6, ...entries.map(entry => entry.level));
  return make("nav", { class: "toc", "aria-label": "Содержание" }, entries.length ? entries.map(entry => {
    const link = make("a", { href: pageAddress(host.context.path, entry.anchor), text: entry.text });
    link.style.paddingInlineStart = `${(entry.level - top) * 20}px`;
    return link;
  }) : make("p", { class: "soft", text: "На странице пока нет заголовков" }));
}

const drawCrumbs = (row, host) => make("nav", { class: "crumb-line", "aria-label": "Где эта страница" },
  host.crumbs().flatMap(({ title, address }, index) =>
  [index ? make("i", { text: "/" }) : null, address ? make("a", { href: address, text: title }) : make("span", { text: title })]));

const pageRow = page => make("a", { class: "page-row", href: pageAddress(page.path) },
  page.icon ? make("span", { class: "page-icon", text: page.icon })
  : icon("page"), make("span", { text: page.title }));

function drawSubpages(row, host) {
  const pages = host.children();
  return make("div", { class: "page-rows" }, pages.length ? pages.map(pageRow)
    : make("p", { class: "soft", text: "Вложенных страниц пока нет" }));
}

function drawMedia(row, host) {
  const { plain: [target = ""] } = bodyOf(row);
  const isVideo = row.name === "video";
  if (isVideo && frameAddress(target)) {
    return drawEmbed(row, host);
  }
  const id = fileOf(target, host.context);
  if (id) {
    return drawFilm(row, host, id);
  }
  return isWebAddress(target) ? drawBookmark(row, host) : empty(isVideo ? "video" : "audio", target
    ? `Файла нет в вики: ${target}` : "Выберите файл");
}

function drawButton(row, host) {
  const { pairs, actions } = bodyOf(row);
  const press = button(pairs.label || "Кнопка", async () => {
    press.disabled = true;
    try {
      await host.runActions(row, actions);
    } finally {
      press.disabled = false;
    }
  }, { class: "quiet page-button", data: { role: "page-button" }, disabled: !host.canEdit() });
  return press;
}

function drawItems(row, host) {
  const codes = bodyOf(row).plain.join(" ").match(/[A-Z]-\d+(?:\.\d+)?/g) || [];
  return codes.length ? make("div", { class: "page-rows" }, codes.map(code => {
    const status = make("span", { class: "chip back-gray", text: "…" });
    const title = make("span", { class: "item-title", text: "" });
    host.readItem(code).then(found => {
      title.textContent = found ? found.title : "Запись не открылась";
      status.textContent = found ? found.status_label : "нет связи";
      status.className = `chip back-${found?.colour || "gray"}`;
    });
    return make("a", { class: "page-row item-row", href: itemAddress(code) }, make("b", { class: "item-code", text: code }), title, status);
  })) : empty("check", "Номер записи не указан");
}

function drawBoard(row, host) {
  const { plain: [reference = ""], pairs } = bodyOf(row);
  const id = reference.match(/b_[0-9a-f]{12}/)?.[0];
  return id ? make("a", { class: "bookmark", href: `${host.boardsPage}#/${id}` }, make("b", {}, icon("board"), pairs.title || "Доска"),
    make("small", { text: "Открыть доску" })) : empty("board", "Доска не выбрана");
}

function drawSynced(row, host) {
  const reference = row.value.match(/\[\[([^\]#]+\.md)#([^\]|]+)/);
  if (!reference) {
    return empty("sync", "Общий блок не выбран");
  }
  return host.drawSynced(row, reference[1], reference[2]);
}

const DRAWN = { mermaid: drawDiagramBlock, math: drawFormula, toc: drawContents, breadcrumb: drawCrumbs, subpages: drawSubpages,
  embed: drawEmbed,
  bookmark: drawBookmark, video: drawMedia, audio: drawMedia, file: drawFile, gallery: drawGallery, button: drawButton, item: drawItems,
  board: drawBoard, synced: drawSynced, custom: drawCustom, meeting: drawMeeting, ask: drawAsk, record: drawRecord };
// These change with the page around them and have no words of their own.
export const LIVE_WIDGETS = ["toc", "breadcrumb", "subpages"];
export const canEditWidget = row => !LIVE_WIDGETS.includes(row.name);
export const renderWidget = (row, host) => DRAWN[row.name](row, host);

const HINTS = { ask: "Просьба Мурке. Ниже строки --- стоит её ответ", record: "sound: номер записи встречи", mermaid: "Язык Mermaid: flowchart, sequenceDiagram, pie, gantt, classDiagram, stateDiagram, erDiagram, mindmap, gitGraph",
  math: "Язык TeX: \\frac{a}{b}, \\sqrt{x}, x^2, \\sum_{i=1}^{n}, \\begin{cases}…, химия \\ce{2H2 + O2 -> 2H2O}",
  embed: `Адрес страницы. Открываются: ${SITE_NAMES}. Строка height: 400 задаёт высоту.`, bookmark: "Адрес сайта, ниже title: и text:",
  button: "label: Название\ndo insert текст / do add Таблица: Колонка=значение / do open [[Страница.md]] / do ticket task: Заголовок",
  item: "Номера записей трекера: B-12, T-5", board: "Номер доски b_…, ниже title:", synced: "[[Страница.md#номер]]",
  gallery: "По одной картинке в строке: ![подпись](images/имя.png)", video: "Путь файла или адрес YouTube, Vimeo", audio: "Путь файла",
  file: "[Название](files/имя.pdf)" };

// The words of a block beside its picture: what is typed is drawn at once.
export function editWidget(row, host, { onChange, onDone }) {
  const preview = make("div", { class: "widget-preview" }, renderWidget(row, host));
  const area = make("textarea", { class: "raw small", "aria-label": "Текст блока", spellcheck: "false" });
  area.value = row.value;
  let timer = 0;
  area.addEventListener("input", () => {
    onChange(area.value);
    clearTimeout(timer);
    timer = setTimeout(() => preview.replaceChildren(renderWidget(row, host)), 250);
  });
  area.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      onDone();
    }
  });
  return { area, element: make("div", { class: "widget-edit" }, preview, area,
    make("div", { class: "widget-edit-foot" }, make("small", { text: HINTS[row.name] || "" }),
    button("Готово", onDone, { class: "primary small", data: { role: "widget-done" } }))) };
}

export const drawInlineMath = nodes => nodes.forEach(node => node.replaceChildren(drawMath(node.dataset.tex)));
