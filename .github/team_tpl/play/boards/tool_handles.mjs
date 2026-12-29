// Handles of the chosen things: resize, connectors, ends of a line; and what is painted over the board (selection, guides, drafts).
import { createObject, DEFAULTS, isSolid, topLayer, TRAITS } from "./shared/objects.mjs";
import { boundsOf, growBounds, routeConnector, turnPoint, uniteBounds } from "./shared/geometry.mjs";
import { strongColor, textHeight } from "./shared/draw.mjs";
import { pressedPath } from "./shared/pen_shape.mjs";
import { TURNED } from "./tool_layers.mjs";
import { collect } from "./blocks.mjs";

export const HANDLE_REACH = { mouse: 10, pen: 14, touch: 22 };
const DOT_DISTANCE = 22;
const SMALLEST_SIDE = 20;
const KEEPS_SHAPE = TRAITS.keepsShape;
const CORNERS = [["left", "top"], ["right", "top"], ["right", "bottom"], ["left", "bottom"]];
const rounded = bounds => Object.fromEntries(Object.entries(bounds).map(([name, value]) => [name, Math.round(value)]));

export const withHandles = Base => class extends Base {
  // Where the handles are now, in pixels of the screen.
  handles(kind) {
    if (!this.selection.size || !this.store.canEdit || this.tool !== "select" || this.editing) {
      return [];
    }
    const chosen = this.selected;
    if (chosen.length === 1 && chosen[0].type === "connector") {
      const route = chosen[0].locked ? null : routeConnector(chosen[0], this.store.objects);
      return route ? ["from", "to"].map(end => {
        const [x, y] = this.view.toScreen(...(end === "from" ? route.points[0] : route.points[route.points.length - 1]));
        return { x, y, isRound: true, cursor: "grab", begin: () => this.beginEnd(chosen[0], end) };
      }) : [];
    }
    const solid = chosen.filter(object => isSolid(object) && !object.locked);
    const bounds = uniteBounds(solid.map(boundsOf));
    if (!bounds) {
      return [];
    }
    const [left, top] = this.view.toScreen(bounds.x, bounds.y);
    const [right, bottom] = this.view.toScreen(bounds.x + bounds.width, bounds.y + bounds.height);
    // A turned thing carries its handles around with it.
    const one = solid.length === 1 && solid[0].angle ? solid[0] : null;
    const placed = (x, y) => {
      if (!one) {
        return { x, y };
      }
      const [turnedX, turnedY] = this.view.toScreen(...turnPoint(one, ...this.view.toWorld(x, y)));
      return { x: turnedX, y: turnedY };
    };
    const list = CORNERS.map(([horizontal, vertical]) => ({
      ...placed(horizontal === "left" ? left : right, vertical === "top" ? top : bottom),
      cursor: (horizontal === "left") === (vertical === "top") ? "nwse-resize" : "nesw-resize",
      begin: start => this.beginResize(start, solid, bounds, horizontal, vertical),
    }));
    const isRoomy = right - left > 50 && bottom - top > 30;
    if (solid.length === 1 && solid[0].type !== "pen" && isRoomy) {
      const distance = DOT_DISTANCE + (kind === "touch" ? 6 : 0);
      const middleX = (left + right) / 2;
      const middleY = (top + bottom) / 2;
      for (const [side, x, y] of [["top", middleX, top - distance], ["right", right + distance, middleY],
        ["bottom", middleX, bottom + distance], ["left", left - distance, middleY]]) {
        list.push({ ...placed(x, y), isDot: true, side, cursor: "crosshair",
          begin: start => this.beginConnector(start, { object: solid[0], side }) });
      }
      if (TURNED.includes(solid[0].type)) {
        list.push({ ...placed(left - distance, bottom + distance), isTurn: true, cursor: "grab",
          begin: start => this.beginTurn(start, solid[0]) });
      }
      list.push(...collect("handles", this, solid[0]));
    }
    return list;
  }

  handleAt(x, y, kind) {
    let nearest = null;
    for (const handle of this.handles(kind)) {
      const distance = Math.hypot(handle.x - x, handle.y - y);
      if (distance <= HANDLE_REACH[kind] && (!nearest || distance < nearest.distance)) {
        nearest = { ...handle, distance };
      }
    }
    return nearest;
  }

  beginResize(start, objects, bounds, horizontal, vertical) {
    const isAlone = objects.length === 1;
    const keepsShape = !isAlone || KEEPS_SHAPE.includes(objects[0].type);
    const angle = isAlone ? (objects[0].angle || 0) * Math.PI / 180 : 0;
    let changes = [];
    return {
      move: ({ world, event }) => {
        const directionX = horizontal === "left" ? -1 : 1;
        const directionY = vertical === "top" ? -1 : 1;
        // Alt: the middle stays, both sides go.
        const share = event.altKey ? 2 : 1;
        const [pullX, pullY] = [(world[0] - start.world[0]) * share, (world[1] - start.world[1]) * share];
        const [alongX, alongY] = [pullX * Math.cos(angle) + pullY * Math.sin(angle), pullY * Math.cos(angle) - pullX * Math.sin(angle)];
        let width = Math.max(SMALLEST_SIDE, bounds.width + alongX * directionX);
        let height = Math.max(SMALLEST_SIDE, bounds.height + alongY * directionY);
        if (keepsShape !== event.shiftKey) {
          const scale = Math.max(width / bounds.width, height / bounds.height);
          width = bounds.width * scale;
          height = bounds.height * scale;
        }
        let x = horizontal === "left" ? bounds.x + bounds.width - width : bounds.x;
        let y = vertical === "top" ? bounds.y + bounds.height - height : bounds.y;
        if (angle) {
          // The opposite corner stays where it is on the board, so the middle moves along the turned sides.
          const [halfX, halfY] = [(width - bounds.width) / 2 * directionX, (height - bounds.height) / 2 * directionY];
          x = bounds.x + bounds.width / 2 + halfX * Math.cos(angle) - halfY * Math.sin(angle) - width / 2;
          y = bounds.y + bounds.height / 2 + halfX * Math.sin(angle) + halfY * Math.cos(angle) - height / 2;
        }
        if (event.altKey) {
          [x, y] = [bounds.x + (bounds.width - width) / 2, bounds.y + (bounds.height - height) / 2];
        }
        const scaleX = width / bounds.width;
        const scaleY = height / bounds.height;
        changes = objects.map(object => {
          const set = rounded({
            x: x + (object.x - bounds.x) * scaleX, y: y + (object.y - bounds.y) * scaleY, width: Math.max(1, object.width * scaleX),
            height: Math.max(1, object.height * scaleY),
          });
          if (object.type === "text") {
            if (!isAlone) {
              set.textSize = Math.max(6, Math.round((object.textSize || DEFAULTS.text.textSize) * scaleX));
            }
            set.height = textHeight({ ...object, ...set });
            set.y = isAlone && vertical === "top" ? object.y : set.y;
          }
          Object.assign(set, this.sizeOfWidget(object, set, { isAlone, horizontal, vertical }));
          return { id: object.id, set };
        });
        this.store.preview(changes);
      },
      finish: () => {
        this.store.dropPreview();
        const next = new Map(this.store.objects);
        changes.forEach(({ id, set }) => next.set(id, { ...next.get(id), ...set }));
        const frames = objects.filter(object => object.type === "frame").map(object => object.id);
        const inFrames = this.membership([...next.keys()], next)
          .filter(change => frames.includes(change.set.frame) || frames.includes(next.get(change.id).frame));
        this.store.edit([...changes, ...inFrames]);
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  // ---------------------------------------------------------------- connectors

  solidAt(world, except = "") {
    const direct = this.view.objectAt(...world, { accepts: object => isSolid(object) && object.type !== "pen" && object.type !== "frame"
      && object.id !== except });
    return direct || this.view.objectAt(...world, { accepts: object => object.type === "frame" && object.id !== except });
  }

  endSet(end, world, object) {
    return object ? { [`${end}Id`]: object.id, [`${end}X`]: null, [`${end}Y`]: null, [`${end}Side`]: null }
      : { [`${end}Id`]: null, [`${end}X`]: Math.round(world[0]), [`${end}Y`]: Math.round(world[1]), [`${end}Side`]: null };
  }

  beginConnector(start, from = null) {
    const source = from ? from.object : this.solidAt(start.world);
    const side = from ? { fromSide: from.side } : {};
    const draft = createObject("connector", { ...this.options.connector,
      ...(source ? { fromId: source.id, ...side } : { fromX: start.world[0], fromY: start.world[1] }) });
    const show = world => {
      const target = this.solidAt(world, source?.id);
      this.target = target;
      this.pendingStart = { ...draft, ...(target ? { toId: target.id } : { toX: world[0], toY: world[1] }) };
      this.view.invalidate();
    };
    const save = world => {
      const target = this.solidAt(world, source?.id);
      this.pendingStart = null;
      const end = target ? { toId: target.id } : { toX: Math.round(world[0]), toY: Math.round(world[1]) };
      const begin = source ? {} : { fromX: Math.round(start.world[0]), fromY: Math.round(start.world[1]) };
      const connector = { ...draft, ...begin, ...end, z: topLayer(this.store.objects.values()) + 1 };
      this.store.add([connector]);
      this.setTool("select");
      this.select([connector.id]);
    };
    return {
      move: ({ world }) => show(world),
      finish: ({ world }) => save(world),
      cancel: () => {
        this.pendingStart = from ? null : this.pendingStart;
      },
      // Two presses do the same as a drag: first the start, then the end. Easier with a thumb.
      click: ({ world }) => {
        if (from) {
          return;
        }
        const waiting = this.pendingStart;
        if (waiting) {
          const target = this.solidAt(world, waiting.fromId);
          this.pendingStart = null;
          const { toId: _, toX: __, toY: ___, ...clean } = waiting;
          const end = target ? { toId: target.id } : { toX: Math.round(world[0]), toY: Math.round(world[1]) };
          const connector = { ...clean, ...end, ...(clean.fromId ? {} : { fromX: Math.round(clean.fromX), fromY: Math.round(clean.fromY) }),
            z: topLayer(this.store.objects.values()) + 1 };
          this.store.add([connector]);
          this.setTool("select");
          this.select([connector.id]);
          return;
        }
        this.pendingStart = { ...draft, toX: world[0], toY: world[1] };
        this.emit("hint", { text: "Теперь нажмите, куда вести связь" });
      },
    };
  }

  beginEnd(connector, end) {
    let set = null;
    return {
      move: ({ world }) => {
        const other = connector[end === "from" ? "toId" : "fromId"];
        this.target = this.solidAt(world, other);
        set = { ...this.endSet(end, world, this.target), ...(connector.bends ? { bends: null, textAt: null } : {}) };
        this.store.preview([{ id: connector.id, set }]);
      },
      finish: () => {
        this.store.dropPreview();
        this.store.edit([{ id: connector.id, set }]);
      },
      cancel: () => set && this.store.dropPreview(),
    };
  }

  // ---------------------------------------------------------------- what lies over the board

  draw(context) {
    const { view, store } = this;
    const { theme, camera } = view;
    const box = bounds => {
      const [x, y] = [(bounds.x - camera.x) * camera.zoom, (bounds.y - camera.y) * camera.zoom];
      return [x, y, bounds.width * camera.zoom, bounds.height * camera.zoom];
    };
    context.strokeStyle = theme.accent;
    context.lineWidth = 1.5;
    if (this.selection.size && this.selection.size <= 400) {
      for (const object of this.selected) {
        if (object.type === "connector") {
          const route = routeConnector(object, store.objects);
          if (route) {
            this.drawPath(context, route.points, theme.accent, 1.5);
          }
        } else {
          context.setLineDash(object.locked ? [5, 4] : []);
          this.outline(context, object, box(growBounds(boundsOf(object), 2 / camera.zoom)));
        }
      }
      context.setLineDash([]);
    }
    if (this.target) {
      context.lineWidth = 3;
      context.strokeRect(...box(growBounds(boundsOf(this.target), 4 / camera.zoom)));
      context.lineWidth = 1.5;
    }
    if (this.pendingStart) {
      const route = routeConnector(this.pendingStart, store.objects);
      if (route) {
        this.drawPath(context, route.points, theme.accent, Math.max(2, 3 * camera.zoom));
      }
    }
    if (this.stroke) {
      const { points, color, tool, lineWidth } = this.stroke;
      context.globalAlpha = tool === "marker" ? 0.4 : 1;
      if (points[0].length > 2) {
        this.drawPressed(context, points, strongColor(color, theme), lineWidth);
      } else {
        this.drawPath(context, points, strongColor(color, theme), lineWidth);
      }
      context.globalAlpha = 1;
    }
    if (!this.action || !this.hasMoved) {
      for (const handle of this.handles("mouse")) {
        context.beginPath();
        context.fillStyle = handle.isDot || handle.isPlus ? theme.accent : theme.card;
        context.strokeStyle = theme.accent;
        const [x, y] = [handle.x - view.left, handle.y - view.top];
        if (handle.isTurn) {
          this.drawTurn(context, x, y);
          continue;
        }
        if (handle.isDot || handle.isRound || handle.isPlus) {
          context.arc(x, y, handle.isPlus ? 11 : handle.isDot ? 5 : 6, 0, Math.PI * 2);
        } else {
          context.rect(x - 5, y - 5, 10, 10);
        }
        context.globalAlpha = handle.isDot ? 0.75 : 1;
        context.fill();
        context.globalAlpha = 1;
        if (handle.isPlus) {
          context.fillStyle = theme.card;
          context.fillRect(x - 5, y - 1, 10, 2);
          context.fillRect(x - 1, y - 5, 2, 10);
        } else if (!handle.isDot) {
          context.stroke();
        }
      }
    }
    if (this.marquee) {
      context.fillStyle = theme.accent;
      context.globalAlpha = 0.12;
      context.fillRect(...box(this.marquee));
      context.globalAlpha = 1;
      context.strokeStyle = theme.accent;
      context.strokeRect(...box(this.marquee));
    }
    context.strokeStyle = "#e03131";
    context.lineWidth = 1;
    for (const [fromX, fromY, toX, toY] of this.guides) {
      context.beginPath();
      context.moveTo((fromX - camera.x) * camera.zoom, (fromY - camera.y) * camera.zoom);
      context.lineTo((toX - camera.x) * camera.zoom, (toY - camera.y) * camera.zoom);
      context.stroke();
    }
    this.placeEditor();
  }

  outline(context, object, [x, y, width, height]) {
    if (!object.angle) {
      context.strokeRect(x, y, width, height);
      return;
    }
    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate(object.angle * Math.PI / 180);
    context.strokeRect(-width / 2, -height / 2, width, height);
    context.restore();
  }

  // The handle that turns: a round arrow.
  drawTurn(context, x, y) {
    const { theme } = this.view;
    context.arc(x, y, 9, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(x, y, 5, Math.PI * 0.1, Math.PI * 1.6);
    context.stroke();
    context.beginPath();
    context.moveTo(x + 4.5, y - 6.5);
    context.lineTo(x + 5, y - 2);
    context.lineTo(x + 0.6, y - 3.6);
    context.closePath();
    context.fillStyle = theme.accent;
    context.fill();
  }

  // The stroke under a pressed pen, as wide at every place as it will stay.
  drawPressed(context, points, color, width) {
    const { camera } = this.view;
    const onScreen = points.map(point => [(point[0] - camera.x) * camera.zoom, (point[1] - camera.y) * camera.zoom]);
    context.fillStyle = color;
    context.fill(new Path2D(pressedPath(onScreen, points.map(point => point[2]), width)));
  }

  drawPath(context, points, color, width) {
    const { camera } = this.view;
    context.beginPath();
    points.forEach(([x, y], index) => context[index ? "lineTo" : "moveTo"]((x - camera.x) * camera.zoom, (y - camera.y) * camera.zoom));
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
    context.lineWidth = 1.5;
  }
};
