// Moving a chart by its heading and stretching it by its corner. A finger moves it with the menu «⋯»: a page of charts must stay easy to
// scroll.
import { changed } from "tracker/hooks";
import { api, attempt } from "tracker/api";

const WIDTHS = [2, 3, 4, 6];
const SLIP_POINTS = 6;
let held = null;

const panelOf = element => element.closest(".chart");
const nearestWidth = share => WIDTHS.reduce((best, width) => (Math.abs(width / 6 - share) < Math.abs(best / 6 - share) ? width : best));

document.addEventListener("pointerdown", event => {
  const mover = event.target.closest?.("[data-chart-move], [data-chart-size]");
  if (!mover || event.button !== 0 || event.pointerType === "touch" || event.target.closest("button")) {
    return;
  }
  held = { panel: panelOf(mover), isSize: !!mover.dataset.chartSize, id: Number(mover.dataset.chartMove || mover.dataset.chartSize),
    x: event.clientX, y: event.clientY };
  event.preventDefault();
});

function stretch(event) {
  const grid = held.panel.parentElement.getBoundingClientRect();
  const box = held.panel.getBoundingClientRect();
  held.width = nearestWidth((event.clientX - box.left) / grid.width);
  held.height = event.clientY - box.top > (held.top ||= box.height) * 1.3 ? 2 : event.clientY - box.top < held.top * 0.75 ? 1 : undefined;
  held.panel.className = held.panel.className.replace(/\bw\d/, `w${held.width}`);
}

function move(event) {
  held.panel.classList.add("moving");
  const over = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest?.(".chart"))
    .find(panel => panel && panel !== held.panel);
  held.over?.classList.remove("before", "after");
  held.over = over && Number(over.dataset.chart) > 0 ? over : null;
  if (held.over) {
    const box = held.over.getBoundingClientRect();
    held.isAfter = event.clientX > box.left + box.width / 2;
    held.over.classList.add(held.isAfter ? "after" : "before");
  }
}

document.addEventListener("pointermove", event => {
  if (held && (held.isMoved || Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLIP_POINTS)) {
    held.isMoved = true;
    document.body.classList.add("dragging");
    (held.isSize ? stretch : move)(event);
  }
});

function release() {
  const finished = held;
  held = null;
  document.body.classList.remove("dragging");
  finished?.panel.classList.remove("moving");
  finished?.over?.classList.remove("before", "after");
  return finished;
}

document.addEventListener("pointerup", () => {
  const { isMoved, isSize, id, width, height, over, isAfter, panel } = release() || {};
  if (!isMoved || (!isSize && !over)) {
    return;
  }
  const next = isAfter ? over.nextElementSibling : over;
  const before = next === panel ? panel.nextElementSibling : next;
  attempt(() => api("chart_place", isSize ? { id, width, ...(height ? { height } : {}) }
    : { id, before: Number(before?.dataset.chart) || 0 })).finally(changed);
});
document.addEventListener("pointercancel", release);

export const isMovingChart = () => !!held?.isMoved;
export { WIDTHS };
