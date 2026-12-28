// Pages and tables out and in: Markdown, HTML, CSV, zip, print; files from the computer, exports of other notebooks, Word.
import { call, fileAddress } from "./api.js";
import { chooseFiles, line } from "./asks.js";
import { button, make, openDialog, toast } from "./dom.js";
import { docxToMarkdown } from "./docx.js";
import { actions, fileOf, go, nestOf, problemText } from "./state.js";
import { pageAddress } from "./render.js";
import { readZip, writeZip } from "./zip.js";

const IMAGE_SIDE = 1280;
const IMAGE_QUALITY = 0.86;
const TEXT_FILE = /\.(md|markdown|txt|html?|csv|tsv)$/i;
const PICTURE_FILE = /\.(png|jpe?g|webp)$/i;
const PART_FILES = 40;
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export async function toBase64(source) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  }
  return btoa(binary);
}

// A picture of a phone is 5 MB: a page needs 1280 dots.
export async function shrinkImage(file) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Этот файл не похож на картинку");
  });
  const scale = Math.min(1, IMAGE_SIDE / Math.max(picture.width, picture.height));
  const canvas = make("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  const small = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", IMAGE_QUALITY));
  return { bytes: small, type: small.type, name: file.name || "image" };
}

function saveFile(blob, name) {
  const address = URL.createObjectURL(blob);
  const link = make("a", { href: address, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 30000);
}

export async function saveBlob(id, name) {
  const address = await fileAddress(id);
  saveFile(await (await fetch(address)).blob(), name);
}

export const saveText = (text, name, type = "text/plain") => saveFile(new Blob([text], { type: `${type};charset=utf-8` }), name);

export function exportDialog(page) {
  const kind = make("select", { "aria-label": "Вид" }, [["md", "Markdown"], ["html", "HTML"], ["csv", "Таблицы CSV"],
    ["pdf", "PDF через печать"]]
    .map(([value, text]) => make("option", { value, text })));
  const children = make("input", { type: "checkbox", checked: false });
  const run = async () => {
    opened.close();
    if (kind.value === "pdf") {
      setTimeout(() => print(), 200);
      return;
    }
    try {
      const answer = await call("export", { path: page.path, format: kind.value, children: children.checked });
      if (!answer.files.length) {
        toast("На странице нет таблиц");
      } else if (answer.files.length === 1) {
        saveText(answer.files[0].text, fileOf(answer.files[0].name),
          { md: "text/markdown", html: "text/html", csv: "text/csv" }[kind.value]);
      } else {
        saveFile(writeZip(answer.files.map(file => ({ name: file.name, bytes: new TextEncoder().encode(file.text) }))),
          `${nestOf(fileOf(page.path))}.zip`);
      }
    } catch (error) {
      toast(problemText(error));
    }
  };
  const opened = openDialog("Выгрузить", make("div", { class: "dialog-body" }, line("Вид", kind),
    make("label", { class: "scope" }, children, make("span", { text: "Со вложенными страницами, одним архивом" })),
    make("div", { class: "actions" }, button("Выгрузить", run, { class: "primary", data: { role: "export-run" } }))));
}

// ---------------- in ----------------
async function unfold(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.docx$/i.test(file.name)) {
    const { text, pictures } = await docxToMarkdown(bytes);
    const name = file.name.replace(/\.docx$/i, "");
    const isTitled = /^# /m.test(text);
    return [{ name: `${name}.md`, text: isTitled ? text : `# ${name}\n\n${text}` }, ...pictures.filter(entry => entry.bytes)];
  }
  if (/\.zip$/i.test(file.name)) {
    const parts = [];
    for (const entry of readZip(bytes)) {
      if (/\.zip$/i.test(entry.name)) {
        // Big exports of other notebooks lie in a zip inside the zip.
        parts.push(...await unfold(new File([await entry.read()], entry.name)));
      } else if (TEXT_FILE.test(entry.name)) {
        parts.push({ name: entry.name, text: new TextDecoder().decode(await entry.read()) });
      } else if (PICTURE_FILE.test(entry.name)) {
        parts.push({ name: entry.name, bytes: await entry.read() });
      }
    }
    return parts;
  }
  return TEXT_FILE.test(file.name) ? [{ name: file.name, text: await file.text() }] : [];
}

const normal = (base, target) => {
  const steps = base.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") {
      steps.pop();
    } else if (part !== ".") {
      steps.push(part);
    }
  }
  return steps.join("/");
};

// Pictures are added to the page that shows them; its text gets their new names.
async function addPictures(pages, texts, pictures) {
  let count = 0;
  for (const page of pages) {
    const source = texts.find(entry => entry.name === page.name);
    const wanted = source ? [...source.text.matchAll(/!\[[^\]]*\]\(<?([^)>\n]+)>?\)/g)].map(match => match[1]) : [];
    for (const target of new Set(wanted)) {
      const name = normal(source.name, decodeURIComponent(target));
      const picture = pictures.find(entry => entry.name === name);
      if (picture) {
        const type = TYPES[picture.name.split(".").pop().toLowerCase()];
        const small = await shrinkImage(new File([picture.bytes], fileOf(picture.name), { type }));
        const saved = await call("image_add", { path: page.path, name: small.name, type: small.type, data: await toBase64(small.bytes) });
        const next = saved.markdown.match(/\]\((.*)\)$/)[1];
        const { text } = await call("open", { path: page.path });
        const old = [target, encodeURI(target)].find(entry => text.includes(entry));
        if (old) {
          const { rev } = await call("open", { path: page.path });
          await call("write", { path: page.path, base: rev, text: text.replaceAll(`(${old})`, `(${next})`)
            .replaceAll(`(<${old}>)`, `(${next})`) });
          count++;
        }
      }
    }
  }
  return count;
}

export function importDialog(folder) {
  const place = make("input", { value: folder, "aria-label": "Папка", list: "wiki-folders" });
  const state = make("p", { class: "soft", "aria-live": "polite",
    text: "Подойдут Markdown, HTML, CSV, Word (docx) и zip из другой записной книжки. Всё читается здесь, наружу ничего не уходит." });
  const load = async files => {
    choose.disabled = true;
    state.textContent = "Читаю файлы…";
    try {
      const parts = (await Promise.all(files.map(unfold))).flat();
      const texts = parts.filter(part => part.text !== undefined);
      const pictures = parts.filter(part => part.bytes);
      if (!texts.length) {
        throw new Error("В этих файлах нет страниц");
      }
      const created = [];
      const skipped = [];
      for (let start = 0; start < texts.length; start += PART_FILES) {
        state.textContent = `Создаю страницы: ${start} из ${texts.length}`;
        const part = texts.slice(start, start + PART_FILES);
        const answer = await call("import", { folder: place.value.trim(), files: part });
        // The answer keeps the order of the files, without the refused ones.
        const taken = part.filter(file => !answer.refused.some(entry => entry.name === file.name));
        created.push(...answer.created.map((path, index) => ({ path, name: taken[index]?.name })));
        skipped.push(...answer.refused);
      }
      state.textContent = "Добавляю картинки…";
      const count = await addPictures(created, texts, pictures);
      opened.close();
      actions.loadSide();
      toast(`Страниц: ${created.length}${count ? `, картинок: ${count}` : ""}${skipped.length ? `, пропущено: ${skipped.length}` : ""}`);
      if (created.length) {
        go(pageAddress(created[0].path));
      }
    } catch (error) {
      state.textContent = problemText(error);
      state.className = "problem";
      choose.disabled = false;
    }
  };
  const choose = button("Выбрать файлы", () => chooseFiles(".md,.markdown,.txt,.html,.htm,.csv,.tsv,.docx,.zip", true, load),
    { class: "primary", icon: "file", data: { role: "import-files" } });
  const opened = openDialog("Загрузить страницы", make("div", { class: "dialog-body" }, line("В папку", place), state,
    make("div", { class: "actions" }, choose)));
}
