// Frames in the side panel: their order by drag, names, notes for the show, a link, hiding.
import { framesInOrder, shortText } from "./shared/objects.mjs";
import { element, field, formDialog, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";

function openNotes(screen, frame) {
  formDialog("Рамка", [
    field("Название", element("input", { name: "text", value: frame.text || "", maxlength: 200, autocomplete: "off" })),
    field("Заметки для показа, их видит только ведущий", element("textarea", { name: "notes", rows: 6, maxlength: 5000 }, frame.notes
      || "")),
  ], "Сохранить", ({ text, notes }) => {
    screen.store.edit([{ id: frame.id, set: { text: text.trim(), notes: notes.trim() || null } }]);
  });
}

export function framesPanel(side) {
  const { store, screen } = side;
  const frames = framesInOrder([...store.objects.values()]);
  if (!frames.length) {
    return [element("p", { class: "empty" },
      "Рамок ещё нет. Рамка держит вещи вместе, а по рамкам доску можно показать как презентацию.")];
  }
  const save = order => {
    store.edit(order.map((id, index) => ({ id, set: { order: index + 1 } })));
    side.fill();
  };
  const list = element("ol", { class: "rows frames" });
  const orderNow = () => [...list.children].map(row => row.dataset.frame);
  // The row follows the finger; the others make room at once, so the new order is seen before the hand lets go.
  const drag = (event, row) => {
    event.preventDefault();
    // The window listens, not the handle: a row that is moved in the page loses the pointer it has captured.
    const held = new AbortController();
    row.classList.add("held");
    const move = ({ clientY }) => {
      const next = [...list.children].find(other => {
        const { top, height } = other.getBoundingClientRect();
        return other !== row && clientY < top + height / 2;
      });
      if (next !== row.nextElementSibling) {
        list.insertBefore(row, next || null);
      }
    };
    const drop = () => {
      held.abort();
      row.classList.remove("held");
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
  const menu = (frame, button) => openMenu(button, [
    store.canEdit ? { name: "frame_notes", icon: "edit", label: "Название и заметки", run: () => openNotes(screen, frame) } : null,
    { name: "frame_show", icon: "play", label: "Показ отсюда", run: () => screen.present(frame.id) },
    { name: "frame_link", icon: "link", label: "Ссылка на рамку", run: () => screen.copyLink(frame.id) },
    { name: "frame_export", icon: "export", label: "Скачать рамку", run: () => {
      screen.tools.select([frame.id], { isAlone: true });
      screen.openExport();
    } },
    store.canEdit ? { name: "frame_hide", icon: "hidden", label: frame.hidden ? "Показать снова" : "Скрыть, в показ не войдёт",
      run: () => store.edit([{ id: frame.id, set: { hidden: frame.hidden ? null : true } }]) } : null,
  ]);
  list.append(...frames.map((frame, index) => {
    const row = element("li", { "data-frame": frame.id, class: frame.hidden ? "faded" : "" },
      store.canEdit ? element("button", { type: "button", class: "tool small grip", title: "Перетащить, или стрелками вверх и вниз",
        "aria-label": "Место в показе", onpointerdown: event => drag(event, row), onkeydown: event => step(event, index) },
          icon("grip", 18)) : null,
      element("button", { type: "button", class: "row", onclick: () => screen.showObject(frame) }, `${index + 1}. ${shortText(frame)}`,
        frame.notes ? element("span", { class: "muted" }, shortText({ ...frame, text: frame.notes }, 60)) : null),
      iconButton("more", "Ещё", event => menu(frame, event.currentTarget), { class: "tool small", "data-action": "frame-menu" }));
    return row;
  }));
  return [
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "present",
      onclick: () => screen.present() }, icon("play", 18), "Показать по порядку"),
    element("button", { type: "button", class: "ghost", "data-action": "slides", onclick: () => screen.saveSlides() }, "PDF по рамкам")),
    list,
  ];
}
