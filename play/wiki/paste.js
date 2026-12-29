// What comes from outside and goes out: words from Word, Google Docs and sites, Markdown, tables, pictures, files; copies of whole blocks.
// Foreign HTML never gets into the page: it is read as text (html_reader.js) and becomes Markdown, our own blocks are drawn from that.
import { parseCsv } from "./csv.js";
import { toast } from "./dom.js";
import { pageHtml } from "./html.js";
import { htmlToMarkdown } from "./html_reader.js";
import { cutRuns, writeRuns } from "./inline.js";
import { readPlain, toBase } from "./plaintable.js";
import { newRow, rowsOf } from "./rows.js";

const OWN_TYPE = "text/x-studio-wiki";
const FROM_TYPE = "text/x-studio-wiki-page";   // the page a copy was taken from; what was cut has none
const MEANS_SOMETHING = /<(h[1-6]|ul|ol|table|strong|b|em|i|a|img|blockquote|pre|code|hr|u|s|del)[\s>/]|font-weight:\s*(bold|[6-9]00)|font-style:\s*italic/i;
const FROM_CODE_EDITOR = /vscode|monaco|jetbrains|font-family:[^;"]*(consolas|monospace|menlo)/i;
const LOOKS_MARKDOWN = /^(#{1,6} |[-*+] |\d+[.)] |> |```|\|.+\|)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/m;
const ONE_ADDRESS = /^https?:\/\/\S+$/i;

// options: { path, canEdit(), selection, uploadAll(files, onEach(saved)) -> { problems, notes }, offerLink(row, start, end, address),
//   offerShared(added, { markdown, from }) }
export function addPaste(editor, options) {
  const { root } = editor;

  // Puts blocks where the caret stands; one paragraph goes into the words of the block.
  function putMarkdown(row, caret, markdown) {
    const added = rowsOf(markdown);
    if (!added.length) {
      return [];
    }
    const isOneParagraph = added.length === 1 && added[0].kind === "paragraph" && !Object.keys(added[0].attributes).length;
    if (!row || !editor.isText(row)) {
      editor.addBelow(row || editor.shownRows().pop(), ...added);
      editor.focusEnd(added[added.length - 1]);
      return added;
    }
    if (isOneParagraph) {
      editor.replaceRange(row, caret.start, caret.end, markdown.trim());
      return [];
    }
    editor.remember();
    const runs = editor.runsOf(row);
    const before = writeRuns(cutRuns(runs, 0, caret.start));
    const after = writeRuns(cutRuns(runs, caret.end)).trim();
    const rows = editor.allRows();
    const tail = after ? [newRow({ kind: "paragraph" }, after)] : [];
    if (before.trim()) {
      Object.assign(row, { value: before, isChanged: true });
      editor.redraw(row);
      editor.insertAfter(row, ...added, ...tail);
    } else {
      rows.splice(rows.indexOf(row), 1, ...added, ...tail);
    }
    editor.arrange();
    editor.changed();
    editor.focusEnd(tail[0] || added.filter(entry => entry.kind !== "close").pop());
    return added;
  }

  // What was pasted may be something else as well: a table with views, one text in two places.
  function offerMore(added, data) {
    const [first] = added;
    if (first?.kind === "table" && added.length === 1) {
      toast("Вставлена простая таблица", { label: "Сделать таблицей с видами", run: () => editor.allRows().includes(first)
        && editor.view.tableToBase(first, toBase(readPlain(first.raw || editor.markdownOf([first])))) });
    } else if (first) {
      options.offerShared?.(added, { markdown: data.getData(OWN_TYPE), from: data.getData(FROM_TYPE) });
    }
  }

  function tableFrom(text) {
    const lines = text.replace(/\r/g, "").split("\n").filter(Boolean);
    const isGrid = lines.length > 1 && lines.every(line => line.includes("\t"));
    if (!isGrid) {
      return "";
    }
    const [names, ...rows] = parseCsv(text);
    const cell = value => String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, "<br>");
    const line = cells => `| ${cells.map(cell).join(" | ")} |`;
    return [line(names), `|${names.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
  }

  function markdownFrom(data) {
    const own = data.getData(OWN_TYPE);
    if (own) {
      return own;
    }
    const plain = data.getData("text/plain").replace(/\r\n/g, "\n");
    const html = data.getData("text/html");
    if (html && MEANS_SOMETHING.test(html) && !(FROM_CODE_EDITOR.test(html) && plain)
      && !(LOOKS_MARKDOWN.test(plain) && !/<(h[1-6]|li|table|strong|b)[\s>]/i.test(html))) {
      // A picture of a foreign document is a file on somebody's disk or inside the letter: only an address of a site means something here.
      return htmlToMarkdown(html).replace(/!\[[^\]]*\]\((?!https?:)[^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim();
    }
    return tableFrom(plain) || (LOOKS_MARKDOWN.test(plain) ? plain : plain.replace(/\n(?!\n)/g, "\n\n").replace(/\n{3,}/g, "\n\n"));
  }

  async function putFiles(row, files) {
    const isGallery = row?.kind === "widget" && row.name === "gallery";
    let place = row;
    let all = [];
    toast(files.length > 1 ? `Загружаю файлы: ${files.length}…` : "Загружаю файл…");
    const { problems, notes } = await options.uploadAll(files, saved => {
      if (isGallery && saved.isImage && editor.allRows().includes(row)) {
        editor.view.change(row, { value: [row.value.trimEnd(), saved.markdown].filter(Boolean).join("\n") }, { isRedrawn: true });
        return;
      }
      const target = place && editor.allRows().includes(place) ? place : editor.shownRows().pop();
      const added = editor.addMarkdown(target, saved.block);
      if (editor.isText(target) && !target.value.trim()) {
        editor.removeRows([target]);
      }
      // The next file stands under this one: they keep the order in which they were taken.
      place = added[added.length - 1] || place;
      all = [...all, ...added];
      editor.onSelect(added);
    });
    if (all.length > 1) {
      editor.onSelect(all);
    }
    const count = files.length - problems.length;
    toast([...problems, ...notes, count ? (count === 1 ? "Файл добавлен" : `Файлов добавлено: ${count}`) : ""].filter(Boolean).join(". "));
  }

  root.addEventListener("paste", event => {
    const row = editor.rowOf(event.target);
    if (event.target.closest(".table-box, .widget-edit, input, textarea") || !options.canEdit()) {
      return;
    }
    const data = event.clipboardData;
    if (editor.across?.isOn()) {
      const place = editor.across.remove();
      event.preventDefault();
      if (place) {
        putMarkdown(place.row, place, isPlain ? plainMarkdown(data.getData("text/plain")) : markdownFrom(data));
      }
      return;
    }
    const files = [...data.files];
    if (files.length && !data.getData("text/html").includes("<table")) {
      event.preventDefault();
      putFiles(row, files);
      return;
    }
    if (row?.kind === "code" && event.target === row.words) {
      event.preventDefault();
      const caret = editor.caret();
      editor.replaceRange(row, caret.start, caret.end, data.getData("text/plain").replace(/\r\n/g, "\n"));
      return;
    }
    event.preventDefault();
    const chosen = options.selection.selected();
    if (chosen.length) {
      const markdown = markdownFrom(data);
      const added = rowsOf(markdown);
      if (added.length) {
        editor.addBelow(chosen[chosen.length - 1], ...added);
        editor.removeRows(chosen);
        editor.focusEnd(added.filter(entry => entry.kind !== "close").pop());
        offerMore(added, data);
      }
      return;
    }
    const caret = editor.caret();
    if (!row || !caret) {
      return;
    }
    const plain = data.getData("text/plain").trim();
    if (isPlain) {
      putMarkdown(row, caret, plainMarkdown(plain));
      return;
    }
    if (ONE_ADDRESS.test(plain)) {
      if (caret.end > caret.start) {
        editor.mark("link", plain);
      } else {
        editor.replaceRange(row, caret.start, caret.end, plain);
        options.offerLink(row, caret.start, caret.start + plain.length, plain);
      }
      return;
    }
    offerMore(putMarkdown(row, caret, markdownFrom(data)), data);
  });

  // ---------------- copying ----------------
  function fill(event, markdown) {
    event.preventDefault();
    if (event.type === "copy") {
      event.clipboardData.setData(FROM_TYPE, options.path);
    }
    event.clipboardData.setData("text/plain", markdown);
    event.clipboardData.setData(OWN_TYPE, markdown);
    event.clipboardData.setData("text/html", pageHtml(markdown, options.path));
  }

  // Ctrl+Shift+V: the letters as they are, nothing in them is read as Markdown.
  let isPlain = false;
  const onPlainKey = event => {
    isPlain = event.code === "KeyV" && event.shiftKey && (event.ctrlKey || event.metaKey);
  };
  document.addEventListener("keydown", onPlainKey, true);
  const plainMarkdown = text => text.replace(/\r\n/g, "\n").trim().split(/\n+/).map(entry => entry.replace(/([\\*_`[\]<>~$|])/g, "\\$1")
    .replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|:::)/, "$1\\$2").replace(/^(\s*)\\(\d+)([.)])/, "$1$2\\$3")).join("\n\n");

  function onCopy(event) {
    if (event.target.closest?.("dialog, input, textarea, .table-box")) {
      return;
    }
    const chosen = options.selection.selected();
    const isCut = event.type === "cut" && options.canEdit();
    if (editor.across?.isOn()) {
      fill(event, editor.across.markdown());
      if (isCut) {
        editor.across.remove();
      }
      return;
    }
    if (chosen.length) {
      fill(event, editor.markdownOf(chosen.flatMap(editor.groupOf)).trimEnd());
      toast(isCut ? "Вырезано" : "Скопировано");
      if (isCut) {
        options.selection.remove(chosen);
      }
      return;
    }
    const row = editor.activeRow();
    const caret = row?.words && root.contains(document.activeElement) ? editor.caret() : null;
    if (!caret || caret.start === caret.end || row.kind === "code") {
      return;
    }
    const runs = editor.runsOf(row);
    fill(event, writeRuns(cutRuns(runs, caret.start, caret.end)));
    if (isCut) {
      editor.replaceRange(row, caret.start, caret.end, "");
    }
  }
  document.addEventListener("copy", onCopy);
  document.addEventListener("cut", onCopy);

  // ---------------- files dropped from the computer ----------------
  const hasFiles = event => event.dataTransfer?.types.includes("Files");
  root.addEventListener("dragover", event => {
    if (hasFiles(event) && options.canEdit()) {
      event.preventDefault();
    }
  });
  root.addEventListener("drop", event => {
    // A table takes files into its own cells and cards (tablefiles.js).
    if (hasFiles(event) && options.canEdit() && !event.defaultPrevented) {
      event.preventDefault();
      putFiles(editor.rowOf(event.target), [...event.dataTransfer.files]);
    }
  });

  return { putMarkdown, putFiles, close() {
    document.removeEventListener("keydown", onPlainKey, true);
    document.removeEventListener("copy", onCopy);
    document.removeEventListener("cut", onCopy);
  } };
}
