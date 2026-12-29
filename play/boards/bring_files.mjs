// Files of other programs come onto a board: one or many at once, with a choice of the place, a count of what is done and a list of what
// failed and why (spec BD-03 §21, §22). A file is untrusted: its readers in shared/ limit sizes and counts and give back plain fields.
import { freePlace } from "./shared/layout.mjs";
import { topLayer } from "./shared/objects.mjs";
import { readSchemeFile } from "./shared/scheme_files.mjs";
import { uploadBlob } from "./api.mjs";
import { toast } from "./dom.mjs";
import { newScheme, putObjects } from "./scheme_actions.mjs";

const LARGEST = 40 * 1024 * 1024;

function blobOf(address) {
  const [, type, data] = /^data:([a-z0-9.+/-]+);base64,(.+)$/is.exec(address) || [];
  if (!data) {
    throw new Error("картинка внутри файла не читается");
  }
  return new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type });
}

// Pictures of a file go up first: an object never points at a picture that is not there. A lost one leaves a plain box with its name.
export async function withPictures(board, { objects, pictures = [], problems = [] }, say = () => {}) {
  const ready = new Map();
  const lost = [...problems];
  for (const [index, { id, data, name }] of pictures.entries()) {
    say(`Картинки: ${index + 1} из ${pictures.length}`);
    try {
      ready.set(id, await uploadBlob(board, blobOf(data), name));
    } catch (error) {
      ready.set(id, null);
      lost.push(`«${name}»: ${error.message}`);
    }
  }
  return { objects: objects.map(object => {
    if (!ready.has(object.id)) {
      return object;
    }
    const file = ready.get(object.id);
    const { name: _, file: __, ...rest } = object;
    // A place for a picture that is read out of a file becomes the picture itself.
    if (file && object.type !== "picture") {
      const { id, x, y, width, height, z, frame, angle } = object;
      return { id, type: "picture", x, y, width, height, z, file: file.file, name: file.name, ...(frame ? { frame } : {}), ...(angle ? { angle } : {}) };
    }
    return file ? { ...object, file: file.file } : { ...rest, type: "shape", shape: "rectangle", text: object.name || object.text || "Картинка" };
  }), problems: lost };
}

export async function readFile(file) {
  if (file.size > LARGEST) {
    throw new Error(`«${file.name}» больше ${LARGEST / 1024 / 1024} МБ`);
  }
  return new Uint8Array(await file.arrayBuffer());
}

// One file on the open board. -> { count, problems }
export async function bringScheme(screen, file, place = null, say = () => {}) {
  const { store } = screen;
  const free = freePlace(store.objects);
  const at = place ? { x: Math.round(place[0]), y: Math.round(place[1]) } : free;
  const read = await readSchemeFile(await readFile(file), file.name, { ...at, z: topLayer(store.objects.values()) + 1 });
  if (read.kind === "text") {
    const before = store.objects.size;
    newScheme(screen, read.script, { title: file.name.replace(/\.[^.]+$/, ""), place, isOpened: false });
    return { count: store.objects.size - before, problems: [] };
  }
  const { objects, problems } = await withPictures(screen.boardId, read, say);
  putObjects(screen, objects);
  return { count: objects.length, problems };
}

let waiting = null;

// Several files that were dropped together are asked for one by one, but handled as one list.
export function takeLater(screen, file, place) {
  if (waiting) {
    waiting.files.push(file);
    return;
  }
  waiting = { files: [file] };
  setTimeout(() => {
    const { files } = waiting;
    waiting = null;
    bringAll(screen, files, place);
  });
}

export async function bringAll(screen, files, place) {
  const said = [];
  let count = 0;
  for (const [index, file] of files.entries()) {
    const head = files.length > 1 ? `${index + 1} из ${files.length}: ` : "";
    screen.say(`${head}читаю «${file.name}»`, true);
    try {
      const done = await bringScheme(screen, file, files.length === 1 ? place : null, text => screen.say(`${head}${text}`, true));
      count += 1;
      said.push(...done.problems);
    } catch (error) {
      said.push(error.message.includes(file.name) ? error.message : `«${file.name}»: ${error.message}`);
    }
  }
  screen.hint.hidden = true;
  const words = count === files.length && !said.length ? `Готово: ${count === 1 ? `«${files[0].name}»` : `файлов ${count}`} на доске`
    : `На доске файлов: ${count} из ${files.length}. ${said.slice(0, 3).join(". ")}${said.length > 3 ? `. И ещё замечаний: ${said.length - 3}` : ""}`;
  toast(words, { isBad: count < files.length });
}
