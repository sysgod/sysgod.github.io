// The frame of the side panel (spec WK-06): its width is dragged, a hidden panel comes out when the pointer touches the edge of the window.
import { make, toast } from "./dom.js";
import { setOwn, settings } from "./settings.js";
import { isPhone, parts, problemText } from "./state.js";

const LEAST = 200;
const MOST = 520;
const USUAL = 280;
const STEP = 16;
const EDGE = 6;
const LEAVE_MS = 300;
const NAME = "wiki_side_width";

function setWidth(width) {
  const next = Math.round(Math.min(MOST, Math.max(LEAST, width)));
  document.documentElement.style.setProperty("--side-width", `${next}px`);
  parts.sideEdge?.setAttribute("aria-valuenow", String(next));
  return next;
}
function keep(width) {
  localStorage.setItem(NAME, String(width));
  setOwn({ side: { width } }).catch(error => toast(problemText(error)));
}
export const applyWidth = () => setWidth(settings.own.side?.width || Number(localStorage.getItem(NAME)) || USUAL);

export function addFrame(app) {
  let width = USUAL;
  const edge = make("div",
    { class: "side-edge only-desktop", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "Ширина панели",
      "aria-valuemin": LEAST, "aria-valuemax": MOST,
    title: "Потяните, чтобы сменить ширину. Двойное нажатие вернёт обычную", ondblclick: () => keep(setWidth(USUAL)) });
  parts.sideEdge = edge;
  parts.side.append(edge);
  edge.addEventListener("pointerdown", event => {
    event.preventDefault();
    edge.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const from = parts.side.getBoundingClientRect().width;
    const isMirrored = document.documentElement.dir === "rtl";
    const move = next => {
      width = setWidth(from + (isMirrored ? start - next.clientX : next.clientX - start));
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", () => {
      edge.removeEventListener("pointermove", move);
      if (width !== Math.round(from)) {
        keep(width);
      }
    }, { once: true });
  });
  edge.addEventListener("keydown", event => {
    const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
    if (by) {
      event.preventDefault();
      keep(setWidth(parts.side.getBoundingClientRect().width + by));
    }
  });
  width = applyWidth();

  // The panel that is hidden looks out over the page and goes back when the pointer leaves it.
  let leaving = 0;
  document.addEventListener("pointermove", event => {
    if (isPhone() || event.pointerType === "touch" || !app.classList.contains("is-side-closed") || document.querySelector("dialog[open]")) {
      return;
    }
    const isPeeking = app.classList.contains("is-side-peek");
    if (!isPeeking && event.clientX <= EDGE && !event.buttons) {
      app.classList.add("is-side-peek");
    } else if (isPeeking && !event.target.closest?.(".side, .menu")) {
      leaving ||= setTimeout(() => {
        leaving = 0;
        app.classList.remove("is-side-peek");
      }, LEAVE_MS);
    } else if (isPeeking) {
      clearTimeout(leaving);
      leaving = 0;
    }
  });
}
