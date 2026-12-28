// What comes from outside and goes out: words from Word, Google Docs and sites, Markdown, tables, pictures, files; copies of whole blocks.
// Foreign HTML never gets into the page: it is read as text (html_reader.js) and becomes Markdown, our own blocks are drawn from that.
import { parseCsv } from "./csv.js";
import { toast } from "./dom.js";
import { pageHtml } from "./html.js";
import { htmlToMarkdown } from "./html_reader.js";
import { cutRuns, writeRuns } from "./inline.js";
import { newRow, rowsOf } from "./rows.js";

const OWN_TYPE = "text/x-studio-wiki";
const MEANS_SOMETHING = /<(h[1-6]|ul|ol|table|strong|b|em|i|a|img|blockquote|pre|code|hr|u|s|del)[\s>/]|font-weight:\s*(bold|[6-9]00)|font-style:\s*italic/i;
const FROM_CODE_EDITOR = /vscode|monaco|jetbrains|font-family:[^;"]*(consolas|monospace|menlo)/i;
const LOOKS_MARKDOWN = /^(#{1,6} |[-*+] |\d+[.)] |> |```|\|.+\|)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/m;
const ONE_ADDRESS = /^https?:\/\/\S+$/i;
const FILE_LIMIT = 1500000;

// options: { path, canEdit(), selection, upload(file) -> { markdown, isImage, target }, offerLink(row, start, end, address) }
export function addPaste(editor, options) {
  const { root } = editor;

  // Puts blocks where the caret stands; one paragraph goes into the words of the block.
  function putMarkdown(row, caret, markdown) {
    const added = rowsOf(markdown);
    if (!added.length) {
      return;
    }
    const isOneParagraph = added.length === 1 && added[0].kind === "paragraph" && !Object.keys(added[0].attributes).length;
    if (!row || !editor.isText(row)) {
      editor.addBelow(row || editor.shownRows().pop(), ...added);
      editor.focusEnd(added[added.length - 1]);
      return;
    }
    if (isOneParagraph) {
      editor.replaceRange(row, caret.start, caret.end, markdown.trim());
      return;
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
    for (const file of files) {
      if (file.size > FILE_LIMIT && !file.type.startsWith("image/")) {
        toast(`Файл «${file.name}» больше 1,5 МБ. Положите его на диск студии и вставьте ссылку.`);
        continue;
      }
      toast("Загружаю файл…");
      try {
        const saved = await options.upload(file);
        const target = row && editor.allRows().includes(row) ? row : editor.shownRows().pop();
        const added = editor.addMarkdown(target, saved.block);
        if (editor.isText(target) && !target.value.trim()) {
          editor.removeRows([target]);
        }
        editor.onSelect(added);
        toast("Файл добавлен");
      } catch (error) {
        toast(error.message);
      }
    }
  }

  root.addEventListener("paste", event => {
    const row = editor.rowOf(event.target);
    if (event.target.closest(".table-box, .widget-edit, input, textarea") || !options.canEdit()) {
      return;
    }
    const data = event.clipboardData;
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
      }
      return;
    }
    const caret = editor.caret();
    if (!row || !caret) {
      return;
    }
    const plain = data.getData("text/plain").trim();
    if (ONE_ADDRESS.test(plain)) {
      if (caret.end > caret.start) {
        editor.mark("link", plain);
      } else {
        editor.replaceRange(row, caret.start, caret.end, plain);
        options.offerLink(row, caret.start, caret.start + plain.length, plain);
      }
      return;
    }
    putMarkdown(row, caret, markdownFrom(data));
  });

  // ---------------- copying ----------------
  function fill(event, markdown) {
    event.preventDefault();
    event.clipboardData.setData("text/plain", markdown);
    event.clipboardData.setData(OWN_TYPE, markdown);
    event.clipboardData.setData("text/html", pageHtml(markdown, options.path));
  }

  function onCopy(event) {
    if (event.target.closest?.("dialog, input, textarea, .table-box")) {
      return;
    }
    const chosen = options.selection.selected();
    const isCut = event.type === "cut" && options.canEdit();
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
    if (hasFiles(event) && options.canEdit()) {
      event.preventDefault();
      putFiles(editor.rowOf(event.target), [...event.dataTransfer.files]);
    }
  });

  return { putMarkdown, putFiles, close() {
    document.removeEventListener("copy", onCopy);
    document.removeEventListener("cut", onCopy);
  } };
}
