// Small commands of a board: all locks off, words off, a copy beside, the choice narrowed to one kind, copying as a picture or as words,
// the
// whole screen, bars out of the way; the search by kind and tag.
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { BOARD_RULES, isSolid, isThing, TYPE_LABEL } from "./shared/objects.mjs";

import { leavingOf } from "./shared/frames.mjs";
import { resetChanges } from "./shared/things.mjs";
import { closedWords } from "./closed_ticks.mjs";
import { element, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { mayTake } from "./take_guard.mjs";
import { wordsOf } from "./tool_actions.mjs";

const PLURAL = { sticky: "Стикеры", shape: "Фигуры", text: "Тексты", connector: "Линии", picture: "Картинки", frame: "Рамки",
  link: "Ссылки", card: "Карточки",
  pen: "Рисунки", sticker: "Наклейки", media: "Файлы", embed: "Страницы и видео", table: "Таблицы", doc: "Документы",
    wiki: "Страницы вики" };
const kindName = type => PLURAL[type] || `${TYPE_LABEL[type]?.[0]?.toUpperCase() || ""}${TYPE_LABEL[type]?.slice(1) || type}`;

function countKinds(objects) {
  const counts = new Map();
  objects.forEach(({ type }) => counts.set(type, (counts.get(type) || 0) + 1));
  return [...counts].sort((first, second) => second[1] - first[1]);
}

export const withCommands = Base => class extends Base {
  get allLocked() {
    return [...this.store.objects.values()].filter(object => object.locked && this.mayUnlock(object));
  }

  unlockAll() {
    const locked = this.allLocked;
    const left = [...this.store.objects.values()].filter(object => object.locked).length - locked.length;
    this.store.edit(locked.map(({ id }) => ({ id, set: { locked: null, lockedBy: null } })));
    toast(`Снято замков: ${locked.length}${left ? `. Чужих осталось: ${left}` : ""}`,
      { action: "Вернуть", onAction: () => this.store.undo() });
  }

  // The words go, the things stay where they are.
  clearWords() {
    const changes = this.store.canEdit ? resetChanges(this.selected, ["text"]) : [];
    changes.length && this.store.edit(changes);
  }

  // A copy right beside: the next press goes on from the copy, so a row grows.
  duplicateTo(across, down) {
    const originals = this.gather();
    const bounds = uniteBounds(this.selected.filter(isSolid).map(boundsOf));
    if (this.store.canEdit && bounds) {
      this.insert(originals, { x: across * (bounds.width + BOARD_RULES.gap), y: down * (bounds.height + BOARD_RULES.gap) });
    }
  }

  keepKind(type) {
    this.select(this.selected.filter(object => object.type === type).map(({ id }) => id), { isAlone: true });
  }
};

export function keepKindMenu(screen, chosen) {
  const { tools } = screen;
  const kinds = countKinds(chosen);
  return kinds.length < 2 ? null : { name: "keep_kind", icon: "select", label: "Оставить из выбранного…", run: () => openMenu(
    screen.propertyNode.hidden ? screen.top.querySelector("[data-action=menu]") : screen.propertyNode, kinds.map(([type, count]) => (
      { name: `keep_${type}`, icon: type, label: `${kindName(type)}: ${count}`, run: () => tools.keepKind(type) }))) };
}

// ---------------------------------------------------------------- into the clipboard

const mayCopy = () => mayTake("copy") || toast("С этой доски нельзя копировать: так решил её владелец или её метка", { isBad: true });

export async function copyAsText(screen) {
  if (mayCopy() !== true) {
    return;
  }
  const words = screen.tools.gather().map(wordsOf).filter(Boolean).join("\n");
  if (!words) {
    toast("У выбранного нет слов");
    return;
  }
  await navigator.clipboard.writeText(words).then(() => toast("Слова скопированы"),
    () => toast("Браузер не дал записать в буфер", { isBad: true }));
}

// The promise goes into the clipboard at once: Safari lets a page write there only while the press is fresh.
export async function copyAsPicture(screen) {
  if (mayCopy() !== true) {
    return;
  }
  const chosen = screen.tools.selected.filter(object => object.type !== "comment");
  const picture = screen.view.toPicture(screen.exportArea(chosen), {});
  const { out } = leavingOf(screen.store.objects);
  try {
    await navigator.clipboard.write([new window.ClipboardItem({ "image/png": picture })]);
    toast(out.length ? `Картинка скопирована. На ней нет закрытого: ${closedWords(out.length)}` : "Картинка скопирована");
  } catch {
    toast("Браузер не дал записать картинку. Возьмите «Скачать выбранное»", { isBad: true });
  }
}

// ---------------------------------------------------------------- the whole screen, bars

export const mayFill = () => !!document.documentElement.requestFullscreen;
export const turnFull = () => (document.fullscreenElement
  ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

// Nothing over the board but one small button that brings the bars back.
export function turnBars(screen) {
  const isBare = screen.page.classList.toggle("is-bare");
  screen.page.querySelector("[data-action=bars-back]")?.remove();
  if (isBare) {
    screen.side.kind && screen.side.close();
    screen.page.append(element("button", { type: "button", class: "tool barsback", title: "Вернуть полосы (Alt+U)",
      "aria-label": "Вернуть полосы",
      "data-action": "bars-back", onclick: () => turnBars(screen) }, icon("eye", 20)));
  }
}

// ---------------------------------------------------------------- search by kind and tag

// The rest of the board goes pale while the panel of the search is open. find(words) -> objects with these words, or all.
export function searchFilter(screen, onChange) {
  const { store, view, tools } = screen;
  const things = [...store.objects.values()].filter(isThing);
  const tags = [...new Set(things.flatMap(object => (object.tags || []).map(tag => tag.split("|")[0])))].sort();
  const choice = (label, options, name) => element("select", { "aria-label": label, "data-search": name, onchange: onChange },
    element("option", { value: "" }, label), ...options.map(([value, words]) => element("option", { value }, words)));
  const kind = choice("Любой вид", countKinds(things).map(([type, count]) => [type, `${kindName(type)}: ${count}`]), "kind");
  const tag = choice("Любая метка", tags.map(name => [name, name]), "tag");
  tag.hidden = !tags.length;
  const take = element("button", { type: "button", class: "ghost", "data-action": "search-choose", hidden: true });
  const node = element("div", { class: "searchkinds" }, kind, tag, take);
  const isOn = () => !!(kind.value || tag.value);
  const holds = object => (!kind.value || object.type === kind.value)
    && (!tag.value || (object.tags || []).some(entry => entry.split("|")[0] === tag.value));
  const paint = (found, hasWords) => {
    const ids = new Set(found.map(({ id }) => id));
    const isActive = isOn() || hasWords;
    const fades = object => {
      if (screen.side.kind !== "search" || !node.isConnected) {
        // The panel was closed: the board gets its colours back.
        view.fades === fades && queueMicrotask(() => {
          view.fades = null;
          view.invalidate();
        });
        return false;
      }
      return !ids.has(object.id);
    };
    view.fades = isActive ? fades : null;
    view.invalidate();
    take.hidden = !isActive || !found.length;
    take.textContent = `Выбрать найденное: ${found.length}`;
    take.onclick = () => tools.select([...ids], { isAlone: true });
  };
  return { node, isOn, holds, show: paint };
}
