// The map of goals: a tree with lines. Zoom, a small map, the way of the chosen goal up and down, folding of a branch; the filters are
// those of the page.
import { redraw } from "tracker/hooks";
import { html } from "tracker/base";
import { personName } from "tracker/api";
import { numberText } from "tracker/goal_words";
import { healthMark } from "tracker/health";

const BOX = { width: 220, height: 92 };
const GAP = { x: 64, y: 16 };
const EDGE = 16;
const ZOOMS = [0.4, 0.55, 0.7, 0.85, 1, 1.2, 1.5];
const SMALL = { width: 170, height: 110 };
const map = { folded: new Set(), chosen: 0, zoom: 4 };

const childrenOf = (goals, id) => goals.filter(goal => goal.parent === id);
const inBranch = (goals, id, depth = 0) =>
  (depth > 6 ? [] : childrenOf(goals, id).flatMap(goal => [goal.id, ...inBranch(goals, goal.id, depth + 1)]));

// Goals of one depth stand under each other; a parent stands in the middle of its children.
function layout(goals) {
  const places = new Map();
  let bottom = EDGE;
  const place = (goal, depth) => {
    const children = map.folded.has(goal.id) || depth > 6 ? [] : childrenOf(goals, goal.id);
    children.forEach(child => place(child, depth + 1));
    const tops = children.map(child => places.get(child.id).top);
    const top = tops.length ? (Math.min(...tops) + Math.max(...tops)) / 2 : bottom;
    bottom = tops.length ? bottom : bottom + BOX.height + GAP.y;
    places.set(goal.id, { left: EDGE + depth * (BOX.width + GAP.x), top, goal });
  };
  goals.filter(goal => !goals.some(other => other.id === goal.parent)).forEach(goal => place(goal, 0));
  const all = [...places.values()];
  return { places, width: Math.max(...all.map(spot => spot.left)) + BOX.width + EDGE, height: bottom + EDGE };
}

function wayOf(goals) {
  if (!goals.some(goal => goal.id === map.chosen)) {
    return null;
  }
  const way = new Set([map.chosen, ...inBranch(goals, map.chosen)]);
  for (let goal = goals.find(entry => entry.id === map.chosen), i = 0; goal && i < 7; i++) {
    way.add(goal.id);
    goal = goals.find(entry => entry.id === goal.parent);
  }
  return way;
}

const curve = (from, to) => {
  const [left, top] = [from.left + BOX.width, from.top + BOX.height / 2];
  const middle = left + GAP.x / 2;
  return `M${left},${top}C${middle},${top} ${middle},${to.top + BOX.height / 2} ${to.left},${to.top + BOX.height / 2}`;
};

export function goalMap(goals) {
  const { places, width, height } = layout(goals);
  const way = wayOf(goals);
  const zoom = ZOOMS[map.zoom];
  const isOn = id => !way || way.has(id);
  const spots = [...places.values()];
  const scale = Math.min(SMALL.width / width, SMALL.height / height);
  return html`<div class="goalmap"><div class="maptools"><button type="button" class="ghost" data-act="map-zoom" data-step="-1"
    aria-label="Мельче">−</button>
      <span class="muted">${Math.round(zoom * 100)} %</span><button type="button" class="ghost" data-act="map-zoom" data-step="1"
        aria-label="Крупнее">+</button>
      <button type="button" class="ghost" data-act="map-fit">Вся карта</button><button type="button" class="ghost"
        data-act="map-fold-all">${map.folded.size ? "Раскрыть всё" : "Свернуть всё"}</button></div>
    <div class="mapview" tabindex="0" aria-label="Карта целей"><div class="mapground"
      style="width:${width * zoom}px;height:${height * zoom}px"><div class="mapsheet"
      style="width:${width}px;height:${height}px;transform:scale(${zoom})"><svg width="${width}" height="${height}"
        aria-hidden="true">${spots.filter(spot => places.has(spot.goal.parent))
        .map(spot => html`<path class="${way && isOn(spot.goal.id) && isOn(spot.goal.parent) ? "on" : way ? "off"
          : ""}" d="${curve(places.get(spot.goal.parent), spot)}"/>`)}</svg>
      ${spots.map(({ left, top, goal }) => {
        const inner = childrenOf(goals, goal.id).length;
        return html`<div class="mapgoal h-${goal.health} ${isOn(goal.id) ? "" : "off"} ${goal.id === map.chosen ? "chosen"
          : ""}" style="left:${left}px;top:${top}px" data-act="map-choose"
          data-id="${goal.id}"><a href="#/goals?goal=${goal.id}">${goal.title}</a><span class="mapbar"><i
            style="width:${goal.progress}%"></i></span>
          <span class="muted"><b>${goal.progress} %</b>${numberText(goal) ? ` · ${numberText(goal)}`
            : ""}</span><span class="muted">${goal.owner ? personName(goal.owner) : ""} ${healthMark(goal.health)}</span>
          ${inner ? html`<button type="button" class="mapfold" data-act="map-fold" data-id="${goal.id}"
            aria-expanded="${!map.folded.has(goal.id)}"
            aria-label="${map.folded.has(goal.id) ? "Раскрыть" : "Свернуть"} ветку">${map.folded.has(goal.id)
              ? inBranch(goals, goal.id).length : "−"}</button>` : ""}</div>`;
      })}</div></div></div>
    <svg class="minimap" width="${SMALL.width}" height="${SMALL.height}" data-scale="${scale}" role="img"
      aria-label="Маленькая карта: нажми, чтобы перейти">${spots
      .map(({ left, top, goal }) => html`<rect class="${isOn(goal.id) ? "on"
        : ""}" x="${left * scale}" y="${top * scale}" width="${BOX.width * scale}" height="${BOX.height * scale}" rx="1"/>`)}
      <rect class="window" width="10" height="10"/></svg></div>`;
}

const view = () => document.querySelector(".mapview");

function frame() {
  const [box, small] = [view(), document.querySelector(".minimap")];
  if (box && small) {
    const share = Number(small.dataset.scale) / ZOOMS[map.zoom];
    Object.entries({ x: box.scrollLeft * share, y: box.scrollTop * share, width: Math.min(SMALL.width, box.clientWidth * share),
      height: Math.min(SMALL.height, box.clientHeight * share) })
      .forEach(([name, value]) => small.querySelector(".window").setAttribute(name, value));
  }
}

// The place on the map stays when the page draws itself anew.
let kept = [0, 0];
export function mapDrawn() {
  const box = view();
  if (box) {
    box.scrollTo(...kept);
    box.addEventListener("scroll", () => {
      kept = [box.scrollLeft, box.scrollTop];
      frame();
    }, { passive: true });
    frame();
  }
}

let pulled = null;
document.addEventListener("pointerdown", event => {
  const box = event.target.closest?.(".mapview");
  if (box && event.pointerType === "mouse" && !event.target.closest(".mapgoal")) {
    pulled = { box, x: event.clientX + box.scrollLeft, y: event.clientY + box.scrollTop };
  }
});
document.addEventListener("pointermove", event => pulled?.box.scrollTo(pulled.x - event.clientX, pulled.y - event.clientY));
document.addEventListener("pointerup", () => {
  pulled = null;
});

export const MAP_ACTIONS = {
  "map-zoom"({ step }) {
    map.zoom = Math.min(ZOOMS.length - 1, Math.max(0, map.zoom + Number(step)));
    redraw();
  },
  "map-fit"() {
    const box = view();
    const [width, height] = ["width", "height"].map(name => parseFloat(box.querySelector(".mapsheet").style[name]));
    const share = Math.min(box.clientWidth / width, box.clientHeight / height);
    map.zoom = Math.max(0, ZOOMS.findLastIndex(zoom => zoom <= share));
    kept = [0, 0];
    redraw();
  },
  "map-choose"({ id }) {
    map.chosen = map.chosen === Number(id) ? 0 : Number(id);
    redraw();
  },
  "map-fold"({ id }) {
    map.folded[map.folded.has(Number(id)) ? "delete" : "add"](Number(id));
    redraw();
  },
  "map-fold-all"(_, { extra }) {
    const parents = extra.goals.filter(goal => childrenOf(extra.goals, goal.id).length).map(goal => goal.id);
    map.folded = new Set(map.folded.size ? [] : parents);
    redraw();
  },
};

// A tap on the small map moves the big one there.
export function mapJump(event) {
  const small = event.target.closest(".minimap");
  if (small) {
    const [box, place] = [view(), small.getBoundingClientRect()];
    const share = ZOOMS[map.zoom] / Number(small.dataset.scale);
    box.scrollTo({ left: (event.clientX - place.left) * share - box.clientWidth / 2,
      top: (event.clientY - place.top) * share - box.clientHeight / 2 });
  }
  return !!small;
}
