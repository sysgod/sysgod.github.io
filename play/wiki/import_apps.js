// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Exports of other programs with a shape of their own: Trello (JSON), Asana (CSV, JSON), Monday (Excel), Evernote (ENEX), OPML with
// WorkFlowy,
// EPUB (spec WK-07). Shared with the page. Every reader gives a take: import_parts.mjs. Nothing is asked from the network.
import { escapeMarkdown, htmlTitle, htmlToMarkdown } from "./html_reader.js";
import { createNames, dayWords, emptyTake, endingOf, fromBase64Text, knownTable, linkTo, md5, placeWord, titleOfFile,
  withTitle } from "./import_parts.js";
import { openArchive } from "./unpack.js";
import { allNamed, childOf, childrenNamed, htmlOf, parseXml, textOf } from "./xmlread.js";

const textOfBytes = bytes => new TextDecoder().decode(bytes);
const list = value => (Array.isArray(value) ? value : []);
const words = value => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));
const oneLine = value => words(value).replace(/\s+/g, " ").trim();

// ---------------- Trello ----------------
export const isTrello = data => Array.isArray(data?.cards) && Array.isArray(data?.lists);

export function readTrello(data, source) {
  const title = oneLine(data.name) || titleOfFile(source);
  const take = emptyTake("Trello", title);
  const board = placeWord(title);
  const names = createNames();
  const lists = new Map(list(data.lists).map(entry => [entry.id, entry]));
  const people = new Map(list(data.members).map(entry => [entry.id, oneLine(entry.fullName || entry.username)]));
  const fields = new Map(list(data.customFields).map(entry => [entry.id, entry]));
  const checks = Map.groupBy(list(data.checklists), entry => entry.idCard);
  const comments = Map.groupBy(list(data.actions).filter(entry => entry.type === "commentCard"), entry => entry.data?.card?.id);
  const cards = list(data.cards).slice().sort((first, second) => (lists.get(first.idList)?.pos || 0) - (lists.get(second.idList)?.pos || 0)
    || (first.pos || 0) - (second.pos || 0));
  const rows = cards.map(card => {
    const name = oneLine(card.name) || "Без имени";
    const labels = list(card.labels).map(label => oneLine(label.name) || oneLine(label.color)).filter(Boolean);
    const inside = cardText(card, { name, checks: checks.get(card.id) || [], comments: comments.get(card.id) || [] });
    let target = "";
    if (inside) {
      const place = names(`${board}/${placeWord(name)}`);
      target = `${place}.md`;
      take.pages.push({ source: `${source}#${card.id}`, name: place, text: inside });
    }
    return { Карточка: target ? linkTo(name, target) : escapeMarkdown(name), Список: oneLine(lists.get(card.idList)?.name),
      Метки: labels, Кто: list(card.idMembers).map(id => people.get(id)).filter(Boolean), Срок: dayWords(card.due, { withTime: false }),
      Готово: !!card.dueComplete, "В архиве": !!(card.closed || lists.get(card.idList)?.closed),
      ...Object.fromEntries(list(card.customFieldItems).map(item => fieldValue(fields.get(item.idCustomField), item)).filter(Boolean)) };
  });
  const own = [...fields.values()].map(field => ({ name: columnName(field.name),
    type: { number: "number", date: "date", checkbox: "checkbox", list: "select" }[field.type] || "text" }));
  const columns = [{ name: "Карточка", type: "text" },
    { name: "Список", type: "select", options: [...lists.values()].sort((first, second) => first.pos - second.pos)
      .map(entry => entry.name) },
    { name: "Метки", type: "multi" }, { name: "Кто", type: "person" }, { name: "Срок", type: "date" }, { name: "Готово", type: "checkbox" },
    { name: "В архиве", type: "checkbox" }, ...own];
  const table = knownTable(title, { columns, rows, views: ["view Доска: board; group Список; filter В архиве = false"] });
  take.pages.unshift({ source, name: board,
    text: `# ${escapeMarkdown(title)}\n\n${words(data.desc).trim() ? `${words(data.desc).trim()}\n\n` : ""}${table}`,
    tables: 1 });
  const count = list(data.actions).length;
  if (count >= 1000) {
    take.notes.push("Trello кладёт в файл только последние 1000 событий доски: старых комментариев в нём может не быть");
  }
  return take;
}

const columnName = name => oneLine(name).replace(/[|:=;,]+/g, " ").trim() || "Поле";
function fieldValue(field, item) {
  if (!field) {
    return null;
  }
  const { value } = item;
  const chosen = list(field.options).find(option => option.id === item.idValue)?.value?.text;
  return [columnName(field.name), field.type === "checkbox" ? value?.checked === "true" : field.type === "date" ? dayWords(value?.date)
    : oneLine(chosen ?? value?.number ?? value?.text ?? "")];
}

// Trello writes Markdown itself. A card without anything inside needs no page of its own.
function cardText(card, { name, checks, comments }) {
  const parts = [words(card.desc).trim()];
  for (const check of checks.slice().sort((first, second) => (first.pos || 0) - (second.pos || 0))) {
    parts.push(`## ${escapeMarkdown(oneLine(check.name) || "Список")}`,
      list(check.checkItems).slice().sort((first, second) => first.pos - second.pos)
      .map(item => `- [${item.state === "complete" ? "x" : " "}] ${oneLine(item.name)}`).join("\n"));
  }
  const files = list(card.attachments).filter(file => /^https?:/i.test(words(file.url)));
  if (files.length) {
    parts.push("## Вложения", files.map(file => `- ${linkTo(oneLine(file.name) || file.url, file.url)}`).join("\n"));
  }
  if (comments.length) {
    parts.push("## Комментарии",
      comments.slice().reverse().map(entry => `**${escapeMarkdown(oneLine(entry.memberCreator?.fullName) || "Кто-то")}**, `
      + `${dayWords(entry.date, { withTime: true })}\n\n${words(entry.data?.text).trim().split("\n").map(line => `> ${line}`.trimEnd())
        .join("\n")}`)
      .join("\n\n"));
  }
  const inside = parts.filter(Boolean).join("\n\n");
  return inside ? `# ${escapeMarkdown(name)}\n\n${inside}\n` : "";
}

// ---------------- Asana ----------------
const ASANA_COLUMNS = ["task id", "created at", "completed at", "last modified", "name", "section/column", "assignee"];
export const isAsanaRows = rows => ASANA_COLUMNS.filter(name => (rows[0] || []).some(cell => cell.toLowerCase() === name)).length >= 5;
export const isAsana = data => Array.isArray(data?.data) && data.data.length > 0 && data.data.every(task => task && typeof task === "object"
  && "name" in task && ("gid" in task || "id" in task) && ("completed" in task || "resource_type" in task));

export function readAsanaRows(rows, source) {
  const [head, ...body] = rows;
  const at = name => head.findIndex(cell => cell.toLowerCase() === name);
  const cell = (row, name) => (at(name) < 0 ? "" : words(row[at(name)]).trim());
  const known = new Set([...ASANA_COLUMNS, "assignee email", "start date", "due date", "tags", "notes", "projects", "parent task",
    "blocked by (dependencies)", "blocking (dependencies)"]);
  const own = head.filter(name => name && !known.has(name.toLowerCase()));
  const tasks = body.map(row => ({ title: cell(row, "name"), section: cell(row, "section/column"), person: cell(row, "assignee"),
    start: cell(row, "start date"), due: cell(row, "due date"), done: !!cell(row, "completed at"), tags: cell(row, "tags").split(","),
    notes: cell(row, "notes"), parent: cell(row, "parent task"), waits: cell(row, "blocked by (dependencies)"),
    own: Object.fromEntries(own.map(name => [columnName(name), cell(row, name.toLowerCase())])) }));
  return asanaTake(tasks, own.map(columnName), titleOfFile(source), source);
}

export function readAsana(data, source) {
  const tasks = [];
  const own = new Set();
  const walk = (task, parent, section, depth) => {
    const fields = Object.fromEntries(list(task.custom_fields).filter(field => field?.name).map(field =>
      [columnName(field.name), oneLine(field.display_value ?? field.text_value ?? field.number_value ?? field.enum_value?.name)]));
    Object.keys(fields).forEach(name => own.add(name));
    const place = oneLine(list(task.memberships).find(entry => entry.section?.name)?.section.name) || section;
    tasks.push({ title: oneLine(task.name), section: place, person: oneLine(task.assignee?.name), start: words(task.start_on),
      due: words(task.due_on || task.due_at), done: !!task.completed, tags: list(task.tags).map(tag => oneLine(tag.name)),
        notes: words(task.notes),
      parent, waits: list(task.dependencies).map(entry => oneLine(entry.name)).filter(Boolean).join(","), own: fields });
    if (depth < 20) {
      list(task.subtasks).forEach(child => walk(child, oneLine(task.name), place, depth + 1));
    }
  };
  data.data.forEach(task => walk(task, "", "", 0));
  const title = oneLine(data.data.flatMap(task => list(task.projects)).find(entry => entry?.name)?.name) || titleOfFile(source);
  return asanaTake(tasks, [...own], title, source);
}

function asanaTake(tasks, own, title, source) {
  const take = emptyTake("Asana", title);
  const board = placeWord(title);
  const names = createNames();
  const known = new Set(tasks.map(task => task.title));
  // An ending of a section as a task ("В работе:") is how older exports write sections.
  const rows = tasks.filter(task => task.title).map(task => {
    let target = "";
    if (task.notes.trim()) {
      const place = names(`${board}/${placeWord(task.title)}`);
      target = `${place}.md`;
      take.pages.push({ source: `${source}#${place}`, name: place, text: `# ${escapeMarkdown(task.title)}\n\n${task.notes.trim()}\n` });
    }
    return { Задача: target ? linkTo(task.title, target) : escapeMarkdown(task.title), Раздел: task.section,
      Кто: [task.person].filter(Boolean),
      Готово: task.done, Срок: task.start && task.due ? `${dayWords(task.start)} → ${dayWords(task.due)}` : dayWords(task.due),
      Метки: task.tags.map(oneLine).filter(Boolean), "Входит в": known.has(task.parent) ? [task.parent] : [],
      Ждёт: task.waits.split(",").map(oneLine).filter(name => known.has(name)), ...task.own };
  });
  const columns = [{ name: "Задача", type: "text" }, { name: "Раздел", type: "select" }, { name: "Кто", type: "person" },
    { name: "Готово", type: "checkbox" }, { name: "Срок", type: "date" }, { name: "Метки", type: "multi" },
    { name: "Входит в", type: "relation", detail: "this; back Подзадачи" },
      { name: "Подзадачи", type: "relation", detail: "this; back Входит в" },
    { name: "Ждёт", type: "relation", detail: "this" }, ...own.map(name => ({ name, type: "text" }))];
  const children = Map.groupBy(rows.filter(row => row["Входит в"].length), row => row["Входит в"][0]);
  tasks.filter(task => task.title).forEach((task, index) => {
    rows[index].Подзадачи = (children.get(task.title) || []).map(row => row.Задача.replace(/^\[(.*)\]\(.*\)$/, "$1"));
  });
  const table = knownTable(title,
    { columns, rows, extras: ["subitems Входит в", "depends Ждёт"], views: ["view Доска: board; group Раздел"] });
  take.pages.unshift({ source, name: board, text: `# ${escapeMarkdown(title)}\n\n${table}`, tables: 1 });
  return take;
}

// ---------------- Monday ----------------
// A sheet of Monday: the name of the board, then groups: a line with the name alone, the line with columns, items, a line of sums.
export function isMonday(rows) {
  const heads = rows.filter(row => row[0] === "Name" && row.filter(Boolean).length > 1);
  const place = rows.findIndex(row => row[0] === "Name");
  return heads.length > 0 && place >= 1 && rows.slice(0, place).every(row => row.filter(Boolean).length <= 2);
}

export function readMonday(rows, { source, title: given }) {
  const alone = row => row && row[0] && !row.slice(1).some(Boolean);
  const title = oneLine(rows[0][0]) || given;
  const take = emptyTake("Monday", title);
  const columns = [];
  const items = [];
  let [head, group, last] = [null, "", ""];
  rows.slice(1).forEach((row, index) => {
    const next = rows[index + 2];
    if (alone(row) && next?.[0] === "Name") {
      [group, head] = [oneLine(row[0]), null];
    } else if (row[0] === "Name") {
      head = row.map(oneLine);
      head.slice(1).filter(Boolean).forEach(name => columns.includes(columnName(name)) || columns.push(columnName(name)));
    } else if (row[0] === "Subitems") {
      head = ["Subitems", ...row.slice(1).map(oneLine)];
      head.slice(2).filter(Boolean).forEach(name => columns.includes(columnName(name)) || columns.push(columnName(name)));
    } else if (head?.[0] === "Subitems" && !row[0] && row[1]) {
      items.push({ name: oneLine(row[1]), group, parent: last, values: Object.fromEntries(head.slice(2).map((name, at) =>
        [columnName(name), words(row[at + 2])]).filter(([name]) => name !== "Поле")) });
    } else if (head && row[0]) {
      last = oneLine(row[0]);
      head = head[0] === "Subitems" ? rows.slice(0, index + 1).findLast(entry => entry[0] === "Name").map(oneLine) : head;
      items.push({ name: last, group, parent: "", values: Object.fromEntries(head.slice(1).map((name, at) =>
        [columnName(name), words(row[at + 1])]).filter(([name]) => name !== "Поле")) });
    }
  });
  const guessed = columns.map(name => ({ name, type: mondayType(name, items.map(item => item.values[name]).filter(Boolean)) }));
  const hasParents = items.some(item => item.parent);
  const table = knownTable(title, { columns: [{ name: "Название", type: "text" }, { name: "Группа", type: "select" },
    ...(hasParents ? [{ name: "Входит в", type: "relation", detail: "this" }] : []), ...guessed],
  rows: items.map(item => ({ Название: item.name, Группа: item.group,
    ...(hasParents ? { "Входит в": item.parent ? [item.parent] : [] } : {}),
    ...Object.fromEntries(guessed.map(column => [column.name, column.type === "date" ? dayWords(item.values[column.name])
      : column.type === "person" ? words(item.values[column.name]).split(",") : item.values[column.name] || ""])) })),
  extras: hasParents ? ["subitems Входит в"] : [], views: ["view Доска: board; group Группа"] });
  take.pages.push({ source, name: placeWord(title), text: `# ${escapeMarkdown(title)}\n\n${table}`, tables: 1 });
  return take;
}

function mondayType(name, values) {
  if (values.length && values.every(value => /^-?\d+([.,]\d+)?$/.test(value))) {
    return "number";
  }
  if (values.length && values.every(value => dayWords(value))) {
    return "date";
  }
  return /^(person|people|owner|assignee|кто)$/i.test(name) ? "person" : /status|priority|статус|приоритет/i.test(name) ? "select" : "text";
}

// ---------------- Evernote ----------------
export function readEnex(text, source, guard) {
  const root = childOf(parseXml(text), "en-export");
  if (!root) {
    throw new Error("Это не файл Evernote");
  }
  const title = titleOfFile(source);
  const take = emptyTake("Evernote", title);
  const book = placeWord(title);
  const names = createNames();
  const rows = childrenNamed(root, "note").map((note, index) => {
    guard.checkTime();
    const name = oneLine(textOf(childOf(note, "title"))) || "Без имени";
    const place = names(`${book}/${placeWord(name)}`);
    const own = `${source}#${index + 1}`;
    const pictures = new Map();
    for (const [number, resource] of childrenNamed(note, "resource").entries()) {
      const bytes = fromBase64Text(textOf(childOf(resource, "data")));
      guard.takeBytes(bytes.length);
      const type = oneLine(textOf(childOf(resource, "mime")));
      const given = oneLine(textOf(childOf(childOf(resource, "resource-attributes"), "file-name")));
      const ending = given.match(/\.\w{1,5}$/)?.[0] || (endingOf(type) ? `.${endingOf(type)}` : "");
      const file = `${own}/${number + 1}_${placeWord(given.replace(/\.\w{1,5}$/, "") || "file")}${ending}`;
      take.files.push({ source: file, bytes });
      pictures.set(md5(bytes), { file, type, title: given || `Файл ${number + 1}` });
    }
    const content = childOf(parseXml(textOf(childOf(note, "content"))), "en-note");
    const markdown = htmlToMarkdown(noteHtml(content, pictures, take, name)).replace(/^\[([ x])\] ?/gm, "- [$1] ");
    const tags = childrenNamed(note, "tag").map(tag => oneLine(textOf(tag))).filter(Boolean);
    const made = dayWords(textOf(childOf(note, "created")), { withTime: true });
    const from = oneLine(textOf(childOf(childOf(note, "note-attributes"), "source-url")));
    take.pages.push({ source: own, name: place,
      text: `# ${escapeMarkdown(name)}\n\n${/^https?:/i.test(from) ? `Источник: ${from}\n\n` : ""}${markdown}` });
    return { Заметка: linkTo(name, `${place}.md`), Метки: tags, Создана: made };
  });
  if (!rows.length) {
    throw new Error("В файле Evernote нет заметок");
  }
  const table = knownTable(title,
    { columns: [{ name: "Заметка", type: "text" }, { name: "Метки", type: "multi" }, { name: "Создана", type: "date" }], rows });
  take.pages.unshift({ source, name: book, text: `# ${escapeMarkdown(title)}\n\n${table}`, tables: 1 });
  return take;
}

// Pictures of a note are named by their MD5, ticks are marks of their own, a closed part stays closed.
function noteHtml(node, pictures, take, name) {
  const change = element => {
    element.children = element.children.map(child => {
      if (typeof child === "string") {
        return child;
      }
      if (child.name === "en-media") {
        const found = pictures.get(String(child.attributes.hash).toLowerCase());
        if (!found) {
          return "";
        }
        const target = encodeURIComponent(found.file.split("/").pop());
        return /^image\//.test(found.type) ? { name: "img", attributes: { src: target, alt: found.title }, children: [] }
          : { name: "a", attributes: { href: target }, children: [found.title] };
      }
      if (child.name === "en-todo") {
        return { name: "input", attributes: { type: "checkbox", ...(child.attributes.checked === "true" ? { checked: "checked" } : {}) },
          children: [] };
      }
      if (child.name === "en-crypt") {
        take.notes.push(`«${name}»: часть заметки закрыта паролем, она не перенесена`);
        return { name: "p", attributes: {}, children: ["(закрыто паролем)"] };
      }
      return change(child);
    });
    return element;
  };
  return node ? htmlOf(change(node)) : "";
}

// ---------------- OPML, WorkFlowy ----------------
export function readOpml(text, source) {
  const root = childOf(parseXml(text), "opml");
  const body = childOf(root, "body");
  if (!body) {
    throw new Error("В файле OPML нет списка");
  }
  const title = oneLine(textOf(childOf(childOf(root, "head"), "title"))) || titleOfFile(source);
  const take = emptyTake("OPML", title);
  const lines = [];
  const walk = (node, depth) => childrenNamed(node, "outline").forEach(entry => {
    const { text: name, title: other, xmlUrl, htmlUrl, url, _note: note, _complete: done } = entry.attributes;
    // WorkFlowy keeps bold and links of a line as HTML inside the attribute.
    const line = htmlToMarkdown(words(name || other)).trim().replace(/\n+/g, " ") || "…";
    const address = [xmlUrl, htmlUrl, url].find(value => /^https?:/i.test(value || ""));
    const pad = "  ".repeat(Math.min(depth, 12));
    lines.push(`${pad}- ${done === "true" ? "[x] " : ""}${address && !/\]\(/.test(line) ? linkTo(line, address) : line}`);
    if (note) {
      lines.push(...htmlToMarkdown(note).trim().split("\n").filter(Boolean).map(part => `${pad}  - *${part.replace(/\*/g, "")}*`));
    }
    walk(entry, depth + 1);
  });
  walk(body, 0);
  if (!lines.length) {
    throw new Error("Список OPML пустой");
  }
  take.pages.push({ source, name: placeWord(title), text: `# ${escapeMarkdown(title)}\n\n${lines.join("\n")}\n` });
  return take;
}

// ---------------- EPUB ----------------
export async function readEpub(bytes, source, guard) {
  const { files, skipped } = openArchive(bytes, guard);
  const read = async name => {
    const file = files.find(entry => entry.name === name);
    return file ? textOfBytes(await file.read()) : "";
  };
  const place = allNamed(parseXml(await read("META-INF/container.xml")), "rootfile")[0]?.attributes["full-path"] || "";
  const book = childOf(parseXml(await read(place)), "package");
  if (!book) {
    throw new Error("Это не книга EPUB");
  }
  if (files.some(file => file.name === "META-INF/encryption.xml")
    && /AdobeDRM|adept|fairplay/i.test(await read("META-INF/encryption.xml"))) {
    throw new Error("Книга защищена от копирования, её не открыть");
  }
  const title = oneLine(textOf(allNamed(book, "title")[0])) || titleOfFile(source);
  const author = allNamed(book, "creator").map(node => oneLine(textOf(node))).filter(Boolean).join(", ");
  const take = emptyTake("EPUB", title);
  take.skipped.push(...skipped);
  const folder = place.includes("/") ? place.slice(0, place.lastIndexOf("/") + 1) : "";
  const items = new Map(childrenNamed(childOf(book, "manifest"), "item").map(({ attributes }) => [attributes.id, attributes]));
  const root = placeWord(title);
  const names = createNames();
  const chapters = [];
  for (const { attributes } of childrenNamed(childOf(book, "spine"), "itemref")) {
    const item = items.get(attributes.idref);
    const name = item ? folder + decodeURIComponent(item.href.replace(/%(?![\da-f]{2})/gi, "%25")) : "";
    const html = name ? await read(name) : "";
    const text = htmlToMarkdown(html);
    if (!text.trim()) {
      continue;
    }
    const heading = text.match(/^#{1,3} (.+)$/m)?.[1].replace(/\\(.)/g, "$1") || htmlTitle(html);
    const words = heading && heading !== title ? heading : `Часть ${chapters.length + 1}`;
    const own = names(`${root}/${String(chapters.length + 1).padStart(2, "0")}_${placeWord(words).slice(0, 60)}`);
    chapters.push({ words, target: `${own}.md` });
    take.pages.push({ source: name, name: own, text: withTitle(text.replace(/^#{1,3} .+\n+/, ""), words) });
  }
  if (!chapters.length) {
    throw new Error("В книге нет текста");
  }
  for (const item of items.values()) {
    const file = /^image\//.test(item["media-type"] || "") && files.find(entry => entry.name === folder + item.href);
    if (file) {
      take.files.push({ source: file.name, bytes: await file.read() });
    }
  }
  take.pages.unshift({ source: `${source}#book`, name: root,
    text: `# ${escapeMarkdown(title)}\n\n${author ? `${escapeMarkdown(author)}\n\n` : ""}`
    + `${chapters.map(chapter => `- ${linkTo(chapter.words, chapter.target)}`).join("\n")}\n` });
  return take;
}
