// One row of the document as page elements, the same for reading and for editing: only the words become typable.
// row.element is the whole block, row.words the place for typing, row.holder the place for the blocks inside.
import { button, icon, iconButton, make, openMenu } from "./dom.js";
import { codeNodes, LANGUAGE_LIST } from "./highlight.js";
import { inlineTokens, parseBlocks, plainText, splitLines, bare } from "./markdown.js";
import { PAGE_PROPS } from "./props.js";
import { pictureOf, renderWords } from "./render.js";
import { CALLOUT_ICONS, GRID_KINDS, isNumbered, TONES } from "./rows.js";
import { createTable } from "./tableview.js";
import { openPicture, renderWidget } from "./widgets.js";

const PLACEHOLDERS = { heading: "Заголовок", item: "Пункт", quote: "Цитата", callout: "Текст выноски", open: "Название" };
const PARAGRAPH_HINT = "Пишите или нажмите / для меню";
const colourClass = colour => (colour ? (colour.endsWith("_bg") ? `back-${colour.slice(0, -3)}` : `ink-${colour}`) : "");

// A paragraph that is one picture is shown as a picture block.
export function pictureIn(row) {
  if (row.kind !== "paragraph" || !row.value.startsWith("![")) {
    return null;
  }
  const tokens = inlineTokens(row.value.trim());
  return tokens.length === 1 && tokens[0].kind === "image" ? tokens[0] : null;
}

export const hasWords = row => ["paragraph", "heading", "item", "quote", "callout"].includes(row.kind) && !pictureIn(row)
  || (row.kind === "open" && row.name === "toggle") || (row.kind === "code");

function wordsElement(tag, row, view, options = {}) {
  const words = make(tag, { ...options, class: `words ${options.class || ""}`, spellcheck: "true" });
  if (view.canEdit()) {
    words.contentEditable = "true";
    words.dataset.hint = row.kind === "paragraph" ? PARAGRAPH_HINT : PLACEHOLDERS[row.kind] || "";
  }
  row.words = words;
  fillWords(row, view);
  return words;
}

export function fillWords(row, view) {
  if (row.kind === "code") {
    row.words.replaceChildren(...codeNodes(row.value, row.info.split(/\s/)[0] || ""),
      ...(row.value.endsWith("\n") || !row.value ? ["\n"] : []));
  } else {
    row.words.replaceChildren(...renderWords(row.value, view.context()));
  }
  row.words.classList.toggle("is-empty", !row.value.trim());
  row.written = null;
}

// ---------------- kinds ----------------
function drawItem(row, view) {
  const text = wordsElement("div", row, view, { class: "item-text" });
  let mark;
  if (row.checked !== null) {
    const box = make("input", { type: "checkbox", checked: row.checked, disabled: !view.canEdit(),
      "aria-label": plainText(inlineTokens(row.value)).trim() || "Галочка" });
    box.addEventListener("change", () => view.tick(row, box.checked));
    mark = make("label", { class: "tick", contenteditable: "false" }, box);
  } else {
    mark = make("span", { class: isNumbered(row) ? "number" : "bullet", text: isNumbered(row) ? row.marker : "" });
  }
  const item = make("div", { class: `item ${row.checked ? "is-done" : ""}` }, mark, text);
  item.style.marginInlineStart = `${Math.min(row.indent.replace(/\t/g, "    ").length, 24) * 0.75}em`;
  return item;
}

function drawCallout(row, view) {
  const tone = Object.hasOwn(TONES, row.tone) ? row.tone : "note";
  const mark = make(view.canEdit() ? "button" : "span", { class: "callout-icon", type: view.canEdit() ? "button" : null, title: TONES[tone],
    "aria-label": `Выноска «${TONES[tone]}»`, onclick: view.canEdit() ? event => view.calloutMenu(row, event.currentTarget) : null,
    text: row.icon || CALLOUT_ICONS[tone] });
  return make("div", { class: `callout tone-${tone}` }, mark, wordsElement("div", row, view));
}

function drawCode(row, view) {
  const [language = ""] = row.info.split(/\s/);
  const isWrapped = /\bwrap\b/.test(row.info);
  const setInfo = (name, wrap) => view.change(row, { info: `${name}${wrap ? " wrap" : ""}`.trim() }, { isRedrawn: true });
  const name = view.canEdit() && !row.isIndented ? make("button",
    { type: "button", class: "quiet-link", text: language || "язык", "aria-label": "Язык кода",
    onclick: event => openMenu(event.currentTarget, LANGUAGE_LIST.map(entry => ({ label: entry, isActive: entry === language,
      run: () => setInfo(entry, isWrapped) })), { label: "Язык кода" }) }) : make("span", { text: language });
  const head = make("div", { class: "code-head" }, name, make("span", { class: "code-tools" },
    view.canEdit() && !row.isIndented ? button(isWrapped ? "Не переносить" : "Переносить", () => setInfo(language, !isWrapped)) : null,
    button("Копировать", () => view.copy(row.value, "Код скопирован"))));
  const code = wordsElement("code", row, view);
  if (view.canEdit()) {
    code.contentEditable = "plaintext-only";
    code.spellcheck = false;
  }
  return make("div", { class: `code ${isWrapped ? "is-wrapped" : ""}` }, head, make("pre", {}, code));
}

function drawPicture(row, view, token) {
  const { width, align, caption } = row.attributes;
  const picture = pictureOf(token.target, token.alt, view.context());
  const frame = make("div", { class: "picture-frame" }, picture);
  if (width) {
    frame.style.width = `${Math.min(100, Number(width))}%`;
  }
  picture.addEventListener("click", event => {
    if (picture.nodeName === "IMG" || event.target.closest("img")) {
      openPicture(token.target, token.alt, view.context());
    }
  });
  if (view.canEdit()) {
    const set = change => view.change(row, { attributes: { ...row.attributes, ...change } }, { isRedrawn: true });
    frame.append(make("div", { class: "picture-tools" },
      iconButton("text", "Подпись", () => view.captionDialog(row, token)),
      iconButton("columns", "Место и ширина", event => openMenu(event.currentTarget, [
        ...[["left", "Слева"], ["center", "По центру"], ["right", "Справа"]]
        .map(([value, label]) => ({ label, isActive: (align || "left") === value,
          run: () => set({ align: value === "left" ? "" : value }) })),
        ...[25, 50, 75, 100].map(value => ({ label: `Ширина ${value} %`, isActive: Number(width || 100) === value,
          run: () => set({ width: value === 100 ? "" : String(value) }) })),
      ], { label: "Картинка" }))), makeGrip(frame, view, value => set({ width: value >= 98 ? "" : String(value) })));
  }
  return make("figure", { class: `picture at-${align || "left"}` }, frame, caption ? make("figcaption", { text: token.alt }) : null);
}

function makeGrip(frame, view, onDone) {
  const grip = make("div", { class: "picture-grip", title: "Потяните, чтобы изменить ширину" });
  grip.addEventListener("pointerdown", start => {
    start.preventDefault();
    start.stopPropagation();
    grip.setPointerCapture(start.pointerId);
    const whole = frame.parentElement.getBoundingClientRect().width;
    const from = frame.getBoundingClientRect().width;
    let share = Math.round(from / whole * 100);
    grip.onpointermove = event => {
      share = Math.round(Math.min(100, Math.max(10, (from + event.clientX - start.clientX) / whole * 100)));
      frame.style.width = `${share}%`;
    };
    grip.onpointerup = () => {
      grip.onpointermove = null;
      onDone(share);
    };
  });
  return grip;
}

function drawFrontMatter(row) {
  const pairs = [];
  for (const line of splitLines(row.value).map(bare).slice(1, -1)) {
    const match = line.match(/^([\p{L}\w-]+):[ \t]*(.*)$/u);
    if (match) {
      pairs.push([match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]);
    } else if (pairs.length) {
      pairs[pairs.length - 1][1] += `${pairs[pairs.length - 1][1] ? "\n" : ""}${line.trim()}`;
    }
  }
  // The look of the page (icon, width, lock) is shown by its head, here stand the other lines.
  const own = pairs.filter(([name]) => !PAGE_PROPS.includes(name));
  return !own.length ? null : make("details", { class: "properties" }, make("summary", { text: `Свойства документа: ${own.length}` }),
    make("dl", {}, own.flatMap(([name, value]) => [make("dt", { text: name }), make("dd", { text: value || "—" })])));
}

function drawGrid(row, view) {
  const [block = { kind: row.kind, raw: row.raw }] = parseBlocks(row.raw.replace(/\r\n/g, "\n"));
  return createTable(block, view.tableOptions(row));
}

function drawContainer(row, view) {
  if (row.name === "toggle") {
    const isOpen = view.isOpen(row);
    const arrow = iconButton("chevron", isOpen ? "Свернуть" : "Развернуть", () => view.toggle(row),
      { class: "toggle-arrow", "aria-expanded": String(isOpen) });
    const words = wordsElement(row.level ? `h${row.level}` : "div", row, view);
    return make("div", { class: `toggle-head ${row.level ? `heading level-${row.level}` : ""}` }, arrow, words);
  }
  if (row.name === "column") {
    return view.canEdit() ? make("div", { class: "column-grip", title: "Ширина колонки",
      onpointerdown: event => view.resizeColumn(row, event) }) : null;
  }
  if (row.name === "synced") {
    return make("div", { class: "synced-head" }, icon("sync"), make("span", { text: "Общий блок: правки видны везде, где он вставлен" }),
      button("Скопировать", () => view.copySynced(row), { class: "quiet small" }));
  }
  if (row.name === "callout") {
    const [mark = "💡"] = row.value.match(/^\p{Extended_Pictographic}\S*/u) || [];
    return make("span", { class: "callout-icon", text: mark });
  }
  return null;
}

function drawInside(row, view) {
  switch (row.kind) {
    case "heading": return make("div", { class: `heading level-${row.level}` }, wordsElement(`h${row.level}`, row, view),
      view.headingTools(row));
    case "item": return drawItem(row, view);
    case "quote": return wordsElement("blockquote", row, view);
    case "callout": return drawCallout(row, view);
    case "code": return drawCode(row, view);
    case "table":
    case "database":
    case "linked": return drawGrid(row, view);
    case "divider": return make("hr");
    case "widget": return renderWidget(row, view.host);
    case "open": return drawContainer(row, view);
    case "frontmatter": return drawFrontMatter(row);
    case "comment": return make("div", { class: "hidden-comment", text: row.raw.replace(/^\s*<!--\s*|\s*-->\s*$/g, "") });
    default: {
      const picture = pictureIn(row);
      if (picture) {
        return drawPicture(row, view, picture);
      }
      const words = wordsElement("p", row, view);
      words.style.marginInlineStart = row.indent ? `${Math.min(row.indent.replace(/\t/g, "    ").length, 24) * 0.75}em` : "";
      return words;
    }
  }
}

function dress(row, view) {
  const colour = row.kind === "table" ? "" : row.attributes?.color || "";
  const isFolded = row.kind === "open" && row.name === "toggle" && !view.isOpen(row);
  const kind = row.kind === "open" ? `is-${row.name}` : `kind-${row.kind}`;
  const state = ["is-selected", "is-found"].filter(name => row.element.classList.contains(name)).join(" ");
  row.element.className = `block ${kind} ${isFolded ? "is-folded" : ""} ${colourClass(colour)} ${state}`;
  if (row.kind === "open" && row.name === "column") {
    row.element.style.flexGrow = String(Number(row.value) || 50);
  }
}

// Only the inside is drawn anew: the blocks in it, the marks beside it and the element itself stay.
export function fillBlock(row, view) {
  row.words = null;
  const inside = drawInside(row, view);
  row.body.replaceChildren(...(inside ? [inside] : []));
  dress(row, view);
}

export function drawBlock(row, view) {
  row.body = make("div", { class: "block-body" });
  row.holder = row.kind === "open" ? make("div", { class: "block-children" }) : null;
  row.element = make("div", { class: "block", data: { row: row.id } }, row.body, row.holder);
  fillBlock(row, view);
  return row.element;
}

export const isGrid = row => GRID_KINDS.includes(row.kind);
