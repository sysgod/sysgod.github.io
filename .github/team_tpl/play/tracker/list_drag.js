// Where a dragged record lands (block W): before or after another one in the same group, or, after a short wait over it, as its subtask. The dragging
// itself (mouse, finger) lives in app.js.
import { changed, firstOf } from "tracker/hooks";
import { toast } from "tracker/base";
import { api, attempt, canEdit, state } from "tracker/api";
import { goWith } from "tracker/list_tools";
import { placeInDay } from "tracker/my_modes";

const WAIT_MS = 750;
const NEAR = "#content .list .row[data-code], #content .board .tile[data-code]";
let near = null;

const clean = () => document.querySelectorAll(".wk-before, .wk-after, .wk-into").forEach(line => line.classList.remove("wk-before", "wk-after", "wk-into"));

export function markPlace(event, dragging) {
  if (!state.start.has_work) {
    return;
  }
  const line = document.elementFromPoint(event.clientX, event.clientY)?.closest(NEAR);
  clean();
  if (!line || line.dataset.code === dragging.code) {
    near = null;
    return;
  }
  const box = line.getBoundingClientRect();
  const share = (event.clientY - box.top) / box.height;
  if (near?.line !== line) {
    near = { line, code: line.dataset.code, since: Date.now(), zone: line.closest("[data-drop-field]"), from: dragging.source.closest("[data-drop-field]") };
  }
  near.isInside = share > 0.25 && share < 0.75 && Date.now() - near.since > WAIT_MS;
  near.isLower = share > 0.5;
  line.classList.add(near.isInside ? "wk-into" : near.isLower ? "wk-after" : "wk-before");
}

// The order by hand is one of the orders: when another one is chosen, the list turns to it, or the record would jump back.
export async function placeBeside(code, besideCode, isLower, { route }) {
  await api("item_place", { code, [isLower ? "after" : "before"]: besideCode });
  if (route.filter.sort !== "position" && route.page === "items") {
    goWith(route, { sort: "position" });
    toast("Порядок теперь свой, для всех в проекте");
  } else {
    changed();
  }
  return true;
}

// -> true when the drop was handled here; a drop on another group stays an ordinary change of its field.
export function dropPlace(finished, shown, refresh) {
  const { code } = finished;
  const place = near;
  near = null;
  clean();
  if (firstOf("dropped", finished, shown)) {
    return true;
  }
  if (place && shown.route.page === "my" && shown.route.filter.mode === "week" && !place.isInside) {
    attempt(() => placeInDay(code, place.code, place.isLower, shown.items));
    return true;
  }
  if (!place || !canEdit() || shown.route.page !== "items") {
    return false;
  }
  if (place.isInside) {
    attempt(() => api("item_place", { code, parent: place.code })).then(answer => {
      if (answer) {
        toast(`${code} теперь подзадача ${place.code}`, { action: "Вернуть", onAction: () => attempt(() => api("item_place", { code, parent: "" })).then(refresh) });
      }
      refresh();
    });
    return true;
  }
  if (place.zone !== place.from) {
    return false;
  }
  attempt(() => placeBeside(code, place.code, place.isLower, shown));
  return true;
}

