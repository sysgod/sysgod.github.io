// Rare work on blocks, reached from the menu of a block: the look of numbers, a big quote, the lock, a page made of blocks and back, all
// folds at once, who changed the block last.
import { call } from "./api.js";
import { fromBase } from "./plaintable.js";
import { parseTable } from "./table.js";
import { emojiMenu, formDialog, line } from "./asks.js";
import { diagramEntries } from "./diagramview.js";
import { codeSettings, isLockedRow, writeCodeSettings } from "./blockview.js";
import { make, openMenu, timeText, toast } from "./dom.js";
import { EMOJI_SIGNS } from "./emoji.js";
import { inlineTokens, plainText } from "./markdown.js";
import { isNumbered, listStart, MARK_STYLES, newRow, rowsOf } from "./rows.js";
import { pageMark, problemText } from "./state.js";
import { writerWords } from "./murka.mjs";

const TITLE_LETTERS = 80;
const titleOf = row => plainText(inlineTokens(String(row.value || "").split("\n")[0])).replace(/\s+/g, " ").trim().slice(0, TITLE_LETTERS);
const linkOf = row => (row.kind === "paragraph" ? row.value.trim().match(/^\[\[([^\]|#]+\.md)(?:\|[^\]]*)?\]\]$/)?.[1] : "");

// options: { path, canEdit(), selection(), pictureTarget(done), createPage(title, text) -> page, readPage(path) -> { text },
// trashPage(path),
//   openPage(path) }
export function addBlockExtras(editor, options) {
  const { view } = editor;
  const setAttribute = (row, changes) => {
    const attributes = Object.fromEntries(Object.entries({ ...row.attributes, ...changes }).filter(([, value]) => value));
    view.change(row, { attributes }, { isRedrawn: true });
  };

  // ---------------- the lock of one block ----------------
  const canLock = row => !["divider", "frontmatter", "comment", "database", "linked", "table"].includes(row.kind);
  function setLock(list, isLocked) {
    editor.remember();
    list.filter(canLock).forEach(row => {
      if (row.kind === "code") {
        Object.assign(row, { info: writeCodeSettings({ ...codeSettings(row.info), locked: isLocked }), isChanged: true });
      } else {
        const { locked, ...rest } = row.attributes || {};
        Object.assign(row, { attributes: isLocked ? { ...rest, locked: true } : rest, isChanged: true });
      }
    });
    editor.arrange();
    list.flatMap(editor.groupOf).forEach(editor.redraw);
    editor.changed();
    toast(isLocked ? "Блок закрыт: его нельзя случайно изменить, перенести и удалить" : "Блок снова можно править");
  }

  // ---------------- numbers ----------------
  function numberMenu(row, anchor) {
    const first = listStart(editor.allRows(), row);
    openMenu(anchor, [...Object.entries(MARK_STYLES).map(([style, label]) => ({ label, isActive: (first.attributes?.marks || "") === style,
      role: `marks-${style || "digits"}`, run() {
        setAttribute(first, { marks: style });
        editor.arrange();
      } })),
    { label: "Начать с…", icon: "edit", role: "marks-start", run: () => startDialog(first) }], { label: "Вид номеров" });
  }

  function startDialog(first) {
    const field = make("input", { type: "number", min: "1", max: "9999", value: String(Number.parseInt(first.marker, 10)),
      "aria-label": "Первый номер" });
    formDialog("Начать список с", [line("Первый номер", field)], "Готово", () => {
      const start = Math.min(9999, Math.max(1, Math.round(Number(field.value) || 1)));
      editor.remember();
      Object.assign(first, { marker: first.marker.replace(/^\d+/, String(start)), isChanged: true, isRenumbered: true });
      editor.arrange();
      editor.changed();
    });
  }

  // ---------------- a block becomes a page, a page becomes blocks ----------------
  async function toPage(list) {
    const groups = list.flatMap(editor.groupOf);
    const [first] = list;
    const title = titleOf(first) || "Страница";
    const isTitleOnly = editor.isText(first) && ["paragraph", "heading"].includes(first.kind) && !first.value.includes("\n");
    const inside = editor.isToggle(first) ? groups.slice(1, -1) : isTitleOnly ? groups.slice(1) : groups;
    const text = `# ${title}\n${inside.length ? `\n${editor.markdownOf(inside).replace(/^\n+/, "")}` : ""}`;
    try {
      const page = await options.createPage(title, text);
      const link = newRow({ kind: "paragraph" }, pageMark(page));
      editor.addBelow(list[list.length - 1], link);
      editor.removeRows(list);
      editor.changed();
      editor.onSelect([link]);
      toast(`Блок стал страницей «${title}»`, { label: "Открыть", run: () => options.openPage(page.path) });
    } catch (error) {
      toast(problemText(error));
    }
  }

  async function toWords(row) {
    const path = linkOf(row);
    try {
      const page = await options.readPage(path);
      const added = rowsOf(page.text.replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, "").replace(/^\s*# .*\n+/, ""));
      const title = newRow({ kind: "heading", level: 2 }, page.title);
      editor.addBelow(row, title, ...added);
      editor.removeRows([row]);
      editor.changed();
      editor.onSelect([title]);
      toast("Текст страницы теперь здесь. Сама страница осталась", { label: "Убрать её в корзину", run: () => options.trashPage(path) });
    } catch (error) {
      toast(problemText(error));
    }
  }

  // Views, kinds of columns and formulas do not live in a plain table: it is said before they go.
  function fromBaseDialog(row) {
    formDialog("Сделать простой таблицей",
      [make("p", { text: "Останутся строки, столбцы и слова. Виды, виды столбцов, формулы и правила уйдут. Вернуть можно клавишей Ctrl+Z." })],
      "Сделать", () => view.tableToBase(row, fromBase(parseTable(row.raw))));
  }

  // ---------------- folds ----------------
  function toggleAll() {
    const folds = editor.allRows().filter(editor.isToggle);
    if (!folds.length) {
      toast("На странице нет сворачиваемых блоков");
      return;
    }
    const isOpening = folds.some(row => !view.isOpen(row));
    folds.filter(row => view.isOpen(row) !== isOpening).forEach(row => view.toggle(row));
    toast(isOpening ? "Всё раскрыто" : "Всё свёрнуто");
  }

  // ---------------- a callout ----------------
  function calloutIcons(row, anchor) {
    const set = icon => view.change(row, { icon, attributes: (({ icon: _, ...rest }) => rest)(row.attributes || {}) }, { isRedrawn: true });
    return [
      { label: "Выбрать значок…", icon: "smile", role: "callout-emoji", run: () => emojiMenu(anchor, set, { canClear: true }) },
      { label: "Случайный значок", icon: "sync", role: "callout-random",
      run: () => set(EMOJI_SIGNS[Math.floor(Math.random() * EMOJI_SIGNS.length)]) },
      { label: "Своя картинка…", icon: "image", role: "callout-picture",
      run: () => options.pictureTarget(target => setAttribute(row, { icon: target })) },
      { label: "Без значка", icon: "close", role: "callout-none", run: () => setAttribute(row, { icon: "none" }) },
    ];
  }

  // The words of a callout become a block inside it, so anything can stand beside them.
  function calloutToBox(row) {
    editor.remember();
    const rows = editor.allRows();
    const { icon, ...rest } = row.attributes || {};
    const box = newRow({ kind: "open", name: "callout", level: 0 }, row.icon || (icon === "none" ? "" : "💡"));
    box.attributes = { ...rest, ...(icon === "none" ? { icon } : {}) };
    const words = rowsOf(row.value.trim() || " ");
    rows.splice(rows.indexOf(row), 1, box, ...(words.length ? words : [newRow({ kind: "paragraph" })]), newRow({ kind: "close" }));
    editor.arrange();
    editor.changed();
    const last = editor.groupOf(box).filter(entry => entry.words).pop();
    editor.focusEnd(last || box);
  }

  // ---------------- who changed it ----------------
  async function whoChanged(row, note) {
    const place = editor.lineOf(row);
    try {
      const { pieces = [] } = await call("authors", { path: options.path });
      const found = pieces.find(entry => entry.from <= place && entry.to >= place);
      note.textContent = found ? `Менял(а): ${writerWords(found.author)}, ${timeText(found.created)}` : "Кто менял: неизвестно";
    } catch {
      note.textContent = "Кто менял: нет связи";
    }
  }

  // Entries for the menu of a block; the words about the author come a moment later into the same line.
  function entries(row, list, anchor) {
    const isOne = list.length === 1;
    const isLocked = list.every(entry => !canLock(entry) || isLockedRow(entry));
    if (options.canEdit() && isLocked && list.some(canLock)) {
      return { only: true, list: [{ label: "Открыть для правки", icon: "lock", role: "unlock-block", run: () => setLock(list, false) }] };
    }
    if (!options.canEdit()) {
      return { list: [] };
    }
    return { list: [
      ...(isOne ? [...diagramEntries(editor, row), ...(editor.mediaEntries?.(row, anchor) || []),
      ...(editor.siteEntries?.(row, anchor) || []), ...(editor.customEntries?.(row) || [])] : []),
      isOne && isNumbered(row) ? { label: "Вид номеров…", icon: "number", role: "number-marks", run: () => numberMenu(row, anchor) } : null,
      isOne && row.kind === "quote" ? { label: row.attributes?.large ? "Обычная цитата" : "Крупная цитата", icon: "quote",
      role: "large-quote",
        run: () => setAttribute(row, { large: !row.attributes?.large }) } : null,
      isOne && row.kind === "callout" ? { label: "Вложить другие блоки", icon: "plus", role: "callout-box",
      run: () => calloutToBox(row) } : null,
      isOne && row.kind === "database" ? { label: "Сделать простой таблицей", icon: "table", role: "from-base",
      run: () => fromBaseDialog(row) } : null,
      isOne && linkOf(row) ? { label: "Вставить текст страницы сюда", icon: "text", role: "page-to-text", run: () => toWords(row) }
        : { label: "Превратить в страницу", icon: "page", role: "block-to-page", run: () => toPage(list) },
      isOne ? { label: "Показать слайдами отсюда", icon: "play", role: "slides-from", run: () => options.showFrom(row) } : null,
      list.some(canLock) ? { label: "Закрыть от правок", icon: "lock", role: "lock-block", run: () => setLock(list, true) } : null,
    ].filter(Boolean) };
  }

  editor.calloutMenu = (row, anchor) => openMenu(anchor, [...calloutIcons(row, anchor),
    ...Object.entries({ note: "Заметка", tip: "Совет", important: "Важно", warning: "Осторожно", caution: "Опасно" })
      .map(([tone, label]) => ({ label, isActive: row.tone === tone,
        run: () => view.change(row, { tone, icon: "", attributes: (({ icon, ...rest }) => rest)(row.attributes || {}) },
        { isRedrawn: true }) }))],
  { label: "Выноска" });
  editor.codeCaption = row => {
    const words = make("input", { "aria-label": "Подпись", value: codeSettings(row.info).caption });
    formDialog("Подпись под кодом", [line("Подпись", words)], "Готово",
      () => view.change(row, { info: writeCodeSettings({ ...codeSettings(row.info), caption: words.value.trim() }) }, { isRedrawn: true }));
  };

  return { entries, toggleAll, toPage, whoChanged, setLock };
}
