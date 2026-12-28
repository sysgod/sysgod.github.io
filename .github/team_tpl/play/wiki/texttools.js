// Tools for words: the bar over the chosen letters (on a phone above the keyboard) and the menus that open while typing: / @ [[ :
import { button, icon, iconButton, make, openDialog, openMenu, placeNear } from "./dom.js";
import { findEmoji } from "./emoji.js";
import { cutRuns, marksAt, readCaret, textOfRuns } from "./inline.js";
import { dateWords } from "./render.js";
import { findKinds, kindOf } from "./rows.js";

const MARKS = [["bold", "Жирный", "Ctrl+B", "strong"], ["italic", "Курсив", "Ctrl+I", "em"],
  ["underline", "Подчёркнутый", "Ctrl+U", "underline"],
  ["strike", "Зачёркнутый", "Ctrl+Shift+S", "strike"], ["code", "Код", "Ctrl+E", "code"]];
const MARK_KEYS = { KeyB: "strong", KeyI: "em", KeyU: "underline", KeyE: "code" };
const PLACE_DELAY_MS = 60;
const PAGE_LIMIT = 8;
const DAY_MS = 86400000;
const isPhone = () => matchMedia("(max-width: 900px)").matches;
const keepFocus = event => event.preventDefault();

const pad = number => String(number).padStart(2, "0");
const dayText = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// "завтра", "30.12", "через 3 дня", "пятница 14:00", "напомнить завтра" -> { text: "2026-12-30 14:00 ⏰0m", label }
export function readDateWords(typed) {
  const isReminder = /^напомн/.test(typed.toLowerCase());
  const words = typed.toLowerCase().replace(/^напомн\S*\s*/, "").trim() || (isReminder ? "завтра" : "");
  const time = words.match(/(?:^|\s)(\d{1,2}):(\d{2})$/);
  const day = words.replace(/\s*\d{1,2}:\d{2}$/, "").trim();
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const near = { "": time ? 0 : null, сегодня: 0, завтра: 1, послезавтра: 2, вчера: -1 };
  const names = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  const later = day.match(/^через (\d+) (д|н|м)/);
  const written = day.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/);
  const full = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const nameAt = day.length > 2 ? names.findIndex(name => name.startsWith(day)
    || (day.length > 3 && name.slice(0, -1) === day.slice(0, -1))) : -1;
  let shift = near[day] ?? Object.entries(near).find(([name]) => day.length > 2 && name.startsWith(day))?.[1] ?? null;
  if (later) {
    shift = Number(later[1]) * { д: 1, н: 7, м: 30 }[later[2]];
  } else if (nameAt >= 0) {
    shift = (nameAt - now.getDay() + 7) % 7 || 7;
  }
  let date = shift === null ? null : new Date(now.getTime() + shift * DAY_MS + DAY_MS / 8);
  if (written) {
    date = new Date(Number(written[3] || now.getFullYear()), written[2] - 1, written[1]);
    if (!written[3] && date < now) {
      date.setFullYear(date.getFullYear() + 1);
    }
  } else if (full) {
    date = new Date(full[1], full[2] - 1, full[3]);
  }
  if (!date || Number.isNaN(date.getTime())) {
    return null;
  }
  const clock = time ? ` ${pad(time[1])}:${time[2]}` : isReminder ? " 10:00" : "";
  const text = `${dayText(date)}${clock}`;
  return { text: `@${text}${isReminder ? " ⏰0m" : ""}`, label: `${isReminder ? "Напомнить " : ""}${dateWords(text)}` };
}

// options: { canEdit(), selection (blockselect), pick(row, start, end, entry), findPages(words), createPage(title), people(),
// findItems(words),
//   comment(row, quote), askLink(row) }
export function addTextTools(editor, options) {
  const { root } = editor;

  // ---------------- the bar over the chosen letters ----------------
  const markButtons = MARKS.map(([name, label, keys, mark]) => iconButton(name, `${label} (${keys})`, () => editor.mark(mark),
    { data: { mark }, onpointerdown: keepFocus }));
  const kindButton = make("button", { type: "button", class: "kind-choice", "aria-label": "Вид блока", data: { role: "bar-turn" },
    onpointerdown: keepFocus,
    onclick: () => options.selection.turnMenu(kindButton, [editor.activeRow()]) }, make("span"), icon("down"));
  const colourButton = iconButton("colour", "Цвет", () => {
    const row = editor.activeRow();
    const caret = editor.caret();
    const marks = marksAt(editor.runsOf(row), caret.start, caret.end);
    options.selection.colourMenu(colourButton, colour => {
      editor.focusRow(row, caret.start, caret.end, { isQuiet: true });
      if (!colour) {
        editor.mark("colour", "");
        editor.mark("background", "");
      } else {
        editor.mark(colour.endsWith("_bg") ? "background" : "colour", colour);
      }
    }, marks.background || marks.colour || "");
  }, { data: { role: "bar-colour" }, onpointerdown: keepFocus });
  const bar = make("div", { class: "text-bar", role: "toolbar", "aria-label": "Вид текста", hidden: true }, kindButton, markButtons,
    iconButton("link", "Ссылка (Ctrl+K)", () => linkDialog(), { data: { role: "bar-link" }, onpointerdown: keepFocus }), colourButton,
    iconButton("comment", "Обсудить (Ctrl+Shift+M)", () => commentChosen(), { data: { role: "bar-comment" }, onpointerdown: keepFocus }));

  // The bar of a phone stands above its keyboard while a block is being typed in.
  const phoneBar = make("div", { class: "phone-bar", role: "toolbar", "aria-label": "Правка", hidden: true },
    iconButton("plus", "Добавить блок", () => openKinds(), { data: { role: "phone-add" } }),
    iconButton("sync", "Превратить в…", event => withRow(row => options.selection.turnMenu(event.currentTarget, [row])),
      { data: { role: "phone-turn" } }),
    MARKS.slice(0, 4).map(([name, label, , mark]) => iconButton(name, label, () => editor.mark(mark), { data: { mark } })),
    iconButton("link", "Ссылка", () => linkDialog()),
    iconButton("person", "Человек, страница, дата", () => insertAt("@")),
    iconButton("chevron", "Отступ меньше", () => withRow(row => editor.indent([row], -1)), { class: "is-back" }),
    iconButton("chevron", "Отступ больше", () => withRow(row => editor.indent([row], 1))),
    iconButton("up", "Выше", () => withRow(row => options.selection.step([row], -1))),
    iconButton("down", "Ниже", () => withRow(row => options.selection.step([row], 1))),
    iconButton("undo", "Отменить", () => editor.undo()), iconButton("redo", "Вернуть", () => editor.redo()),
    iconButton("comment", "Обсудить", () => commentChosen()),
    iconButton("more", "Меню блока", event => withRow(row => options.selection.blockMenu(row, event.currentTarget)),
      { data: { role: "phone-block" } }));
  phoneBar.addEventListener("pointerdown", keepFocus);
  phoneBar.addEventListener("mousedown", keepFocus);
  const withRow = work => {
    const row = editor.activeRow();
    if (row) {
      work(row);
    }
  };

  function chosenPart() {
    const row = editor.activeRow();
    const caret = row?.words && root.contains(document.activeElement) ? readCaret(row.words) : null;
    return caret && caret.end > caret.start ? { row, ...caret } : null;
  }

  let placeTimer = 0;
  function placeBar() {
    const part = chosenPart();
    const row = editor.activeRow();
    phoneBar.hidden = !isPhone() || !options.canEdit() || !row?.words || document.activeElement !== row.words;
    if (!phoneBar.hidden && visualViewport) {
      phoneBar.style.bottom = `${Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop)}px`;
    }
    document.body.classList.toggle("has-phone-bar", !phoneBar.hidden);
    bar.hidden = !part || !options.canEdit() || !editor.isText(part.row) || isPhone();
    const marks = part && part.row.kind !== "code" ? marksAt(editor.runsOf(part.row), part.start, part.end) : {};
    [...bar.querySelectorAll("[data-mark]"), ...phoneBar.querySelectorAll("[data-mark]")].forEach(entry =>
      entry.setAttribute("aria-pressed", String(!!marks[entry.dataset.mark])));
    if (!bar.hidden) {
      kindButton.firstChild.textContent = kindOf(part.row)?.label || "Текст";
      const range = getSelection().getRangeAt(0).getBoundingClientRect();
      const size = bar.getBoundingClientRect();
      bar.style.left = `${Math.min(Math.max(8, range.left), innerWidth - size.width - 8)}px`;
      bar.style.top = `${range.top - size.height - 8 > 56 ? range.top - size.height - 8 : range.bottom + 8}px`;
    }
  }
  const onSelection = () => {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(placeBar, PLACE_DELAY_MS);
  };
  document.addEventListener("selectionchange", onSelection);
  addEventListener("scroll", onSelection, { passive: true });
  visualViewport?.addEventListener("resize", onSelection);

  function commentChosen() {
    const row = editor.activeRow() || options.selection.selected()[0];
    if (row) {
      const part = chosenPart();
      options.comment(row, part ? textOfRuns(cutRuns(editor.runsOf(row), part.start, part.end)).replace(/\s+/g, " ").trim() : "");
    }
  }

  function linkDialog() {
    const row = editor.activeRow();
    const caret = editor.caret();
    if (!row || !caret || !editor.isText(row)) {
      return;
    }
    const runs = editor.runsOf(row);
    const now = marksAt(runs, caret.start, caret.end).link || "";
    const field = make("input", { value: now, "aria-label": "Адрес или страница", placeholder: "https://… или название страницы" });
    const found = make("div", { class: "result-list" });
    const put = target => {
      opened.close();
      editor.focusRow(row, caret.start, caret.end);
      if (caret.start === caret.end) {
        editor.replaceRange(row, caret.start, caret.end, target.markdown
          || (target.address ? `[${target.address}](${target.address})` : ""));
      } else {
        editor.mark("link", target.address ?? target.path);
      }
    };
    const read = () => field.value.trim();
    const show = async () => {
      const typed = read();
      const pages = /^(https?:|mailto:|#)/i.test(typed) ? [] : await options.findPages(typed);
      if (typed === read()) {
        found.replaceChildren(...pages.slice(0, PAGE_LIMIT).map(page => make("button", { type: "button", class: "result", onclick: () =>
          put({ path: page.path, address: page.relative, markdown: page.markdown }) }, make("b", { text: page.title }),
            make("small", { text: page.path }))));
      }
    };
    field.addEventListener("input", show);
    const opened = openDialog("Ссылка", make("form", { class: "dialog-body", onsubmit: event => {
      event.preventDefault();
      const typed = read();
      const first = found.querySelector("button");
      if (/^(https?:|mailto:|#)/i.test(typed) || !typed) {
        put({ address: typed });
      } else if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(typed)) {
        put({ address: `https://${typed}` });
      } else {
        first?.click();
      }
    } }, field, found, make("div", { class: "actions" }, now ? button("Убрать ссылку", () => put({ address: "" }), { class: "quiet" })
      : null,
      make("button", { type: "submit", class: "primary", text: "Готово" }))));
    field.focus();
    field.select();
    show();
  }

  // ---------------- menus while typing ----------------
  let typing = null;

  function closeTyping() {
    typing?.menu.remove();
    typing = null;
  }

  function insertAt(sign) {
    const row = editor.activeRow();
    const caret = editor.caret();
    if (!row || !editor.isText(row) || !caret) {
      return;
    }
    const before = textOfRuns(cutRuns(editor.runsOf(row), 0, caret.start));
    const lead = before && !/\s$/.test(before) ? " " : "";
    editor.replaceRange(row, caret.start, caret.end, `${lead}${sign}`);
    onTyped(row, `${before}${lead}${sign}`, caret.start + lead.length + sign.length);
  }

  // Menu of everything that can be added, for a finger: no "/" to type.
  function openKinds() {
    withRow(row => {
      if (editor.isText(row)) {
        insertAt("/");
      } else {
        options.askBelow(row);
      }
    });
  }

  // A chosen name gets its space at once. A person who types that space too must not get two.
  let ownSpace = null;
  const onSpace = event => {
    if (ownSpace && event.data === " " && editor.activeRow() === ownSpace.row && editor.caret()?.start === ownSpace.at) {
      event.preventDefault();
    }
    ownSpace = null;
  };
  root.addEventListener("beforeinput", onSpace, true);

  // entries: [{ label, note, icon, sign, group, id, markdown | run(row, start, end) }]
  function showTyping(row, start, end, entries, label) {
    closeTyping();
    if (!entries.length) {
      return;
    }
    let chosen = 0;
    const pick = entry => {
      closeTyping();
      if (entry.markdown !== undefined) {
        editor.replaceRange(row, start, end, `${entry.markdown}${entry.isGlued ? "" : " "}`);
        ownSpace = entry.isGlued ? null : { row, at: editor.caret()?.start };
      } else {
        entry.run(row, start, end);
      }
    };
    const parts = entries.flatMap((entry, index) => [entry.group && entry.group !== entries[index - 1]?.group
      ? make("h4", { text: entry.group }) : null,
      make("button", { type: "button", role: "option", data: { block: entry.id || "", index }, onpointerdown: keepFocus,
        onclick: () => pick(entry) },
        entry.sign ? make("i", { class: "sign", text: entry.sign }) : entry.icon ? icon(entry.icon) : null,
        make("span", { text: entry.label }),
        entry.note ? make("small", { text: entry.note }) : null)]).filter(Boolean);
    const menu = make("div", { class: "menu slash", role: "listbox", "aria-label": label }, parts);
    const items = [...menu.querySelectorAll("button")];
    const mark = () => items.forEach((item, index) => {
      item.classList.toggle("is-chosen", index === chosen);
      item.setAttribute("aria-selected", String(index === chosen));
      if (index === chosen) {
        item.scrollIntoView({ block: "nearest" });
      }
    });
    document.body.append(menu);
    const range = getSelection().rangeCount ? getSelection().getRangeAt(0).getClientRects()[0] : null;
    placeNear(menu, range ? { getBoundingClientRect: () => range } : row.words);
    typing = { menu, row, onKey: event => {
      const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (direction) {
        chosen = (chosen + direction + items.length) % items.length;
        mark();
      } else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        pick(entries[chosen]);
      } else if (event.key === "Escape") {
        closeTyping();
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    } };
    mark();
  }

  const pageEntry = page => ({ label: page.title, note: page.folder, icon: page.icon ? "" : "page", sign: page.icon, group: "Страницы",
    markdown: page.markdown,
    id: page.path });

  async function mentionEntries(typed) {
    const words = typed.trim().toLowerCase();
    const people = options.people().filter(name => name.toLowerCase().split(" ").some(part => part.startsWith(words))
      || name.toLowerCase().startsWith(words)).slice(0, 6)
      .map(name => ({ label: name, icon: "person", group: "Люди", markdown: /\s/.test(name) ? `@[${name}]` : `@${name}` }));
    const dates = (words ? [words, ...(/^напомн/.test(words) ? [] : [`напомнить ${words}`])] : ["сегодня", "завтра", "напомнить завтра"])
      .map(readDateWords)
      .filter(Boolean).map(({ text, label }) => ({ label, icon: text.includes("⏰") ? "bell" : "calendar", group: "Дата", markdown: text }));
    const [pages, items] = await Promise.all([options.findPages(words), words.length > 1 ? options.findItems(typed.trim()) : []]);
    return [...people, ...dates, ...pages.slice(0, words ? PAGE_LIMIT : 4).map(pageEntry),
      ...items.map(item => ({ label: item.title, note: item.code, icon: "check", group: "Трекер", markdown: item.code }))];
  }

  async function pageEntries(typed) {
    const pages = (await options.findPages(typed.trim())).slice(0, PAGE_LIMIT).map(pageEntry);
    return [...pages, ...(typed.trim().length > 1 ? [{ label: `Создать «${typed.trim()}»`, icon: "plus", group: "Новая",
      run: (row, start, end) => options.createPage(typed.trim(), markdown => editor.replaceRange(row, start, end, `${markdown} `)) }]
        : [])];
  }

  let request = 0;
  async function onTyped(row, before, caret) {
    const number = ++request;
    const slash = editor.isText(row) && before.match(/(?:^|\s)\/([\p{L}\d]*(?: [\p{L}\d]+){0,3})$/u);
    const pages = before.match(/\[\[([^\]\n]{0,60})$/);
    const mention = before.match(/(?:^|[\s(])@([^\n@]{0,40})$/u);
    const emoji = before.match(/(?:^|\s):([\p{L}]{2,20})$/u);
    if (slash) {
      showTyping(row, caret - slash[1].length - 1, caret, findKinds(slash[1]).map((entry, index, all) => ({ ...entry,
        group: groupOf(entry, all, index), run: (target, start, end) => options.pick(target, start, end, entry) })), "Добавить блок");
      return;
    }
    if (emoji) {
      showTyping(row, caret - emoji[1].length - 1, caret, findEmoji(emoji[1]).slice(0, 12)
        .map(({ sign, words }) => ({ label: words[0], sign, markdown: sign })), "Эмодзи");
      return;
    }
    if (pages || mention) {
      const typed = (pages || mention)[1];
      const entries = await (pages ? pageEntries(typed) : mentionEntries(typed));
      if (number === request && editor.activeRow() === row) {
        // Two words after @ that name nobody are plain text.
        showTyping(row, caret - typed.length - (pages ? 2 : 1), caret, entries, pages ? "Ссылка на страницу" : "Человек, дата, страница");
      }
      return;
    }
    closeTyping();
  }

  // The names of groups stand at the first entry of each group in rows.js.
  const groupOf = (entry, all) => all.length < 12 ? "" : entry.group || lastGroup(entry);
  const lastGroup = entry => {
    const all = findKinds("");
    return all.slice(0, all.indexOf(entry) + 1).filter(one => one.group).pop()?.group || "";
  };

  editor.keyHandlers.unshift(event => !!typing && typing.onKey(event));
  editor.keyHandlers.push((event, row) => {
    const isCommand = event.ctrlKey || event.metaKey;
    if (!isCommand || !options.canEdit()) {
      return false;
    }
    const isInWords = row && event.target === row.words;
    const level = event.shiftKey || event.altKey ? event.code.match(/^Digit([0-9])$/)?.[1] : null;
    const kind = level && ["text", "h1", "h2", "h3", "check", "list", "number", "toggle", "code", "subpage"][Number(level)];
    if (event.code === "KeyM" && event.shiftKey) {
      commentChosen();
    } else if (!isInWords) {
      return false;
    } else if (MARK_KEYS[event.code] && !event.shiftKey && !event.altKey) {
      editor.mark(MARK_KEYS[event.code]);
    } else if (event.code === "KeyS" && event.shiftKey) {
      editor.mark("strike");
    } else if (event.code === "KeyK" && !event.shiftKey && chosenPart()) {
      linkDialog();
    } else if (event.code === "KeyZ") {
      (event.shiftKey ? editor.redo : editor.undo)();
    } else if (event.code === "KeyY") {
      editor.redo();
    } else if (kind) {
      const entry = findKinds("").find(one => one.id === kind);
      if (entry.turn) {
        options.selection.turnAll([row], entry.turn);
      } else {
        options.pick(row, editor.caret().end, editor.caret().end, entry);
      }
    } else {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  });
  root.addEventListener("focusout", () => setTimeout(() => {
    if (typing && document.activeElement !== typing.row.words) {
      closeTyping();
    }
    placeBar();
  }, 120));

  return {
    bar, phoneBar, onTyped, insertAt,
    close() {
      closeTyping();
      document.removeEventListener("selectionchange", onSelection);
      removeEventListener("scroll", onSelection);
      visualViewport?.removeEventListener("resize", onSelection);
      document.body.classList.remove("has-phone-bar");
      bar.remove();
      phoneBar.remove();
    },
  };
}
