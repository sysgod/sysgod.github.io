// Layers in the side panel, the upper one first: choose where new things land, hide, close for changes, order, copy, names.
import { layersOf, MAIN } from "./shared/board_layers.mjs";
import { confirmDialog, element, field, formDialog, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { many } from "./page_parts.mjs";

export function askLayerName(title, value, run) {
  formDialog(title, [field("Название", element("input", { name: "text", value, maxlength: 80, required: true, autocomplete: "off" }))],
    "Готово", ({ text }) => {
      if (!text.trim()) {
        throw new Error("Слою нужно название");
      }
      run(text.trim());
    });
}

const nextName = store => `Слой ${layersOf(store.objects).length}`;

function rowMenu(side, layer, button) {
  const { screen } = side;
  const { tools } = screen;
  const isMain = layer.id === MAIN;
  const order = layersOf(screen.store.objects).map(entry => entry.id);
  const place = order.indexOf(layer.id);
  const step = by => () => {
    [order[place], order[place + by]] = [order[place + by], order[place]];
    tools.orderLayers(order);
  };
  openMenu(button, [
    { name: "layer_rename", icon: "edit", label: "Переименовать", run: () => askLayerName("Слой", layer.name, text =>
      tools.setLayer(layer.id, { text })) },
    tools.selection.size ? { name: "layer_take", icon: "import", label: "Перенести сюда выбранное", run: () => tools.moveToLayer(layer.id) }
      : null,
    { name: "layer_choose", icon: "select", label: "Выбрать всё на слое", run: () => tools.select(tools.thingsOn(layer.id)
      .map(object => object.id), { isAlone: true }) },
    { name: "layer_copy", icon: "copy", label: "Копия слоя поверх него", run: () => tools.copyLayer(layer.id) },
    place < order.length - 1 ? { name: "layer_up", icon: "up", label: "Выше", run: step(1) } : null,
    place > 0 ? { name: "layer_down", icon: "down", label: "Ниже", run: step(-1) } : null,
    isMain ? null : { name: "layer_remove", icon: "trash", label: "Убрать слой, вещи останутся", isBad: true, run: () => {
      const count = tools.thingsOn(layer.id).length;
      confirmDialog("Убрать слой?", count ? `${many(count, "вещь перейдёт", "вещи перейдут", "вещей перейдут")} на слой «Основной».`
        : "На нём ничего нет.", "Убрать", () => tools.removeLayer(layer.id));
    } },
  ]);
}

export function layersPanel(side) {
  const { store, screen } = side;
  const { tools } = screen;
  const layers = [...layersOf(store.objects)].reverse();
  const list = element("ol", { class: "rows layers" });
  const drag = (event, row) => {
    event.preventDefault();
    const held = new AbortController();
    row.classList.add("held");
    addEventListener("pointermove", ({ clientY }) => {
      const next = [...list.children].find(other => {
        const { top, height } = other.getBoundingClientRect();
        return other !== row && clientY < top + height / 2;
      });
      if (next !== row.nextElementSibling) {
        list.insertBefore(row, next || null);
      }
    }, { signal: held.signal });
    const drop = () => {
      held.abort();
      row.classList.remove("held");
      tools.orderLayers([...list.children].map(node => node.dataset.layer).reverse());
      side.fill();
    };
    addEventListener("pointerup", drop, { signal: held.signal });
    addEventListener("pointercancel", drop, { signal: held.signal });
  };
  list.append(...layers.map(layer => {
    const count = tools.thingsOn(layer.id).length;
    const row = element("li", { "data-layer": layer.id, class: layer.isHidden ? "faded" : "" },
      store.canEdit ? element("button", { type: "button", class: "tool small grip", title: "Перетащить",
        "aria-label": "Место слоя в стопке",
        onpointerdown: event => drag(event, row) }, icon("grip", 18)) : null,
      element("button", { type: "button", class: "row", "aria-pressed": String(tools.layer === layer.id), "data-action": "layer-choose",
        onclick: () => {
          tools.layer = layer.id;
          side.fill();
        } }, layer.name, element("span", { class: "muted" }, tools.layer === layer.id && store.canEdit ? `${count}, новое ложится сюда`
        : String(count))),
      store.canEdit ? [
        iconButton(layer.isHidden ? "hidden" : "eye", layer.isHidden ? "Показать слой всем" : "Скрыть слой у всех",
          () => tools.setLayer(layer.id, { hidden: layer.isHidden ? null : true }), { class: "tool small", "data-action": "layer-hide" }),
        iconButton(layer.isLocked ? "lock" : "unlock", layer.isLocked ? "Открыть слой для правки" : "Закрыть слой от правки",
          () => tools.setLayer(layer.id, { locked: layer.isLocked ? null : true }), { class: "tool small", "data-action": "layer-lock" }),
        iconButton("more", "Ещё", event => rowMenu(side, layer, event.currentTarget), { class: "tool small", "data-action": "layer-menu" })]
        : null);
    return row;
  }));
  return [
    store.canEdit ? element("div", { class: "actions" },
      element("button", { type: "button", class: "primary", "data-action": "layer-add", onclick: () => askLayerName("Новый слой",
        nextName(store), text => tools.addLayer(text)) }, icon("plus", 18), "Слой"),
      tools.selection.size ? element("button", { type: "button", class: "ghost", "data-action": "layer-add-chosen",
        onclick: () => askLayerName("Новый слой из выбранного", nextName(store), text => tools.addLayer(text, { takesChosen: true })) },
      "Из выбранного") : null) : null,
    list,
  ];
}

export const layerEntries = (screen, chosen) => {
  const { tools, store } = screen;
  const { objects } = store;
  const layers = [...layersOf(objects)].reverse();
  const isOn = layer => chosen.every(object => (object.layer || MAIN) === layer.id);
  return [
    ...layers.map(layer => ({ name: `to_layer_${layer.id || "main"}`, icon: isOn(layer) ? "check" : "layers", label: layer.name,
      run: () => tools.moveToLayer(layer.id) })),
    { name: "to_layer_new", icon: "plus", label: "Новый слой…", run: () => askLayerName("Новый слой из выбранного", nextName(store),
      text => tools.addLayer(text, { takesChosen: true })) },
  ];
};
