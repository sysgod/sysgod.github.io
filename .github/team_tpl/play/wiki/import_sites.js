// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Whole archives of pages: Notion, Confluence, Quip, Dropbox Paper, Hackpad, our own export (spec WK-07). Shared with the page.
import { htmlTitle, htmlToMarkdown, parseHtml } from "./html_reader.js";
import { emptyTake, linkTo, placeWord, stemOfFile, titleOfFile, withTitle } from "./import_parts.js";
import { openArchive } from "./unpack.js";

const textOfBytes = bytes => new TextDecoder().decode(bytes);
const elementsOf = node => (node.children || []).filter(child => typeof child !== "string");
const hasClass = (node, word) => ` ${node.attributes?.class || ""} `.includes(` ${word} `);
const wordsIn = node => (typeof node === "string" ? node : (node.children || []).map(wordsIn).join(""));

function findNode(node, test) {
  for (const child of elementsOf(node)) {
    const found = test(child) ? child : findNode(child, test);
    if (found) {
      return found;
    }
  }
  return null;
}

// parseHtml gives a tree, htmlToMarkdown takes a text: between them the macros are changed for what the wiki has of its own.
const quoted = value => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const plain = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const VOID = new Set(["br", "img", "hr", "input", "col", "meta", "link"]);
const htmlOf = node => (typeof node === "string" ? plain(node) : !node.name ? node.children.map(htmlOf).join("")
  : `<${node.name}${Object.entries(node.attributes || {}).map(([name, value]) => ` ${name}="${quoted(value)}"`).join("")}>`
    + (VOID.has(node.name) ? "" : `${node.children.map(htmlOf).join("")}</${node.name}>`));

// ---------------- Confluence ----------------
const TONES = { note: "WARNING", warning: "CAUTION", information: "NOTE", tip: "TIP" };
const element = (name, children, attributes = {}) => ({ name, attributes, children });

// Macros of Confluence -> blocks of the wiki. A block that Markdown writes with signs of its own comes as a mark and is put in at the end.
function changeMacros(root, take, page) {
  const kept = [];
  const keep = text => {
    kept.push(text);
    return element("p", [`\u0001${kept.length - 1}\u0002`]);
  };
  const inner = node => finish(htmlToMarkdown(node.children.map(htmlOf).join("")), kept).trim();
  const change = node => {
    node.children = node.children.map(child => {
      if (typeof child === "string") {
        return child;
      }
      change(child);
      const own = child.attributes.class || "";
      const tone = own.match(/confluence-information-macro-(note|warning|information|tip)\b/)?.[1];
      if (tone) {
        const title = findNode(child, entry => hasClass(entry, "title"));
        const body = findNode(child, entry => hasClass(entry, "confluence-information-macro-body")) || child;
        return keep(`> [!${TONES[tone]}]${title ? ` ${wordsIn(title).trim()}`
          : ""}\n${inner(body).split("\n").map(line => `> ${line}`.trimEnd()).join("\n")}`);
      }
      if (hasClass(child, "expand-container")) {
        const title = findNode(child, entry => hasClass(entry, "expand-control-text"));
        const body = findNode(child, entry => hasClass(entry, "expand-content"));
        return keep(`::: toggle ${title ? wordsIn(title).trim() : "Подробнее"}\n${body ? inner(body) : ""}\n:::`);
      }
      if (hasClass(child, "toc-macro") || hasClass(child, "toc-indentation")) {
        return keep("```toc\n```");
      }
      if (child.name === "pre" && /syntaxhighlighter-pre/.test(own)) {
        const language = String(child.attributes["data-syntaxhighlighter-params"] || "").match(/brush:\s*([\w#+-]+)/)?.[1] || "";
        return element("pre", [element("code", [wordsIn(child)], { class: `language-${language}` })]);
      }
      if (hasClass(child, "inline-task-list")) {
        elementsOf(child).forEach(item => {
          item.attributes["aria-checked"] = String(hasClass(item, "checked"));
        });
        return child;
      }
      if (hasClass(child, "status-macro") || /aui-lozenge/.test(own)) {
        return element("b", [wordsIn(child).trim()]);
      }
      if (child.name === "img" && child.attributes["data-emoji-fallback"]) {
        return child.attributes["data-emoji-fallback"];
      }
      if (/\bconfluence-embedded-manual-size\b|confluence-embedded-image/.test(own) && child.attributes["data-image-src"]) {
        child.attributes.src = child.attributes.src || child.attributes["data-image-src"];
      }
      if (/unknown-macro/.test(own)) {
        take.notes.push(`«${page}»: блок «${wordsIn(child).trim().slice(0, 60)}» Confluence выгрузил пустым`);
      }
      return child;
    });
  };
  change(root);
  return kept;
}
const finish = (text, kept) => text.replace(/\u0001(\d+)\u0002/g, (_, number) => finish(kept[Number(number)], kept));

export const isConfluence = files => files.some(file => /(^|\/)index\.html$/i.test(file.name))
  && files.some(file => /(^|\/)styles\/site\.css$/i.test(file.name) || /_\d{4,}\.html$/i.test(file.name));

export async function readConfluence(files, source, guard) {
  const index = files.find(file => /(^|\/)index\.html$/i.test(file.name));
  const root = index.name.slice(0, index.name.length - "index.html".length);
  const first = textOfBytes(await index.read());
  const top = parseHtml(first);
  const title = (htmlTitle(first) || titleOfFile(source)).replace(/\s*\(.*\)\s*$/, "").trim() || titleOfFile(source);
  const take = emptyTake("Confluence", title);
  // The list of pages on the first page is the tree of the space: a page lies in the folder of the one above it.
  const places = new Map();
  const order = [];
  const taken = new Set();
  const walk = (node, folder, depth) => elementsOf(node).forEach(child => {
    if (child.name !== "li") {
      walk(child, folder, depth);
      return;
    }
    const link = findNode({ children: child.children.filter(entry => entry.name !== "ul") }, entry => entry.name === "a");
    const target = link ? decodeURIComponent(String(link.attributes.href || "").replace(/%(?![\da-f]{2})/gi, "%25")) : "";
    let place = folder;
    if (/\.html$/i.test(target) && !places.has(target)) {
      place = `${folder}/${placeWord(wordsIn(link))}`;
      while (taken.has(place.toLowerCase())) {
        place += "_2";
      }
      taken.add(place.toLowerCase());
      places.set(target, place);
      order.push(target);
    }
    if (depth < 15) {
      child.children.filter(entry => entry.name === "ul").forEach(entry => walk(entry, place, depth + 1));
    }
  });
  const space = placeWord(title);
  walk(top, space, 0);
  for (const file of files.filter(entry => /\.html$/i.test(entry.name) && entry !== index)) {
    const own = file.name.slice(root.length);
    guard.checkTime();
    const html = parseHtml(textOfBytes(await file.read()));
    const name = wordsIn(findNode(html, node => node.attributes.id === "title-text") || { children: [] }).trim()
      .replace(/^[^:]{1,80}\s:\s/, "") || stemOfFile(own).replace(/_\d+$/, "").replace(/[_-]/g, " ");
    const main = findNode(html, node => node.attributes.id === "main-content") || findNode(html, node => node.name === "body") || html;
    const kept = changeMacros(main, take, name);
    const text = finish(htmlToMarkdown(htmlOf(main)), kept);
    const place = places.get(own) || `${space}/${placeWord(name)}`;
    take.pages.push({ source: file.name, name: place, text: withTitle(text, name) });
  }
  const lines = order.filter(target => take.pages.some(page => page.source === root + target)).map(target => {
    const place = places.get(target);
    return `${"  ".repeat(place.split("/").length - 2)}- ${linkTo(take.pages.find(page => page.source === root
      + target).text.match(/^# (.*)$/m)[1]
      .replace(/\\(.)/g, "$1"), `${place}.md`)}`;
  });
  take.pages.unshift({ source: index.name, name: space, text: `# ${title}\n\n${lines.join("\n")}\n` });
  await takeFiles(take, files.filter(file => !/\.(html|css)$/i.test(file.name) && !/(^|\/)(styles|images\/icons)\//i.test(file.name)));
  return take;
}

// ---------------- every other archive ----------------
export async function takeFiles(take, files) {
  for (const file of files) {
    take.files.push({ source: file.name, bytes: null, size: file.size, read: file.read });
  }
}

// Quip, Paper and Hackpad mark a done line of a check list with a class or a sign.
export function pageOfHtml(html, name) {
  const heading = htmlTitle(html) || name;
  const ready = html.replace(/<li([^>]*)class=(["'])([^"']*)\2/gi, (whole, before, quote, words) =>
    (/\bchecked\b/i.test(words) ? `<li aria-checked="true"${before}` : /\b(unchecked|check|todo)\b/i.test(words)
      ? `<li aria-checked="false"${before}`
      : whole));
  return withTitle(htmlToMarkdown(ready), heading);
}

// Notion puts the values of a row above the text of its page as «Имя: значение»; they stand in the table already, so nothing is lost there.
// A database comes twice: «X.csv» as the view showed it and «X_all.csv» whole. The whole one is enough.
export function withoutTwins(files) {
  const names = new Set(files.map(file => file.name.toLowerCase()));
  // Links lead to «X.csv», so the whole one takes that name.
  return files.filter(file => !/\.csv$/i.test(file.name) || /_all\.csv$/i.test(file.name)
    || !names.has(file.name.toLowerCase().replace(/\.csv$/, "_all.csv")))
    .map(file => (/_all\.csv$/i.test(file.name) && names.has(file.name.toLowerCase().replace(/_all\.csv$/, ".csv"))
      ? { ...file, name: file.name.replace(/_all\.csv$/i, ".csv") } : file));
}

// The first column of a table of Notion names the pages of its rows: they lie in the folder with the name of the table.
export function linkRows(take, rowsOf) {
  const byName = new Map(take.pages.map(page => [page.name.toLowerCase(), page]));
  for (const page of take.pages.filter(entry => entry.rowsFolder)) {
    page.text = rowsOf(page, title => {
      const found = byName.get(`${page.rowsFolder}/${placeWord(title)}`.toLowerCase());
      return found ? linkTo(title, `${found.name.split("/").slice(page.name.split("/").length - 1).join("/")}.md`) : "";
    });
  }
}

export async function openInner(files, guard, depth = 1) {
  const all = [];
  const skipped = [];
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      all.push(file);
      continue;
    }
    if (depth >= guard.limits.archives) {
      skipped.push({ name: file.name, why: "архив внутри архива внутри архива" });
      continue;
    }
    // Big exports of other notebooks lie in a zip inside the zip, «Part-1», «Part-2»: together they are one export.
    const inner = openArchive(await file.read(), guard);
    const deeper = await openInner(inner.files, guard, depth + 1);
    all.push(...deeper.files);
    skipped.push(...inner.skipped, ...deeper.skipped);
  }
  return { files: all, skipped };
}
