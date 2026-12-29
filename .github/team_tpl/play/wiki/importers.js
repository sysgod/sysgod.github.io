// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Files of a person -> one take: pages, files, what was left out and why (spec WK-07). Shared with the page and with the command
// `wiki.mjs bring`. Everything is read here, on the computer of the person; the service gets ready pages and checks every one again.

import { isAsana, isAsanaRows, isMonday, isTrello, readAsana, readAsanaRows, readEnex, readEpub, readMonday, readOpml,
  readTrello } from "./import_apps.js";
import { docxToMarkdown } from "./import_docx.js";
import { emptyTake, linkTo, placeWord, sheetPages, titleOfFile, withoutMark, withTitle } from "./import_parts.js";
import { isConfluence, linkRows, openInner, pageOfHtml, readConfluence, takeFiles, withoutTwins } from "./import_sites.js";
import { pdfToMarkdown } from "./pdfread.js";
import { plainText, readSheets } from "./sheets.js";
import { createGuard, openArchive, safeName, UnpackError } from "./unpack.js";

export const IMPORT_ENDINGS = ["md", "markdown", "txt", "html", "htm", "csv", "tsv", "xlsx", "xlsm", "ods", "docx", "pdf", "epub", "opml",
  "enex", "json", "zip"];
const PAGE_FILE = new RegExp(`\\.(${IMPORT_ENDINGS.filter(ending => ending !== "zip" && ending !== "json" && ending !== "pdf")
  .join("|")})$`, "i");
const SHEET = /\.(csv|tsv|xlsx|xlsm|ods)$/i;
const OLD_OFFICE = /\.(doc|xls|ppt)$/i;

const folderOf = name => (name.includes("/") ? name.slice(0, name.lastIndexOf("/") + 1) : "");
const placeOf = name => folderOf(name).split("/").filter(Boolean).map(placeWord)
  .concat(placeWord(withoutMark(name.split("/").pop()).replace(/\.\w{1,8}$/, "")))
  .join("/");
const merge = (take, other) => {
  take.pages.push(...other.pages);
  take.files.push(...other.files);
  take.skipped.push(...other.skipped);
  take.notes.push(...other.notes);
};

// One file that is a page (or several). isInside: it lies in an archive, pictures of it lie there too.
async function readPage(take, name, bytes, guard) {
  const title = titleOfFile(name);
  const place = placeOf(name);
  if (/\.(md|markdown|txt)$/i.test(name)) {
    take.pages.push({ source: name, name: place, text: withTitle(plainText(bytes).replace(/\r\n?/g, "\n").replace(/^\uFEFF/, ""), title) });
  } else if (/\.html?$/i.test(name)) {
    take.pages.push({ source: name, name: place, text: pageOfHtml(plainText(bytes), title) });
  } else if (SHEET.test(name)) {
    await readBook(take, { name, place, title, bytes }, guard);
  } else if (/\.docx$/i.test(name)) {
    const { text, pictures } = await docxToMarkdown(bytes, guard);
    const own = `${name}#/`;
    take.pages.push({ source: `${own}page`, name: place, text: withTitle(text, title) });
    pictures.forEach(picture => take.files.push({ source: own + picture.name, bytes: picture.bytes }));
  } else if (/\.pdf$/i.test(name)) {
    const { text, pages, pictures, title: own } = await pdfToMarkdown(bytes, guard);
    take.pages.push({ source: name, name: place, text: withTitle(text, own || title) });
    take.notes.push(`${title}: PDF, листов ${pages}${pictures ? `, картинок ${pictures} (они остаются в файле)`
      : ""}. Проверьте таблицы: в PDF их границ нет`);
  } else if (/\.epub$/i.test(name)) {
    merge(take, await readEpub(bytes, name, guard));
  } else if (/\.opml$/i.test(name)) {
    merge(take, readOpml(plainText(bytes), name));
  } else if (/\.enex$/i.test(name)) {
    merge(take, readEnex(plainText(bytes), name, guard));
  } else {
    return false;
  }
  return true;
}

async function readBook(take, { name, place, title, bytes }, guard) {
  const sheets = await readSheets(name, bytes, guard);
  const shown = sheets.filter(sheet => !sheet.isHidden && sheet.rows.length);
  sheets.filter(sheet => !shown.includes(sheet)).forEach(sheet => take.skipped.push({ name: `${name} · ${sheet.name}`,
    why: sheet.isHidden ? "скрытый лист" : "пустой лист" }));
  if (!shown.length) {
    throw new Error("В файле нет таблиц");
  }
  if (isAsanaRows(shown[0].rows)) {
    merge(take, Object.assign(readAsanaRows(shown[0].rows, name), { kind: "Asana" }));
    take.kind = "Asana";
    return;
  }
  for (const [index, sheet] of shown.entries()) {
    if (/\.xlsx$/i.test(name) && isMonday(sheet.rows)) {
      merge(take, readMonday(sheet.rows, { source: index ? `${name}#${sheet.name}` : name, title }));
      take.kind = "Monday";
    } else if (shown.length === 1) {
      sheetPages(take, { source: name, name: place, title, rows: sheet.rows });
      take.pages.at(-1).rowsFolder = place.toLowerCase().endsWith("_all") ? place.slice(0, -4) : place;
    } else {
      sheetPages(take, { source: `${name}#${sheet.name}`, name: `${place}/${placeWord(sheet.name)}`, title: sheet.name, rows: sheet.rows });
    }
  }
  if (shown.length > 1 && take.kind !== "Monday") {
    const inside = take.pages.filter(page => page.source.startsWith(`${name}#`));
    take.pages.push({ source: name, name: place, text: `# ${title}\n\n${inside.map(page =>
      `- ${linkTo(page.text.match(/^# (.*)$/m)[1].replace(/\\(.)/g, "$1"),
        `${page.name.split("/").slice(place.split("/").length - 1).join("/")}.md`)}`).join("\n")}\n` });
  }
}

function readJson(take, name, bytes) {
  let data = null;
  try {
    data = JSON.parse(plainText(bytes));
  } catch {
    throw new Error("В файле не JSON");
  }
  const reader = isTrello(data) ? readTrello : isAsana(data) ? readAsana : null;
  if (!reader) {
    throw new Error("Из JSON берём доски Trello и задачи Asana, а это что-то другое");
  }
  const own = reader(data, name);
  merge(take, own);
  take.kind = own.kind;
  take.title ||= own.title;
}

// A name that says where the file came from is not a reason to let it in: these never leave the PC (config.json, spec WK-07 «Чего нет»).
const HOME_ONLY = /(^|\/)(Secrets|TeamChat|105_LiveOps_AoC_Idler)(\/|$)|(^|\/)StudioDocs\/(Memory|Library)(\/|$)|(^|\/)\.claude(\/|$)/i;
export const isHomeOnly = name => HOME_ONLY.test(String(name).replace(/\\/g, "/"));

async function readArchive(take, name, bytes, guard) {
  const outer = openArchive(bytes, guard);
  const inner = await openInner(outer.files, guard);
  take.skipped.push(...outer.skipped, ...inner.skipped);
  // The list of pages that our own export puts first is made anew every time (export_run.mjs).
  const all = withoutTwins(inner.files).filter(file => !/^_Оглавление\.(md|html)$/.test(file.name)).filter(file => {
    if (isHomeOnly(file.name)) {
      take.skipped.push({ name: file.name, why: "это остаётся на ПК студии и в вики не загружается" });
      return false;
    }
    return true;
  });
  if (isConfluence(all)) {
    const own = await readConfluence(all, name, guard);
    merge(take, own);
    Object.assign(take, { kind: own.kind, title: own.title });
    return;
  }
  const isNotion = all.some(file => / [\da-f]{32}\.(md|csv|html)$/i.test(file.name));
  take.kind = isNotion ? "Notion" : take.kind;
  const files = [];
  for (const file of all) {
    guard.checkTime();
    try {
      if (/\.json$/i.test(file.name) && all.length < 20) {
        const data = await file.read();
        readJson(take, file.name, data);
      } else if (PAGE_FILE.test(file.name)) {
        await readPage(take, file.name, await file.read(), guard);
      } else {
        files.push(file);
      }
    } catch (error) {
      if (error instanceof UnpackError) {
        throw error;
      }
      take.skipped.push({ name: file.name, why: error.message });
    }
  }
  await takeFiles(take, files);
}

// files: [{ name, bytes }] -> take. Limits hold for all of them together.
export async function readFiles(files, limits) {
  const guard = createGuard(limits);
  const take = emptyTake("Файлы");
  for (const { name, bytes } of files) {
    const clean = safeName(name) || "file";
    guard.takeFile();
    if (bytes.length > guard.limits.archiveBytes) {
      take.skipped.push({ name: clean, why: "файл слишком большой" });
      continue;
    }
    if (isHomeOnly(clean)) {
      take.skipped.push({ name: clean, why: "это остаётся на ПК студии и в вики не загружается" });
      continue;
    }
    try {
      if (/\.zip$/i.test(clean)) {
        await readArchive(take, clean, bytes, guard);
      } else if (/\.json$/i.test(clean)) {
        readJson(take, clean, bytes);
      } else if (!(await readPage(take, clean, bytes, guard))) {
        if (OLD_OFFICE.test(clean)) {
          throw new Error("Старый вид файла: сохраните его как docx или xlsx");
        }
        // A picture chosen together with its page.
        take.files.push({ source: clean, bytes });
      }
    } catch (error) {
      take.skipped.push({ name: clean, why: error.message });
    }
  }
  linkRows(take, relinkFirstColumn);
  take.title ||= files.length === 1 ? titleOfFile(files[0].name) : "";
  return take;
}

// The names in the first column become links to the pages of the rows, where such pages came along.
function relinkFirstColumn(page, linkOf) {
  const lines = page.text.split("\n");
  const head = lines.findIndex(line => line.startsWith("| "));
  return lines.map((line, index) => {
    const cell = index > head && line.match(/^\| ((?:[^|\\]|\\.)*?) \|/);
    const link = cell && !/^\[/.test(cell[1]) ? linkOf(cell[1].replace(/\\(.)/g, "$1")) : "";
    return link ? `| ${link}${line.slice(cell[1].length + 2)}` : line;
  }).join("\n");
}
