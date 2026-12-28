// Blocks that show something else than their words: diagrams, formulas, sites, films, sound, files, buttons, cards of the tracker.
import { fileAddress } from "./api.js";
import { button, icon, make, openDialog } from "./dom.js";
import { inlineTokens, resolveTarget, widgetBody } from "./markdown.js";
import { drawMath } from "./math.js";
import { drawDiagram } from "./mermaid.js";
import { isWebAddress, itemAddress, pageAddress, pictureOf } from "./render.js";

// Only these sites may open inside a page, in a closed frame and only after a press. The same list stands in index.html (frame-src).
const SITES = [
  [/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/, id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  [/^https:\/\/youtu\.be\/([\w-]{6,})/, id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  [/^https:\/\/(?:www\.)?youtube\.com\/shorts\/([\w-]{6,})/, id => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`],
  [/^https:\/\/vimeo\.com\/(\d+)/, id => `https://player.vimeo.com/video/${id}`],
  [/^(https:\/\/(?:www\.)?figma\.com\/(?:file|design|proto|board)\/.+)$/,
    url => `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`],
  [/^(https:\/\/docs\.google\.com\/(?:document|spreadsheets|presentation|forms)\/d\/[\w/-]+?)(?:\/(?:edit|view|preview|viewform).*)?$/,
    url => `${url}/preview`],
  [/^(https:\/\/drive\.google\.com\/file\/d\/[\w-]+)/, url => `${url}/preview`],
  [/^https:\/\/www\.loom\.com\/share\/(\w+)/, id => `https://www.loom.com/embed/${id}`],
  [/^https:\/\/sketchfab\.com\/3d-models\/(?:[\w-]+-)?(\w{32})/, id => `https://sketchfab.com/models/${id}/embed`],
  [/^https:\/\/open\.spotify\.com\/(track|album|playlist|episode)\/(\w+)/, (kind, id) => `https://open.spotify.com/embed/${kind}/${id}`],
  [/^https:\/\/codepen\.io\/([\w-]+)\/pen\/(\w+)/, (who, id) => `https://codepen.io/${who}/embed/${id}?default-tab=result`],
  [/^(https:\/\/www\.google\.com\/maps\/embed\?.+)$/, url => url],
];
export const SITE_NAMES = "YouTube, Vimeo, Figma, Google Документы, Google Диск, Loom, Sketchfab, Spotify, CodePen, Google Карты";

export function frameAddress(url) {
  for (const [rule, write] of SITES) {
    const match = url.match(rule);
    if (match) {
      return write(...match.slice(1));
    }
  }
  return "";
}

export const bodyOf = row => widgetBody(`\`\`\`x\n${row.value}\n\`\`\``);
const hostName = url => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url);
const empty = (iconName, text) => make("div", { class: "widget-empty" }, icon(iconName), make("span", { text }));
const caption = text => (text ? make("figcaption", { text }) : null);

function drawDiagramBlock(row) {
  try {
    const { svg, unknown } = drawDiagram(row.value);
    return make("div", { class: "diagram-box" }, svg, unknown.length
      ? make("p", { class: "problem", text: `Не понял строку: ${unknown[0]}` }) : null);
  } catch (error) {
    return make("div", { class: "diagram-box" }, make("pre", { text: row.value }), make("p", { class: "soft", text: error.message }));
  }
}

const drawFormula = row => (row.value.trim() ? make("div", { class: "math-box" }, drawMath(row.value, true))
  : empty("math", "Пустая формула"));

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

// A site opens only after a press: until then nobody outside knows that the page was read.
function drawEmbed(row) {
  const { plain: [url = ""], pairs } = bodyOf(row);
  const address = frameAddress(url);
  const box = make("figure", { class: "embed" });
  const height = Math.min(1200, Math.max(120, Number(pairs.height) || 380));
  const open = () => {
    const frame = make("iframe", { src: address, title: pairs.title || hostName(url), allowfullscreen: true, loading: "lazy",
      sandbox: "allow-scripts allow-same-origin allow-popups allow-forms allow-presentation",
      referrerpolicy: "strict-origin-when-cross-origin" });
    frame.style.height = `${height}px`;
    box.replaceChildren(...[frame, caption(pairs.caption)].filter(Boolean));
  };
  if (!url) {
    return empty("frame", "Вставьте адрес сайта");
  }
  box.append(...[address ? make("button", { type: "button", class: "embed-cover", onclick: open }, icon("play"),
    make("b", { text: pairs.title || hostName(url) }), make("small", { text: `Нажмите, чтобы открыть ${hostName(url)}` }))
    : make("a", { class: "embed-cover", href: isWebAddress(url) ? url : null, target: "_blank", rel: "noopener noreferrer" }, icon("frame"),
      make("b", { text: hostName(url) }), make("small", { text: "Этот сайт внутри страницы не открывается, только в новой вкладке" })),
  caption(pairs.caption)].filter(Boolean));
  return box;
}

function drawBookmark(row) {
  const { plain: [url = ""], pairs } = bodyOf(row);
  return isWebAddress(url) ? make("a", { class: "bookmark", href: url, target: "_blank", rel: "noopener noreferrer" },
    make("b", { text: pairs.title || hostName(url) }), pairs.text ? make("span", { text: pairs.text }) : null,
    make("small", { text: hostName(url) }))
    : empty("bookmark", "Вставьте адрес сайта");
}

function fileOf(target, context) {
  const resolved = resolveTarget(target.replace(/^!?\[[^\]]*\]\((.*)\)$/, "$1"), context.path);
  return resolved && context.images?.[resolved.path.toLowerCase()];
}

function drawMedia(row, host) {
  const { plain: [target = ""], pairs } = bodyOf(row);
  const isVideo = row.name === "video";
  if (isVideo && frameAddress(target)) {
    return drawEmbed(row);
  }
  const id = fileOf(target, host.context);
  if (!id) {
    return isWebAddress(target) ? drawBookmark(row) : empty(isVideo ? "video" : "audio",
      target ? `Файла нет в вики: ${target}` : "Выберите файл");
  }
  const player = make(isVideo ? "video" : "audio", { controls: true, preload: "metadata" });
  fileAddress(id).then(address => {
    player.src = address;
  }).catch(() => player.replaceWith(empty("warning", "Файл не загрузился")));
  return make("figure", { class: "media" }, player, caption(pairs.caption));
}

function drawFile(row, host) {
  const { plain: [target = ""], pairs } = bodyOf(row);
  const link = target.match(/^\[([^\]]*)\]\(<?(.*?)>?\)$/);
  const name = pairs.title || link?.[1] || decodeURIComponent((link?.[2] || target).split("/").pop() || "");
  const id = fileOf(target, host.context);
  return id ? make("button", { type: "button", class: "file-row", onclick: () => host.saveFile(id, name) }, icon("file"),
    make("b", { text: name }),
    make("small", { text: "Скачать" })) : empty("file", target ? `Файла нет в вики: ${name}` : "Выберите файл");
}

export function openPicture(target, alt, context) {
  const body = make("div", { class: "dialog-body picture-window" }, pictureOf(target, alt, context));
  openDialog(alt || "Картинка", body, { wide: true });
}

function drawGallery(row, host) {
  const pictures = bodyOf(row).lines.flatMap(line => inlineTokens(line.trim())).filter(token => token.kind === "image");
  return pictures.length ? make("div", { class: "picture-grid" },
    pictures.map(token => make("button", { type: "button", "aria-label": token.alt || "Картинка",
    onclick: () => openPicture(token.target, token.alt, host.context) }, pictureOf(token.target, token.alt, host.context))))
    : empty("image", "Картинок пока нет");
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
  const holder = make("div", { class: "synced-content" }, make("p", { class: "soft", text: "Загружаю общий блок…" }));
  host.readSynced(reference[1], reference[2]).then(({ nodes, page }) => {
    holder.replaceChildren(...nodes, make("a", { class: "synced-note", href: pageAddress(page.path),
      text: `Общий блок со страницы «${page.title}»` }));
  }).catch(error => holder.replaceChildren(empty("sync", error.message)));
  return holder;
}

const DRAWN = { mermaid: drawDiagramBlock, math: drawFormula, toc: drawContents, breadcrumb: drawCrumbs, subpages: drawSubpages,
  embed: drawEmbed,
  bookmark: drawBookmark, video: drawMedia, audio: drawMedia, file: drawFile, gallery: drawGallery, button: drawButton, item: drawItems,
  board: drawBoard, synced: drawSynced };
// These change with the page around them and have no words of their own.
export const LIVE_WIDGETS = ["toc", "breadcrumb", "subpages"];
export const canEditWidget = row => !LIVE_WIDGETS.includes(row.name);
export const renderWidget = (row, host) => DRAWN[row.name](row, host);

const HINTS = { mermaid: "Язык Mermaid: flowchart, sequenceDiagram, pie", math: "Язык TeX: \\frac{a}{b}, \\sqrt{x}, x^2, \\sum_{i=1}^{n}",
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
