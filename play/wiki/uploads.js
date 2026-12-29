// Files from the computer to a page (spec WK-05, block B1): small ones at once, big ones in parts with their progress, a stop button and
// the reason when a file does not come through. Pictures become smaller on the way; kinds a browser does not know are drawn anew.
import { ApiError, call } from "./api.js";
import { iconButton, make } from "./dom.js";
import { problemText } from "./state.js";
import { shrinkImage, toBase64 } from "./transfer.js";

const WHOLE_BYTES = 1500000;
const PART_TRIES = 4;
const WAIT_MS = 800;
const KEPT_AS_IS = ["image/svg+xml", "image/gif", "image/x-icon", "image/vnd.microsoft.icon"];
const TYPES = { svg: "image/svg+xml", ico: "image/x-icon", heic: "image/heic", heif: "image/heif", tif: "image/tiff", tiff: "image/tiff",
  avif: "image/avif",
  mov: "video/quicktime", m4v: "video/mp4", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
  m4a: "audio/mp4", pdf: "application/pdf" };
export const FILE_BYTES = 500000000;

const endingOf = name => (name.match(/\.([a-z\d]{1,5})$/i)?.[1] || "").toLowerCase();
// Windows gives no kind for HEIC and TIFF: the ending of the name says it.
const typeOf = file => file.type || TYPES[endingOf(file.name)] || "";
export const sizeWords = bytes => (bytes < 1000000
  ? `${Math.max(1, Math.round(bytes / 1000))} КБ` : `${(bytes / 1000000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`);

// The line of one file at the bottom of the screen.
function showLine(name, onStop) {
  const list = document.querySelector(".upload-list") || document.body.appendChild(make("div", { class: "upload-list", role: "status" }));
  const filled = make("i");
  filled.style.width = "0";
  const share = make("small", { text: "0 %" });
  const row = make("div", { class: "upload-line" }, make("b", { text: name }), share,
    iconButton("close", `Остановить загрузку: ${name}`, onStop, { data: { role: "upload-stop" } }),
    make("div", { class: "usage-bar" }, filled));
  list.append(row);
  return {
    say(part) {
      filled.style.width = `${Math.round(part * 100)}%`;
      share.textContent = `${Math.round(part * 100)} %`;
    },
    close() {
      row.remove();
      if (!list.children.length) {
        list.remove();
      }
    },
  };
}

async function sendPart(given) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call("file_part", given);
    } catch (error) {
      if (!(error instanceof ApiError && (error.isOffline || error.status >= 500)) || attempt === PART_TRIES) {
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, WAIT_MS * 2 ** attempt));
    }
  }
}

async function sendInParts(path, file, type) {
  let isStopped = false;
  const progress = showLine(file.name, () => {
    isStopped = true;
  });
  let begun = null;
  try {
    begun = await call("file_start", { path, name: file.name, bytes: file.size, type });
    for (let number = 0; number < begun.parts; number++) {
      if (isStopped) {
        throw new Error("загрузка остановлена");
      }
      const piece = file.slice(number * begun.part_bytes, (number + 1) * begun.part_bytes);
      await sendPart({ upload: begun.upload, number, data: await toBase64(piece) });
      progress.say((number + 1) / begun.parts);
    }
    return { ...(await call("file_finish", { upload: begun.upload })), room: begun.room };
  } catch (error) {
    if (begun) {
      call("file_stop", { upload: begun.upload }).catch(() => {});
    }
    throw error;
  } finally {
    progress.close();
  }
}

async function tiffToPicture(file) {
  const { readTiff } = await import("./tiff.js");
  const dots = await readTiff(await file.arrayBuffer());
  const canvas = make("canvas", { width: dots.width, height: dots.height });
  canvas.getContext("2d").putImageData(dots, 0, 0);
  return new File([await new Promise(resolve => canvas.toBlob(resolve, "image/png"))], file.name.replace(/\.tiff?$/i, ".png"),
    { type: "image/png" });
}

// The file as it goes to the server: { file, type, isPicture }. A picture nobody here can open stays a file for saving.
async function prepare(file) {
  const type = typeOf(file);
  if (!type.startsWith("image/") || type.includes("photoshop")) {
    return { file, type, isPicture: false };
  }
  if (KEPT_AS_IS.includes(type)) {
    return { file, type, isPicture: true };
  }
  if (type === "image/tiff") {
    return prepare(await tiffToPicture(file));
  }
  const small = await shrinkImage(file).catch(error => {
    if (/heic|heif/.test(type)) {
      return null;
    }
    throw error;
  });
  if (!small) {
    return { file, type, isPicture: false,
      note: "HEIC открывает только Safari: картинка добавлена файлом для скачивания. Чтобы она была видна, сохраните её как JPEG" };
  }
  return { file: new File([small.bytes], `${file.name.replace(/\.[^.]*$/, "") || "image"}.webp`, { type: small.type }), type: small.type,
    isPicture: true };
}

function reasonOf(error, file) {
  if (error instanceof ApiError && error.isOffline) {
    return `«${file.name}»: пропала связь. Когда она вернётся, добавьте файл ещё раз`;
  }
  return `«${file.name}»: ${problemText(error)}`;
}

// -> { id, path, target, markdown, block, isImage }. Throws with the reason in words. images: the map of the page, the new file goes into
// it.
export async function uploadFile(path, given, images) {
  if (given.size > FILE_BYTES) {
    throw new Error(`«${given.name}»: ${sizeWords(given.size)}, а можно до ${sizeWords(FILE_BYTES)}`);
  }
  if (!given.size) {
    throw new Error(`«${given.name}»: файл пустой`);
  }
  try {
    const { file, type, isPicture, note } = await prepare(given);
    const saved = file.size > WHOLE_BYTES ? await sendInParts(path, file, type)
      : await call("file_add", { path, name: file.name, type, data: await toBase64(file) });
    if (images) {
      images[saved.path.toLowerCase()] = saved.id;
    }
    // The other half of the warning, with the largest files, stands in the window «Сколько места занято».
    const room = saved.room ? `На сервере занято ${Math.round(saved.room.bytes / saved.room.most_bytes * 100)} % места: см. «Помощь»` : "";
    const kind = /^video\//.test(type) ? "video" : /^audio\//.test(type) ? "audio" : "file";
    const { target } = saved;
    return { ...saved, target, note: [note, room].filter(Boolean).join(". "), isImage: isPicture, block: isPicture ? saved.markdown
      : `\`\`\`${kind}${type === "application/pdf" ? " large" : ""}\n${kind === "file" ? `[${given.name.replace(/[[\]\n]/g, "")}](${target})` : target}\n\`\`\`` };
  } catch (error) {
    throw new Error(reasonOf(error, given));
  }
}

// One after another: ten films at once would only push each other aside. onEach(saved, index). Returns { problems, notes } in words.
export async function uploadAll(path, files, images, onEach) {
  const problems = [];
  const notes = [];
  for (const [index, file] of files.entries()) {
    try {
      const saved = await uploadFile(path, file, images);
      await onEach(saved, index);
      notes.push(...(saved.note ? [saved.note] : []));
    } catch (error) {
      problems.push(error.message);
    }
  }
  return { problems, notes };
}
