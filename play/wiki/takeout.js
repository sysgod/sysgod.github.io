// Pages out: a file or an archive made here in the browser (spec WK-07). The service gives only what this person may read; nothing is kept there.
import { flowOf } from "./flow.js";
import { writePdf } from "./pdfwrite.js";
import { call, fileBytes } from "./api.js";
import { line } from "./asks.js";
import { button, make, openDialog, toast } from "./dom.js";
import { runExport } from "./export_run.js";
import { pageAddress } from "./render.js";
import { addressOf, folderOf, problemText } from "./state.js";
import { saveFile } from "./transfer.js";

const FONT = "fonts/LiberationSans.ttf";
const SIGN_SIDE = 64;
const TYPES = { md: "text/markdown", html: "text/html", csv: "text/csv", zip: "application/zip", pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
const LAST = "wiki.export";
const bytesOf = async address => new Uint8Array(await (await fetch(address)).arrayBuffer());

const pngOf = canvas => new Promise((done, fail) => canvas.toBlob(blob => (blob ? blob.arrayBuffer().then(data => done(new Uint8Array(data)))
  : fail(new Error("Картинка не читается"))), "image/png"));

// A colour sign has no letter in the font of the PDF: it goes there as a little picture.
function signPicture(letter) {
  const canvas = make("canvas", { width: SIGN_SIDE, height: SIGN_SIDE });
  const pen = canvas.getContext("2d");
  pen.font = `${SIGN_SIDE * 0.8}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(letter, SIGN_SIDE / 2, SIGN_SIDE * 0.55);
  return pngOf(canvas);
}

// Word and PDF hold PNG and JPEG: webp, svg and the rest are drawn anew.
async function toPicture(bytes, type) {
  const address = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    const canvas = make("canvas", { width: picture.naturalWidth || 800, height: picture.naturalHeight || 600 });
    canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await pngOf(canvas);
  } finally {
    URL.revokeObjectURL(address);
  }
}

export const paperTools = { call, load: file => fileBytes(file.id), wiki: path => addressOf(pageAddress(path)), font: () => bytesOf(FONT), toPicture, sign: signPicture };

const tools = paperTools;
const choice = (label, entries, value) => {
  const select = make("select", { "aria-label": label }, entries.map(([key, text]) => make("option", { value: key, text })));
  select.value = entries.some(([key]) => key === value) ? value : entries[0][0];
  return select;
};
const tick = (text, isOn, look = "") => {
  const input = make("input", { type: "checkbox", checked: isOn });
  return { input, element: make("label", { class: `scope ${look}`.trim() }, input, make("span", { text })) };
};

function lastChoice() {
  try {
    return JSON.parse(localStorage.getItem(LAST)) || {};
  } catch {
    return {};
  }
}

// page: { path, title }
export function exportDialog(page) {
  const last = lastChoice();
  const folder = folderOf(page.path);
  const what = choice("Что", [["page", `Страница «${page.title}»`], ["folder", `Папка ${folder}`], ["all", "Вся вики, что мне открыта"]], "page");
  const kind = choice("Вид", [["md", "Markdown"], ["html", "HTML"], ["pdf", "PDF"], ["docx", "Word"], ["csv", "Таблицы CSV"]], last.format);
  const children = tick("Со вложенными страницами", false);
  const files = tick("С картинками и файлами", last.withFiles !== false);
  const comments = tick("С комментариями", !!last.comments);
  const folders = tick("Папки для вложенных", !last.isFlat);
  const short = tick("Короткие имена для Windows", !!last.isShort);
  const sheet = choice("Лист", [["A4", "A4"], ["A3", "A3"], ["A5", "A5"], ["Letter", "Letter"]], last.sheet);
  const side = choice("Положение", [["", "Прямо"], ["wide", "Боком"]], last.isWide ? "wide" : "");
  const scale = choice("Размер текста", ["50", "75", "100", "125", "150"].map(value => [value, `${value} %`]), last.scale || "100");
  const paper = make("div", { class: "export-paper" }, line("Лист", sheet), line("Положение", side), line("Размер текста", scale));
  const bar = make("progress", { max: 1, value: 0, hidden: true, "aria-label": "Выгрузка" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  let isStopped = false;
  const show = () => {
    const isPaper = ["pdf", "docx"].includes(kind.value);
    const isMany = what.value !== "page" || children.input.checked;
    paper.hidden = !isPaper;
    children.element.hidden = what.value !== "page";
    [files, comments].forEach(entry => {
      entry.element.hidden = kind.value === "csv";
    });
    [folders, short].forEach(entry => {
      entry.element.hidden = isPaper || !isMany;
    });
  };
  [what, kind, children.input].forEach(control => control.addEventListener("change", show));

  async function run() {
    const isPaper = ["pdf", "docx"].includes(kind.value);
    const options = { format: kind.value, withFiles: files.input.checked, comments: comments.input.checked && kind.value !== "csv", isFlat: !isPaper && !folders.input.checked,
      isShort: !isPaper && short.input.checked, sheet: sheet.value, isWide: side.value === "wide", scale: Number(scale.value) / 100 };
    localStorage.setItem(LAST, JSON.stringify({ ...options, scale: scale.value }));
    problem.hidden = true;
    start.disabled = true;
    bar.hidden = false;
    try {
      const plan = await call("export_plan", what.value === "page" ? { path: page.path, children: children.input.checked } : what.value === "folder" ? { folder } : { all: true });
      const answer = await runExport({ plan, options, tools, isStopped: () => isStopped, onStep: ({ done, total }) => {
        bar.max = total;
        bar.value = done;
      } });
      saveFile(new Blob([answer.bytes], { type: TYPES[answer.name.split(".").pop()] }), answer.name);
      opened.close();
      toast(answer.notes[0] || `Готово: ${answer.name}`);
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = isStopped;
    }
    start.disabled = false;
    bar.hidden = true;
  }
  const start = button("Выгрузить", run, { class: "primary", data: { role: "export-run" } });
  const opened = openDialog("Выгрузить", make("div", { class: "dialog-body" }, line("Что", what), line("Вид", kind), children.element, files.element, comments.element,
    folders.element, short.element, paper, bar, problem, make("div", { class: "actions" }, start)), { onclose: () => {
    isStopped = true;
  } });
  show();
}

// One paper made on the spot: the list of a hold, not a page of the wiki.
export async function savePaper(title, markdown) {
  const page = { path: "", title, anchor: "p1", parts: flowOf(markdown, "", { now: Date.now(), link: () => "" }) };
  const bytes = await writePdf({ title, pages: [page] }, { sheet: "A4", isWide: true, scale: 1, picture: async () => null, font: await tools.font(), sign: tools.sign });
  saveFile(new Blob([bytes], { type: "application/pdf" }), `${title.replace(/[\\/:*?"<>|«»]+/g, "")}.pdf`);
}
