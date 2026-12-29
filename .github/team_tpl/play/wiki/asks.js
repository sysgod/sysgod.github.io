// Blocks that need an answer first: which page, which file, which address, which date. pick() is what the "/" menu calls.
import { newSyncedId, syncedMenu } from "./synced.js";
import { call } from "./api.js";
import { button, make, openDialog, openMenu, toast } from "./dom.js";
import { parseBlocks } from "./markdown.js";
import { newRow, rowsOf } from "./rows.js";
import { findItems, listBoards, statusWords } from "./services.js";
import { copyText, nestOf, pageMark, problemText, relativePath } from "./state.js";
import { parseTable } from "./table.js";
import { pickSign } from "./signpick.js";
import { SITE_NAMES } from "./widgets.js";

const FILE_KINDS = { image: "image/*", gallery: "image/*", video: "video/*", audio: "audio/*", file: "" };
export const line = (label, input, note = "") => make("label", { class: "form-line" }, make("span", { text: label }), input,
  note ? make("small", { class: "soft", text: note }) : null);

// A small window with fields. build(close) gives the elements, onSave returns false to stay open.
export function formDialog(title, fields, submitLabel, onSave, options = {}) {
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const submit = make("button", { type: "submit", class: "primary", text: submitLabel, data: { role: "form-submit" } });
  const opened = openDialog(title, make("form", { class: "dialog-body", onsubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      if ((await onSave()) !== false) {
        opened.close();
      }
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
    }
    submit.disabled = false;
  } }, fields, problem, make("div", { class: "actions" }, options.extra || null, submit)), options);
  opened.dialog.querySelector("input, textarea, select")?.focus();
  return opened;
}

// isCamera: a phone opens its camera at once, a computer has none and asks for a file.
export function chooseFiles(accept, isMany, onPick, isCamera = false) {
  const input = make("input", { type: "file", accept: accept || null, multiple: isMany, capture: isCamera ? "environment" : null, hidden: true, data: { role: "file" } });
  input.addEventListener("change", () => {
    input.remove();
    if (input.files.length) {
      onPick([...input.files]);
    }
  });
  document.body.append(input);
  input.click();
}

export function emojiMenu(anchor, onPick, { canClear = false } = {}) {
  pickSign(onPick, { canClear, onlyEmoji: true });
}

// options: { path, pickPage(), uploadMany(files), fromWeb(url), putSite(row, look, url), tables() names of this page, createSubpage(title),
// relink() }
export function createAsks(editor, options) {
  function put(row, added) {
    editor.remember();
    const isEmpty = editor.isText(row) && !row.value.trim();
    const rows = editor.allRows();
    if (isEmpty) {
      rows.splice(rows.indexOf(row), 1, ...added);
    } else {
      editor.insertAfter(row, ...added);
    }
    editor.arrange();
    editor.changed();
    const first = added.find(entry => entry.words);
    if (first) {
      editor.focusRow(first, 0);
      return;
    }
    const last = added[added.length - 1];
    const next = editor.shownRows()[editor.shownRows().indexOf(added.find(entry => entry.element)) + 1];
    if (added[0].kind === "divider" && !(next?.kind === "paragraph" && !next.value.trim())) {
      editor.addBelow(last);
      editor.focusRow(editor.shownRows()[editor.shownRows().indexOf(added[0]) + 1], 0);
    } else {
      editor.onSelect([added[0]]);
    }
  }

  const widgetRow = (name, value) => newRow({ kind: "widget", name, fence: "```", info: name }, value);
  const putWidget = (row, name, lines) => put(row, [widgetRow(name, lines.filter(Boolean).join("\n"))]);
  const putWords = (row, caret, markdown) => {
    editor.focusRow(row, caret);
    editor.replaceRange(row, caret, caret, `${markdown} `);
  };

  function askAddress(row, { title, name, note }) {
    const address = make("input", { type: "url", placeholder: "https://…", "aria-label": "Адрес", required: true });
    formDialog(title, [line("Адрес", address, note)], "Вставить", async () => {
      const url = address.value.trim();
      await options.putSite(row, name, url);
    });
  }

  function askFile(row, name) {
    const load = async files => {
      toast("Загружаю…");
      try {
        const saved = await options.uploadMany(files);
        if (!saved.length) {
          return;
        }
        if (name === "image" || name === "photo") {
          put(row, saved.map(entry => newRow({ kind: "paragraph" }, entry.markdown)));
        } else if (name === "gallery") {
          putWidget(row, "gallery", saved.map(entry => entry.markdown));
        } else {
          put(row, saved.flatMap(entry => rowsOf(entry.block)));
        }
      } catch (error) {
        toast(error.message);
      }
    };
    if (name === "gallery" || name === "photo") {
      chooseFiles("image/*", name === "gallery", load, name === "photo");
      return;
    }
    const isImage = name === "image";
    const address = make("input", { "aria-label": "Адрес или путь",
      placeholder: isImage ? "https://site.com/kartinka.png" : name === "video"
      ? "https://youtube.com/… или videos/имя.mp4" : "files/имя.pdf" });
    const opened = formDialog({ image: "Картинка", video: "Видео", audio: "Звук", file: "Файл" }[name],
      [button("Выбрать с устройства", () => {
      opened.close();
      chooseFiles(FILE_KINDS[name], true, load);
    }, { class: "quiet", icon: isImage ? "image" : "file", data: { role: "from-device" } }), line("Или адрес", address,
      isImage ? "Картинка скачается и ляжет рядом со страницей" : "Адрес в сети или путь от папки этой страницы")], "Вставить",
      async () => {
      const value = address.value.trim();
      if (!value) {
        return false;
      }
      if (isImage && /^https?:/i.test(value)) {
        const saved = await options.fromWeb(value);
        put(row, [newRow({ kind: "paragraph" }, saved.markdown)]);
        return true;
      }
      if (isImage) {
        put(row, [newRow({ kind: "paragraph" }, `![](${/[\s()]/.test(value) ? `<${value}>` : value})`)]);
        return true;
      }
      putWidget(row, name, [name === "file" ? `[${value.split("/").pop()}](${value})` : value]);
      return true;
    });
  }

  function askItem(row) {
    const field = make("input", { "aria-label": "Номер или слова", placeholder: "B-12 или слова из заголовка" });
    const list = make("div", { class: "result-list" });
    const use = code => {
      opened.close();
      putWidget(row, "item", [code]);
    };
    let number = 0;
    field.addEventListener("input", async () => {
      const mine = ++number;
      const found = field.value.trim().length > 1 ? await findItems(field.value.trim()) : [];
      if (mine === number) {
        list.replaceChildren(...found.map(item => make("button", { type: "button", class: "result", onclick: () => use(item.code) },
          make("b", { text: `${item.code} ${item.title}` }), make("small", { text: statusWords(item.status) }))));
      }
    });
    const opened = formDialog("Запись трекера", [field, list], "Вставить", () => {
      const codes = field.value.toUpperCase().match(/[A-Z]-\d+(\.\d+)?/g);
      if (!codes) {
        toast("Напишите номер, например B-12, или выберите из списка");
        return false;
      }
      putWidget(row, "item", [codes.join(" ")]);
      return true;
    });
  }

  async function askBoard(row) {
    const list = make("div", { class: "result-list" }, make("p", { class: "soft", text: "Загружаю доски…" }));
    const opened = openDialog("Доска", make("div", { class: "dialog-body" }, list));
    try {
      const boards = await listBoards("");
      list.replaceChildren(...(boards || []).slice(0, 60).map(board => make("button", { type: "button", class: "result", onclick: () => {
        opened.close();
        putWidget(row, "board", [board.id, `title: ${board.title}`]);
      } }, make("b", { text: board.title }), make("small", { text: board.project || "" }))));
      if (!list.children.length) {
        list.append(make("p", { class: "soft", text: "Досок пока нет" }));
      }
    } catch (error) {
      list.replaceChildren(make("p", { class: "problem", text: error.message }));
    }
  }

  // Tables of a page: [{ name }], for a linked table and for a button that adds a row.
  async function tablesOf(path) {
    const { text } = path === options.path ? { text: editor.readText() } : await call("open", { path });
    return parseBlocks(text).filter(block => block.kind === "database").map(block => parseTable(block.raw));
  }

  async function askLinked(row) {
    const page = await options.pickPage("С какой страницы таблица?");
    if (!page) {
      return;
    }
    const tables = await tablesOf(page.path).catch(() => []);
    if (!tables.length) {
      toast("На этой странице нет таблиц с видами");
      return;
    }
    const use = table => {
      const added = rowsOf(`\`\`\`linked [[${relativePath(options.path, page.path)}#${table.name}]]\nview Таблица: table\n\`\`\`\n`);
      put(row, added);
    };
    if (tables.length === 1) {
      use(tables[0]);
    } else {
      openMenu(row.element, tables.map(table => ({ label: table.name || "Таблица", icon: "table", run: () => use(table) })),
        { label: "Какая таблица" });
    }
  }

  function askSynced(row) {
    const id = newSyncedId();
    put(row, [newRow({ kind: "open", name: "synced", level: 0 }, id), newRow({ kind: "paragraph" }), newRow({ kind: "close" })]);
    toast("Пишите в общий блок. «Скопировать» даст его копию для другой страницы");
  }

  async function askButton(row) {
    const { buttonDialog } = await import("./pagebuttons.js");
    const known = await tablesOf(options.path);
    buttonDialog({ path: options.path, tables: () => known, tablesOf, pickPage: options.pickPage,
      onSave: lines => putWidget(row, "button", lines) });
  }

  async function askDate(row, caret) {
    const { dateWindow } = await import("./datewindow.js");
    dateWindow("", markdown => putWords(row, caret, markdown));
  }

  function askMath(row, caret) {
    const field = make("input", { "aria-label": "Формула", placeholder: "x^2 + \\frac{a}{b}" });
    formDialog("Формула в строке", [line("Формула", field)], "Вставить",
      () => (field.value.trim() ? putWords(row, caret, `$\`${field.value.trim()}\`$`) : false));
  }

  const askers = {
    async page(row, caret) {
      const page = await options.pickPage("Ссылка на страницу");
      if (page) {
        putWords(row, caret, pageMark(page));
      } else {
        editor.focusRow(row, caret);
      }
    },
    subpage(row) {
      const title = make("input", { "aria-label": "Название страницы", required: true });
      formDialog("Новая вложенная страница", [line("Название", title, `Файл ляжет в папку ${nestOf(options.path)}`)], "Создать",
        async () => {
        const page = await options.createSubpage(title.value.trim());
        put(row, [newRow({ kind: "paragraph" }, pageMark(page))]);
      });
    },
    linked: askLinked,
    async baseset(row) {
      const { newBaseDialog } = await import("./newbase.js");
      newBaseDialog({ onDone: text => put(row, rowsOf(text)) });
    },
    image: row => askFile(row, "image"),
    photo: row => askFile(row, "photo"),
    gallery: row => askFile(row, "gallery"),
    video: row => askFile(row, "video"),
    audio: row => askFile(row, "audio"),
    file: row => askFile(row, "file"),
    bookmark: row => askAddress(row, { title: "Закладка на сайт", name: "bookmark", note: "Название и описание возьмутся с сайта" }),
    embed: row => askAddress(row, { title: "Окно сайта", name: "embed", note: `Открываются: ${SITE_NAMES}` }),
    synced: askSynced,
    button: askButton,
    item: askItem,
    board: askBoard,
    person: (row, caret) => options.typeSign(row, caret, "@"),
    date: askDate,
    emoji: (row, caret) => emojiMenu(row.element, sign => {
      editor.focusRow(row, caret);
      editor.replaceRange(row, caret, caret, sign);
    }),
    inlinemath: askMath,
    custom: row => options.askCustom(added => put(row, added)),
    library: row => options.askLibrary(added => put(row, added)),
    helper: row => options.askHelp(row),
    meeting: row => options.meetingRows().then(added => put(row, added)),
  };

  // start..end: the typed "/слово", it goes away.
  function pick(row, start, end, entry) {
    if (end > start) {
      editor.replaceRange(row, start, end, "", { isOutside: false });
    }
    if (entry.turn && (editor.isText(row) || editor.isToggle(row))) {
      editor.remember();
      const isAtStart = start === 0;
      const next = editor.turn(row, { ...entry.turn });
      editor.changed();
      editor.focusRow(next, isAtStart ? 0 : Math.min(start, editor.lengthOfRow(next)));
    } else if (entry.make) {
      put(row, entry.make());
    } else {
      askers[entry.ask](row, start);
    }
  }

  editor.copySynced = row => copyText(`\`\`\`synced\n[[${options.path}#${row.value}]]\n\`\`\`\n`,
    "Общий блок скопирован. Вставьте его на другой странице");
  editor.syncedMenu = (row, anchor) => syncedMenu(anchor, { path: options.path, id: row.value.trim(), isSource: true, here: options.path,
    canEdit: true, openPage: options.openPage, settle: options.settle, onLoose: options.onLoose });
  return { pick, put, photo: askers.photo };
}
