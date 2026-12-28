// A document as page elements. Everything is built with textContent and checked addresses, there is no innerHTML in this folder
// (page_gate checks).
import { imageAddress } from "./api.js";
import { button, icon, make } from "./dom.js";
import { bare, inlineTokens, pathInCode, plainText, resolveTarget, splitLines } from "./markdown.js";

const TONES = { note: "Заметка", tip: "Совет", important: "Важно", warning: "Осторожно", caution: "Опасно" };
export const pageAddress = (path, anchor = "") => `#/page/${encodeURIComponent(path)}${anchor ? `/${encodeURIComponent(anchor)}` : ""}`;
export const itemAddress = code => `../tracker/#/item/${encodeURIComponent(code)}`;

function pageLink(target, context, children) {
  const resolved = resolveTarget(target, context.path);
  if (!resolved) {
    return null;
  }
  if (resolved.path === context.path) {
    return make("a", { href: pageAddress(context.path, resolved.anchor), class: "page-link" }, children);
  }
  const known = context.links?.[resolved.path.toLowerCase()];
  if (known) {
    return make("a", { href: pageAddress(known.path, resolved.anchor), class: "page-link", title: known.title }, children);
  }
  return make("span", { class: "missing-link", title: `Этого файла нет в вики: ${resolved.path}` }, children);
}

function renderLink(token, context) {
  const children = renderTokens(token.children, context);
  if (/^https?:\/\//i.test(token.target) || /^mailto:/i.test(token.target)) {
    return make("a", { href: token.target, target: "_blank", rel: "noopener noreferrer" }, children);
  }
  return pageLink(token.target, context, children) || make("span", { class: "missing-link", title: "Такие ссылки вики не открывает" },
    children);
}

function renderImage(token, context) {
  const resolved = resolveTarget(token.target, context.path);
  const id = resolved && context.images?.[resolved.path.toLowerCase()];
  if (!id) {
    const isWeb = /^https?:\/\//i.test(token.target);
    const words = [icon("image"), make("span", { text: token.alt || token.target })];
    return isWeb ? make("a", { class: "image-place", href: token.target, target: "_blank", rel: "noopener noreferrer" }, words)
      : make("span", { class: "image-place", title: `Картинки нет в вики: ${token.target}` }, words);
  }
  const image = make("img", { alt: token.alt, loading: "lazy", class: "is-loading" });
  image.addEventListener("load", () => image.classList.remove("is-loading"));
  imageAddress(id).then(address => {
    image.src = address;
  }).catch(() => image.replaceWith(make("span", { class: "image-place" }, icon("image"),
    make("span", { text: `${token.alt || "Картинка"}: не загрузилась` }))));
  return image;
}

function renderToken(token, context) {
  switch (token.kind) {
    case "code": {
      const path = pathInCode(token.text);
      const known = path && context.links?.[resolveTarget(path, context.path)?.path.toLowerCase()];
      const code = make("code", { text: token.text });
      return known ? make("a", { href: pageAddress(known.path), class: "page-link", title: known.title }, code) : code;
    }
    case "strong": return make("strong", {}, renderTokens(token.children, context));
    case "em": return make("em", {}, renderTokens(token.children, context));
    case "strike": return make("s", {}, renderTokens(token.children, context));
    case "link": return renderLink(token, context);
    case "image": return renderImage(token, context);
    case "item": return make("a", { class: "item-code", href: itemAddress(token.code), title: "Открыть в трекере", text: token.code });
    case "break": return make("br");
    case "wiki": {
      const [name, anchor = ""] = token.name.split("#");
      const known = /\.md$/i.test(name) ? context.links?.[resolveTarget(name, context.path)?.path.toLowerCase()]
        : context.links?.[`name:${name.trim().toLowerCase()}`];
      return known ? make("a", { class: "page-link", href: pageAddress(known.path, anchor), title: known.path, text: token.label })
        : make("span", { class: "missing-link", title: "Такой страницы нет", text: token.label });
    }
    default: return document.createTextNode(token.text);
  }
}

export function renderTokens(tokens, context) {
  return tokens.map(token => renderToken(token, context));
}

// "A2. Numbers, not adjectives." at the start of a line: the studio rules are written so, one rule per line of a paragraph.
const RULE_NUMBER = /^[A-ZА-Я]{1,3}-?\d+[a-z]?[.):]\s/;

// Lines of one paragraph run together, two spaces or a backslash at the end keep the break.
export function renderInline(text, context) {
  const nodes = [];
  let joined = "";
  const flush = () => {
    nodes.push(...renderTokens(inlineTokens(joined), context));
    joined = "";
  };
  splitLines(text).map(bare).forEach((line, index) => {
    if (index && joined && RULE_NUMBER.test(line)) {
      flush();
      nodes.push(make("br"));
    }
    joined += (index && joined ? " " : "") + line.trim();
    if (/( {2}|\\)$/.test(line)) {
      joined = joined.replace(/\\$/, "");
      flush();
      nodes.push(make("br"));
    }
  });
  flush();
  return nodes;
}

export const quoteText = raw => splitLines(raw).map(line => bare(line).replace(/^ {0,3}>[ \t]?/, "")).join("\n");

function renderCode(block, context) {
  const lines = splitLines(block.raw).map(bare);
  const inner = block.indented ? lines.map(line => line.replace(/^( {4}|\t)/, "")) : lines.slice(1, block.closed ? -1 : undefined);
  const text = inner.join("\n");
  const head = make("div", { class: "code-head" }, make("span", { text: block.language }),
    context.onCopy ? button("Копировать", () => context.onCopy(text)) : null);
  return make("div", { class: "code" }, head, make("pre", {}, make("code", { text })));
}

function renderFrontMatter(block) {
  const rows = splitLines(block.raw).map(bare).slice(1, -1);
  const pairs = [];
  for (const line of rows) {
    const match = line.match(/^([\w-]+):[ \t]*(.*)$/);
    if (match) {
      pairs.push([match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]);
    } else if (pairs.length) {
      pairs[pairs.length - 1][1] += `${pairs[pairs.length - 1][1] ? "\n" : ""}${line.trim()}`;
    }
  }
  return make("details", { class: "properties" }, make("summary", { text: `Свойства документа: ${pairs.length}` }),
    make("dl", {}, pairs.flatMap(([name, value]) => [make("dt", { text: name }), make("dd", { text: value || "—" })])));
}

function renderItem(block, context) {
  const content = block.raw.slice(block.prefix.length);
  const row = make("div", { class: "item", style: null });
  row.style.marginInlineStart = `${Math.min(block.indent, 24) * 0.75}em`;
  if (block.checked !== null) {
    const box = make("input", { type: "checkbox", checked: block.checked, disabled: !context.onTick,
      "aria-label": plainText(inlineTokens(content)).trim() });
    box.addEventListener("change", () => context.onTick(block, box));
    row.append(make("label", { class: "tick" }, box));
    row.classList.toggle("is-done", block.checked);
  } else {
    row.append(make("span", { class: /\d/.test(block.marker) ? "number" : "bullet", text: /\d/.test(block.marker) ? block.marker : "" }));
  }
  row.append(make("div", { class: "item-text" }, renderInline(content, context)));
  return row;
}

// context: { path, links, images, onTick, onCopy, renderTable, anchors: Map(line -> anchor), headingTools }
export function renderBlock(block, context) {
  switch (block.kind) {
    case "heading": {
      const heading = make(`h${block.level}`, {}, renderInline(block.text, context));
      const anchor = context.anchors?.get(block.line);
      if (anchor) {
        heading.dataset.anchor = anchor;
      }
      return context.headingTools ? make("div", { class: `heading level-${block.level}` }, heading, context.headingTools(block, anchor))
        : heading;
    }
    case "item": return renderItem(block, context);
    case "quote": return make("blockquote", {}, quoteText(block.raw).split(/\n{2,}/).map(part =>
      make("p", {}, renderInline(part, context))));
    case "callout": {
      const tone = Object.hasOwn(TONES, block.tone) ? block.tone : "note";
      const text = quoteText(block.raw).split("\n").slice(1).join("\n");
      return make("div", { class: `callout tone-${tone}` }, make("strong", { text: TONES[tone] }),
        make("div", {}, renderInline(text, context)));
    }
    case "code": return renderCode(block, context);
    case "table":
    case "database": return context.renderTable ? context.renderTable(block) : make("pre", { text: block.raw });
    case "divider": return make("hr");
    case "frontmatter": return renderFrontMatter(block);
    case "comment": return make("div", { class: "hidden-comment", text: block.raw.replace(/^\s*<!--\s*|\s*-->\s*$/g, "") });
    case "blank": return null;
    default: {
      const paragraph = make("p", {}, renderInline(block.raw, context));
      paragraph.style.marginInlineStart = block.indent ? `${Math.min(block.indent, 24) * 0.75}em` : "";
      return paragraph;
    }
  }
}
