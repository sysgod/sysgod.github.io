// How many things are chosen, of which kinds, and how much room the board still has (LIMITS.boardObjects of the service).
import { idsInFrames } from "./shared/frames.mjs";
import { isPlaceless, TYPE_LABEL } from "./shared/objects.mjs";
import { element, openDialog, toast } from "./dom.mjs";
import { button } from "./page_parts.mjs";

const NEAR = 0.8;
const spaced = count => count.toLocaleString("ru");

export function countKinds(objects) {
  const kinds = new Map();
  for (const object of objects) {
    if (!isPlaceless(object) && !["comment", "reply"].includes(object.type)) {
      kinds.set(object.type, (kinds.get(object.type) || 0) + 1);
    }
  }
  return [...kinds].sort((first, second) => second[1] - first[1]);
}

const total = kinds => kinds.reduce((sum, [, count]) => sum + count, 0);

export function openCounts(screen) {
  const { store, tools } = screen;
  const chosen = [...tools.selection].map(id => store.objects.get(id)).filter(Boolean);
  const frames = chosen.filter(object => object.type === "frame").map(object => object.id);
  const inside = frames.length ? [...idsInFrames(frames, [...store.objects.values()])].filter(id => !tools.selection.has(id)).map(id =>
    store.objects.get(id)) : [];
  const [mine, within, all] = [countKinds(chosen), countKinds(inside), countKinds(store.objects.values())];
  const limit = store.care.limit || 0;
  const used = store.objects.size;
  const rows = kinds => element("dl", {}, kinds.flatMap(([type, count]) =>
    [element("dt", {}, TYPE_LABEL[type] || type), element("dd", {}, spaced(count))]));
  const close = openDialog("Сколько вещей", element("div", { class: "stack", "data-part": "counts" },
    chosen.length ? [element("h3", { "data-count": "chosen" }, `Выбрано: ${spaced(total(mine))}`), rows(mine)] : null,
    total(within) ? [element("h3", { "data-count": "inside" }, `Внутри рамок ещё ${spaced(total(within))}`), rows(within),
      button("Выбрать и их", "counts-inside", () => {
      tools.select([...chosen, ...inside].map(object => object.id));
      close();
    })] : null,
    element("h3", { "data-count": "board" }, `На доске: ${spaced(total(all))}`), chosen.length ? null : rows(all),
    limit ? [element("progress", { max: limit, value: used, "aria-label": "Занято на доске" }),
      element("p", { class: used > limit * NEAR ? "problem" : "muted" },
      used > limit * NEAR ? `Осталось места: ${spaced(Math.max(0, limit - used))} из ${spaced(limit)}. Разложите доску на несколько или уберите лишнее`
        : `Помещается ${spaced(limit)}, вместе с комментариями и строками таблиц`)] : null));
}

// Once for an opened board: told before the service has to refuse.
export function warnOfLimit(screen) {
  const { store } = screen;
  let isTold = false;
  return () => {
    const limit = store.care.limit || Infinity;
    if (!isTold && store.canEdit && store.objects.size > limit * 0.95) {
      isTold = true;
      toast(`На доске почти нет места: ${spaced(store.objects.size)} из ${spaced(limit)}`,
        { action: "Подробнее", onAction: () => openCounts(screen) });
    }
  };
}
