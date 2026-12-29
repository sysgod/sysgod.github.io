// «Стикеры с фото»: paper notes become stickies. The page itself finds the sheets, their colours and places; the words are read by the
// assistant and only after a press, or typed by the person. Nothing lands on the board before «Положить».
import { createObject, PALETTE, topLayer } from "./shared/objects.mjs";
import { findNotes, layNotes } from "./shared/photo_blobs.mjs";
import { createHelper } from "./assistant.mjs";
import { addressOf, blobToAddress, call, isGuest, readToken } from "./api.mjs";
import { element, iconButton, openDialog, pickFiles, toast } from "./dom.mjs";
import { openRoom } from "./live.mjs";

const SEARCH_SIDE = 320;
const READ_SIDE = 1600;
const LONGEST = 1000;
const MOST_LETTERS = 1300000;

function drawn(bitmap, side) {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Every sheet with its number on it: the person and the assistant speak about the same sheets.
function numbered(canvas, notes) {
  const context = canvas.getContext("2d");
  const size = Math.max(14, Math.round(canvas.width / 45));
  context.font = `600 ${size}px sans-serif`;
  context.textBaseline = "middle";
  context.textAlign = "center";
  notes.forEach((note, index) => {
    const [x, y] = [note.x * canvas.width, note.y * canvas.height];
    context.strokeStyle = "#1c7ed6";
    context.lineWidth = Math.max(2, size / 8);
    context.strokeRect(x, y, note.width * canvas.width, note.height * canvas.height);
    context.fillStyle = "#1c7ed6";
    context.fillRect(x, y - size * 0.7, size * 1.9, size * 1.4);
    context.fillStyle = "#ffffff";
    context.fillText(String(index + 1), x + size * 0.95, y);
  });
  return canvas;
}

async function asPicture(canvas) {
  for (const quality of [0.85, 0.6, 0.4]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
    const data = (await blobToAddress(blob)).split(",")[1];
    if (data.length <= MOST_LETTERS) {
      return { type: "image/jpeg", data };
    }
  }
  throw new Error("Фото слишком подробное для Мурки. Впишите слова сами");
}

const mayAsk = screen => !isGuest() && screen.store.me.kind !== "guest" && ["member", "owner"].includes(screen.store.me.role);

export async function openPhotoNotes(screen, given = null) {
  const [file] = given ? [given] : await pickFiles("image/*");
  if (!file) {
    return;
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    toast("Этот файл не похож на картинку", { isBad: true });
    return;
  }
  const small = drawn(bitmap, SEARCH_SIDE);
  const notes = findNotes(small.getContext("2d").getImageData(0, 0, small.width, small.height));
  if (!notes.length) {
    toast("Стикеров на фото не видно. Снимите их прямо и при свете, лучше на однотонной стене", { isBad: true });
    return;
  }
  const areas = notes.map((_, index) => element("textarea", { rows: 2, maxlength: LONGEST, "aria-label": `Слова стикера ${index + 1}`,
    placeholder: "Слова", "data-note": index }));
  const left = new Set(notes.keys());
  const photo = numbered(drawn(bitmap, READ_SIDE), notes);
  photo.setAttribute("role", "img");
  photo.setAttribute("aria-label", `Фото, найдено стикеров: ${notes.length}`);
  const put = element("button", { type: "button", class: "primary", "data-action": "photo-put", onclick: () => {
    putNotes(screen, notes, areas, left, bitmap.width / bitmap.height);
    close();
  } });
  const count = () => {
    put.textContent = `Положить на доску: ${left.size}`;
    put.disabled = !left.size;
  };
  const rows = notes.map((note, index) => {
    const row = element("div", { class: "noteline", style: `--swatch: ${PALETTE[note.color].fill}` },
      element("span", { class: "notenumber" }, String(index + 1)), areas[index],
      iconButton("close", `Не брать стикер ${index + 1}`, () => {
        left.delete(index);
        row.remove();
        count();
      }));
    return row;
  });
  const helper = mayAsk(screen) ? readingPart(screen, photo, areas) : null;
  count();
  const close = openDialog("Стикеры с фото", [element("div", { class: "photonotes" }, photo, element("div", { class: "notelines" },
    ...(helper?.nodes || [element("p", { class: "muted" }, "Впишите слова: места и цвета уже найдены")]), rows)),
  element("div", { class: "actions" }, put)], { wide: true, onClose: () => helper?.close() });
}

function readingPart(screen, photo, areas) {
  const stop = new AbortController();
  const helper = createHelper({ call, openRoom, api: addressOf("api"), token: readToken, person: screen.store.me.person });
  const about = element("p", { class: "muted", role: "status" }, "Места и цвета уже найдены. Слова прочитает Мурка, фото уйдёт к ней");
  const read = element("button", { type: "button", class: "ghost", "data-action": "photo-read", onclick: async () => {
    read.disabled = true;
    try {
      const { answer } = await helper.ask("photo_notes", { board: screen.boardId, count: areas.length },
        { pictures: [await asPicture(photo)],
        signal: stop.signal, onWait: seconds => {
          about.textContent = `Мурка читает, ${seconds} с`;
        } });
      const words = new Map((answer.notes || []).map(({ number, text }) => [number, String(text || "").slice(0, LONGEST)]));
      // What the person has typed meanwhile is the person's.
      areas.forEach((area, index) => {
        area.value ||= words.get(index + 1) || "";
      });
      about.textContent = "Прочитано. Проверьте слова: почерк бывает неясным";
    } catch (error) {
      about.textContent = error.message;
      read.disabled = false;
    }
  } }, "Прочитать слова");
  return { nodes: [element("div", { class: "actions" }, read), about], close: () => {
    stop.abort();
    helper.close();
  } };
}

function putNotes(screen, notes, areas, left, ratio) {
  const { store, tools } = screen;
  const taken = [...left].sort((first, second) => first - second);
  const { places, width, height } = layNotes(taken.map(index => notes[index]), ratio);
  const [middleX, middleY] = tools.freePoint("sticky", { width, height });
  const layer = topLayer(store.objects.values());
  const objects = taken.map((index, place) => createObject("sticky",
    { text: areas[index].value.trim(), color: notes[index].color, z: layer + place + 1,
    ...places[place], x: Math.round(middleX - width / 2) + places[place].x, y: Math.round(middleY - height / 2) + places[place].y }));
  store.add(objects);
  tools.select(objects.map(({ id }) => id), { isAlone: true });
  screen.view.flyTo(screen.view.cameraFor({ x: middleX - width / 2, y: middleY - height / 2, width, height }, { margin: 60, largest: 1 }));
}
