// A chosen line under a hand: bends, several labels; and the next object pulled out of a blue dot.
import { changeFor, createObject, isWidget, topLayer } from "./shared/objects.mjs";
import { boundsOf, growBounds, holdsPoint, routeConnector, touches } from "./shared/geometry.mjs";
import { newKey } from "./shared/cells.mjs";
import { bendsOf, labelsOf, placeOnLine, pullSegment, sidesOfRoute, withoutIdleBends } from "./shared/lines.mjs";

const SHORTEST_PULL = 40;
const IDLE_REACH = 6;
const NEXT_DISTANCE = 90;
const NEXT_TRIES = 12;
const STEP = { right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1] };

export const withLines = Base => class extends Base {
  routeOf(connector) {
    return routeConnector(connector, this.store.objects);
  }

  labelAt(connector, [x, y]) {
    const route = this.routeOf(connector);
    return route ? labelsOf(connector, route.points).reverse().find(label => holdsPoint(growBounds(label, 4), x, y)) || null : null;
  }

  spotOf(object, wanted) {
    if (object.type !== "connector") {
      return super.spotOf(object, wanted);
    }
    const route = this.routeOf(object);
    const live = this.editing?.area.value || "Подпись";
    return route ? labelsOf({ ...object, [`cell.${wanted.key}.text`]: object[`cell.${wanted.key}.text`] || live }, route.points)
      .find(label => label.key === wanted.key) || null : null;
  }

  // ---------------------------------------------------------------- bends

  handles(kind) {
    const list = super.handles(kind);
    const [connector] = this.selected;
    if (!list.length || this.selection.size !== 1 || connector.type !== "connector") {
      return list;
    }
    const route = this.routeOf(connector);
    const { points } = route;
    const isElbow = (connector.style || "elbow") === "elbow";
    const hasCurve = connector.style === "curve" && !connector.bends;
    // A label often stands in the middle: the dot gives way to it, so the label can be taken and written on.
    const labels = labelsOf(connector, points);
    const isUnderLabel = point => labels.some(label => holdsPoint(growBounds(label, 6), ...point));
    const between = (before, point, share) => [before[0] + (point[0] - before[0]) * share, before[1] + (point[1] - before[1]) * share];
    const stops = hasCurve ? [points[0], points[points.length - 1]] : points;
    const { zoom } = this.view.camera;
    const middles = stops.slice(1).map((point, index) => {
      const before = stops[index];
      const places = hasCurve ? [0.5, 0.3, 0.75].map(share => points[Math.floor(points.length * share)])
        : [0.5, 0.25, 0.8].map(share => between(before, point, share));
      const middle = places.find(place => !isUnderLabel(place)) || places[0];
      return { index: index + 1, middle, length: Math.hypot(point[0] - before[0], point[1] - before[1]) * zoom,
        isFlat: Math.abs(point[1] - before[1]) < Math.abs(point[0] - before[0]) };
    }).filter(entry => entry.length > SHORTEST_PULL).map(({ index, middle, isFlat }) => {
      const [x, y] = this.view.toScreen(...middle);
      return { x, y, isDot: true, cursor: isElbow ? (isFlat ? "ns-resize" : "ew-resize") : "grab",
        begin: start => (isElbow ? this.beginPull(start, connector, route, index) : this.beginBend(start, connector, index - 1, true)) };
    });
    const corners = isElbow ? [] : bendsOf(connector).map((bend, index) => {
      const [x, y] = this.view.toScreen(...bend);
      return { x, y, isRound: true, cursor: "grab", begin: start => this.beginBend(start, connector, index, false) };
    });
    return [...list, ...corners, ...middles];
  }

  // One hand for every edit of a line: a preview while it moves, one step for Ctrl+Z at the end.
  // A press without a drag on a dot of the line is a press on the line itself, so two of them write a label there.
  dragLine(start, connector, setFor, settle = set => set) {
    let set = null;
    return {
      click: point => this.tap(point, start),
      move: point => {
        set = setFor(point);
        this.store.preview([{ id: connector.id, set }]);
      },
      finish: () => {
        this.store.dropPreview();
        this.store.edit([{ id: connector.id, set: settle(set) }]);
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  beginPull(start, connector, route, index) {
    return this.dragLine(start, connector, ({ world }) => ({ ...sidesOfRoute(route),
      bends: pullSegment(route, index, world[0] - start.world[0], world[1] - start.world[1]) }), set => {
      const bends = withoutIdleBends([route.points[0], ...bendsOf(set), route.points[route.points.length - 1]], IDLE_REACH);
      return { ...set, bends: bends.length ? bends : null };
    });
  }

  beginBend(start, connector, index, isNew) {
    const before = bendsOf(connector);
    const { points } = this.routeOf(connector);
    return this.dragLine(start, connector, ({ world }) => {
      const next = [...before];
      next.splice(index, isNew ? 0 : 1, world.map(Math.round));
      return { bends: next.flat() };
    }, set => {
      const bends = withoutIdleBends([points[0], ...bendsOf(set), points[points.length - 1]], IDLE_REACH / this.view.camera.zoom);
      return { bends: bends.length ? bends : null };
    });
  }

  straightenLine() {
    this.store.edit(this.selected.filter(object => object.type === "connector" && object.bends)
      .map(object => ({ id: object.id, set: { bends: null, fromSide: null, toSide: null } })));
  }

  // ---------------------------------------------------------------- labels

  beginInside(start, object) {
    const label = object.type === "connector" && this.selection.size === 1 && this.selection.has(object.id)
      ? this.labelAt(object, start.world) : null;
    if (!label) {
      return super.beginInside(start, object);
    }
    const { points } = this.routeOf(object);
    const field = label.key ? `cell.${label.key}.at` : "textAt";
    return this.dragLine(start, object, ({ world }) => (
      { [field]: Math.round(Math.min(0.96, Math.max(0.04, placeOnLine(points, ...world).share)) * 1000) / 1000 }));
  }

  // A press on a label writes on it, a press on the bare line puts one more label there.
  typeOnLine(connector, world) {
    const label = this.labelAt(connector, world);
    if (label ? !label.key : !connector.text) {
      if (!label) {
        const { points } = this.routeOf(connector);
        this.store.edit([{ id: connector.id, set: { textAt: placeOnLine(points, ...world).share } }]);
      }
      this.edit(connector.id);
      return;
    }
    this.editLabel(connector.id, label?.key || this.addLabel(connector, world), { isNew: !label });
  }

  addLabel(connector, world) {
    const key = newKey("t");
    const { points } = this.routeOf(connector);
    this.store.edit([{ id: connector.id, set: { [`cell.${key}.at`]: Math.round(placeOnLine(points, ...world).share * 1000) / 1000 } }]);
    return key;
  }

  editLabel(id, key, { isNew = false } = {}) {
    const connector = this.store.objects.get(id);
    const field = `cell.${key}.text`;
    this.openEditor(connector, { value: connector[field] || "", spot: { kind: "label", key, field }, isNew, longest: 300 });
  }

  // An emptied label leaves the line for good.
  editInside(object, set, options) {
    if (object.type !== "connector") {
      return super.editInside(object, set, options);
    }
    const [[field, text]] = Object.entries(set);
    const cleaned = text ? set : { [field]: null, [field.replace(/text$/, "at")]: null };
    return this.store.edit([{ id: object.id, set: cleaned }], options);
  }

  goOn(id, spot, how) {
    if (spot.kind !== "label") {
      super.goOn(id, spot, how);
    }
  }

  // ---------------------------------------------------------------- the next object

  beginConnector(start, from = null) {
    const action = super.beginConnector(start, from);
    if (!from) {
      return action;
    }
    return {
      ...action, click: () => this.growNext(from.object, from.side),
      finish: point => {
        action.finish(point);
        const [connector] = this.selected;
        if (connector?.type === "connector" && !connector.toId) {
          this.emit("loosened", { connector: connector.id, source: from.object.id, x: point.x, y: point.y });
        }
      },
    };
  }

  // The same kind of thing beside this one, joined by a line; it slides along until it covers nothing.
  growNext(source, side) {
    const [stepX, stepY] = STEP[side];
    const isKept = ["sticky", "shape"].includes(source.type);
    const type = isKept ? source.type : "sticky";
    const look = isKept ? Object.fromEntries(["shape", "color", "width", "height", "textColor", "strokeColor", "stroke", "lineWidth"]
      .filter(field => source[field] !== undefined).map(field => [field, source[field]])) : {};
    const next = createObject(type, look);
    const distance = NEXT_DISTANCE;
    next.x = Math.round(source.x + (source.width - next.width) / 2 + stepX * ((source.width + next.width) / 2 + distance));
    next.y = Math.round(source.y + (source.height - next.height) / 2 + stepY * ((source.height + next.height) / 2 + distance));
    const others = [...this.store.objects.values()].filter(object => !["frame", "lanes", "connector", "comment",
      "reply"].includes(object.type));
    for (let i = 0; i < NEXT_TRIES && others.some(other => touches(boundsOf(other), boundsOf(next), 8)); i++) {
      next.x += Math.abs(stepY) * (next.width + 24);
      next.y += Math.abs(stepX) * (next.height + 24);
    }
    return this.joinNext(source, next, side);
  }

  joinNext(source, next, side = null) {
    const layer = topLayer(this.store.objects.values());
    next.z = layer + 1;
    const connector = createObject("connector", { ...this.options.connector, fromId: source.id, toId: next.id, z: layer + 2,
      ...(side ? { fromSide: side } : {}) });
    const world = new Map(this.store.objects).set(next.id, next);
    this.store.edit([changeFor(next), changeFor(connector), ...this.membership([next.id], world)]);
    this.select([next.id], { isAlone: true });
    if (!isWidget(next)) {
      this.edit(next.id, { isNew: true });
    }
    return next;
  }

  // The loose end of a line gets an object: what it is was chosen in the menu at that place.
  hangNext(connectorId, type, look = {}) {
    const connector = this.store.objects.get(connectorId);
    if (!connector || connector.toId) {
      return;
    }
    const next = createObject(type, { ...look, z: topLayer(this.store.objects.values()) + 1 });
    const { end } = this.routeOf(connector);
    const [stepX, stepY] = end.direction;
    next.x = Math.round(connector.toX - next.width / 2 - stepX * next.width / 2);
    next.y = Math.round(connector.toY - next.height / 2 - stepY * next.height / 2);
    const world = new Map(this.store.objects).set(next.id, next);
    this.store.edit([changeFor(next), { id: connector.id, set: { toId: next.id, toX: null, toY: null } },
      ...this.membership([next.id], world)]);
    this.select([next.id], { isAlone: true });
    this.edit(next.id, { isNew: true });
  }
};
