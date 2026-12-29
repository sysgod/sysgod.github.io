// Files of whole boards (spec BD-03 §22): a copy with all its files out and in, pages of a PDF or a PowerPoint as frames, boards of other
// programs, many files at once, things from the clipboard of another program. Readers in shared/ limit every untrusted file.
import { BACKUP, packBoard, unpackBoard, withNewFiles } from "./shared/backup.mjs";
import { notesOf, readClip, readJam } from "./shared/clips.mjs";
import { parseCsv } from "./shared/csv.mjs";
import { readPptx } from "./shared/deck_pptx.mjs";
import { objectsOfPages } from "./shared/foreign_pages.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { freePlace } from "./shared/layout.mjs";
import { isSolid, topLayer } from "./shared/objects.mjs";
import { pagesOfPdf, readPdfBoard } from "./shared/pdf_board.mjs";
import { SCHEME_ENDINGS } from "./shared/scheme_files.mjs";
import { foldRow, onSheet, pagesOfSlides } from "./shared/sheet_pages.mjs";
import { call, readPicture, uploadBlob } from "./api.mjs";
import { pickArea } from "./area_picker.mjs";
import { bringScheme, readFile, withPictures } from "./bring_files.mjs";
import { element, openDialog, pickFiles, saveFile, toast } from "./dom.mjs";
import { putObjects } from "./scheme_actions.mjs";

const endingOf = name => String(name).toLowerCase().split(".").pop();
export const isBackup = file => endingOf(file.name) === BACKUP.ending;
const BOARD_ENDINGS = ["pdf", "pptx", "jam", "csv"];
const FILES_IN = [...BOARD_ENDINGS, ...SCHEME_ENDINGS].map(ending => `.${ending}`).join(",");
const ROW_GAP = 160;

// ---------------------------------------------------------------- a copy with everything

export async function saveBackup(screen) {
  const closed = screen.exportOpened || [];
  const { canvas, files, pages = [] } = await call("board_backup", { board: screen.boardId, closed });
  const readPage = page => call("board_backup", { board: screen.boardId, page, closed }).then(({ html }) => html, () => null);
  const read = id => readPicture(id).then(async blob => new Uint8Array(await blob.arrayBuffer()), () => null);
  const { title } = screen.store.board;
  const { bytes, lost } = await packBoard({ canvas, files, title, pages }, read, (number, count) =>
    screen.say(`Кладу файлы: ${number} из ${count}`, true), readPage)
    .finally(() => {
      screen.hint.hidden = true;
    });
  saveFile(screen.nameFor(BACKUP.ending), new Blob([bytes], { type: "application/zip" }));
  toast(lost.length ? `Копия готова, но файлов не прочиталось: ${lost.length} (${lost.slice(0, 3).join(", ")})`
    : `Копия готова: доска, комментарии, файлов ${files.length}${pages.length ? `, страниц HTML ${pages.length}` : ""}`, { isBad: lost.length > 0 });
}

// board: bring onto this board; without it a new board is made. -> { board, lost: names }
export async function bringBackup(file, { board = "", more = {}, say = () => {} } = {}) {
  if (file.size > BACKUP.whole) {
    throw new Error("архив больше 1 ГБ");
  }
  const { canvas, title, files, pages } = await unpackBoard(new Uint8Array(await file.arrayBuffer()));
  const id = board || (await call("board_create", { title: title.slice(0, 120) || file.name.replace(/\.\w+$/, ""), ...more })).id;
  const numbers = new Map();
  const lost = [];
  for (const [index, entry] of files.entries()) {
    say(`Загружаю файлы: ${index + 1} из ${files.length}`);
    try {
      numbers.set(entry.id, (await uploadBlob(id, new Blob([await entry.bytes()], { type: entry.type }), entry.name)).file);
    } catch (error) {
      lost.push(entry.name);
    }
  }
  for (const page of pages) {
    // A page that does not fit leaves its card; the service says in words how many and why.
    await page.text().then(html => call("html_bring", { board: id, html, title: page.title })).then(answer => numbers.set(page.id, answer.page), () => {});
  }
  await call("import_canvas", { board: id, canvas: withNewFiles(canvas, numbers) });
  return { board: id, lost };
}

const lostWords = lost => (lost.length ? `Доска на месте, но не загрузилось файлов: ${lost.length} (${lost.slice(0, 3).join(", ")})` : "");

export function backupOntoBoard(screen, file) {
  bringBackup(file, { board: screen.boardId, say: text => screen.say(text, true) }).then(({ lost }) => {
    screen.store.hurry();
    toast(lostWords(lost) || "Копия на доске, в свободном месте", { isBad: lost.length > 0, action: "Показать всё", onAction: () =>
      screen.view.fitAll() });
  }, error => toast(`Файл не загружен: ${error.message}`, { isBad: true })).finally(() => {
    screen.hint.hidden = true;
  });
}

export async function backupAsBoard(list, file) {
  toast(`Читаю «${file.name}»…`);
  try {
    const { project } = list.filter || {};
    const { board, lost } = await bringBackup(file, { more: project ? { project } : {}, say: toast });
    location.hash = `#/${board}`;
    lost.length && setTimeout(() => toast(lostWords(lost), { isBad: true }), 1000);
  } catch (error) {
    toast(`Файл не загружен: ${error.message}`, { isBad: true });
  }
}

// ---------------------------------------------------------------- one file -> objects

// -> { objects, problems } not yet on the board, or null when the file is a scheme (bring_files.mjs)
async function readBoardFile(file, at, { numbers = null, isSheets = false, say = () => {} } = {}) {
  const ending = endingOf(file.name);
  if (!BOARD_ENDINGS.includes(ending)) {
    return null;
  }
  const bytes = await readFile(file);
  let read = null;
  if (ending === "pdf") {
    const sizes = isSheets ? await pagesOfPdf(bytes) : [];
    read = await readPdfBoard(bytes, { numbers, say: (number, count) => count > 1 && say(`Страница ${number} из ${count}`) });
    read.problems = read.missed.map(name => `«${file.name}», не перенеслось: ${name}`);
    if (isSheets) {
      const chosen = numbers || sizes.map(size => size.number);
      read.pages = read.pages.map((page, index) => onSheet(page, sizes[chosen[index] - 1]));
    }
  } else if (ending === "pptx") {
    const slides = await readPptx(bytes);
    read = { pages: pagesOfSlides(slides, numbers), problems: slides.missed.map(name => `«${file.name}», не перенеслось: ${name}`) };
  } else if (ending === "jam") {
    read = await readJam(bytes);
  } else {
    const rows = parseCsv(new TextDecoder().decode(bytes));
    read = { pages: [{ title: file.name, nodes: notesOf(rows), edges: [] }], problems: [] };
  }
  const made = objectsOfPages(read.pages, { ...at, isFramed: read.pages.length > 1 });
  if (!made.objects.length) {
    throw new Error("на страницах нет ничего, что можно перенести. Картинку страницы даёт загрузка «Файлом»");
  }
  return { ...made, objects: isSheets ? foldRow(made.objects) : made.objects, problems: [...read.problems, ...made.problems] };
}

async function bringFile(screen, file, place, options = {}) {
  const { store } = screen;
  const before = new Set(store.objects.keys());
  const at = place ? { x: Math.round(place[0]), y: Math.round(place[1]) } : freePlace(store.objects);
  const read = await readBoardFile(file, { ...at, z: topLayer(store.objects.values()) + 1 }, options);
  let problems = [];
  if (read) {
    const ready = await withPictures(screen.boardId, read, options.say);
    putObjects(screen, ready.objects);
    ({ problems } = ready);
  } else {
    ({ problems } = await bringScheme(screen, file, place, options.say));
  }
  const made = [...store.objects.values()].filter(object => !before.has(object.id));
  return { made, problems };
}

// ---------------------------------------------------------------- pages of a file

// "1-3, 7" -> [1, 2, 3, 7]
export function numbersIn(text, count) {
  const found = new Set();
  for (const part of String(text).split(/[\s,;]+/).filter(Boolean)) {
    const [, first, last = first] = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(part) || [];
    if (!first) {
      throw new Error(`«${part}»: пишите номера страниц через запятую, например 1-3, 7`);
    }
    for (let number = Number(first); number <= Math.min(Number(last), count); number++) {
      number > 0 && found.add(number);
    }
  }
  return [...found].sort((first, second) => first - second);
}

export async function askPages(screen, file, place = null) {
  try {
    const bytes = await readFile(file);
    const pages = endingOf(file.name) === "pdf" ? await pagesOfPdf(bytes)
      : (await readPptx(bytes)).slides.map((slide, index) => ({ number: index + 1, title: slide.title || `Слайд ${index + 1}` }));
    const ticks = pages.map(({ number, title }) => element("label", { class: "pagechoice" },
      element("input", { type: "checkbox", checked: true, "data-page": number, onchange: () => count() }), element("b", {}, String(number)),
      element("span", {}, /^(Страница|Слайд) \d+$/.test(title) ? "" : title)));
    const inputs = ticks.map(tick => tick.querySelector("input"));
    const range = element("input", { name: "pagenumbers", placeholder: "или номерами: 1-3, 7", "aria-label": "Номера страниц",
        oninput: () => {
      try {
        const chosen = numbersIn(range.value, pages.length);
        range.setCustomValidity("");
        range.value.trim() && inputs.forEach(input => {
          input.checked = chosen.includes(Number(input.dataset.page));
        });
        count();
      } catch (error) {
        range.setCustomValidity(error.message);
        range.reportValidity();
      }
    } });
    const setAll = isOn => () => {
      inputs.forEach(input => {
        input.checked = isOn;
      });
      count();
    };
    const go = element("button", { type: "button", class: "primary", "data-action": "bring-pages", onclick: () => {
      const numbers = inputs.filter(input => input.checked).map(input => Number(input.dataset.page));
      close();
      bringPages(screen, file, place, numbers);
    } });
    const count = () => {
      const chosen = inputs.filter(input => input.checked).length;
      go.textContent = `Разложить на доске: ${chosen} из ${pages.length}`;
      go.disabled = !chosen;
    };
    count();
    const close = openDialog(`Страницы «${file.name}»`, element("div", { class: "stack", "data-part": "pages" },
      element("p", { class: "muted" }, "Каждая страница станет рамкой: слова, фигуры, линии и картинки можно двигать и править."),
      element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-action": "all-pages",
        onclick: setAll(true) }, "Все"),
        element("button", { type: "button", class: "ghost", "data-action": "no-pages", onclick: setAll(false) }, "Ни одной")),
      element("div", { class: "pagechoices" }, ticks), range, element("div", { class: "actions" }, go)));
  } catch (error) {
    toast(`Файл не прочитан: ${error.message}`, { isBad: true });
  }
}

async function bringPages(screen, file, place, numbers) {
  try {
    screen.say(`Читаю «${file.name}»`, true);
    const { made, problems } = await bringFile(screen, file, place, { numbers, isSheets: true, say: text => screen.say(text, true) });
    const count = made.filter(object => object.type === "frame" && !object.frame).length;
    toast(`Страниц на доске: ${count}${problems.length ? `. ${problems.slice(0, 2).join(". ")}` : ""}`);
  } catch (error) {
    toast(`Файл не прочитан: ${error.message}`, { isBad: true });
  } finally {
    screen.hint.hidden = true;
  }
}

// The choice in the window that asks what a PDF or a PowerPoint becomes (deck_files.mjs).
export const pageChoices = (screen, file, place) => [
  { name: "pages", title: "Страницами на доске", about: "каждая страница станет рамкой, все или выбранные", run: () => askPages(screen,
    file, place) },
  ...(endingOf(file.name) === "pdf" ? [{ name: "objects", title: "Доской из другой программы",
    about: "PDF из Miro, Mural, FigJam, Lucidspark, Conceptboard, Freehand: фигуры, слова, линии", run: () => bringTogether(screen, [file],
      place) }] : []),
];

// ---------------------------------------------------------------- many files

async function bringTogether(screen, files, place, tell = () => {}) {
  const failed = [];
  const notes = [];
  let count = 0;
  let next = place;
  for (const [index, file] of files.entries()) {
    const head = files.length > 1 ? `${index + 1} из ${files.length}: ` : "";
    const say = text => {
      screen.say(`${head}${text}`, true);
      tell({ index, file, state: "goes", words: text });
    };
    say(`читаю «${file.name}»`);
    try {
      const { made, problems } = await bringFile(screen, file, next, { say });
      const bounds = uniteBounds(made.filter(isSolid).map(boundsOf));
      next = next && bounds ? [Math.max(next[0], bounds.x + bounds.width) + ROW_GAP, next[1]] : next;
      notes.push(...problems);
      count += 1;
      tell({ index, file, state: "done", words: [`вещей: ${made.length}`, ...problems].join(". ") });
    } catch (error) {
      failed.push(file);
      tell({ index, file, state: "failed", words: error.message });
      files.length === 1 && toast(`«${file.name}»: ${error.message}`, { isBad: true });
    }
  }
  screen.hint.hidden = true;
  if (count && files.length === 1) {
    toast(`Готово: «${files[0].name}» на доске${notes.length ? `. ${notes.slice(0, 2).join(". ")}` : ""}`);
  }
  return { count, failed };
}

const SIGN = { waits: "ждёт", goes: "читаю", done: "готово", failed: "не вышло" };

export function openBringWindow(screen, given = {}) {
  let files = given.files || [];
  let place = given.place || null;
  let isBusy = false;
  const rows = element("ul", { class: "bringlist", "data-part": "bringlist" });
  const total = element("p", { "data-part": "bringtotal", role: "status" });
  const go = element("button", { type: "button", class: "primary", "data-action": "bring-start", disabled: true,
    onclick: () => start(files) },
    "Загрузить на доску");
  const again = element("button", { type: "button", class: "ghost", "data-action": "bring-again", hidden: true }, "Повторить неудачные");
  const where = element("select", { "data-bring": "place", "aria-label": "Куда поставить" },
    element("option", { value: "free" }, "в свободное место доски"), element("option", { value: "area" }, "туда, где покажу мышью"));
  const rowOf = (file, state, words = "") => element("li", { "data-state": state }, element("b", {}, file.name),
    element("span", { class: "sign" }, SIGN[state]),
    element("small", { class: "muted" }, words));
  const show = () => {
    rows.replaceChildren(...files.map(file => rowOf(file, "waits")));
    total.textContent = files.length ? `Файлов: ${files.length}` : "";
    go.disabled = !files.length || isBusy;
  };
  const start = async list => {
    if (where.value === "area" && !place) {
      layer.hidden = true;
      const area = await pickArea(screen, "Покажите рамкой, где поставить. Esc: отмена");
      layer.hidden = false;
      if (!area) {
        return;
      }
      place = [area.x, area.y];
    }
    isBusy = true;
    files = list;
    show();
    again.hidden = true;
    const { count, failed } = await bringTogether(screen, list, place, ({ index, file, state, words }) => {
      rows.children[index].replaceWith(rowOf(file, state, words));
      total.textContent = `Файл ${index + 1} из ${list.length}`;
    });
    isBusy = false;
    place = null;
    total.textContent = failed.length ? `На доске: ${count} из ${list.length}. Не вышло: ${failed.map(file => file.name).join(", ")}`
      : `Готово: все ${count} на доске`;
    again.hidden = !failed.length;
    again.onclick = () => start(failed);
    files = failed;
    go.disabled = true;
  };
  const choose = element("button", { type: "button", class: "ghost", "data-action": "bring-files", onclick: async () => {
    files = [...files, ...await pickFiles(FILES_IN, true)].slice(0, 100);
    show();
  } }, "Выбрать файлы…");
  const line = (name, words) => element("li", {}, element("b", {}, `${name}: `), words);
  openDialog("Доски и схемы из других программ", element("div", { class: "stack", "data-part": "bring" },
    element("div", { class: "actions" }, choose, element("label", { class: "inline" }, "Поставить ", where)), rows, total,
    element("div", { class: "actions" }, go, again),
    element("details", {}, element("summary", {}, "Что из какой программы брать"), element("ul", { class: "muted" },
      line("Miro", "PDF, CSV или вещи из буфера: выделить в Miro, Ctrl+C, здесь Ctrl+V. Копия .rtb закрыта самим Miro"),
      line("FigJam", "PDF, файл .jam или вещи из буфера"), line("Mural", "PDF или вещи из буфера"), line("Lucidspark, Lucidchart",
        "Visio (.vsdx) или PDF"),
      line("Conceptboard", "PDF или Visio"), line("Jamboard", "PDF или файл .jam"), line("InVision Freehand", "PDF"),
      line("Схемы", "draw.io, Visio, BPMN, OmniGraffle, Mermaid, PlantUML, SQL, Terraform"),
      line("Картинки, звук, документы", "их можно просто перетащить на доску")))), { wide: true });
  const layer = [...document.querySelectorAll(".layer")].at(-1);
  show();
  files.length && start(files);
}

// ---------------------------------------------------------------- the clipboard of another program

export async function pasteClip(screen, { html, text }) {
  const { store, tools } = screen;
  try {
    const read = await readClip(html, text);
    const point = tools.pastePoint();
    const made = objectsOfPages(read.pages, { x: 0, y: 0, z: topLayer(store.objects.values()) + 1, isFramed: false });
    const bounds = uniteBounds(made.objects.filter(isSolid).map(boundsOf)) || { x: 0, y: 0, width: 0, height: 0 };
    const [right, down] = [Math.round(point[0] - bounds.x - bounds.width / 2), Math.round(point[1] - bounds.y - bounds.height / 2)];
    const placed = objectsOfPages(read.pages, { x: right, y: down, z: topLayer(store.objects.values()) + 1, isFramed: false });
    putObjects(screen, placed.objects, { chosen: placed.objects.map(object => object.id) });
    const problems = [...read.problems, ...placed.problems];
    toast(`Из ${read.name}: вещей ${placed.objects.length}${problems.length ? `. ${problems.slice(0, 3).join(". ")}` : ""}`);
  } catch (error) {
    toast(`Не вставилось: ${error.message}`, { isBad: true });
  }
}
