// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// From a take (importers.mjs) to pages at their places: the dry view, links and pictures with their new names, sending in parts, going on
// after a break (spec WK-07). Shared with the page and the commands; `call` is the way to ask the service.
import { placeWord } from "./import_parts.js";

const PART_PAGES = 25;
const PART_LETTERS = 700_000;
const FILE_PART = 1_000_000;
const LINK = /(!?\[(?:[^\]\\]|\\.)*\]\()(<[^>\n]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(\s+"[^"\n]*")?\)/g;
const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif|bmp|heic|heif|tiff?|ico)$/i;

const folderOf = path => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");
const decode = text => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

// "a/b/" + "../c.png" -> "a/c.png"; null when the target leaves the archive.
export function joinPath(folder, target) {
  const parts = folder.split("/").filter(Boolean);
  for (const step of target.split("/")) {
    if (step === "..") {
      if (!parts.length) {
        return null;
      }
      parts.pop();
    } else if (step && step !== ".") {
      parts.push(step);
    }
  }
  return parts.join("/");
}

export function relativeTo(from, to) {
  const [start, goal] = [folderOf(from).split("/").filter(Boolean), to.split("/")];
  let same = 0;
  while (same < start.length && same < goal.length - 1 && start[same] === goal[same]) {
    same += 1;
  }
  return "../".repeat(start.length - same) + goal.slice(same).join("/");
}
const forLink = path => encodeURI(path).replace(/[()#?]/g, encodeURIComponent).replace(/\(/g, "%28").replace(/\)/g, "%29");

// SHA-256 of what was chosen: the same files again mean «go on», not «once more».
export async function markOf(files) {
  const hashes = [];
  for (const { name, bytes } of files) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    hashes.push(`${name}:${[...digest].map(byte => byte.toString(16).padStart(2, "0")).join("")}`);
  }
  const all = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hashes.sort().join("\n"))));
  return [...all].slice(0, 16).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function linksOf(page, { bySource, byName, files }) {
  const found = [];
  for (const match of page.text.matchAll(LINK)) {
    const address = match[2].replace(/^<|>$/g, "");
    if (!address || /^(#|\/|[a-z][a-z\d+.-]*:)/i.test(address)) {
      continue;
    }
    const [path, hash] = [address.replace(/[#?].*$/, ""), address.match(/#.*$/)?.[0] || ""];
    const wanted = decode(path);
    // Links of the file itself go from where it lay, links that a reader has made go from where the page will lie.
    const [own, made] = [joinPath(folderOf(page.source), wanted), joinPath(folderOf(page.name), wanted)];
    const inside = page.source.includes("#/") ? page.source.slice(0, page.source.indexOf("#/") + 2) + wanted : null;
    // A note or a card that has pictures of its own: they lie under its source.
    const goal = [inside, `${page.source}/${wanted}`, own]
      .map(name => name && (files.get(name.toLowerCase()) || bySource.get(name.toLowerCase()))).find(Boolean)
      || (made && byName.get(made.toLowerCase().replace(/\.md$/, "")));
    if (goal) {
      found.push({ at: match.index, length: match[0].length, before: match[1], after: match[3] || "", goal, hash });
    }
  }
  return found;
}

// The dry view. Nothing is written: the service says of every page where it would lie, or why it would not.
// known: what import_show said of a broken import: its pages keep the places they were given then.
export async function planImport(take, folder, call, known = null) {
  const placesBefore = known && new Map(known.places.map(entry => [`${entry.kind}:${entry.source}`, entry.path]));
  const place = folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const names = { bySource: new Map(take.pages.map(page => [page.source.toLowerCase(), page])),
    byName: new Map(take.pages.map(page => [page.name.toLowerCase(), page])),
    files: new Map(take.files.map(file => [file.source.toLowerCase(), file])) };
  const links = new Map(take.pages.map(page => [page, linksOf(page, names)]));
  const used = new Map();
  for (const page of take.pages) {
    links.get(page).filter(link => take.files.includes(link.goal) && !used.has(link.goal)).forEach(link => used.set(link.goal, page));
  }
  const skipped = [...take.skipped, ...take.files.filter(file => !used.has(file))
    .map(file => ({ name: file.source, why: "ни одна страница его не показывает" }))];
  const files = [...used.keys()];
  const answer = await call("import_check", { folder: place, pages: take.pages.map(page => page.name),
    files: files.map(file => ({ name: file.source, bytes: file.size ?? file.bytes?.length ?? 0 })) });
  const pages = [];
  take.pages.forEach((page, index) => {
    const { path: free, why } = answer.pages[index];
    const path = known ? placesBefore.get(`page:${page.source}`) : free;
    if (!path || (why && !known)) {
      skipped.push({ name: page.source, why: why || "не вошла в загрузку с самого начала" });
    } else {
      pages.push({ page, path, tables: (page.text.match(/^```table/gm) || []).length });
    }
  });
  const paths = new Map(pages.map(entry => [entry.page, entry.path]));
  const kept = [];
  const takenFiles = new Set();
  files.forEach((file, index) => {
    const owner = paths.get(used.get(file));
    const { why } = answer.files[index];
    if ((why && !known) || !owner) {
      skipped.push({ name: file.source, why: why || "его страница не вошла" });
      return;
    }
    if (known) {
      const path = placesBefore.get(`file:${file.source}`);
      if (path) {
        kept.push({ file, path });
        paths.set(file, path);
      }
      return;
    }
    const name = file.source.split("/").pop();
    const ending = name.match(/\.[a-z\d]{1,5}$/i)?.[0].toLowerCase() || "";
    const words = placeWord(ending ? name.slice(0, -ending.length) : name).slice(0, 60);
    const home = `${folderOf(owner)}${PICTURE.test(ending) ? "images" : "files"}/`;
    let path = `${home}${words}_${answer.stamp}${ending}`;
    for (let i = 2; takenFiles.has(path.toLowerCase()); i++) {
      path = `${home}${words}_${answer.stamp}_${i}${ending}`;
    }
    takenFiles.add(path.toLowerCase());
    kept.push({ file, path });
    paths.set(file, path);
  });
  return { folder: place, kind: take.kind, title: take.title, notes: take.notes, skipped,
    files: kept, pages: pages.map(({ page, path, tables }) => ({ path, tables, source: page.source,
      title: page.text.match(/^# (.*)$/m)?.[1].replace(/\\(.)/g, "$1") || "", text: changeLinks(page, links.get(page), paths, path) })) };
}

function changeLinks(page, links, paths, own) {
  let text = "";
  let at = 0;
  for (const link of links) {
    const target = paths.get(link.goal);
    text += page.text.slice(at, link.at);
    text += target ? `${link.before}${forLink(relativeTo(own, target))}${link.hash}${link.after})`
      : page.text.slice(link.at, link.at + link.length);
    at = link.at + link.length;
  }
  return text + page.text.slice(at);
}

const toBase64 = bytes => {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  }
  return btoa(binary);
};

// Sends the plan. onStep({ done, total, words }) after every part, isStopped() between them. known: an import that was broken off: its own
// list says what has not come yet, so nothing is made twice.
export async function runImport({ plan, mark, source, call, onStep = () => {}, isStopped = () => false, known = null }) {
  const job = known || await call("import_start", { folder: plan.folder, kind: plan.kind, source, mark,
    pages: plan.pages.map(({ path, source: name }) => ({ path, source: name })),
    files: plan.files.map(({ file, path }) => ({ path, source: file.source, bytes: file.size ?? file.bytes.length })),
    skipped: plan.skipped });
  const waiting = known ? new Set(known.waiting.map(path => path.toLowerCase())) : null;
  const isWaiting = entry => !waiting || waiting.has(entry.path.toLowerCase());
  const [files, pages] = [plan.files.filter(isWaiting), plan.pages.filter(isWaiting)];
  const total = plan.files.length + plan.pages.length;
  let done = total - files.length - pages.length;
  const step = words => onStep({ id: job.id, done, total, words });
  step("Начинаю");
  // Pictures first: a page that opens in the middle of the work is whole.
  for (const { file, path } of files) {
    if (isStopped()) {
      return { id: job.id, isStopped: true };
    }
    const bytes = file.bytes || await file.read();
    const count = Math.max(1, Math.ceil(bytes.length / FILE_PART));
    for (let number = 0; number < count; number++) {
      await call("import_file", { id: job.id, path, number, bytes: bytes.length,
        data: toBase64(bytes.subarray(number * FILE_PART, (number + 1) * FILE_PART)) });
    }
    done += 1;
    step("Файлы");
  }
  for (let start = 0; start < pages.length;) {
    if (isStopped()) {
      return { id: job.id, isStopped: true };
    }
    const part = [];
    let size = 0;
    while (start < pages.length && part.length < PART_PAGES && (!part.length || size + pages[start].text.length < PART_LETTERS)) {
      size += pages[start].text.length;
      part.push({ path: pages[start].path, text: pages[start].text });
      start += 1;
    }
    await call("import_add", { id: job.id, pages: part });
    done += part.length;
    step("Страницы");
  }
  return call("import_finish", { id: job.id });
}
