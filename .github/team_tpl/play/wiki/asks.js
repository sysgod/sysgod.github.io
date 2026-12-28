// Blocks that need an answer first: which page, which file, which address, which date. pick() is what the "/" menu calls.
import { call } from "./api.js";
import { button, make, openDialog, openMenu, toast } from "./dom.js";
import { findEmoji } from "./emoji.js";
import { parseBlocks } from "./markdown.js";
import { newRow, rowsOf } from "./rows.js";
import { findItems, listBoards, statusWords } from "./services.js";
import { copyText, isPhone, nestOf, pageMark, problemText, relativePath } from "./state.js";
import { parseTable } from "./table.js";
import { frameAddress, SITE_NAMES } from "./widgets.js";

const FILE_KINDS = { image: "image/*", gallery: "image/*", video: "video/mp4,video/webm", audio: "audio/*", file: "" };
const REMINDERS = { "": "Без напоминания", "0m": "В это время", "15m": "За 15 минут", "1h": "За час", "1d": "За день" };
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

export function chooseFiles(accept, isMany, onPick) {
  const input = make("input", { type: "file", accept: accept || null, multiple: isMany, hidden: true, data: { role: "file" } });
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
  document.querySelector(".emoji-box")?.remove();
  const list = make("div", { class: "emoji-list" });
  const field = make("input", { type: "search", placeholder: "Найти: ракета, баг, идея", "aria-label": "Найти эмодзи" });
  const show = () => list.replaceChildren(...findEmoji(field.value.trim())
    .map(({ sign, words }) => make("button", { type: "button", text: sign, title: words[0],
    onclick: () => {
      opened.close();
      onPick(sign);
    } })));
  field.addEventListener("input", show);
  show();
  const opened = openDialog("Эмодзи", make("div", { class: "dialog-body emoji-box" }, field, list, canClear ? button("Убрать", () => {
    opened.close();
    onPick("");
  }, { class: "quiet" }) : null));
  if (!isPhone()) {
    field.focus();
  }
}

// options: { path, pickPage(), upload(file), uploadMany(files), tables() names of this page, createSubpage(title), relink() }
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

  function askAddress(row, { title, name, note, extra = [] }) {
    const address = make("input", { type: "url", placeholder: "https://…", "aria-label": "Адрес", required: true });
    formDialog(title, [line("Адрес", address, note)], "Вставить", async () => {
      const url = address.value.trim();
      if (name === "bookmark") {
        const found = await call("link_preview", { url }).catch(() => ({ title: "", text: "" }));
        putWidget(row, name, [url, found.title ? `title: ${found.title}` : "", found.text ? `text: ${found.text}` : ""]);
      } else {
        putWidget(row, name, [url, ...extra]);
      }
    });
  }

  function askFile(row, name) {
    const load = async files => {
      toast("Загружаю…");
      try {
        const saved = await options.uploadMany(files);
        if (name === "image") {
          put(row, saved.map(entry => newRow({ kind: "paragraph" }, entry.markdown)));
        } else if (name === "gallery") {
          putWidget(row, "gallery", saved.map(entry => entry.markdown));
        } else {
          put(row, saved.map(entry => widgetRow(name, name === "file" ? entry.markdown : entry.target)));
        }
        toast("Готово");
      } catch (error) {
        toast(error.message);
      }
    };
    if (name === "image" || name === "gallery") {
      chooseFiles(FILE_KINDS[name], name === "gallery", load);
      return;
    }
    const address = make("input", { "aria-label": "Адрес или путь",
      placeholder: name === "video" ? "https://youtube.com/… или videos/имя.mp4" : "files/имя.pdf" });
    const opened = formDialog({ video: "Видео", audio: "Звук", file: "Файл" }[name], [button("Выбрать файл до 1,5 МБ", () => {
      opened.close();
      chooseFiles(FILE_KINDS[name], false, load);
    }, { class: "quiet", icon: "file" }), line("Или адрес", address, "Большие файлы лежат на диске студии: путь от папки этой страницы")],
      "Вставить", () => {
      const value = address.value.trim();
      if (!value) {
        return false;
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
    const id = [...crypto.getRandomValues(new Uint8Array(4))].map(byte => byte.toString(16).padStart(2, "0")).join("");
    put(row, [newRow({ kind: "open", name: "synced", level: 0 }, id), newRow({ kind: "paragraph" }), newRow({ kind: "close" })]);
    toast("Пишите в общий блок. «Скопировать» даст его копию для другой страницы");
  }

  async function askButton(row) {
    const label = make("input", { "aria-label": "Название", value: "Новая кнопка" });
    const kind = make("select", { "aria-label": "Что делает" }, [["insert", "Вставить текст под кнопкой"],
      ["add", "Добавить строку в таблицу"],
      ["open", "Открыть страницу"], ["ticket", "Завести запись в трекере"]].map(([value, text]) => make("option", { value, text })));
    const text = make("textarea", { rows: 4, "aria-label": "Текст" });
    const table = make("select", { "aria-label": "Таблица" });
    const values = make("input", { "aria-label": "Значения", placeholder: "Статус=Новый, Дата=today" });
    const ticket = make("input", { "aria-label": "Заголовок записи", placeholder: "Заголовок записи" });
    const type = make("select", { "aria-label": "Вид записи" }, [["task", "Задача"], ["bug", "Баг"], ["change", "Правка"], ["idea", "Идея"]]
      .map(([value, words]) => make("option", { value, text: words })));
    let page = null;
    const pageButton = button("Выбрать страницу", async () => {
      page = await options.pickPage("Какую страницу открыть?");
      pageButton.querySelector("span").textContent = page ? page.title : "Выбрать страницу";
    }, { class: "quiet", icon: "page" });
    const fields = { insert: [line("Текст", text, "Можно Markdown: - [ ] задача")], add: [line("Таблица", table), line("Значения", values)],
      open: [pageButton],
      ticket: [line("Вид", type), line("Заголовок", ticket)] };
    const place = make("div", { class: "form-lines" });
    const refresh = () => place.replaceChildren(...fields[kind.value]);
    kind.addEventListener("change", refresh);
    refresh();
    const tables = await tablesOf(options.path);
    table.replaceChildren(...tables.map(entry => make("option", { value: entry.name, text: entry.name || "Таблица" })));
    formDialog("Кнопка", [line("Название", label), line("Что делает", kind), place], "Готово", () => {
      const action = { insert: `do insert ${text.value.trim().replace(/\n/g, "\\n")}`, add: `do add ${table.value}: ${values.value.trim()}`,
        open: page ? `do open [[${relativePath(options.path, page.path)}]]` : "",
        ticket: `do ticket ${type.value}: ${ticket.value.trim()}` }[kind.value];
      if (!action) {
        toast("Выберите страницу");
        return false;
      }
      putWidget(row, "button", [`label: ${label.value.trim() || "Кнопка"}`, action]);
      return true;
    });
  }

  function askDate(row, caret) {
    const now = new Date();
    const day = make("input", { type: "date", "aria-label": "День",
      value: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}` });
    const time = make("input", { type: "time", "aria-label": "Время" });
    const remind = make("select", { "aria-label": "Напомнить" },
      Object.entries(REMINDERS).map(([value, text]) => make("option", { value, text })));
    formDialog("Дата", [line("День", day), line("Время", time), line("Напомнить", remind, "Напоминание придёт во входящие вики")],
      "Вставить", () => {
      const clock = time.value || (remind.value && "10:00");
      putWords(row, caret, `@${day.value}${clock ? ` ${clock}` : ""}${remind.value ? ` ⏰${remind.value}` : ""}`);
    });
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
    image: row => askFile(row, "image"),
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

  // A web address was pasted alone: the page offers what else it can be.
  function offerLink(row, start, end, address) {
    if (frameAddress(address)) {
      toast("Адрес вставлен ссылкой", { label: "Показать здесь", run: () => {
        editor.replaceRange(row, start, end, "");
        putWidget(row, "embed", [address]);
      } });
    } else {
      toast("Адрес вставлен ссылкой", { label: "Сделать закладкой", run: async () => {
        const found = await call("link_preview", { url: address }).catch(() => ({ title: "", text: "" }));
        editor.replaceRange(row, start, end, "");
        putWidget(row, "bookmark", [address, found.title ? `title: ${found.title}` : "", found.text ? `text: ${found.text}` : ""]);
      } });
    }
  }

  editor.calloutMenu = (row, anchor) => openMenu(anchor, [
    { label: "Выбрать значок…", icon: "smile", run: () => emojiMenu(anchor,
      sign => editor.view.change(row, { icon: sign }, { isRedrawn: true }), { canClear: true }) },
    ...Object.entries({ note: "Заметка", tip: "Совет", important: "Важно", warning: "Осторожно", caution: "Опасно" })
    .map(([tone, label]) => ({ label,
      isActive: row.tone === tone, run: () => editor.view.change(row, { tone, icon: "" }, { isRedrawn: true }) })),
  ], { label: "Выноска" });
  editor.copySynced = row => copyText(`\`\`\`synced\n[[${options.path}#${row.value}]]\n\`\`\`\n`,
    "Общий блок скопирован. Вставьте его на другой странице");
  editor.captionDialog = (row, token) => {
    const words = make("input", { "aria-label": "Подпись", value: token.alt });
    formDialog("Подпись картинки", [line("Подпись", words)], "Готово", () => {
      const caption = words.value.trim().replace(/[[\]]/g, "");
      editor.view.change(row, { value: row.value.replace(/^!\[[^\]]*\]/, () => `![${caption}]`),
        attributes: { ...row.attributes, caption: !!caption } },
        { isRedrawn: true });
    });
  };

  return { pick, offerLink, put };
}
