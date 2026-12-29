// The screen of one page: the head, the blocks (always ready for typing), saving, people, comments, links back and the menu of actions.
import { call, remember } from "./api.js";
import { chooseFiles, createAsks, formDialog, line } from "./asks.js";
import { addAcross } from "./across.js";
import { addBlockExtras } from "./blockextras.js";
import { addBlockSelection } from "./blockselect.js";
import { createComments } from "./comments.js";
import { addDirection } from "./direction.js";
import { followMenu } from "./following.js";
import { settings } from "./settings.js";
import { openConflict, openMove, openPagePick } from "./dialogs.js";
import { devDialog, isDev } from "./devmode.js";
import { createSynced, offerShared } from "./synced.js";
import { button, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { createEditor } from "./editor.js";
import { findInPage } from "./findbar.js";
import { outlineOf } from "./markdown.js";
import { createHead } from "./pagehead.js";
import { addPaste } from "./paste.js";
import { joinPage } from "./presence.js";
import { readProps } from "./props.js";
import { pageAddress } from "./render.js";
import { createSaver, readDraft } from "./saving.js";
import { pickDialog } from "./offline_shelf.js";
import { chooseBlocks } from "./phonebar.js";
import { findItems, readItem } from "./services.js";
import { shareDialog } from "./share.js";
import { extraMenu, wikiPanel } from "./pageextra.js";
import { archiveBanner } from "./shelf.js";
import { actions, copyText, findPages, folderOf, folderTitle, go, isPhone, nestOf, noteTitles, pageMark, parts, problemText, readList,
  state } from "./state.js";
import { drawRowProps } from "./rowprops.js";
import { addBaseTools } from "./newbase.js";
import { rowsOf } from "./rows.js";
import { changeTable, readPage, readTables } from "./sources.js";
import { parseTable, titleText } from "./table.js";
import { buttonDialog, dressButtons, mayGoOn, showSteps, stepsOf } from "./pagebuttons.js";
import { watchSize } from "./help.js";
import { addStartPanel } from "./startpanel.js";
import { openHistory } from "./history.js";
import { mergeWords } from "./textdiff.mjs";
import { letterDialog } from "./ai_sources.js";
import { pageWishes } from "./ai_wiki.js";
import { addTextTools } from "./texttools.js";
import { daysBackDialog } from "./daysback.js";
import { exportDialog, importDialog, saveBlob } from "./transfer.js";
import { uploadAll, uploadFile } from "./uploads.js";
import { addFileDrop } from "./dropfiles.js";
import { addMedia } from "./mediatools.js";
import { addSites } from "./sitetools.js";
import { addCustom } from "./customtools.js";
import { addHelperLine } from "./helperline.js";
import { meetingRows } from "./meeting.js";
import { addTableKeys } from "./tablekeys.js";
import { showSlides, slidesEntry } from "./slides.js";
import { showSiteIcon } from "./siteview.js";
import "./tableview.js";
import { addLinkCard } from "./linkcard.js";
import { noteLinks } from "./side.js";
import { drawInlineMath, editWidget, LIVE_WIDGETS } from "./widgets.js";

const VISITED_LIMIT = 12;
const REFRESH_MS = 400;
const STAY_MS = 5 * 60000;
const MINUTE_MS = 60000;
const OWN_LINK = /^\[\[([^\]|#]+\.md)(?:\|([^\]]*))?\]\]$/;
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
  let comments = null;
  let wasLocked = !!readProps(page.text).locked;
  let isGone = false;
  let presence = null;
  let refreshTimer = 0;
  let editor = null;
  let isReady = false;
  let wantedAnchor = "";
  const peopleNames = new Set([...state.people, ...state.groups, { name: "все" }, { name: "здесь" }].map(entry => entry.name.toLowerCase()));
  const context = () => ({ path: page.path, links: page.links, images: page.images, people: peopleNames, me: state.me.name,
    canEdit: canEdit(), onMath: drawInlineMath, onSite: showSiteIcon });
  const upload = file => uploadFile(page.path, file, page.images);
  const isLocked = () => !isUnlocked && (page.core || !!readProps(editor ? editor.readText() : page.text).locked);
  const canFill = () => page.can_edit && !isLocked() && !comments?.suggesting.isOn();
  const canEdit = () => canFill() && !page.only_rows;      // rows of tables, but not the words around them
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
    drawSynced: (row, target, id) => synced.draw(row, target, id),
    // What a block changes in itself while it stays as it is drawn.
    changeAddress: row => sites.changeAddress(row),
    editCustom: row => custom.edit(row),
    replaceRow(row, markdown) {
      const now = editor.allRows().find(entry => entry.id === row.id);
      if (now) {
        editor.remember();
        editor.addMarkdown(now, markdown);
        editor.allRows().splice(editor.allRows().indexOf(now), 1);
        editor.arrange();
        editor.changed();
      }
    },
    changeRow: (row, fields, options) => editor.view.change(row, fields, options),
    async runActions(row) {
      try {
        const text = stepsOf(row.value);
        if (await mayGoOn(text)) {
          const buttons = () => editor.allRows().filter(entry => entry.kind === "widget" && entry.name === "button");
          await saver.save();
          const at = buttons().indexOf(row);
          const answer = await call("page_press", { path: page.path, button: String(at + 1) });
          await takeNews({});
          // The page may have been drawn anew by the change that just came: the button is found again.
          await screenSteps(buttons()[at] || null)(answer);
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

  function openTarget(words) {
    const goal = words.replace(/^\[\[|(\|.*)?\]\]$/g, "").trim();
    if (/^https?:\/\//i.test(goal)) {
      open(goal, "_blank", "noopener,noreferrer");
      return;
    }
    go(pageAddress(goal.includes("/") && !goal.startsWith(".") && /^(StudioDocs|Tools|UITemplates|Prototipes|Production)\//.test(goal)
      ? goal : relativeTo(goal)));
  }
  // Beside the button, or at the start or the end of the page.
  function insertBy(row, where, text) {
    const shown = editor.shownRows();
    const last = shown[shown.length - 1];
    const added = editor.addMarkdown(where === "end" || !row ? last : row, text);
    const first = shown.find(entry => entry.kind !== "frontmatter" && !(entry.kind === "heading" && entry.level === 1));
    if (where === "above" || (where === "start" && first)) {
      selection.moveTo(added, where === "above" ? row : first, "before");
    }
  }
  const screenSteps = row => answer => showSteps(answer, { open: openTarget, insert: (where, text) => insertBy(row, where, text) });

  const ownGrids = () => editor.allRows().filter(entry => entry.kind === "database");
  const nameOf = row => parseTable(row.raw).name;
  const tableOptions = (path, mayEdit) => (row, onChange) => ({
    path, key: row.kind === "linked" ? row.raw.split("\n")[0] : nameOf(row) || row.id, context: { ...context(), path }, canEdit: mayEdit(),
    onlyRows: page.only_rows, limits: () => (path === page.path ? page.tables : null), reload: () => saver.save().then(reload),
    onChange(next) {
      onChange?.(next);
      editor.root.querySelectorAll(".table-box").forEach(box => box.closest(".block") !== row.element && box.grid?.follow());
    },
    isLinked: row.kind === "linked", pickPage: openPagePick, openPage: target => go(pageAddress(target)), readPage, saveFile: host.saveFile,
    upload: mayEdit() ? file => upload(file) : null,
    ownTables: () => (path === page.path && editor ? ownGrids().map(entry => parseTable(entry.raw)) : null),
    tablesOf: async target => (target.toLowerCase() === page.path.toLowerCase() ? ownGrids().map(entry => parseTable(entry.raw))
      : readTables(target)),
    call, showSteps: answer => screenSteps(row)(answer),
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

  // A text of another place inside this page: an old version is only looked at, a shared block may be typed in.
  function makeReader(text, source = page, { mayEdit = () => false, onChange = () => {}, history } = {}) {
    return createEditor({ text, path: source.path, context: () =>
      ({ ...context(), path: source.path, links: source.links, images: source.images, canEdit: mayEdit() }),
      canEdit: mayEdit, host: { ...host, canEdit: mayEdit }, headingTools: () => null,
      tableOptions: tableOptions(source.path, mayEdit), history: history && (() => history),
      copy: copyText, editRaw: () => {}, onChange, onTyped: () => {}, onFocus: () => {}, openLink });
  }
  const synced = createSynced({ path: page.path, canEdit, makeEditor: makeReader, editor: () => editor,
    openPage: path => go(pageAddress(path)), settle: () => saver.save(), onLoose: () => takeNews({ comments: true }) });

  // ---------------- the editor and its tools ----------------
  editor = createEditor({
    text: page.text, path: page.path, context, canEdit, host, copy: copyText,
    headingTools: row => makeHeadingTools(row),
    tableOptions: tableOptions(page.path, canFill),
    editRaw: openRaw, openLink,
    history: () => saver.session,
    onChange(place) {
      saver.changed(place);
      bases?.follow();
      starter?.follow();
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
  dressButtons(editor.root, { valueOf: element => editor.rowOf(element)?.value, canEdit: () => canEdit(), edit: element => openWidget(editor.rowOf(element)) });
  const bases = addBaseTools(editor, { holder, canEdit: () => canEdit() });
  const extras = addDirection(addBlockExtras(editor, { path: page.path, canEdit, readPage, createPage: createSubpage,
    openPage: path => go(pageAddress(path)), showFrom: row => startShow(row),
    trashPage: path => call("trash", { path }).then(() => {
      toast("Страница в корзине");
      actions.loadSide();
    }).catch(error => toast(problemText(error))),
    pictureTarget: done => chooseFiles("image/*", false, ([file]) =>
      upload(file).then(saved => done(saved.target)).catch(error => toast(problemText(error)))) }),
  { editor, canEdit });
  const selection = addBlockSelection(editor, {
    holder, canEdit, extras,
    copyBlockLink: row => copyBlockLink(row),
    comment: row => comments.about(row, ""), moveToPage, editRaw: openRaw, askBelow, editWidget: openWidget,
  });
  editor.across = addAcross(editor, { canEdit, clearBlocks: () => selection.select([]) });
  const copyBlockLink = row => copyText(`${location.href.split("#")[0]}${pageAddress(page.path, blockAnchor(row))}`, "Ссылка на блок скопирована");
  const texts = addTextTools(editor, {
    canEdit, selection, findPages: words => findKnown(words), findItems, people: () => state.people.map(person => person.name), askBelow,
    pick: (row, start, end, entry) => asks.pick(row, start, end, entry), comment: (row, quote) => comments.about(row, quote),
    commands: { selection, extras, moveToPage, copyBlockLink, comment: (row, quote) => comments.about(row, quote) },
    groups: () => state.groups || [],
    createPage: async (title, done, { isElsewhere = false } = {}) => {
      try {
        const place = isElsewhere ? await openPagePick("Внутри какой страницы создать?") : null;
        if (isElsewhere && !place) {
          return;
        }
        done(pageMark(await createSubpage(title, undefined, place?.path || page.path)));
      } catch (error) {
        toast(problemText(error));
      }
    },
  });
  const linkCard = addLinkCard(editor, { canEdit });
  // @здесь needs to know who has the page open now; «сегодня» in a text becomes «вчера» at midnight.
  const stayTimer = setInterval(() => !document.hidden && call("visit", { path: page.path, stay: true }).catch(() => {}), STAY_MS);
  let shownDay = new Date().toDateString();
  const dayTimer = setInterval(() => {
    if (shownDay !== new Date().toDateString()) {
      shownDay = new Date().toDateString();
      editor.redrawAll();
    }
  }, MINUTE_MS);
  const media = addMedia(editor, { path: page.path, canEdit, canComment: () => !!page.can_comment, context, upload: file => upload(file),
    pickPage: openPagePick, commentPlace: (row, quote) => comments.about(row, quote), saveFile: host.saveFile });
  const custom = addCustom(editor, { path: page.path, canEdit, pickPage: openPagePick, settle: () => saver.save() });
  const helper = addHelperLine(editor, { path: page.path, canEdit, read: text => makeReader(text).root });
  addTableKeys(editor.root);
  const sites = addSites(editor, { path: page.path, canEdit, images: () => page.images });

  const starter = addStartPanel(editor, { page, canEdit, help: row => helper.open(row) });
  holder.append(starter.element);

  const asks = createAsks(editor, { path: page.path, pickPage: openPagePick, createSubpage, openPage: path => go(pageAddress(path)),
    settle: () => saver.save(), onLoose: () => takeNews({ comments: true }),
    async uploadMany(files) {
      const saved = [];
      const { problems, notes } = await uploadAll(page.path, files, page.images, entry => saved.push(entry));
      toast([...problems, ...notes].join(". ") || "Готово");
      return saved;
    },
    async fromWeb(url) {
      const saved = await call("file_from_web", { path: page.path, url });
      page.images[saved.path.toLowerCase()] = saved.id;
      return saved;
    },
    putSite: sites.putSite, askCustom: put => custom.ask(put), askLibrary: put => custom.askLibrary(put), askHelp: row => helper.open(row),
    // Who has the page open now is at the meeting.
    meetingRows: async () => meetingRows([...new Set([state.me.name, ...(presence?.names?.() || [])])]),
    typeSign: (row, caret, sign) => {
      editor.focusRow(row, caret);
      texts.insertAt(sign);
    } });
  // Before paste.js: a drop that a table took is not put under it once more.
  addFileDrop(editor, { canEdit, uploadAll: (files, onEach) => uploadAll(page.path, files, page.images, onEach) });
  const paste = addPaste(editor, { path: page.path, canEdit, selection, offerLink: sites.offerLink,
    uploadAll: (files, onEach) => uploadAll(page.path, files, page.images, onEach),
    offerShared: (added, copied) => offerShared(editor, added, copied, { path: page.path, settle: () => saver.save() }) });

  async function createSubpage(title, text = `# ${title}\n`, parent = page.path) {
    const name = title.replace(/[\\/:*?"<>|#%\r\n[\]]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "Страница";
    const created = await call("create", { path: `${nestOf(parent)}/${name}.md`, text, from: page.path });
    page.links[created.path.toLowerCase()] = { path: created.path, title };
    if (parent === page.path) {
      page.children = [...(page.children || []), { path: created.path, title }];
    }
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
    const whole = editor.readText();
    const area = make("textarea", { class: "raw small", "aria-label": "Markdown блока", spellcheck: "false" });
    area.value = old;
    const opened = formDialog("Изменить как текст", [area], "Готово", () => {
      if (area.value !== old) {
        editor.remember();
        const rows = editor.allRows();
        const at = rows.indexOf(row);
        if (at < 0 || editor.markdownOf(editor.groupOf(row)).trimEnd() !== old) {
          // Somebody has changed the block while the window was open.
          const changed = whole.replace(old, () => area.value);
          editor.setText(mergeWords(whole, changed, editor.readText()).text);
          editor.changed();
          return;
        }
        rows.splice(at, editor.groupOf(row).length, ...rowsOf(area.value));
        editor.arrange();
        editor.changed();
      }
    }, { wide: true });
    area.disabled = !canEdit();
    opened.dialog.querySelector("[data-role=form-submit]").hidden = !canEdit();
  }

  function openWidget(row) {
    if (!canEdit() || [...LIVE_WIDGETS, "meeting"].includes(row.name)) {
      return;
    }
    if (row.name === "custom") {
      custom.open(row);
      return;
    }
    if (row.name === "button") {
      buttonDialog({ path: page.path, value: row.value, tables: () => ownGrids().map(entry => parseTable(entry.raw)), tablesOf: readTables, pickPage: openPagePick,
        onSave(lines) {
          editor.remember();
          Object.assign(row, { value: lines.join("\n"), isChanged: true });
          editor.redraw(row);
          editor.changed();
        } });
      return;
    }
    editor.remember();
    let known = row.value;
    const { area, element } = editWidget(row, host, {
      onChange(value) {
        const joined = row.value === known ? value : mergeWords(known, value, row.value).text;
        known = value;
        Object.assign(row, { value: joined, isChanged: true });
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
  function tellLinks() {
    noteLinks(page.path, editor.allRows().map(row => (row.kind === "paragraph" ? row.value.trim().match(OWN_LINK) : null))
      .filter(Boolean).map(([, path, label]) => ({ path, title: page.links[path.toLowerCase()]?.title || label || path }))
      .filter(link => !(page.children || []).some(child => child.path === link.path)));
  }

  function readOutline() {
    tellLinks();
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
        synced.follow();
        comments.mark();
        size.check();
        dispatchEvent(new Event("wiki-change"));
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
    if (/^suggestion:\d+$/.test(anchor)) {
      comments.showSuggestion(Number(anchor.slice(11)));
      return;
    }
    if (/^comment:\d+$/.test(anchor)) {
      comments.show(Number(anchor.slice(8)));
      return;
    }
    if (!isReady) {
      wantedAnchor = anchor;
      return;
    }
    const inside = anchor.match(/^(row|view):([^/]*)\/(.+)$/s);
    if (inside) {
      openInTable(...inside.slice(1));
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
    editor.reveal(row);
    row.element.scrollIntoView({ block: "start" });
    row.element.classList.remove("is-found");
    requestAnimationFrame(() => row.element.classList.add("is-found"));
  }

  // "row:Задачи/Чай" opens a row, "view:Задачи/Доска" a view of a table of this page.
  function openInTable(kind, tableName, name) {
    const same = (first, second) => first.trim().toLowerCase() === second.trim().toLowerCase();
    const box = [...editor.root.querySelectorAll(".table-box")].find(entry => entry.grid?.table && same(entry.grid.table.name, tableName));
    const goal = kind === "row" ? box?.grid.table.rows.find(row => same(titleText(row.cells[0]), name)) : box?.grid.table.views.find(view => same(view.name, name));
    if (!goal) {
      toast(kind === "row" ? "Такой строки на странице больше нет" : "Такого вида на странице больше нет");
      return;
    }
    box.scrollIntoView({ block: "start" });
    if (kind === "row") {
      box.grid.openRow(goal);
    } else {
      box.grid.chooseView(goal.name);
    }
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
  const saver = createSaver({ path: page.path, rev: page.rev, text: page.text, editor, person: state.me.name, onState: say,
    canWrite: () => page.can_edit, personOf: connection => presence?.nameOf(connection), send: message => presence?.send(message) || false, onSession: () => presence?.tellPlace(),
    onSaved(answer, text) {
      noteVersion({ rev: answer.rev, text, pending: answer.pending ?? page.pending, author: state.me.name });
    },
    // Another person of this page has saved for everybody.
    onBase(rev) {
      noteVersion({ rev, text: saver.text(), author: savedBy.get(rev) || page.author });
    },
    onFresh(answer) {
      takeAnswer(answer);
      remember(`page:${page.path}`, page);
      if (answer.author !== state.me.name) {
        toast(`${answer.author}: страница обновилась`);
      }
    } });
  const savedBy = new Map();   // version -> who has saved it, from the news of the room
  function noteVersion(given) {
    Object.assign(page, given, { updated: Date.now() });
    remember(`page:${page.path}`, page);
    if (!isGone) {
      drawHead();
      learnLinks(page.text);
    }
  }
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
      comments.draw();
      refreshSoon();
    }
  }

  // Called by the live room and by the poll.
  async function takeNews({ rev, author, live, comments: hasComments, access }) {
    if (isGone) {
      return;
    }
    if (access) {
      reload();   // closed, opened to more people, moved or in the trash: the page is asked for anew and says which
      return;
    }
    if (rev && !hasComments) {
      savedBy.set(rev, author);
      if (rev === page.rev && author !== page.author) {
        noteVersion({ author });
      }
      saver.session.news({ rev, live });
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
    if (answer.room !== page.room) {
      reload();
      return;
    }
    if (!answer.same) {
      dispatchEvent(new Event("wiki-change"));
      saver.takeFresh(answer);
    }
    const talkOf = source => JSON.stringify([source.comments, source.suggestions, source.marks]);
    if (talkOf(answer) !== talkOf(page)) {
      Object.assign(page, { comments: answer.comments, suggestions: answer.suggestions, marks: answer.marks });
      Object.assign(page.images, answer.images);
      comments.draw();
    }
  }

  // ---------------- discussion, links back ----------------
  const commentCount = make("small");
  comments = createComments({ page, editor, outline: () => outline, canComment: () => page.can_comment !== false, canEdit, scrollTo,
    afterDecision: () => takeNews({}),
    onCount: count => {
      commentCount.textContent = count || "";
      headingRows().forEach(row => row.element?.querySelector(".heading-tools")?.replaceWith(makeHeadingTools(row)));
    },
  });

  // Who leads here: under the head of the page, opened by a press (or always open, or not shown at all: the look of the page).
  const backlinks = make("details", { class: "backlinks" });
  function drawBacklinks(mode) {
    const links = page.backlinks || [];
    backlinks.hidden = mode === "off" || !links.length;
    backlinks.open = mode === "open" || backlinks.open;
    backlinks.replaceChildren(make("summary", { text: `Сюда ссылаются: ${links.length}` }), ...links.map(link =>
      make("a", { href: pageAddress(link.path) }, icon("page"), make("span", { text: link.title }),
        make("small", { text: folderTitle(folderOf(link.path)) }))));
  }

  // ---------------- head and actions ----------------
  const main = make("div", { class: "page-main" });
  const screen = make("div", { class: "page" }, main, outlineBox);
  const head = createHead({ page, editor, canEdit, context, upload, openHistory: showHistory,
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
      screen.classList.toggle("no-outline", !!props.no_outline);
      editor.root.spellcheck = !props.no_spellcheck;
      drawBacklinks(props.backlinks || "");
      // What a person has chosen for themselves goes before the look of the page.
      const talk = settings.own.talk === "full" ? "" : settings.own.talk || props.discussions;
      screen.classList.toggle("talk-off", talk === "off");
      screen.classList.toggle("talk-short", talk === "short" && !isTalkOpen);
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
      : page.only_rows ? make("span", { class: "locked", title: "Текст, колонки и виды меняют другие" }, icon("table"),
        make("span", { text: page.only_rows === "add" ? "Добавление строк" : "Правка строк" }))
      : isLocked() ? button("Открыть для правки", unlock, { class: "quiet small", icon: "lock", data: { role: "unlock" } }) : null;
    parts.actions.replaceChildren(...[presence?.box, comments.suggesting.isOn() ? button("Предлагаю правки", () => setSuggesting(false),
      { class: "suggest-chip small", icon: "close", data: { role: "suggest-off" } }) : null, locked, !locked || page.only_rows ? status : null,
      page.can_edit || page.published ? iconButton(page.published ? "globe" : "share", "Доступ и публикация",
        () => shareDialog(page, () => takeNews({})), { data: { role: "share" } }) : null,
      make("button", { type: "button", class: "icon-button", title: "Обсуждение", "aria-label": "Обсуждение", data: { role: "comments" },
        onclick: showTalk }, icon("comment"), commentCount), star,
      iconButton("more", "Ещё", event => openActions(event.currentTarget), { data: { role: "more" } })].filter(Boolean));
  }

  // Discussions that are off or short come out by a press; the look in the document does not change.
  let isTalkOpen = false;
  function showTalk() {
    isTalkOpen = true;
    screen.classList.remove("talk-off", "talk-short");
    comments.panel.toggle();
  }

  function unlock() {
    isUnlocked = true;
    editor.redrawAll();
    drawHead();
    drawActions();
    // The lock stays in the document: only this screen of this person is open, until the page is opened anew.
    toast(page.core ? "Это правила всей студии: правка сразу подействует на всех" : "Открыто только для вас, для других замок остался",
      head.props().locked ? { label: "Снять для всех", run: () => {
        head.change({ locked: false });
        toast("Замок снят для всех");
      } } : undefined);
  }

  // From the chosen block, without one from the title.
  const startShow = (from = selection.selected()[0]) => showSlides({ page, editor, context, from, makeReader: text => makeReader(text) });

  function openActions(anchor) {
    const isEditor = page.can_edit && !page.only_rows;
    openMenu(anchor, [
      ...(isPhone() && canEdit() ? [{ label: "Снять фото", icon: "image", role: "photo", run: () => asks.photo(editor.activeRow() || editor.shownRows().pop()) },
        { label: "Выбрать блоки", icon: "check", role: "choose-blocks", run: () => chooseBlocks(selection) }] : []),
      { label: "Содержание", icon: "menu", run: showOutline },
      slidesEntry(() => startShow()),
      { label: "Мурка", icon: "murka", role: "page-assistant", run: () => openMenu(anchor, pageWishes(page), { label: "Мурка со страницей" }) },
      { label: "Отправить письмом", icon: "share", role: "page-letter", run: () => letterDialog(page) },
      { label: "Раскрыть и свернуть всё", icon: "chevron", note: "Ctrl+Alt+T", role: "toggle-all", run: () => extras.toggleAll() },
      { label: "Найти на странице", icon: "search", note: "Ctrl+F", run: () => findInPage(editor) },
      canEdit() ? { label: "Отменить", icon: "undo", note: "Ctrl+Z", role: "undo", run: () => editor.undo() } : null,
      canEdit() ? { label: "Вид страницы", icon: "text", role: "look", run: head.lookDialog } : null,
      canEdit() ? { label: "Ответственный и проверка", icon: "check", role: "owner", run: head.ownerDialog } : null,
      { label: page.following ? "Вы следите: что присылать" : "Следить за страницей", icon: "bell", role: "follow",
        run: () => followMenu(parts.actions.querySelector("[data-role=more]") || parts.actions, page) },
      { label: "Вести об этой странице", icon: "list", role: "page-news", run: () => go(`#/inbox/${encodeURIComponent(page.path)}`) },
      { label: "Скопировать путь", icon: "copy", run: () => copyText(page.path, "Путь скопирован") },
      { label: "Скопировать ссылку", icon: "link", run: () => copyText(location.href, "Ссылка скопирована") },
      { label: "История", icon: "clock", role: "history", run: showHistory },
      { label: "Кто читает", icon: "eye", run: head.analyticsDialog },
      !canEdit() && page.can_comment ? { label: "Предложить правку", icon: "edit", role: "suggest", run: suggestChosen } : null,
      canEdit() ? { label: "Предложить правку блока", icon: "edit", role: "suggest", run: suggestChosen } : null,
      page.can_comment !== false ? { label: comments.suggesting.isOn() ? "Править самому" : "Режим «предлагаю правки»", icon: "edit", role: "suggest-mode",
        run: () => setSuggesting(!comments.suggesting.isOn()) } : null,
      { label: "Новая страница рядом", icon: "plus", run: () => actions.newPage() },
      { label: "Новая страница внутри", icon: "plus", role: "new-inside", run: () => actions.newPage(nestOf(page.path)) },
      { label: "Копия страницы", icon: "copy", role: "duplicate", run: duplicatePage },
      { label: "Сохранить как шаблон", icon: "star", run: saveTemplate },
      { label: "Читать без интернета", icon: "download", role: "offline", run: () => pickDialog(page) },
      { label: "Выгрузить", icon: "download", role: "export", run: () => saver.save().then(() => exportDialog(page)) },
      isDev() ? { label: "Для программ", icon: "code", role: "dev", run: () => saver.save().then(() => devDialog(page)) } : null,
      { label: "Печать", icon: "page", role: "print", run: () => setTimeout(() => print(), 200) },
      { label: "Загрузить из файла", icon: "share", role: "import", run: () => importDialog(folderOf(page.path), page) },
      isEditor ? { label: "Весь текст Markdown", icon: "code", role: "raw", run: rawDialog } : null,
      isEditor ? { label: "Переименовать или перенести", icon: "move", role: "move", run: movePage } : null,
      isEditor ? { label: "Вернуть на день", icon: "clock", role: "days-back", run: () => saver.save().then(() => daysBackDialog(page, { isOwner: state.me.role === "owner", reload })) } : null,
      isEditor && page.level === "full" ? { label: "Сделать пространством", icon: "board", role: "to-space", run: () => actions.newSpace(page) } : null,
      ...extraMenu({ page, head, canEdit, reload: () => saver.save().then(reload) }),
      isEditor ? { label: "В корзину", icon: "trash", danger: true, role: "trash", run: trashPage } : null,
    ], { label: "Действия со страницей" });
  }

  // In this mode the text itself cannot be changed by this person: what they write in it becomes suggestions.
  async function setSuggesting(isOn) {
    await saver.save();
    if (isOn && saver.isDirty()) {
      toast("Сначала должна сохраниться ваша последняя правка");
      return;
    }
    await comments.suggesting.turn(isOn);
    editor.redrawAll();
    drawActions();
    comments.mark();
    toast(comments.suggesting.isOn() ? "Нажмите на абзац и пишите: страница не изменится, пока правку не примут" : "Снова обычная правка");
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
        editor.setText(mergeWords(old, area.value, editor.readText()).text);
        editor.changed();
        drawHead();
      }
    }, { wide: true });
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
    const about = make("input", { "aria-label": "О чём шаблон", maxlength: 300 });
    const part = make("input", { "aria-label": "Раздел галереи", maxlength: 40, placeholder: "Например, Встречи" });
    const twin = make("select", { "aria-label": "Английский вариант шаблона" }, make("option", { value: "", text: "Нет, это свой шаблон" }));
    call("template_gallery", {}).then(answer => twin.append(...answer.templates.filter(entry => entry.id.includes("/")).map(entry => make("option", { value: entry.id, text: entry.title })))).catch(() => {});
    formDialog("Сохранить как шаблон", [line("Название", title), make("label", { class: "scope" }, only,
      make("span", { text: `Только для папки «${folderTitle(folderOf(page.path))}»` })), line("О чём он, одной фразой", about), line("Раздел галереи", part),
      line("Это английский вариант шаблона", twin, "На странице шаблона можно взять любой из двух")], "Сохранить", async () => {
      await saver.save();
      await call("template_save", { path: page.path, title: title.value.trim(), ...(only.checked ? { folder: folderOf(page.path) } : {}),
        ...(about.value.trim() ? { about: about.value.trim() } : {}), ...(part.value.trim() ? { section: part.value.trim() } : {}), ...(twin.value ? { english_of: twin.value } : {}) });
      toast("Шаблон в галерее и в окне новой страницы", { label: "Галерея", run: () => go("#/templates") });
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

  async function showHistory() {
    await saver.save();
    openHistory({ page, canEdit: canEdit(), reload, makeReader, change(work) {
      if (work === "undo") {
        editor.undo();
      } else if (work) {
        editor.remember();
        editor.setText(work(editor.readText()));
        editor.changed();
      }
      return editor.readText();
    } });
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
  const size = watchSize({ page, editor, canEdit });
  banners.append(size.banner);
  size.check();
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
  const rowProps = drawRowProps(page, tableOptions(page.path, () => canEdit())({ kind: "linked", raw: "" }, () => {}), { readText: () => editor.readText(), putText(text) {
    const shown = editor.shownRows();
    editor.remember();
    editor.addMarkdown(shown[shown.length - 1], text);
    editor.changed();
  } });
  banners.append(...[archiveBanner(page, reload)].filter(Boolean));
  main.append(banners, head.element, comments.top, backlinks, rowProps, holder, tail, comments.foot);
  if (page.text !== undefined && readProps(page.text).wiki) {
    head.element.after(wikiPanel({ page, canEdit, reload, show: isHome => main.classList.toggle("is-list", !isHome) }));
  }
  document.body.append(texts.bar, texts.phoneBar);
  document.title = page.title;
  drawHead();
  comments.draw();
  drawActions();
  noteVisit(page);
  if (canEdit()) {
    saver.takeDraft();
  }
  joinPage({ page, editor, holder, session: saver.session, onNews: takeNews }).then(joined => {
    presence = joined;
    if (isGone) {
      joined.close();
    } else {
      drawActions();
    }
  });

  return {
    element: screen, page, editor, selection, head, scrollTo, save: () => saver.save(), takeNews, isDirty: saver.isDirty,
      find: () => findInPage(editor), toggleAll: () => extras.toggleAll(), startShow: () => startShow(), text: () => editor.readText(),
      savingState: () => ({ "Сохранение": status.textContent }),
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
      synced.close();
      selection.close();
      clearTimeout(refreshTimer);
      headingWatch?.disconnect();
      presence?.close();
      clearInterval(stayTimer);
      clearInterval(dayTimer);
      linkCard.close();
      texts.close();
      paste.close();
      comments.clear();
      editor.settle();
      return saver.close();
    },
  };
}
