// The history of a page: versions with names, what changed shown on the page itself, one block or one row brought back, who wrote what.
import { call } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, timeText, toast } from "./dom.js";
import { formDialog, line } from "./asks.js";
import { patchView, problemText } from "./dialogs.js";
import { textOfRuns, valueRuns } from "./inline.js";
import { changedRanges } from "./lines.js";
import { compareBlocks, compareTables, findTable, takeBlock, takeTablePart } from "./oldtext.js";
import { TEXT_KINDS, readRows } from "./rows.js";
import { parseTable } from "./table.js";
import { colourOf } from "./cursors.js";
import { writerWords } from "./murka.mjs";

const PAGE_OF_VERSIONS = 50;
const JOIN_MS = 600000;
const REASONS = { sync: "файл изменился на ПК", merge: "слито с чужой правкой", move: "перенос", trash: "в корзину", tick: "отметка",
  append: "дописано", table: "таблица", create: "создана" };
const PART_NAMES = { row: "Строка", column: "Колонка", view: "Вид", extra: "Настройка" };
const [OLD_START, OLD_END, NEW_START, NEW_END] = ["\uE001", "\uE002", "\uE003", "\uE004"];   // stand in the words for a moment
const SIGNS = /[\uE001-\uE004]/g;
const plain = text => text.replace(/\r\n/g, "\n");

// Saving by itself makes many versions: those of one author within ten minutes are one line, the last of them.
export function joinVersions(versions) {
  const joined = [];
  for (const version of versions) {
    const last = joined[joined.length - 1];
    if (last && last.reason === "auto" && version.reason === "auto" && last.author === version.author && !version.name
      && last.first - version.created < JOIN_MS) {
      Object.assign(last, { first: version.created, count: last.count + 1, added: last.added + version.added,
        removed: last.removed + version.removed, writers: [...new Set([...last.writers, ...(version.writers || [])])] });
    } else {
      if (last) {
        last.older = version.rev;
      }
      joined.push({ ...version, first: version.created, count: 1, writers: version.writers || [] });
    }
  }
  return joined;
}

// ---------------- what changed, inside the words ----------------
const MARKER = /^(?:[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]*)?|[ \t]*#{1,6}[ \t]+|[ \t]*>[ \t]?)/;
const markerOf = raw => raw.match(MARKER)?.[0] || "";
const piecesOf = text => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];

// Both texts of a block in one, the changed words between signs; null when marks of the text would be torn.
function joinWords(oldRaw, newRaw) {
  const [oldStart, newStart] = [markerOf(oldRaw), markerOf(newRaw)];
  const [old, now] = [piecesOf(oldRaw.slice(oldStart.length).trimEnd()), piecesOf(newRaw.slice(newStart.length).trimEnd())];
  let result = newStart;
  let at = 0;
  const wrap = (words, start, end) => (words.length ? start + words.join("") + end : "");
  for (const range of changedRanges(old, now)) {
    result += now.slice(at, range.start).join("") + wrap(old.slice(range.from, range.to), OLD_START, OLD_END)
      + wrap(now.slice(range.start, range.end), NEW_START, NEW_END);
    at = range.end;
  }
  const joined = result + now.slice(at).join("");
  const seenOf = raw => {
    const [row] = readRows(raw).filter(entry => entry.kind !== "blank");
    return row && TEXT_KINDS.includes(row.kind) ? textOfRuns(valueRuns(row.value)) : null;
  };
  const seen = seenOf(joined);
  const without = (text, start, end) => text.replace(new RegExp(`${start}[^${end}]*${end}`, "g"), "").replace(SIGNS, "");
  return seen !== null && without(seen, OLD_START, OLD_END) === seenOf(newRaw) && without(seen, NEW_START, NEW_END) === seenOf(oldRaw)
    ? joined : null;
}

function paintSigns(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push(node);
  }
  let name = "";
  for (const node of nodes) {
    const parts = node.data.split(/([\uE001-\uE004])/);
    if (parts.length === 1 && !name) {
      continue;
    }
    node.replaceWith(...parts.flatMap(part => {
      if (/^[\uE001-\uE004]$/.test(part)) {
        name = { [OLD_START]: "del", [NEW_START]: "ins" }[part] || "";
        return [];
      }
      return part ? [name ? make(name, { class: `is-${name}` }, part) : document.createTextNode(part)] : [];
    }));
  }
}

// ---------------- the window ----------------
// screen: { page, canEdit(), reload(), makeReader(text) -> { root, shownRows() }, change(work(text) -> text) }
export function openHistory({ page, canEdit, reload, makeReader, change }) {
  const list = make("div", { class: "versions" }, make("p", { class: "soft", text: "Загружаю версии…" }));
  const view = make("div", { class: "version-view" });
  const onlyNamed = make("input", { type: "checkbox", onchange: () => load() });
  const side = make("div", { class: "version-side" }, make("label", { class: "scope" }, onlyNamed, make("span", { text: "Только названные" })),
    list);
  const opened = openDialog("История страницы", make("div", { class: "dialog-body history" }, side, view), { wide: true });
  opened.dialog.classList.add("history-dialog");
  const texts = new Map();
  let look = "page";
  let against = "before";
  let chosen = null;
  let number = 0;

  const textOf = async rev => {
    if (!rev) {
      return "";
    }
    if (!texts.has(rev)) {
      texts.set(rev, plain((await call("read", { path: page.path, rev })).text));
    }
    return texts.get(rev);
  };
  const currentText = () => change(null);

  function bring(work, done) {
    try {
      const before = currentText();
      const next = work(before);
      if (next === before) {
        toast("На странице и сейчас так");
        return;
      }
      change(() => next);
      toast(done, { label: "Отменить", run: () => change("undo") });
    } catch (error) {
      toast(error.message);
    }
  }

  // ---------------- one version on the page ----------------
  function takeButton(source, block, label = "Вернуть этот блок") {
    return button(label, () => bring(text => takeBlock(source, block.line, text).text, "Блок вернулся на страницу"),
      { class: "quiet small take-block", icon: "undo", data: { role: "take-block" } });
  }

  function tableParts(source, block) {
    const table = parseTable(block.raw);
    const now = findTable(currentText(), table.name);
    const parts = now ? compareTables(block.raw, now.raw) : [];
    if (!parts.length) {
      return null;
    }
    const rowOf = part => make("li", {}, make("span", {}, make("b", { text: `${PART_NAMES[part.kind]} «${part.name}»` }),
      ` ${part.change === "removed" ? "сейчас нет" : "сейчас другая"}`,
      part.cells ? make("small", { text: part.cells.map(cell => `${cell.name}: ${cell.old || "пусто"}, сейчас ${cell.now || "пусто"}`).join("; ") })
        : null),
      canEdit ? button("Вернуть", event => {
        const item = event.currentTarget.closest("li");
        bring(text => {
          const current = findTable(text, table.name);
          return text.replace(current.raw, () => takeTablePart(block.raw, current.raw, part));
        }, `${PART_NAMES[part.kind]} «${part.name}» на месте`);
        item.classList.add("is-done");
      }, { class: "quiet small", icon: "undo", data: { role: "take-part", name: part.name } }) : null);
    return make("div", { class: "table-parts" }, make("b", { text: "Чем таблица отличается от нынешней" }), make("ul", {}, parts.map(rowOf)));
  }

  function paintTable(element, oldRaw, newRaw) {
    for (const part of compareTables(newRaw, oldRaw).filter(entry => entry.kind === "row")) {
      const row = element.querySelector(`tr[data-row="${part.row}"]`);
      row?.classList.toggle("is-added", part.change === "removed");
      (part.cells || []).forEach(cell => row?.querySelector(`[data-column="${CSS.escape(cell.name)}"]`)?.classList.add("is-changed"));
    }
  }

  const commentsAt = (block, until) => (page.comments || []).filter(comment => !comment.reply_to && comment.created <= until
    && ((comment.block && textOfBlock(block).startsWith(comment.block.slice(0, 60)))
      || (block.kind === "heading" && comment.heading && comment.heading === block.text)));
  const textOfBlock = block => block.raw.replace(MARKER, "").replace(/\s+/g, " ").trim();
  const noteOf = comment => make("p", { class: "old-comment", data: { role: "old-comment" } }, icon("comment"), make("span", {},
    make("b", { text: writerWords(comment.author) }), ` ${timeText(comment.created)}: ${comment.text}`, comment.resolved ? make("small", { text: " решено" }) : null));

  // The blocks of both texts in one page; the elements that are drawn are found again by their order.
  function drawPage(oldText, newText, until) {
    const pairs = compareBlocks(oldText, newText).filter(pair => pair.kind !== "old" || !["open", "close"].includes(pair.oldBlock.kind));
    const shown = pairs.flatMap(pair => {
      if (pair.kind !== "changed") {
        const { block = pair.oldBlock } = pair;
        return [{ ...pair, raw: block.raw, source: pair.kind === "old" ? pair.oldBlock : pair.block }];
      }
      const joined = joinWords(pair.oldBlock.raw, pair.block.raw);
      if (joined !== null || /^\s*[`~]{3,}\s*table\b/i.test(pair.block.raw)) {
        return [{ ...pair, raw: joined ?? pair.block.raw, isTable: joined === null, source: pair.block }];
      }
      return ["open", "close"].includes(pair.block.kind) ? [{ ...pair, raw: pair.block.raw, source: pair.block }]
        : [{ kind: "old", raw: pair.oldBlock.raw, source: pair.oldBlock, isPaired: true }, { kind: "new", raw: pair.block.raw, source: pair.block }];
    });
    const reader = makeReader(shown.map(entry => entry.raw.replace(/\n+$/, "")).join("\n\n"));
    const root = make("div", { class: "old-page", data: { role: "old-page" } }, reader.root);
    const elements = reader.allRows().filter(row => !["blank", "close"].includes(row.kind));
    shown.filter(entry => entry.source.kind !== "close").forEach((entry, index) => {
      const element = elements[index]?.element;
      if (!element) {
        return;
      }
      element.classList.add(`is-version-${entry.kind}`);
      if (entry.isTable) {
        paintTable(element, entry.oldBlock.raw, entry.block.raw);
      }
      const source = against === "now" || entry.kind === "old" ? oldText : newText;
      const block = against === "now" ? entry.oldBlock || (entry.kind === "old" ? entry.source : null) : entry.source;
      const below = [];
      if (block && /^\s*[`~]{3,}\s*table\b/i.test(block.raw)) {
        below.push(tableParts(source, block));
      }
      below.push(...commentsAt(entry.source, until).map(noteOf));
      if (canEdit && block && chosen.rev !== page.rev) {
        const isTable = /^\s*[`~]{3,}\s*table\b/i.test(block.raw);
        const take = takeButton(source, block, isTable ? "Вернуть всю таблицу" : undefined);
        take.classList.toggle("is-below", isTable);
        element.append(take);
      }
      element.append(...below.filter(Boolean));
    });
    paintSigns(root);
    return root;
  }

  // ---------------- who wrote what ----------------
  async function drawAuthors(text) {
    const { pieces } = await call("authors", { path: page.path, rev: chosen.rev });
    const reader = makeReader(text);
    const root = make("div", { class: "old-page has-authors", data: { role: "old-page" } }, reader.root);
    const blocks = compareBlocks("", text).map(pair => pair.block).filter(block => block.kind !== "close");
    reader.allRows().filter(row => !["blank", "close"].includes(row.kind)).forEach((row, index) => {
      const block = blocks[index];
      const found = block && pieces.filter(piece => piece.from <= block.end && piece.to >= block.line);
      const names = [...new Map((found || []).map(piece => [piece.author, piece])).values()];
      if (row.element && names.length) {
        row.element.classList.add("has-author", `person-${colourOf(names[0].author)}`);
        row.element.prepend(make("small", { class: "author-line", data: { role: "author" },
          text: names.map(piece => `${writerWords(piece.author)}${piece.savedBy ? ` (сохранил(а) ${piece.savedBy})` : ""}, ${timeText(piece.created)}${
            piece.isOlder ? " или раньше" : ""}`).join(" · ") }));
      }
    });
    return root;
  }

  // ---------------- the head of a version ----------------
  function chooser(label, entries, value, onPick) {
    return make("div", { class: "segments", role: "group", "aria-label": label }, entries.map(([name, words]) =>
      make("button", { type: "button", "aria-pressed": String(name === value), data: { choice: name }, text: words, onclick: () => onPick(name) })));
  }
  const nameDialog = version => {
    const input = make("input", { value: version.name || "", maxlength: "80", "aria-label": "Название версии",
      placeholder: "Например: Перед проверкой" });
    formDialog("Назвать версию", [line("Название", input, "Названная версия хранится всегда и видна в начале списка. Пустое поле снимает название")],
      "Сохранить", async () => {
        await call("version_name", { path: page.path, rev: version.rev, name: input.value });
        await load(version.rev);
      });
  };
  const restore = async version => {
    if (await confirmDialog(`Вернуть версию ${version.rev}?`, "Она станет новой версией. Нынешний текст останется в истории.", "Вернуть")) {
      try {
        const restored = await call("restore", { path: page.path, rev: version.rev });
        opened.close();
        toast(`Версия ${version.rev} возвращена`);
        reload(restored);
      } catch (error) {
        toast(problemText(error));
      }
    }
  };

  async function show(version) {
    chosen = version;
    const mine = ++number;
    list.querySelectorAll("button[data-rev]").forEach(entry => entry.classList.toggle("is-chosen", entry.dataset.rev === String(version.rev)));
    const place = make("div", { class: "version-place" }, make("p", { class: "soft", text: "Сравниваю…" }));
    view.replaceChildren(make("header", {}, make("b", { text: version.name || `Версия ${version.rev}` }),
      make("span", { class: "soft", text: `${version.name ? `версия ${version.rev}, ` : ""}${peopleOf(version)}, ${timeText(version.created)}` }),
      canEdit ? iconButton("star", version.name ? "Переименовать версию" : "Назвать версию", () => nameDialog(version),
        { class: version.name ? "is-on" : "", data: { role: "name-version" } }) : null,
      canEdit && version.rev !== page.rev ? button("Вернуть эту версию", () => restore(version), { class: "primary small", icon: "undo" }) : null),
      make("div", { class: "version-tools" },
        chooser("Как показать", [["page", "На странице"], ["lines", "Строками"], ["authors", "Кто писал"]], look, name => {
          look = name;
          show(version);
        }),
        look === "authors" ? null : chooser("С чем сравнить", [["before", "С прошлой"], ["now", "С нынешней"]], against, name => {
          against = name;
          show(version);
        })), place);
    try {
      let content;
      if (look === "authors") {
        content = await drawAuthors(await textOf(version.rev));
      } else if (look === "lines") {
        const answer = await call("diff", against === "now" ? { path: page.path, from: version.rev, to: page.rev }
          : { path: page.path, to: version.rev, ...(version.count > 1 && version.older ? { from: version.older } : {}) });
        content = answer.text ? patchView(answer.text) : make("p", { class: "soft", text: "Текст не менялся" });
      } else {
        const own = await textOf(version.rev);
        const other = against === "now" ? currentText() : await textOf(version.older || 0);
        content = against === "now" ? drawPage(own, other, version.until) : drawPage(other, own, version.until);
      }
      if (mine === number) {
        place.replaceChildren(content);
        content.querySelector?.(".is-version-new, .is-version-old, .is-version-changed")?.scrollIntoView({ block: "nearest" });
      }
    } catch (error) {
      if (mine === number) {
        place.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
      }
    }
  }

  // ---------------- the list ----------------
  const peopleOf = version => [version.author, ...version.writers].map(name => writerWords(name)).join(", ");
  function rowOf(version) {
    const reason = REASONS[version.reason.split(" ")[0]] || (version.reason.startsWith("restore")
      ? `возвращено из версии ${version.reason.slice(8)}` : "");
    return make("button", { type: "button", data: { rev: version.rev }, class: version.name ? "is-named" : "", onclick: () => {
      show(version);
      if (matchMedia("(max-width: 767px)").matches) {
        view.scrollIntoView({ block: "start" });
      }
    } }, version.name ? make("b", { class: "version-name" }, icon("star"), version.name) : null,
      make(version.name ? "span" : "b", { text: peopleOf(version) }), make("span", { text: timeText(version.created) }),
      make("small", {}, make("i", { class: "plus", text: `+${version.added}` }), " ", make("i", { class: "minus", text: `−${version.removed}` }),
        reason ? ` · ${reason}` : "", version.count > 1 ? ` · правок: ${version.count}` : ""));
  }
  const commentRow = comment => make("p", { class: "version-comment", data: { role: "version-comment" } }, icon("comment"),
    make("span", { text: `${writerWords(comment.author)}, ${timeText(comment.created)}: ${comment.text.slice(0, 80)}` }));

  async function load(wanted = 0, before = 0) {
    const named = onlyNamed.checked;
    const answer = await call("history", { path: page.path, limit: PAGE_OF_VERSIONS, ...(before ? { before } : {}), ...(named ? { named } : {}) });
    const versions = joinVersions(answer.versions);
    const last = answer.versions[answer.versions.length - 1];
    versions.forEach((version, index) => {
      version.until = index ? versions[index - 1].first : before ? version.created : Infinity;
      version.older ||= named ? version.rev - 1 : index === versions.length - 1 && version.rev > 1 && last ? last.rev - 1 : 0;
    });
    // A comment stands in the list where it was written, between the versions.
    const rows = versions.flatMap(version => [...(named ? [] : (page.comments || []).filter(comment => comment.created >= version.created
      && comment.created < version.until).reverse().map(commentRow)), rowOf(version)]);
    if (last && last.rev > 1 && answer.versions.length === PAGE_OF_VERSIONS) {
      const more = button("Показать раньше", () => {
        more.remove();
        load(0, last.rev).catch(error => toast(problemText(error)));
      }, { class: "quiet small" });
      rows.push(more);
    }
    if (before) {
      list.append(...rows);
      return;
    }
    list.replaceChildren(...(rows.length ? rows : [make("p", { class: "soft",
      text: "Названных версий ещё нет. Откройте версию и нажмите на звезду" })]));
    if (versions.length) {
      await show(versions.find(version => version.rev === wanted) || versions[0]);
    }
  }
  load().catch(error => list.replaceChildren(make("p", { class: "problem", text: problemText(error) })));
}
