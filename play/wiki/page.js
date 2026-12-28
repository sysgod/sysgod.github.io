// The screen of one page: the head, the blocks (always ready for typing), saving, people, comments, links back and the menu of actions.
import { call, recall, remember } from "./api.js";
import { createAsks, formDialog, line } from "./asks.js";
import { addBlockSelection } from "./blockselect.js";
import { createComments } from "./comments.js";
import { openConflict, openHistory, openMove, openPagePick } from "./dialogs.js";
import { button, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { createEditor } from "./editor.js";
import { findInPage } from "./findbar.js";
import { outlineOf, parseBlocks } from "./markdown.js";
import { createHead } from "./pagehead.js";
import { addPaste } from "./paste.js";
import { joinPage } from "./presence.js";
import { readProps } from "./props.js";
import { pageAddress } from "./render.js";
import { createSaver, readDraft } from "./saving.js";
import { addTicket, findItems, readItem } from "./services.js";
import { shareDialog } from "./share.js";
import { actions, copyText, findPages, folderOf, folderTitle, go, isPhone, nestOf, noteTitles, pageMark, parts, problemText, readList,
  state } from "./state.js";
import { drawRowProps } from "./rowprops.js";
import { rowsOf } from "./rows.js";
import { changeTable, readPage, readTables } from "./sources.js";
import { addRow, parseTable } from "./table.js";
import { createReader, fillValues, parseActions, parseValues, studioNow } from "./tabledata.js";
import { addTextTools } from "./texttools.js";
import { exportDialog, importDialog, saveBlob, shrinkImage, toBase64 } from "./transfer.js";
import { createTable } from "./tableview.js";
import { drawInlineMath, editWidget, LIVE_WIDGETS } from "./widgets.js";

const VISITED_LIMIT = 12;
const SYNCED_MS = 2000;   // several shared blocks of one page ask once
const REFRESH_MS = 400;
const STATE_WORDS = { saved: "Сохранено", waiting: "Сохраняю…", saving: "Сохраняю…", offline: "Нет связи, правки на этом устройстве",
  problem: "Не сохранено" };

function noteVisit(page) {
  const visited = readList("wiki_visited").filter(entry => entry.path !== page.path);
  localStorage.setItem("wiki_visited", JSON.stringify([{ path: page.path, title: page.title, updated: page.updated, author: page.author,
    icon: page.icon || "" },
    ...visited].slice(0, VISITED_LIMIT)));
  noteTitles([page]);
  call("visit", { path: page.path }).catch(() => {});
}

export function openPageScreen(page, { reload }) {
  let outline = [];
  let isUnlocked = false;
  let wasLocked = !!readProps(page.text).locked;
  let isGone = false;
  let presence = null;
  let refreshTimer = 0;
  let editor = null;
  let isReady = false;
  let wantedAnchor = "";
  const peopleNames = new Set(state.people.map(person => person.name.toLowerCase()));
  const context = () => ({ path: page.path, links: page.links, images: page.images, people: peopleNames, me: state.me.name,
    canEdit: canEdit(), onMath: drawInlineMath });
  const isLocked = () => !isUnlocked && (page.core || !!readProps(editor ? editor.readText() : page.text).locked);
  const canEdit = () => page.can_edit && !isLocked();
  const crumbs = () => {
    const steps = folderOf(page.path).split("/").filter(Boolean);
    return [...steps.map((_, index) => steps.slice(0, index + 1).join("/"))
      .map(path => ({ title: folderTitle(path), address: `#/folder/${encodeURIComponent(path)}` })),
      { title: page.title, address: "" }];
  };

  // ---------------- what blocks ask from the page ----------------
  const host = {
    context: context(), canEdit, boardsPage: state.config.boards || "../boards/", outline: () => outline, crumbs,
      children: () => page.children || [], readItem,
    async saveFile(id, name) {
      try {
        await saveBlob(id, name);
      } catch (error) {
        toast(problemText(error));
      }
    },
    async readSynced(target, id) {
      const path = target.startsWith("StudioDocs/") || target.includes("/") && !target.startsWith(".") ? target : relativeTo(target);
      const kept = recall(`synced:${path}`);
      const source = path === page.path ? { ...page, text: editor.readText() } : kept && Date.now() - kept.time < SYNCED_MS ? kept.data
        : await call("open", { path }).catch(error => {
          if (kept && error.isOffline) {
            return kept.data;
          }
          throw error;
        });
      if (path !== page.path) {
        remember(`synced:${path}`, source);
      }
      const blocks = parseBlocks(source.text);
      const at = blocks.findIndex(block => block.kind === "open" && block.name === "synced" && block.title.trim() === id);
      if (at < 0) {
        throw new Error("Общего блока на той странице больше нет");
      }
      let depth = 0;
      const end = blocks.findIndex((block, index) => index >= at
        && (depth += block.kind === "open" ? 1 : block.kind === "close" ? -1 : 0) === 0);
      const text = blocks.slice(at + 1, end).map(block => block.raw).join("");
      const reader = createEditor({ text, path: source.path, context: () =>
        ({ ...context(), path: source.path, links: source.links, images: source.images, canEdit: false }),
        canEdit: () => false, host: { ...host, canEdit: () => false }, headingTools: () => null,
        tableOptions: tableOptions(source.path, () => false),
        copy: copyText, editRaw: () => {}, onChange: () => {}, onTyped: () => {}, onFocus: () => {}, openLink });
      return { nodes: [reader.root], page: source };
    },
    async runActions(row, text) {
      try {
        for (const action of parseActions(text)) {
          await runAction(row, action);
        }
      } catch (error) {
        toast(problemText(error));
      }
    },
  };
  const relativeTo = target => {
    const steps = folderOf(page.path).split("/").filter(Boolean);
    for (const part of target.split("/")) {
      if (part === "..") {
        steps.pop();
      } else if (part !== ".") {
        steps.push(part);
      }
    }
    return steps.join("/");
  };

  async function runAction(row, { kind, target, text }) {
    if (kind === "insert") {
      editor.addMarkdown(row, text.replace(/\\n/g, "\n"));
    } else if (kind === "open") {
      const path = text.replace(/^\[\[|(\|.*)?\]\]$/g, "");
      go(pageAddress(path.includes("/") && !path.startsWith(".") && /^(StudioDocs|Tools|UITemplates|Prototipes|Production)\//.test(path)
        ? path : relativeTo(path)));
    } else if (kind === "add") {
      const grid = editor.allRows().find(entry => entry.kind === "database"
        && (!target || parseTable(entry.raw).name.toLowerCase() === target.toLowerCase()));
      if (!grid) {
        throw new Error(`На странице нет таблицы «${target}»`);
      }
      const table = parseTable(grid.raw);
      const read = createReader(table, { now: studioNow(Date.now()) });
      const values = Object.fromEntries(Object.entries(parseValues(text)).map(([name, value]) =>
        [name, fillValues(value, table, { cells: table.columns.map(() => "") }, read, { now: studioNow(Date.now()), me: state.me.name })]));
      editor.view.tableOptions(grid).onChange(addRow(grid.raw, values));
      editor.redraw(grid);
      toast("Строка добавлена");
    } else if (kind === "ticket") {
      const item = await addTicket({ type: target || "task", title: text || page.title, link: location.href });
      toast(`Заведена запись ${item.code}`, { label: "Открыть", run: () =>
        open(`${state.config.tracker || "../tracker/"}#/item/${item.code}`, "_blank", "noopener") });
    }
  }

  const ownGrids = () => editor.allRows().filter(entry => entry.kind === "database");
  const nameOf = row => parseTable(row.raw).name;
  const tableOptions = (path, mayEdit) => (row, onChange) => ({
    path, key: row.kind === "linked" ? row.raw.split("\n")[0] : nameOf(row) || row.id, context: { ...context(), path }, canEdit: mayEdit(),
    onChange(next) {
      onChange?.(next);
      editor.root.querySelectorAll(".table-box").forEach(box => box.closest(".block") !== row.element && box.grid?.follow());
    },
    isLinked: row.kind === "linked", pickPage: openPagePick, openPage: target => go(pageAddress(target)), readPage, saveFile: host.saveFile,
    upload: mayEdit() ? file => upload(file) : null,
    ownTables: () => (path === page.path && editor ? ownGrids().map(entry => parseTable(entry.raw)) : null),
    tablesOf: async target => (target.toLowerCase() === page.path.toLowerCase() ? ownGrids().map(entry => parseTable(entry.raw))
      : readTables(target)),
    runAction: action => runAction(row, action),
    async change(operation, given) {
      await saver.save();
      const answer = await call(operation, given);
      await takeNews({});
      return answer;
    },
    async changeOther(target, name, change) {
      if (target.toLowerCase() !== page.path.toLowerCase()) {
        await changeTable(target, name, change);
        return;
      }
      const grid = ownGrids().find(entry => !name || nameOf(entry).toLowerCase() === name.toLowerCase());
      if (!grid) {
        throw new Error(`На странице нет таблицы «${name}»`);
      }
      editor.view.tableOptions(grid).onChange(change(grid.raw, parseTable(grid.raw)));
      editor.redraw(grid);
    },
  });

  // ---------------- the editor and its tools ----------------
  editor = createEditor({
    text: page.text, path: page.path, context, canEdit, host, copy: copyText,
    headingTools: row => makeHeadingTools(row),
    tableOptions: tableOptions(page.path, () => canEdit()),
    editRaw: openRaw, openLink,
    onChange() {
      saver.changed();
      refreshSoon();
    },
    onTyped: (row, before, caret) => texts.onTyped(row, before, caret),
    onFocus: () => {},
    onReady() {
      if (!isGone) {
        readOutline();
        editor.redrawKinds(["toc"]);
        followScroll();
        comments.mark();
        isReady = true;
        if (wantedAnchor) {
          scrollTo(wantedAnchor);
        }
      }
    },
  });
  const holder = make("div", { class: "doc-holder" }, editor.root);
  const selection = addBlockSelection(editor, {
    holder, canEdit,
    copyBlockLink: row => copyText(`${location.href.split("#")[0]}${pageAddress(page.path, blockAnchor(row))}`,
      "Ссылка на блок скопирована"),
    comment: row => comments.about(row, ""), moveToPage, editRaw: openRaw, askBelow, editWidget: openWidget,
  });
  const texts = addTextTools(editor, {
    canEdit, selection, findPages: words => findKnown(words), findItems, people: () => state.people.map(person => person.name), askBelow,
    pick: (row, start, end, entry) => asks.pick(row, start, end, entry), comment: (row, quote) => comments.about(row, quote),
    createPage: async (title, done) => {
      try {
        done(pageMark(await createSubpage(title)));
      } catch (error) {
        toast(problemText(error));
      }
    },
  });
  const upload = async file => {
    const isImage = file.type.startsWith("image/") && file.type !== "image/svg+xml" && file.type !== "image/gif";
    const data = isImage ? await shrinkImage(file) : { bytes: file, type: file.type, name: file.name };
    const saved = await call(isImage ? "image_add" : "file_add",
      { path: page.path, name: data.name, type: data.type, data: await toBase64(data.bytes) });
    page.images[saved.path.toLowerCase()] = saved.id;
    const target = saved.target || saved.markdown.match(/\]\((.*)\)$/)[1];
    const kind = /^video\//.test(file.type) ? "video" : /^audio\//.test(file.type) ? "audio" : "file";
    return { ...saved, target, block: isImage || file.type.startsWith("image/") ? saved.markdown
      : `\`\`\`${kind}\n${kind === "file" ? saved.markdown : target}\n\`\`\`` };
  };

  const asks = createAsks(editor, { path: page.path, pickPage: openPagePick, createSubpage,
    uploadMany: files => Promise.all(files.map(upload)),
    typeSign: (row, caret, sign) => {
      editor.focusRow(row, caret);
      texts.insertAt(sign);
    } });
  const paste = addPaste(editor, { path: page.path, canEdit, selection, upload, offerLink: asks.offerLink });

  async function createSubpage(title) {
    const name = title.replace(/[\\/:*?"<>|#%\r\n[\]]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "Страница";
    const created = await call("create", { path: `${nestOf(page.path)}/${name}.md`, text: `# ${title}\n` });
    page.links[created.path.toLowerCase()] = { path: created.path, title };
    page.children = [...(page.children || []), { path: created.path, title }];
    noteTitles([{ path: created.path, title }]);
    editor.redrawKinds(["subpages"]);
    actions.loadSide();
    return { path: created.path, title };
  }

  function askBelow(row, isAbove = false) {
    const target = row || editor.shownRows().pop();
    const isEmpty = editor.isText(target) && !target.value.trim() && target.kind === "paragraph";
    if (!isEmpty) {
      editor.addBelow(target);
      const shown = editor.siblingsOf(target);
      const added = shown[shown.indexOf(target) + 1];
      if (isAbove) {
        selection.moveTo([added], target, "before");
      }
      editor.focusRow(added, 0);
    } else {
      editor.focusRow(target, 0);
    }
    texts.insertAt("/");
  }

  function openRaw(row) {
    const old = editor.markdownOf(editor.groupOf(row)).trimEnd();
    const area = make("textarea", { class: "raw small", "aria-label": "Markdown блока", spellcheck: "false" });
    area.value = old;
    const opened = formDialog("Изменить как текст", [area], "Готово", () => {
      if (area.value !== old) {
        editor.remember();
        const rows = editor.allRows();
        const at = rows.indexOf(row);
        rows.splice(at, editor.groupOf(row).length, ...rowsOf(area.value));
        editor.arrange();
        editor.changed();
      }
    }, { wide: true });
    area.disabled = !canEdit();
    opened.dialog.querySelector("[data-role=form-submit]").hidden = !canEdit();
  }

  function openWidget(row) {
    if (!canEdit() || LIVE_WIDGETS.includes(row.name)) {
      return;
    }
    editor.remember();
    const { area, element } = editWidget(row, host, {
      onChange(value) {
        Object.assign(row, { value, isChanged: true });
        editor.changed();
      },
      onDone() {
        editor.redraw(row);
        editor.onSelect([row]);
      },
    });
    row.body.replaceChildren(element);
    area.focus();
  }
  editor.root.addEventListener("dblclick", event => {
    const row = editor.rowOf(event.target);
    if (row?.kind === "widget" && !event.target.closest(".widget-edit")) {
      openWidget(row);
    } else if (row && ["frontmatter", "comment"].includes(row.kind)) {
      openRaw(row);
    }
  });
  editor.root.addEventListener("click", event => {
    const row = editor.rowOf(event.target);
    if (row?.kind === "widget" && event.target.closest(".widget-empty, .diagram-box, .math-box") && !event.target.closest("a, button")) {
      openWidget(row);
    } else {
      comments.onPress(event);
    }
  });

  function openLink(link, event) {
    if (link.dataset.file) {
      event.preventDefault();
      host.saveFile(link.dataset.file, link.textContent.trim());
      return;
    }
    // Inside words that can be typed in, a press on a link opens it, as in any page.
    const address = link.getAttribute("href");
    if (link.isContentEditable && address) {
      event.preventDefault();
      if (address.startsWith("#") && !event.ctrlKey && !event.metaKey) {
        go(address);
      } else {
        open(link.href, "_blank", "noopener,noreferrer");
      }
    }
  }

  async function moveToPage(list) {
    const target = await openPagePick("На какую страницу перенести?");
    if (!target) {
      return;
    }
    try {
      await call("append", { path: target.path, text: editor.markdownOf(list.flatMap(editor.groupOf)), from: page.path });
      selection.remove(list);
      toast(`Перенесено на «${target.title}»`, { label: "Открыть", run: () => go(pageAddress(target.path)) });
    } catch (error) {
      toast(problemText(error));
    }
  }

  // ---------------- headings, contents, links to places ----------------
  const headingRows = () => editor.shownRows().filter(row => row.kind === "heading" || (editor.isToggle(row) && row.level));
  function readOutline() {
    outline = outlineOf(editor.readText());
    headingRows().forEach((row, index) => {
      if (row.element && outline[index]) {
        row.element.dataset.anchor = outline[index].anchor;
        row.anchor = outline[index].anchor;
        row.headingText = outline[index].text;
      }
    });
    editor.root.querySelectorAll("[data-anchor]").forEach(element => {
      if (!headingRows().some(row => row.element === element)) {
        delete element.dataset.anchor;
      }
    });
    drawOutline();
    const title = outline.find(entry => entry.level === 1)?.text;
    if (title && title !== page.title) {
      page.title = title;
      document.title = title;
      actions.drawCrumbs(folderOf(page.path), title);
      actions.noteLook(page);
    }
  }
  function refreshSoon() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!isGone) {
        readOutline();
        editor.redrawKinds(["toc"]);
        comments.mark();
      }
    }, REFRESH_MS);
  }

  function makeHeadingTools(row) {
    const heading = row.headingText || "";
    const count = page.comments.filter(comment => !comment.resolved && !comment.reply_to && !comment.block && heading
      && comment.heading === heading).length;
    return make("span", { class: `heading-tools ${count ? "has-comments" : ""}`, contenteditable: "false" },
      iconButton("link", "Ссылка на раздел", () => copyText(`${location.href.split("#")[0]}${pageAddress(page.path, row.anchor || "")}`,
        "Ссылка на раздел скопирована")),
      page.can_comment ? make("button", { type: "button", class: "icon-button", "aria-label": "Обсудить раздел",
        onclick: () => comments.aboutHeading(row.headingText) },
        icon("comment"), count ? make("small", { text: count }) : null) : null);
  }

  // A block has no name in the file: a link holds its first letters and its place.
  const blockAnchor = row => (row.anchor ? row.anchor
    : `~${editor.shownRows().indexOf(row)}~${(row.element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40)}`);
  function scrollTo(anchor) {
    if (!isReady) {
      wantedAnchor = anchor;
      return;
    }
    const block = anchor.match(/^~(\d+)~(.*)$/s);
    const rows = editor.shownRows();
    const row = block ? rows.find(entry => block[2] && entry.element?.textContent.replace(/\s+/g, " ").trim().startsWith(block[2]))
      || rows[Number(block[1])]
      : headingRows().find(entry => entry.anchor === anchor);
    if (!row?.element) {
      toast("Такого раздела на странице больше нет");
      return;
    }
    for (let parent = editor.parentOf(row); parent; parent = editor.parentOf(parent)) {
      if (editor.isToggle(parent) && !editor.view.isOpen(parent)) {
        editor.view.toggle(parent);
      }
    }
    row.element.scrollIntoView({ block: "start" });
    row.element.classList.remove("is-found");
    requestAnimationFrame(() => row.element.classList.add("is-found"));
  }

  const outlineBox = make("nav", { class: "outline", "aria-label": "Содержание" });
  function outlineLinks(onPick) {
    const top = Math.min(6, ...outline.map(entry => entry.level));
    return outline.filter(entry => entry.level <= 3 && entry.text).map(entry => {
      const link = make("a", { href: pageAddress(page.path, entry.anchor), text: entry.text, data: { anchor: entry.anchor },
        onclick: event => {
        event.preventDefault();
        onPick?.();
        history.replaceState(null, "", pageAddress(page.path, entry.anchor));
        scrollTo(entry.anchor);
      } });
      link.style.paddingInlineStart = `${8 + (entry.level - top) * 12}px`;
      return link;
    });
  }
  function drawOutline() {
    const links = outlineLinks();
    outlineBox.replaceChildren(...(links.length > 1 ? links : []));
  }
  function showOutline() {
    const box = make("nav", { class: "dialog-body outline-list" });
    const opened = openDialog("Содержание", box);
    const links = outlineLinks(() => opened.close());
    box.append(...(links.length ? links : [make("p", { class: "soft", text: "На странице нет заголовков." })]));
  }
  let headingWatch = null;
  function followScroll() {
    headingWatch?.disconnect();
    headingWatch = new IntersectionObserver(entries => {
      const seen = entries.find(entry => entry.isIntersecting);
      if (seen) {
        outlineBox.querySelectorAll("a").forEach(link => link.classList.toggle("is-active",
          link.dataset.anchor === seen.target.dataset.anchor));
      }
    }, { rootMargin: "-60px 0px -75% 0px" });
    editor.root.querySelectorAll("[data-anchor]").forEach(heading => headingWatch.observe(heading));
  }

  // ---------------- saving and news ----------------
  const status = make("button", { type: "button", class: "save-state", data: { role: "save-state", state: "saved" },
    onclick: () => saver.save() });
  const say = (name, words = STATE_WORDS[name]) => {
    status.dataset.state = name;
    status.textContent = words;
    status.title = name === "problem" ? "Нажмите, чтобы сохранить снова" : words;
  };
  const saver = createSaver({ path: page.path, rev: page.rev, text: page.text, editor, onState: say,
    onSaved(answer, text) {
      Object.assign(page, { rev: answer.rev, text, pending: answer.pending ?? page.pending, author: state.me.name, updated: Date.now() });
      remember(`page:${page.path}`, page);
      if (answer.merged) {
        toast("Сохранено вместе с чужими правками");
      }
      if (!isGone) {
        drawHead();
        learnLinks(text);
      }
    },
    onFresh(answer) {
      takeAnswer(answer);
    } });
  say(readDraft(page.path) ? "waiting" : "saved");

  // A link typed a moment ago is known to the service only after the save: the names of new pages and files come then.
  const targetsOf = text => (text.match(/\[\[[^\]]+\]\]|\]\([^)]+\)|`[^`\n]+\.md`/g) || []).join();
  let knownTargets = targetsOf(page.text);
  async function learnLinks(text) {
    const targets = targetsOf(text);
    if (targets === knownTargets) {
      return;
    }
    knownTargets = targets;
    const answer = await call("open", { path: page.path }).catch(() => null);
    if (answer && !isGone) {
      Object.assign(page.links, answer.links);
      Object.assign(page.images, answer.images);
      editor.shownRows().filter(row => row.words !== document.activeElement && row.element?.querySelector(".missing-link, .image-place"))
        .forEach(editor.redraw);
    }
  }
  // A page chosen from a list is a known page at once, before the service has seen the link.
  async function findKnown(words) {
    const found = await findPages(words);
    found.forEach(entry => {
      page.links[entry.path.toLowerCase()] ??= { path: entry.path, title: entry.title };
    });
    return found;
  }

  function takeAnswer(answer) {
    const { text, rev, ...rest } = answer;
    const { links, images } = page;
    Object.assign(page, rest, { rev, text, links: Object.assign(links, answer.links), images: Object.assign(images, answer.images) });
    if (!isGone) {
      drawHead();
      drawActions();
      if (!comments.isBusy()) {
        comments.draw();
      }
      refreshSoon();
    }
  }

  // Called by the live room and by the poll.
  async function takeNews({ rev, comments: hasComments }) {
    if (isGone || saver.isBusy() || (rev && rev <= saver.rev() && !hasComments)) {
      return;
    }
    let answer;
    try {
      answer = await call("open", { path: page.path, known: saver.rev() });
    } catch (error) {
      if (!error.isOffline && !isGone && [403, 404].includes(error.status)) {
        actions.openRoute();
      }
      return;
    }
    if (state.offlineSince) {
      actions.backOnline();
    }
    if (isGone) {
      return;
    }
    if (!answer.same) {
      if (saver.takeFresh(answer)) {
        takeAnswer(answer);
        remember(`page:${page.path}`, answer);
        if (answer.author !== state.me.name) {
          toast(`${answer.author}: страница обновилась`);
        }
      }
    } else if (JSON.stringify([answer.comments, answer.suggestions]) !== JSON.stringify([page.comments, page.suggestions])
      && !comments.isBusy()) {
      Object.assign(page, { comments: answer.comments, suggestions: answer.suggestions });
      comments.draw();
    }
  }

  // ---------------- discussion, links back ----------------
  const commentCount = make("small");
  const comments = createComments({ page, editor, outline: () => outline, canComment: () => page.can_comment !== false, canEdit, scrollTo,
    afterDecision: () => takeNews({}),
    onCount: count => {
      commentCount.textContent = count || "";
      headingRows().forEach(row => row.element?.querySelector(".heading-tools")?.replaceWith(makeHeadingTools(row)));
    },
    backlinks: () => (page.backlinks?.length ? make("section", { class: "backlinks" },
      make("h2", { text: `Сюда ссылаются: ${page.backlinks.length}` }),
      page.backlinks.map(link => make("a", { href: pageAddress(link.path) }, icon("page"), make("span", { text: link.title }),
        make("small", { text: folderTitle(folderOf(link.path)) })))) : null) });

  // ---------------- head and actions ----------------
  const main = make("div", { class: "page-main" });
  const screen = make("div", { class: "page" }, main, outlineBox);
  const head = createHead({ page, editor, canEdit, context, upload, reload,
    dress(props) {
      if (!!props.locked !== wasLocked) {
        // Whoever closes the page is locked out too: one press opens it again.
        wasLocked = !!props.locked;
        isUnlocked = false;
        editor.redrawAll();
        drawActions();
      }
      actions.noteLook(page);
      screen.classList.toggle("is-wide", !!props.full_width || isOneTable());
      screen.classList.toggle("is-small", !!props.small_text);
      screen.classList.toggle("font-serif", props.font === "serif");
      screen.classList.toggle("font-mono", props.font === "mono");
      screen.classList.toggle("is-locked", !canEdit());
      screen.classList.toggle("has-cover", !!props.cover);
    } });
  const isOneTable = () => {
    const rows = editor.shownRows().filter(row => row.kind !== "frontmatter" && !(row.kind === "heading" && row.level === 1)
      && (row.value || row.raw).trim());
    return rows.length === 1 && ["database", "linked"].includes(rows[0].kind);
  };
  const drawHead = () => head.draw();

  function drawActions() {
    const star = iconButton("star", page.favourite ? "Убрать из избранного" : "В избранное", toggleFavourite,
      { class: page.favourite ? "is-on" : "", data: { role: "star" } });
    const locked = !page.can_edit ? make("span", { class: "locked",
      title: page.core ? "Правила студии меняет только владелец" : "Вам открыто только чтение" }, icon("lock"),
      make("span", { text: "Только чтение" }))
      : isLocked() ? button("Открыть для правки", unlock, { class: "quiet small", icon: "lock", data: { role: "unlock" } }) : null;
    parts.actions.replaceChildren(...[presence?.box, locked || status,
      page.can_edit || page.published ? iconButton(page.published ? "globe" : "share", "Доступ и публикация",
        () => shareDialog(page, () => takeNews({})), { data: { role: "share" } }) : null,
      make("button", { type: "button", class: "icon-button", title: "Обсуждение", "aria-label": "Обсуждение", data: { role: "comments" },
        onclick: () => comments.foot.scrollIntoView({ block: "start" }) }, icon("comment"), commentCount), star,
      iconButton("more", "Ещё", event => openActions(event.currentTarget), { data: { role: "more" } })].filter(Boolean));
  }

  function unlock() {
    isUnlocked = true;
    editor.redrawAll();
    drawHead();
    drawActions();
    toast(page.core ? "Это правила всей студии: правка сразу подействует на всех" : "Страница открыта для правки");
  }

  function openActions(anchor) {
    const isEditor = page.can_edit;
    openMenu(anchor, [
      { label: "Содержание", icon: "menu", run: showOutline },
      { label: "Найти на странице", icon: "search", note: "Ctrl+F", run: () => findInPage(editor) },
      canEdit() ? { label: "Отменить", icon: "undo", note: "Ctrl+Z", role: "undo", run: () => editor.undo() } : null,
      canEdit() ? { label: "Вид страницы", icon: "text", role: "look", run: head.lookDialog } : null,
      canEdit() ? { label: "Ответственный и проверка", icon: "check", role: "owner", run: head.ownerDialog } : null,
      { label: page.following ? "Не следить" : "Следить за страницей", icon: "bell", role: "follow", run: follow },
      { label: "Скопировать путь", icon: "copy", run: () => copyText(page.path, "Путь скопирован") },
      { label: "Скопировать ссылку", icon: "link", run: () => copyText(location.href, "Ссылка скопирована") },
      { label: "История", icon: "clock", role: "history", run: () => openHistory(page, canEdit(), reload) },
      { label: "Кто читает", icon: "eye", run: head.analyticsDialog },
      !canEdit() && page.can_comment ? { label: "Предложить правку", icon: "edit", role: "suggest", run: suggestChosen } : null,
      canEdit() ? { label: "Предложить правку блока", icon: "edit", role: "suggest", run: suggestChosen } : null,
      { label: "Новая страница рядом", icon: "plus", run: () => actions.newPage() },
      { label: "Новая страница внутри", icon: "plus", role: "new-inside", run: () => actions.newPage(nestOf(page.path)) },
      { label: "Копия страницы", icon: "copy", role: "duplicate", run: duplicatePage },
      { label: "Сохранить как шаблон", icon: "star", run: saveTemplate },
      { label: "Выгрузить", icon: "download", role: "export", run: () => exportDialog({ ...page, text: editor.readText() }) },
      { label: "Загрузить из файла", icon: "share", role: "import", run: () => importDialog(folderOf(page.path)) },
      isEditor ? { label: "Весь текст Markdown", icon: "code", role: "raw", run: rawDialog } : null,
      isEditor ? { label: "Переименовать или перенести", icon: "move", role: "move", run: movePage } : null,
      isEditor ? { label: "В корзину", icon: "trash", danger: true, role: "trash", run: trashPage } : null,
    ], { label: "Действия со страницей" });
  }

  function suggestChosen() {
    const row = selection.selected()[0] || editor.activeRow();
    if (!row) {
      toast("Сначала нажмите на блок, который хотите поправить");
      return;
    }
    comments.suggestDialog(row);
  }
  // Without the right to edit a press chooses a block, so it can be discussed or a change of it proposed.
  editor.root.addEventListener("click", event => {
    const row = editor.rowOf(event.target);
    if (!canEdit() && row && !event.target.closest("a, button, input, summary, .table-box") && !getSelection().toString()) {
      selection.select([row]);
    }
  });

  async function movePage() {
    await saver.save();
    openMove(page, answer => {
      actions.loadSide();
      go(pageAddress(answer.path));
    });
  }

  function rawDialog() {
    const area = make("textarea", { class: "raw", "aria-label": "Текст Markdown", spellcheck: "false", data: { role: "raw-text" } });
    const old = editor.readText();
    area.value = old;
    const shown = area.value;
    formDialog("Текст страницы", [area], "Готово", () => {
      if (area.value !== shown) {
        editor.remember();
        editor.setText(area.value, { isOwn: true });
        editor.changed();
        drawHead();
      }
    }, { wide: true });
  }

  async function follow() {
    try {
      await call("follow", { path: page.path, on: !page.following });
      page.following = !page.following;
      toast(page.following ? "Изменения страницы придут во входящие" : "Больше не следите за страницей");
    } catch (error) {
      toast(problemText(error));
    }
  }

  async function duplicatePage() {
    try {
      await saver.save();
      const copy = await call("duplicate", { path: page.path });
      actions.loadSide();
      go(pageAddress(copy.path));
      toast("Это копия страницы");
    } catch (error) {
      toast(problemText(error));
    }
  }

  function saveTemplate() {
    const title = make("input", { "aria-label": "Название шаблона", value: page.title });
    const only = make("input", { type: "checkbox", checked: true });
    formDialog("Сохранить как шаблон", [line("Название", title), make("label", { class: "scope" }, only,
      make("span", { text: `Только для папки «${folderTitle(folderOf(page.path))}»` }))], "Сохранить", async () => {
      await saver.save();
      await call("template_save", { path: page.path, title: title.value.trim(), ...(only.checked ? { folder: folderOf(page.path) } : {}) });
      toast("Шаблон появится в окне новой страницы");
    });
  }

  async function toggleFavourite() {
    page.favourite = !page.favourite;
    drawActions();
    try {
      await call("favourite", { path: page.path, on: page.favourite });
      actions.loadFavourites();
    } catch (error) {
      page.favourite = !page.favourite;
      drawActions();
      toast(problemText(error));
    }
  }

  async function trashPage() {
    const { path } = page;
    try {
      await saver.save();
      await call("trash", { path });
      localStorage.setItem("wiki_visited", JSON.stringify(readList("wiki_visited").filter(entry => entry.path !== path)));
      toast(page.children?.length ? "Страница со вложенными в корзине" : "Страница в корзине", { label: "Вернуть", run: async () => {
        await call("restore", { path }).catch(error => toast(problemText(error)));
        actions.loadSide();
        go(pageAddress(path));
      } });
      actions.loadSide();
      go("#/");
    } catch (error) {
      toast(problemText(error));
    }
  }

  // ---------------- putting it on the screen ----------------
  const banners = make("div", { class: "page-banners" }, page.conflict ? make("div", { class: "banner is-alert" },
    make("span", { text: "Эту страницу правили и на сайте, и на ПК. Оба текста целы." }),
    button("Сравнить", () => openConflict(page.conflict.id, () => {
      actions.loadSide();
      reload();
    }), { class: "quiet small" })) : null);
  const tail = make("div", { class: "doc-tail", title: "Нажмите, чтобы писать дальше", onclick: () => {
    if (!canEdit()) {
      return;
    }
    const last = editor.shownRows().pop();
    if (last && editor.parentOf(last) === null && last.kind === "paragraph" && !last.value.trim()) {
      editor.focusRow(last, 0);
    } else {
      const tops = [...editor.root.children].map(editor.rowOf);
      editor.addBelow(tops[tops.length - 1]);
      editor.focusRow(editor.rowOf(editor.root.lastElementChild), 0);
    }
  } });
  const rowProps = drawRowProps(page, tableOptions(page.path, () => canEdit())({ kind: "linked", raw: "" }, () => {}));
  main.append(banners, head.element, rowProps, holder, tail, comments.foot);
  document.body.append(texts.bar, texts.phoneBar);
  document.title = page.title;
  drawHead();
  comments.draw();
  drawActions();
  noteVisit(page);
  if (canEdit()) {
    saver.takeDraft();
  }
  joinPage({ page, editor, onNews: takeNews }).then(joined => {
    presence = joined;
    if (isGone) {
      joined.close();
    } else {
      drawActions();
    }
  });

  return {
    element: screen, page, editor, selection, head, scrollTo, save: () => saver.save(), takeNews, isDirty: saver.isDirty,
      find: () => findInPage(editor),
    // The first empty line of a new page, or the end of its title.
    focusStart() {
      const rows = editor.shownRows();
      const target = rows.find(row => editor.isText(row) && !row.value.trim()) || rows.find(row => row.kind === "heading") || rows[0];
      if (target && canEdit() && !isPhone()) {
        editor.focusEnd(target);
      }
    },
    close() {
      isGone = true;
      clearTimeout(refreshTimer);
      headingWatch?.disconnect();
      presence?.close();
      texts.close();
      paste.close();
      comments.clear();
      editor.settle();
      return saver.close();
    },
  };
}
