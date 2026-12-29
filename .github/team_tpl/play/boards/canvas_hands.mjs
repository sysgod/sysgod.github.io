// The hands of the block "canvas": exact sizes, free ends of lines, the ruler, layers, exact erasing. Laid over the usual hands: tools.mjs
// wraps them once, everything here calls `super` and adds to it.
import { boundsOf, routeConnector, uniteBounds } from "./shared/geometry.mjs";
import { changeFor, createObject, isSolid, isThing } from "./shared/objects.mjs";
import { textHeight } from "./shared/draw.mjs";
import { copyLayerChanges } from "./shared/copies.mjs";
import { layerOf, layersOf, MAIN, MOST_LAYERS, reorderChanges } from "./shared/board_layers.mjs";
import { paintLabel, rulerLines, sizeSet } from "./canvas_sizes.mjs";
import { readSettings } from "./view_settings.mjs";

const STRAIGHT_STEP = Math.PI / 4;
const SHORTEST_DIVIDER = 40;
const RULER_COLOR = "#d6336c";

// The point on the nearest of eight directions, as far away as the hand is.
function straightened([fromX, fromY], [x, y]) {
  const angle = Math.round(Math.atan2(y - fromY, x - fromX) / STRAIGHT_STEP) * STRAIGHT_STEP;
  const length = (x - fromX) * Math.cos(angle) + (y - fromY) * Math.sin(angle);
  return [fromX + Math.cos(angle) * length, fromY + Math.sin(angle) * length];
}

export const withCanvas = Base => class extends Base {
  // ---------------------------------------------------------------- lines: Ctrl = the end takes hold of nothing, Shift = straight

  solidAt(world, except = "") {
    if (this.isFreeEnd) {
      return null;
    }
    const found = super.solidAt(world, except);
    // A divider is only a line on the board: nothing is joined to it.
    return found?.type === "divider" ? null : found;
  }

  freeEnd(action, anchor) {
    const guided = run => point => {
      const { event } = point;
      this.isFreeEnd = !!(event?.ctrlKey || event?.metaKey);
      const world = event?.shiftKey && anchor ? straightened(anchor, point.world) : point.world;
      try {
        return run({ ...point, world });
      } finally {
        this.isFreeEnd = false;
      }
    };
    return { ...action, move: guided(action.move), finish: guided(action.finish) };
  }

  beginConnector(start, from = null) {
    const source = from ? from.object : this.solidAt(start.world);
    const sides = source && { top: [source.x + source.width / 2, source.y], bottom: [source.x + source.width / 2, source.y + source.height],
      left: [source.x, source.y + source.height / 2], right: [source.x + source.width, source.y + source.height / 2] };
    return this.freeEnd(super.beginConnector(start, from), from ? sides[from.side] : start.world);
  }

  beginEnd(connector, end) {
    const route = routeConnector(connector, this.store.objects);
    const other = end === "from" ? "to" : "from";
    const anchor = route ? route.points[end === "from" ? route.points.length - 1 : 0]
      : Number.isFinite(connector[`${other}X`]) ? [connector[`${other}X`], connector[`${other}Y`]] : this.middleOf(connector[`${other}Id`]);
    return this.freeEnd(super.beginEnd(connector, end), anchor);
  }

  middleOf(id) {
    const object = this.store.objects.get(id);
    return object ? [object.x + object.width / 2, object.y + object.height / 2] : null;
  }

  // ---------------------------------------------------------------- sizes

  setSizes(ids, given, isKept) {
    const changes = ids.map(id => this.store.objects.get(id)).filter(object => object && !object.locked).map(object => {
      const set = sizeSet(object, given, isKept);
      if (object.type === "text" && set.width) {
        set.height = textHeight({ ...object, ...set });
      }
      return { id: object.id, set };
    });
    const next = new Map(this.store.objects);
    changes.forEach(({ id, set }) => next.set(id, { ...next.get(id), ...set }));
    this.store.edit([...changes, ...this.membership(changes.map(change => change.id), next)]);
  }

  // Everything drawn over the board: the usual, then the numbers.
  draw(context) {
    super.draw(context);
    const { view } = this;
    if (this.action?.isSizing && this.hasMoved && readSettings().showsSizes !== false) {
      const box = this.marquee || uniteBounds(this.selected.filter(isSolid).map(boundsOf));
      if (box) {
        const [x, y] = view.toScreen(box.x + box.width / 2, box.y + box.height);
        paintLabel(context, `${Math.round(box.width)} × ${Math.round(box.height)}`, x - view.left, y - view.top + 18, view.theme.accent);
      }
    }
    if (this.isMeasuring && this.selection.size) {
      this.drawRuler(context);
    }
  }

  drawRuler(context) {
    const { view } = this;
    context.lineWidth = 1.5;
    context.setLineDash([]);
    for (const [fromX, fromY, toX, toY, distance] of rulerLines(this)) {
      const [startX, startY] = view.toScreen(fromX, fromY);
      const [endX, endY] = view.toScreen(toX, toY);
      context.strokeStyle = RULER_COLOR;
      context.beginPath();
      context.moveTo(startX - view.left, startY - view.top);
      context.lineTo(endX - view.left, endY - view.top);
      context.stroke();
      paintLabel(context, String(distance), (startX + endX) / 2 - view.left, (startY + endY) / 2 - view.top, RULER_COLOR);
    }
  }

  measure(isOn) {
    if (!!this.isMeasuring !== isOn) {
      this.isMeasuring = isOn;
      this.view.invalidate();
      // The bar of the chosen thing would lie over the numbers.
      this.emit("selection");
    }
  }

  beginResize(...given) {
    return this.asSizing(super.beginResize(...given));
  }

  beginCreate(start) {
    return this.asSizing(super.beginCreate(start));
  }

  // While this action goes on, the size is written beside the thing.
  asSizing(action) {
    return action && { ...action, isSizing: true };
  }

  // A divider lies as it is drawn; without a drag it gets its usual length.
  beginDivider(start) {
    const fields = { divider: this.dividerKind };
    const line = world => straightened(start.world, world);
    return {
      move: ({ world }) => {
        const [x, y] = line(world);
        this.marquee = { x: Math.min(start.world[0], x), y: Math.min(start.world[1], y), width: Math.abs(x - start.world[0]),
          height: Math.abs(y - start.world[1]) };
        this.view.invalidate();
      },
      finish: ({ world }) => {
        const [x, y] = line(world);
        const length = Math.hypot(x - start.world[0], y - start.world[1]);
        const angle = Math.round(Math.atan2(y - start.world[1], x - start.world[0]) * 180 / Math.PI);
        const turned = angle > 90 ? angle - 180 : angle <= -90 ? angle + 180 : angle;
        this.create("divider", length < SHORTEST_DIVIDER ? start.world : [(start.world[0] + x) / 2, (start.world[1] + y) / 2],
          { ...fields, ...(length < SHORTEST_DIVIDER ? {} : { width: Math.round(length), ...(turned ? { angle: turned } : {}) }) });
      },
      click: ({ world }) => this.create("divider", world, fields),
    };
  }

  get dividerKind() {
    return this.divider || "line";
  }

  set dividerKind(kind) {
    this.divider = kind;
  }

  // ---------------------------------------------------------------- layers

  // The layer new things land on: a choice of this person on this board.
  get layer() {
    const { objects } = this.store;
    return layersOf(objects).some(layer => layer.id === this.chosenLayer) ? this.chosenLayer : MAIN;
  }

  set layer(id) {
    this.chosenLayer = id;
  }

  // One more change of the same step: a new thing goes to the chosen layer.
  followLayer(changes, objects) {
    const { layer } = this;
    return layer === MAIN ? [] : changes.filter(({ id, set }) => set.type && !set.deleted && !set.layer && !objects.has(id)
      && isThing({ type: set.type }) && set.type !== "comment").map(({ id }) => ({ id, set: { layer } }));
  }

  addLayer(name, { takesChosen = false } = {}) {
    const { objects } = this.store;
    const list = layersOf(objects);
    if (list.length >= MOST_LAYERS) {
      this.emit("hint", { text: `Слоёв на доске не больше ${MOST_LAYERS}` });
      return null;
    }
    const layer = createObject("layer", { text: name, place: Math.max(...list.map(entry => entry.place)) + 1 });
    const moved = takesChosen ? this.selected.map(object => ({ id: object.id, set: { layer: layer.id } })) : [];
    this.layer = layer.id;
    this.store.edit([changeFor(layer), ...moved]);
    return layer;
  }

  moveToLayer(id) {
    this.store.edit(this.gather().filter(object => !object.locked).map(object => ({ id: object.id, set: { layer: id || null } })));
  }

  // The main layer has no object until something is said about it.
  setLayer(id, set) {
    if (id !== MAIN) {
      this.store.edit([{ id, set }]);
      return;
    }
    const { own } = layersOf(this.store.objects).find(layer => layer.id === MAIN);
    this.store.edit([own ? { id: own, set } : changeFor({ ...createObject("layer", { isMain: true, place: 0, text: "Основной" }),
      ...set })]);
  }

  thingsOn(id) {
    const { objects } = this.store;
    return [...objects.values()].filter(object => isThing(object) && layerOf(object, objects).id === id);
  }

  // A layer goes, its things stay on the main one: nothing disappears together with a name in a list.
  removeLayer(id) {
    this.store.edit([...this.thingsOn(id).map(object => ({ id: object.id, set: { layer: null } })), { id, set: { deleted: true } }]);
  }

  copyLayer(id) {
    const { objects } = this.store;
    const { name } = layersOf(objects).find(layer => layer.id === id);
    const layer = createObject("layer", { text: `${name} (копия)`, place: 1 });
    const made = copyLayerChanges(objects, id, layer, things => this.copiesOf(things, { x: 0, y: 0 }));
    if (!made) {
      this.emit("hint", { text: "На этом слое ничего нет" });
      return;
    }
    this.layer = layer.id;
    this.store.edit(made.changes);
    this.select(made.copies.map(copy => copy.id), { isAlone: true });
  }

  orderLayers(ids) {
    const changes = reorderChanges(this.store.objects, ids);
    changes.length && this.store.edit(changes);
  }
};
