// Synced copies on the page: reads the originals again and again while they are on the screen, paints them, the window with all copies,
// the original opened for an edit right here.
import { byLayer, isHidden } from "./shared/objects.mjs";
import { SYNCED } from "./shared/draw_canvas.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { freeChanges, mayBeSynced, MOST_SYNCED } from "./shared/synced.mjs";
import { call, isGuest } from "./api.mjs";
import { leavingOf } from "./shared/frames.mjs";
import { ticksOfBoard } from "./closed_ticks.mjs";
import { element, formDialog, openDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { keepPainted } from "./slide_picture.mjs";

const READ_MS = 4000;
const [SHARP, LARGEST] = [2, 2400];
const WORDS = { gone: "Исходное удалено", closed: "Исходное лежит на доске, которая вам не открыта", wait: "Читаю исходное…" };

export const goTo = ({ board, object }) => {
  location.hash = `#/${board}/${object}`;
};

function paint(screen, copy, object) {
  const { view } = screen;
  const scale = Math.min(SHARP, LARGEST / Math.max(object.width, object.height));
  const canvas = copy.canvas ||= document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(object.width * scale));
  canvas.height = Math.max(1, Math.round(object.height * scale));
  copy.key = `${object.width}|${object.height}|${view.theme.sheet}`;
  view.pictures.set(`${SYNCED}${object.id}`, { image: canvas, movie: null });
  if (!copy.objects) {
    const context = canvas.getContext("2d");
    context.fillStyle = view.theme.card;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = view.theme.muted;
    const size = Math.max(12, Math.min(22 * scale, canvas.width / 22));
    context.font = `${size}px "Segoe UI", Roboto, sans-serif`;
    context.textAlign = "center";
    context.fillText(object.text || "Связанная копия", canvas.width / 2, canvas.height / 2 - size, canvas.width - 24);
    context.fillText(WORDS[copy.state] || "", canvas.width / 2, canvas.height / 2 + size, canvas.width - 24);
    view.invalidate();
    return;
  }
  const [original] = copy.objects.values();
  const area = boundsOf(original);
  // The whole original fits in, whatever became of its sides.
  const share = Math.min(object.width / area.width, object.height / area.height);
  const [width, height] = [object.width / share, object.height / share];
  const place = { x: area.x - (width - area.width) / 2, y: area.y - (height - area.height) / 2, width, height };
  const things = [...copy.objects.values()].filter(other => !isHidden(other, copy.objects)).sort(byLayer);
  const look = { things, theme: view.theme, isBare: true, picture: id => view.pictureOf(id), onPainted: () => view.invalidate(),
    isWanted: () => copy.canvas === canvas && !screen.stop.signal.aborted };
  keepPainted(canvas, place, copy.objects, look);
}

export function startSynced(screen) {
  const { store, view } = screen;
  const known = screen.synced = new Map();
  let isAsking = false;
  const all = () => [...store.objects.values()].filter(object => object.type === "synced");
  const read = async () => {
    const copies = all();
    known.forEach((_, id) => store.objects.has(id) || (known.delete(id), view.pictures.delete(`${SYNCED}${id}`)));
    copies.forEach(object => {
      const copy = known.get(object.id) || { seq: -1, state: "wait", objects: null };
      known.set(object.id, copy);
      if (copy.key !== `${object.width}|${object.height}|${view.theme.sheet}`) {
        paint(screen, copy, object);
      }
    });
    if (!copies.length || isAsking || document.hidden || !navigator.onLine) {
      return;
    }
    const [left, top] = view.toWorld(0, 0);
    const [right, bottom] = view.toWorld(view.width, view.height);
    const isSeen = ({ x, y, width, height }) => x < right && y < bottom && x + width > left && y + height > top;
    // A copy just made is known to the service only after it is saved.
    const saved = copies.filter(object => !store.pending.some(({ changes }) => changes.some(({ id }) => id === object.id)));
    const wanted = saved.filter(object => isSeen(object) || known.get(object.id).seq < 0).slice(0, MOST_SYNCED);
    if (!wanted.length) {
      return;
    }
    isAsking = true;
    try {
      const { copies: answers } = await call("synced",
        { board: store.boardId, copies: wanted.map(({ id }) => ({ id, seq: known.get(id).seq })) });
      for (const { id, state, objects, ...more } of answers) {
        const [copy, object] = [known.get(id), store.objects.get(id)];
        if (!copy || !object || (state === "same" && copy.objects)) {
          copy && Object.assign(copy, more);
          continue;
        }
        Object.assign(copy, { seq: 0, board: "", canEdit: false }, more,
          { state, objects: objects ? new Map(objects.map(other => [other.id, other])) : null });
        paint(screen, copy, object);
      }
    } catch { /* the next time */
    } finally {
      isAsking = false;
    }
  };
  screen.readSynced = read;
  const timer = setInterval(read, READ_MS);
  screen.stop.signal.addEventListener("abort", () => clearInterval(timer));
  let last = "";
  store.addEventListener("change", () => {
    const now = all().map(({ id, width, height }) => `${id}${width}|${height}`).join();
    if (now !== last) {
      last = now;
      setTimeout(read, 50);
    }
  }, { signal: screen.stop.signal });
  setTimeout(read);
}

// ---------------------------------------------------------------- the original, edited without leaving

export function openSynced(screen, object) {
  const copy = screen.synced.get(object.id);
  if (!copy?.board) {
    toast(WORDS[copy?.state || "wait"], { isBad: true });
    return true;
  }
  const place = { board: copy.board, object: object.fromObject };
  if (!copy.canEdit || isGuest()) {
    goTo(place);
    return true;
  }
  // Our own page with an address made of two checked numbers, so it keeps the sign-in: this is no foreign window.
  const frame = element("iframe", { class: "syncedpage", title: `Исходное: ${copy.title}`,
    src: `${location.pathname}?part=${Date.now()}#/${place.board}/${place.object}` });
  openDialog(`Исходное: ${copy.title}`, [frame, element("div", { class: "actions" }, element("button", { type: "button", class: "ghost",
    "data-action": "synced-go", onclick: () => goTo(place) }, "Открыть ту доску"))],
      { wide: true, onClose: () => setTimeout(screen.readSynced, 600) });
  return true;
}

function free(screen, object) {
  const copy = screen.synced.get(object.id);
  if (!copy?.objects) {
    toast(WORDS[copy?.state || "wait"], { isBad: true });
    return;
  }
  const put = opened => {
    const { objects: left } = leavingOf(copy.objects, opened);
    if (!left.has(object.fromObject)) {
      throw new Error("Отметьте рамку, иначе брать нечего");
    }
    const { ids, changes } = freeChanges(object, [...left.values()], screen.store.objects);
    screen.store.edit(changes);
    screen.tools.select(ids);
  };
  // These things come onto a board with other people: what is closed there asks for an own tick.
  const ticks = ticksOfBoard(copy.objects);
  if (ticks.node) {
    formDialog("Сделать обычными вещами", [ticks.node], "Сделать", async () => put(ticks.opened()));
    return;
  }
  put([]);
}

// ---------------------------------------------------------------- all copies of one thing

async function openCopies(screen, object) {
  const { store } = screen;
  const body = element("div", { class: "stack syncedlist" });
  const close = openDialog("Связанные копии", [body]);
  const row = (place, words) => element("li", {}, element("button",
    { type: "button", class: "row", "data-place": `${place.board}/${place.object}`,
    onclick: () => {
      close();
      goTo(place);
    } }, icon("board", 20), element("b", {}, place.title), element("span", { class: "muted" }, words)));
  const show = async () => {
    const [{ original, copies }, { boards }] = await Promise.all([call("synced_copies", { board: store.boardId, object: object.id }),
      call("boards", {})]);
    const list = element("ul", { class: "rows" });
    const input = element("input", { type: "search", placeholder: "Поставить копию на доску…", "aria-label": "Доска для копии",
      oninput: () => fill() });
    const fill = () => {
      const words = input.value.trim().toLowerCase();
      list.replaceChildren(...boards.filter(board => ["edit", "manage"].includes(board.level ?? "edit")
        && board.title.toLowerCase().includes(words)).slice(0, 12)
        .map(board => element("li", {}, element("button", { type: "button", class: "row", "data-target": board.id, onclick: async event => {
          event.currentTarget.disabled = true;
          try {
            await call("sync_copy", { board: store.boardId, object: object.id, to: board.id });
            toast(`Копия стоит на доске «${board.title}»`);
            await show();
          } catch (error) {
            toast(error.message, { isBad: true });
          }
        } }, icon("plus", 20), element("b", {}, board.title), element("span", { class: "muted" }, board.project || "")))));
    };
    fill();
    body.replaceChildren(
      element("h3", {}, "Исходное"),
      original.board ? element("ul", { class: "rows" }, row(original, original.board === store.boardId ? "эта доска" : original.text))
        : element("p", { class: "muted" }, WORDS[original.state]),
      element("h3", {}, `Копии: ${copies.length}`),
      copies.length ? element("ul", { class: "rows" }, copies.map(copy => row(copy, copy.object === object.id ? "вы здесь" : "")))
        : element("p", { class: "muted" }, "Копий ещё нет. Правка исходного видна в каждой копии сама"),
      ...(original.board ? [input, list] : []));
  };
  await show().catch(error => body.replaceChildren(element("p", { class: "problem" }, error.message)));
}

export function syncedEntries(screen, chosen) {
  const [object] = chosen;
  if (chosen.length !== 1 || !mayBeSynced(object) || isGuest()) {
    return [];
  }
  const isCopy = object.type === "synced";
  return [
    isCopy ? { name: "synced_open", icon: "edit", label: "Править исходное", run: () => openSynced(screen, object) } : null,
    { name: "synced", icon: "many", label: "Связанные копии…", run: () => openCopies(screen, object) },
    isCopy && screen.store.canEdit ? { name: "synced_free", icon: "unlock", label: "Сделать обычными вещами",
      run: () => free(screen, object) } : null,
  ];
}
