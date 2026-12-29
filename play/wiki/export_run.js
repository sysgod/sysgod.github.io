// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Pages out: Markdown, HTML, CSV, Word, PDF, one file or one archive (spec WK-07). Shared with the page and the commands: the service says
// what
// may leave (exports.mjs), everything is put together here.
import { tableToCsv } from "./csv.js";
import { writeDocx } from "./docxwrite.js";
import { flowOf } from "./flow.js";
import { pageHtml } from "./html.js";
import { linkTo } from "./import_parts.js";
import { relativeTo } from "./import_plan.js";
import { parseBlocks, resolveTarget } from "./markdown.js";
import { packZip } from "./pack.js";
import { writePdf } from "./pdfwrite.js";
import { parseTable } from "./table.js";

const PAGES_AT_ONCE = 40;
const FILES_AT_ONCE = 4;
const SHORT = 40;
const MOST_BYTES = 1_500_000_000;
const LINK = /(!?\[(?:[^\]\\]|\\.)*\]\()(<[^>\n]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(\s+"[^"\n]*")?\)/g;
export const INDEX_NAME = "_Оглавление";
export const FORMATS = { md: "Markdown", html: "HTML", docx: "Word", pdf: "PDF", csv: "Таблицы CSV" };
const stemOf = path => path.split("/").pop().replace(/\.md$/i, "");
const encoded = path => encodeURI(path).replace(/[()#?]/g, sign => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);

// Every page and file gets its name in the archive. The same tree as in the wiki, or one flat folder; short names for the 260 signs of
// Windows.
function namesFor(plan, { isFlat = false, isShort = false }) {
  const taken = new Set();
  const root = plan.root ? `${plan.root}/` : "";
  const cut = part => {
    const ending = part.match(/\.[a-z\d]{1,5}$/i)?.[0] || "";
    const own = part.slice(0, part.length - ending.length);
    return isShort && own.length > SHORT ? own.slice(0, SHORT).trim() + ending : part;
  };
  const place = (path, ending) => {
    const inside = path.toLowerCase().startsWith(root.toLowerCase()) ? path.slice(root.length) : `files/${path.split("/").pop()}`;
    const parts = (isFlat ? [ending ? inside.split("/").pop() : `files/${inside.split("/").pop()}`] : inside.split("/")).map(cut);
    const name = parts.join("/").replace(/[<>:"|?*]/g, "_");
    const stem = ending ? name.replace(/\.md$/i, "") : name.replace(/\.[a-z\d]{1,5}$/i, "");
    const tail = ending || name.slice(stem.length);
    let free = stem + tail;
    for (let i = 2; taken.has(free.toLowerCase()); i++) {
      free = `${stem}_${i}${tail}`;
    }
    taken.add(free.toLowerCase());
    return free;
  };
  // Pages first, the shortest path first: a folder of inner pages follows the name of its page.
  return ending => ({ pages: new Map(plan.pages.map(page => [page.path.toLowerCase(), place(page.path, ending)])),
    files: new Map(plan.files.map(file => [file.path.toLowerCase(), place(file.path, "")])) });
}

function findersFor(plan, names) {
  const byName = new Map();
  for (const page of plan.pages) {
    [stemOf(page.path), page.title].map(name => name.toLowerCase()).filter(name => !byName.has(name))
      .forEach(name => byName.set(name, page.path.toLowerCase()));
  }
  // target of a link on a page -> { page | file (lower-case path), anchor, isInside } or null for an address of the web
  return (target, from) => {
    const resolved = resolveTarget(target, from);
    if (!resolved) {
      return null;
    }
    const lookup = resolved.path.toLowerCase();
    const named = byName.get(String(target).split("#")[0].trim().toLowerCase());
    return { ...resolved, page: names.pages.has(lookup) ? lookup : names.files.has(lookup) ? "" : named || "", file: names.files.has(lookup)
      ? lookup : "" };
  };
}

// The words of the document stay as they are; only a link whose goal has another name now is written anew.
function movedText(page, find, names) {
  const own = names.pages.get(page.path.toLowerCase());
  return page.text.replace(LINK, (whole, before, given, after = "") => {
    const target = given.replace(/^<|>$/g, "");
    const goal = find(target, page.path);
    const name = goal && (goal.page && /\.md(#|$)/i.test(target) ? names.pages.get(goal.page) : goal.file ? names.files.get(goal.file)
      : "");
    if (!name) {
      return whole;
    }
    const same = resolveTarget(target, own);
    return same && same.path.toLowerCase() === name.toLowerCase() ? whole
      : `${before}${encoded(relativeTo(own, name))}${goal.anchor ? `#${goal.anchor}` : ""}${after})`;
  });
}

const dayOf = time => new Date(time).toISOString().slice(0, 16).replace("T", " ");
function commentsText(comments) {
  const threads = comments.filter(entry => !entry.reply_to);
  const line = entry => `**${entry.author}**, ${dayOf(entry.created)}${entry.resolved ? ", решено" : ""}${entry.quote
    ? `, о словах «${entry.quote.replace(/\s+/g, " ").slice(0, 200)}»` : ""}: ${entry.text.replace(/\s*\n\s*/g, " ")}`;
  return threads.length ? `## Комментарии\n\n${threads.map(entry => [`- ${line(entry)}`,
    ...comments.filter(reply => reply.reply_to === entry.id).map(reply => `  - ${line(reply)}`)].join("\n")).join("\n")}\n` : "";
}

function indexText(plan, names) {
  const lines = plan.pages.map(page => {
    const depth = page.path.slice(plan.root ? plan.root.length + 1 : 0).split("/").length - 1;
    return `${"  ".repeat(Math.min(depth, 12))}- ${linkTo(page.title, names.pages.get(page.path.toLowerCase()))}`;
  });
  return `# ${plan.title}: оглавление\n\n${lines.join("\n")}\n`;
}

const csvFiles = (page, name) => parseBlocks(page.text).filter(block => ["database", "table"].includes(block.kind)).map((block, index) => {
  const table = parseTable(block.raw);
  const columns = table.columns.filter(column => !column.isDeleted);
  return { name: `${name.replace(/\.csv$/i, "")}_${(table.name || String(index + 1)).replace(/[\\/<>:"|?*]/g, "_")}.csv`,
    text: tableToCsv(columns.map(column => column.name),
      table.rows.map(row => columns.map(column => row.cells[table.columns.indexOf(column)]))) };
});

// options: { format, withFiles, isFlat, isShort, comments, sheet, isWide, scale }
// tools: { call, load(file) -> bytes, wiki(path) -> address of a page that is not in the export, font() -> bytes, toPicture(bytes, type) ->
// png or jpeg, sign(letter) }
// Returns { name, bytes, count, notes } of the one file to save.
export async function runExport({ plan, options, tools, onStep = () => {}, isStopped = () => false }) {
  const { format } = options;
  if (!Object.hasOwn(FORMATS, format)) {
    throw new Error(`Вид выгрузки: ${Object.keys(FORMATS).join(", ")}`);
  }
  const notes = plan.left ? [`Не вошло страниц: ${plan.left}. Выгружать их не разрешили хозяева пространства`] : [];
  const isPaper = ["docx", "pdf"].includes(format);
  const withFiles = options.withFiles !== false && format !== "csv";
  const wanted = withFiles ? plan.files.filter(file => !isPaper || /^image\//.test(file.type)) : [];
  if (wanted.reduce((sum, file) => sum + file.bytes, 0) > MOST_BYTES) {
    throw new Error("Файлов больше 1,5 ГБ: выгрузите по папкам или без файлов");
  }
  const names = namesFor({ ...plan, files: wanted }, options)(isPaper ? ".md" : `.${format}`);
  const find = findersFor({ ...plan, files: wanted }, names);
  const total = plan.pages.length + wanted.length;
  let done = 0;
  const step = count => {
    done += count;
    onStep({ done, total });
    if (isStopped()) {
      throw new Error("Выгрузка остановлена");
    }
  };
  const pages = [];
  for (let waiting = plan.pages.map(page => page.path); waiting.length;) {
    const answer = await tools.call("export_pages", { paths: waiting.slice(0, PAGES_AT_ONCE), comments: !!options.comments });
    if (!answer.pages.length && !answer.more.length && waiting.length <= PAGES_AT_ONCE) {
      break;
    }
    pages.push(...answer.pages);
    waiting = [...answer.more, ...waiting.slice(PAGES_AT_ONCE)];
    step(answer.pages.length);
  }
  const order = new Map(plan.pages.map((page, index) => [page.path, index]));
  pages.sort((first, second) => order.get(first.path) - order.get(second.path));
  const files = new Map();
  for (let at = 0; at < wanted.length; at += FILES_AT_ONCE) {
    const part = wanted.slice(at, at + FILES_AT_ONCE);
    (await Promise.all(part.map(file => tools.load(file).catch(() => null)))).forEach((bytes, index) => {
      if (bytes) {
        files.set(part[index].path.toLowerCase(), bytes);
      } else {
        notes.push(`Не скачался файл ${part[index].path}`);
      }
    });
    step(part.length);
  }
  const { title } = plan;
  const save = plan.name.replace(/[\\/<>:"|?*\u0000-\u001f]/g, " ").trim() || "Выгрузка";
  if (isPaper) {
    const bytes = await onPaper({ pages, find, files, options, tools, title, plan, wanted });
    return { name: `${save}.${format}`, bytes, count: pages.length, notes };
  }

  const made = pages.flatMap(page => {
    const name = names.pages.get(page.path.toLowerCase());
    if (format === "csv") {
      return csvFiles(page, name);
    }
    const talk = options.comments ? commentsText(page.comments || []) : "";
    if (format === "md") {
      return [{ name, text: movedText(page, find, names) + (talk ? `\n${talk}` : "") }];
    }
    const link = target => {
      const goal = find(target, page.path);
      const own = goal && (goal.page ? names.pages.get(goal.page) : goal.file ? names.files.get(goal.file) : "");
      return !goal ? target : own ? `${encoded(relativeTo(name, own))}${goal.anchor ? `#${goal.anchor}` : ""}` : goal.path === page.path
        ? `#${goal.anchor}`
        : /\.md$/i.test(goal.path) ? tools.wiki(goal.path) : target;
    };
    return [{ name, text: pageHtml(page.text + (talk ? `\n\n${talk}` : ""), page.path,
      { now: Date.now(), link, image: target => (withFiles ? link(target) : "") }) }];
  });
  if (!made.length) {
    throw new Error("На этих страницах нет таблиц");
  }
  const attached = wanted.filter(file => files.has(file.path.toLowerCase()))
    .map(file => ({ name: names.files.get(file.path.toLowerCase()), bytes: files.get(file.path.toLowerCase()) }));
  if (made.length === 1 && !attached.length) {
    return { name: made[0].name.split("/").pop(), bytes: new TextEncoder().encode(made[0].text), count: 1, notes };
  }
  const index = pages.length > 1 && format !== "csv" ? indexText(plan, names) : "";
  const start = index ? [{ name: `${INDEX_NAME}.${format}`, text: format === "md" ? index : pageHtml(index, `${INDEX_NAME}.md`, {}) }] : [];
  return { name: `${save}.zip`, bytes: await packZip([...start, ...made, ...attached]), count: pages.length, notes };
}

// All pages in one Word file or one PDF: links between them lead inside it.
async function onPaper({ pages, find, files, options, tools, title, wanted }) {
  const anchors = new Map(pages.map((page, index) => [page.path.toLowerCase(), `p${index + 1}`]));
  const types = new Map(wanted.map(file => [file.path.toLowerCase(), file.type]));
  const given = { title, pages: pages.map(page => ({ path: page.path, title: page.title, anchor: anchors.get(page.path.toLowerCase()),
    parts: flowOf(page.text + (options.comments ? `\n\n${commentsText(page.comments || [])}` : ""), page.path,
      { now: Date.now(), link: target => {
      const goal = find(target, page.path);
      const own = goal && (goal.path === page.path ? anchors.get(page.path.toLowerCase()) : anchors.get(goal.page));
      return !goal ? (/^(https?|mailto):/i.test(target) ? target : "") : own ? `#${own}${goal.anchor ? `/${goal.anchor}` : ""}`
        : /\.md$/i.test(goal.path) ? tools.wiki(goal.path) : "";
    } }) })) };
  const ready = new Map();
  const picture = async (target, page) => {
    const goal = find(target, page.path);
    const bytes = goal?.file && files.get(goal.file);
    if (!bytes) {
      return null;
    }
    if (!ready.has(goal.file)) {
      const type = types.get(goal.file);
      ready.set(goal.file, ["image/jpeg", "image/png"].includes(type) ? bytes : await tools.toPicture?.(bytes, type).catch(() => null));
    }
    return ready.get(goal.file);
  };
  const look = { sheet: options.sheet, isWide: options.isWide, scale: options.scale, isBare: options.withFiles === false, picture };
  return options.format === "docx" ? writeDocx(given, look) : writePdf(given, { ...look, font: await tools.font(), sign: tools.sign });
}
