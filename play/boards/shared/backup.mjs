// A board as one file (spec BD-03 §22): an archive with board.canvas (JSON Canvas: things, comments, settings) and the files it shows.
// A file somebody brings is untrusted: only names we know are read, sizes and counts are limited, the service checks every field again.
import { unzip, zip } from "./zip.mjs";

export const BACKUP = { ending: "boardzip", whole: 1024 * 1024 * 1024, files: 2000, canvas: "board.canvas", list: "files.json" };
const NUMBER = /^[0-9a-f]{16,64}$/;
const DEEPEST = 12;

const each = (value, visit, depth = 0) => {
  if (typeof value === "string") {
    visit(value);
  } else if (value && typeof value === "object" && depth < DEEPEST) {
    Object.values(value).forEach(inner => each(inner, visit, depth + 1));
  }
};

// Numbers of the files that things show, wherever they stand in them.
export function fileNumbers(objects) {
  const found = new Set();
  each(objects, value => NUMBER.test(value) && found.add(value));
  return [...found];
}

// files: [{ id, name, type }], read(id) -> bytes or null. -> { bytes, lost: names }
// pages: live pages HTML [{ id, title }], readPage(id) -> their words or null.
export async function packBoard({ canvas, files, title, pages = [] }, read, say = () => {}, readPage = () => null) {
  const parts = [];
  const list = [];
  const lost = [];
  for (const [index, { id, name, type }] of files.entries()) {
    say(index + 1, files.length);
    const bytes = await read(id);
    if (bytes) {
      parts.push([`files/${id}`, bytes]);
      list.push({ id, name, type });
    } else {
      lost.push(name);
    }
  }
  const kept = [];
  for (const { id, title: name } of pages) {
    const words = await readPage(id);
    if (words) {
      parts.push([`pages/${id}.html`, words]);
      kept.push({ id, title: name });
    } else {
      lost.push(name || "Страница");
    }
  }
  return { lost, bytes: await zip([[BACKUP.canvas, JSON.stringify(canvas)], [BACKUP.list, JSON.stringify({ title, files: list, pages: kept })],
    ...parts]) };
}

export async function unpackBoard(bytes) {
  const entries = unzip(bytes, { whole: BACKUP.whole });
  if (!entries.has(BACKUP.canvas)) {
    throw new Error("В архиве нет доски: нужен файл, который сделала кнопка «Копия со всеми файлами»");
  }
  const read = async name => JSON.parse(await entries.get(name).text());
  const canvas = await read(BACKUP.canvas);
  const { title = "", files = [], pages = [] } = entries.has(BACKUP.list) ? await read(BACKUP.list) : {};
  if (![files, pages].every(list => Array.isArray(list) && list.length <= BACKUP.files)) {
    throw new Error("Список файлов в архиве не читается");
  }
  return { canvas, title: String(title), pages: pages.filter(page => NUMBER.test(page?.id) && entries.has(`pages/${page.id}.html`))
    .map(({ id, title: name }) => ({ id, title: String(name || "Страница").slice(0, 200), text: entries.get(`pages/${id}.html`).text })), files: files.filter(file => NUMBER.test(file?.id) && entries.has(`files/${file.id}`))
    .map(({ id, name, type }) => ({ id, name: String(name || "файл").slice(0, 200), type: String(type), bytes: entries.get(`files/${id}`)
      .bytes })) };
}

// The same document with the new numbers of files. A file that did not go up leaves its number: the card stays with its name.
export function withNewFiles(value, numbers) {
  if (typeof value === "string") {
    return numbers.get(value) || value;
  }
  if (Array.isArray(value)) {
    return value.map(entry => withNewFiles(entry, numbers));
  }
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value)
    .map(([key, inner]) => [key, withNewFiles(inner, numbers)]))
    : value;
}
