// Frames in the side panel: their order by drag or by place, rows or pictures, several at once, notes for the show, a link, hiding, closing.
import { shortText } from "./shared/objects.mjs";
import { isNested, topFrames } from "./shared/frames.mjs";
import { carriedWith } from "./shared/layout.mjs";
import { element, field, formDialog, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { framesArchive } from "./frame_files.mjs";
import { keepPainted } from "./slide_picture.mjs";
import { readSettings, saveSettings } from "./view_settings.mjs";

const PICTURE_WIDTH = 132;
const MOST_PICTURES = 80;

function openNotes(screen, frame) {
  formDialog("Рамка", [
    field("Название", element("input", { name: "text", value: frame.text || "", maxlength: 200, autocomplete: "off" })),
    field("Заметки для показа, их видит только ведущий", element("textarea", { name: "notes", rows: 6, maxlength: 5000 }, frame.notes
      || "")),
  ], "Сохранить", ({ text, notes }) => {
    screen.store.edit([{ id: frame.id, set: { text: text.trim(), notes: notes.trim() || null } }]);
  });
}

// The frame drawn small, with everything on it.
export function pictureOf(side, frame) {
  const { store, view } = side.screen;
  const height = Math.max(24, Math.min(PICTURE_WIDTH * 1.4, PICTURE_WIDTH * frame.height / frame.width));
  const canvas = element("canvas", { width: PICTURE_WIDTH * 2, height: Math.round(height * 2), "aria-hidden": "true" });
  const inside = carriedWith([frame.id], store.objects);
  inside.delete(frame.id);
  const things = view.layers().filter(object => inside.has(object.id) && object.type !== "comment");
  requestAnimationFrame(() => canvas.isConnected
    && keepPainted(canvas, frame, store.objects, { picture: id => view.pictureOf(id), things, theme: view.theme }));
  return canvas;
}

export function framesPanel(side) {
  const { store, screen } = side;
  const { tools } = screen;
  const frames = topFrames(store.objects);
  if (!frames.length) {
    return [element("p", { class: "empty" },
      "Рамок ещё нет. Рамка держит вещи вместе, а по рамкам доску можно показать как презентацию.")];
  }
  const chosen = new Set([...(side.chosenFrames || [])].filter(id => frames.some(frame => frame.id === id)));
  side.chosenFrames = chosen;
  const { isAutoOrder } = tools;
  const isPictures = readSettings().framePictures && frames.length <= MOST_PICTURES;
  const save = order => {
    store.edit(order.map((id, index) => ({ id, set: { order: index + 1 } })));
    side.fill();
  };
  const list = element("ol", { class: `rows frames${isPictures ? " is-pictures" : ""}` });
  const orderNow = () => [...list.children].map(row => row.dataset.frame);
  const isAmong = id => chosen.size > 1 && chosen.has(id);
  // The row follows the finger; the others make room at once, so the new order is seen before the hand lets go. The chosen go together.
  const drag = (event, row) => {
    event.preventDefault();
    // The window listens, not the handle: a row that is moved in the page loses the pointer it has captured.
    const held = new AbortController();
    const group = isAmong(row.dataset.frame) ? [...list.children].filter(other => chosen.has(other.dataset.frame)) : [row];
    group.forEach(other => other.classList.add("held"));
    side.isHeld = true;
    const move = ({ clientX, clientY }) => {
      const next = [...list.children].find(other => {
        const { left, width, top, height } = other.getBoundingClientRect();
        return !group.includes(other) && (isPictures ? clientY < top + height && clientX < left + width / 2 : clientY < top + height / 2);
      });
      if (next !== group.at(-1).nextElementSibling) {
        group.forEach(other => list.insertBefore(other, next || null));
      }
    };
    const drop = () => {
      held.abort();
      side.isHeld = false;
      group.forEach(other => other.classList.remove("held"));
      save(orderNow());
    };
    addEventListener("pointermove", move, { signal: held.signal });
    addEventListener("pointerup", drop, { signal: held.signal });
    addEventListener("pointercancel", drop, { signal: held.signal });
  };
  const step = (event, index) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const order = orderNow();
    if (by && order[index + by]) {
      event.preventDefault();
      [order[index], order[index + by]] = [order[index + by], order[index]];
      save(order);
    }
  };
  const pick = id => {
    chosen.has(id) ? chosen.delete(id) : chosen.add(id);
    side.fill();
  };
  // What is done with one frame, and the same with all the chosen.
  const entriesFor = ids => {
    const picked = ids.map(id => store.objects.get(id)).filter(Boolean);
    const areHidden = picked.every(frame => frame.hidden);
    const areClosed = picked.every(frame => frame.isClosed);
    const mayOpen = store.canEdit && !picked.some(frame => frame.isStub);
    return [
      { name: "frame_export", icon: "export", label: ids.length > 1 ? `Скачать: ${ids.length}` : "Скачать рамку", run: () => {
        tools.select(ids, { isAlone: true });
        screen.openExport();
      } },
      ids.length > 1 ? { name: "frame_archive", icon: "picture", label: "Картинками в одном архиве",
        run: () => framesArchive(screen, picked) } : null,
      store.canEdit ? { name: "frame_hide", icon: "hidden", label: areHidden ? "Показать снова" : "Скрыть, в показ не войдёт",
        run: () => store.edit(ids.map(id => ({ id, set: { hidden: areHidden ? null : true } }))) } : null,
      mayOpen ? { name: "frame_close", icon: "lock", label: areClosed ? "Открыть участникам" : "Закрыть содержимое от участников",
        run: () => tools.closeFrames(ids, !areClosed) } : null,
      mayOpen ? { name: "frame_remove", icon: "trash", label: "Удалить вместе с содержимым", isBad: true,
        run: () => tools.removeFrames(ids) } : null,
    ];
  };
  const menu = (frame, button) => openMenu(button, [
    store.canEdit && !frame.isStub ? { name: "frame_notes", icon: "edit", label: "Название и заметки", run: () => openNotes(screen, frame) } : null,
    { name: "frame_show", icon: "play", label: "Показ отсюда", run: () => screen.present(frame.id) },
    { name: "frame_link", icon: "link", label: "Ссылка на рамку", run: () => screen.copyLink(frame.id) },
    { name: "frame_pick", icon: "check", label: chosen.has(frame.id) ? "Убрать из выбранных" : "Выбрать, чтобы взять несколько",
      run: () => pick(frame.id) },
    ...entriesFor([frame.id]),
  ]);
  list.append(...frames.map((frame, index) => {
    const inner = [...store.objects.values()].filter(object => object.type === "frame" && object.frame === frame.id
      && isNested(object, store.objects)).length;
    const about = [inner ? `рамок внутри: ${inner}` : "", frame.isClosed ? "закрыта от участников" : "",
      frame.notes ? shortText({ ...frame, text: frame.notes }, 60) : ""].filter(Boolean).join(", ");
    const row = element("li", { "data-frame": frame.id, "aria-selected": String(chosen.has(frame.id)),
      class: [frame.hidden ? "faded" : "", chosen.has(frame.id) ? "is-chosen" : ""].filter(Boolean).join(" ") },
      store.canEdit && !isAutoOrder ? element("button", { type: "button", class: "tool small grip", title: "Перетащить, или стрелками вверх и вниз",
        "aria-label": "Место в показе", onpointerdown: event => drag(event, row), onkeydown: event => step(event, index) },
          icon("grip", 18)) : null,
      element("button", { type: "button", class: "row", onclick: event => (chosen.size || event.ctrlKey || event.metaKey || event.shiftKey
        ? pick(frame.id) : screen.showObject(frame)) }, isPictures ? pictureOf(side, frame) : null,
          `${index + 1}. ${shortText(frame)}`, about ? element("span", { class: "muted" }, about) : null),
      iconButton("more", "Ещё", event => menu(frame, event.currentTarget), { class: "tool small", "data-action": "frame-menu" }));
    return row;
  }));
  const setup = button => openMenu(button, [
    { name: "frames_look", icon: isPictures ? "rows" : "picture", label: isPictures ? "Строками" : "Картинками", run: () => {
      saveSettings({ framePictures: !isPictures });
      side.fill();
    } },
    store.canEdit ? { name: "frames_auto", icon: isAutoOrder ? "check" : "board", label: "Порядок сам, по месту на доске", run: () => {
      tools.setAutoOrder(!isAutoOrder);
      side.fill();
    } } : null,
    { name: "frames_all", icon: "check", label: chosen.size === frames.length ? "Снять выбор" : "Выбрать все", run: () => {
      side.chosenFrames = chosen.size === frames.length ? new Set() : new Set(frames.map(frame => frame.id));
      side.fill();
    } },
  ]);
  const chosenBar = chosen.size ? element("div", { class: "actions chosenframes", role: "toolbar", "aria-label": "Выбранные рамки" },
    element("b", {}, `Выбрано: ${chosen.size}`),
    iconButton("more", "Что сделать с выбранными", event => openMenu(event.currentTarget, entriesFor([...chosen])),
      { class: "tool small", "data-action": "frames-menu" }),
    iconButton("close", "Снять выбор", () => {
      chosen.clear();
      side.fill();
    }, { class: "tool small", "data-action": "frames-none" })) : null;
  return [
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "present",
      onclick: () => screen.present() }, icon("play", 18), "Показать по порядку"),
    element("button", { type: "button", class: "ghost", "data-action": "slides", onclick: () => screen.saveSlides() }, "PDF по рамкам"),
    iconButton("more", "Вид и порядок списка", event => setup(event.currentTarget), { class: "tool small", "data-action": "frames-setup" })),
    ...(chosenBar ? [chosenBar] : []),
    list,
  ];
}
