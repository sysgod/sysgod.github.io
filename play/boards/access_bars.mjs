// The bars of a board without a mouse: Tab goes from bar to bar, arrows walk inside one, B and Escape return to the board.
import { isTyping } from "./tool_actions.mjs";

const BARS = [".topbar", ".toolbar", ".options", ".properties", ".side", ".zoombox"];
const STOPS = "button:not(:disabled), a[href], input:not(:disabled), select, textarea";
const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const remembered = new WeakMap();
// A button pressed with the mouse keeps the focus too; then the arrows still move the chosen thing (media_page_gate FILES).
let isByMouse = false;

const isShown = node => node.offsetParent !== null;
const stopsOf = bar => [...bar.querySelectorAll(STOPS)].filter(isShown);
const barsOf = screen => BARS.map(name => screen.page.querySelector(`:scope > ${name}`)).filter(bar => bar && isShown(bar)
  && stopsOf(bar).length);

// The bar is drawn anew after many presses, so the place is remembered by its number, not by the button.
function enterBar(bar) {
  const stops = stopsOf(bar);
  isByMouse = false;
  stops[Math.min(remembered.get(bar) || 0, stops.length - 1)]?.focus();
}

export function toBoard(screen) {
  document.activeElement?.blur?.();
  screen.canvas.focus({ preventScroll: true });
}

export function nextBar(screen, step) {
  const bars = barsOf(screen);
  const index = bars.findIndex(bar => bar.contains(document.activeElement));
  const next = index < 0 ? (step > 0 ? 0 : bars.length - 1) : index + step;
  if (bars[next]) {
    enterBar(bars[next]);
  } else {
    toBoard(screen);
  }
}

export function toProperties(screen) {
  const bar = screen.propertyNode;
  if (isShown(bar) && stopsOf(bar).length) {
    remembered.delete(bar);
    enterBar(bar);
  }
}

export function watchBars(screen, signal) {
  addEventListener("pointerdown", () => {
    isByMouse = true;
  }, { signal, capture: true });
  screen.page.addEventListener("focusin", event => {
    const bar = barsOf(screen).find(candidate => candidate.contains(event.target));
    if (bar) {
      remembered.set(bar, stopsOf(bar).indexOf(event.target));
    }
  }, { signal });
  screen.page.addEventListener("keydown", event => {
    const bar = barsOf(screen).find(candidate => candidate.contains(event.target));
    if (!bar || event.ctrlKey || event.metaKey || event.altKey || isByMouse) {
      return;
    }
    const { code, key, shiftKey } = event;
    const isField = isTyping(event.target);
    const stops = stopsOf(bar);
    const index = stops.indexOf(event.target);
    const run = {
      Tab: isField || bar === screen.sideNode ? null : () => nextBar(screen, shiftKey ? -1 : 1),
      Escape: () => toBoard(screen),
      Home: isField ? null : () => stops[0].focus(), End: isField ? null : () => stops[stops.length - 1].focus(),
      KeyB: isField || shiftKey ? null : () => toBoard(screen),
    }[code] || (STEP[code] && !isField ? () => stops[(index + STEP[code] + stops.length) % stops.length].focus() : null);
    if (run) {
      event.preventDefault();
      event.stopPropagation();
      run();
    } else if (!isField && (key === "Enter" || key === " ")) {
      // The button itself is pressed; the board must not take the same key for "write in the chosen thing".
      event.stopPropagation();
    }
  }, { signal });
}

export const BAR_KEYS = [
  { code: "F6", keys: "F6, Shift + F6", meaning: "следующая панель, прежняя", run: screen => nextBar(screen, 1) },
  { code: "F6", shift: true, run: screen => nextBar(screen, -1) },
  { code: "Enter", ctrl: true, keys: "Ctrl + Enter", meaning: "к строке свойств выбранного", isOn: screen =>
    screen.tools.selection.size > 0,
    run: toProperties },
  { keys: "Стрелки, B, Esc на панели", meaning: "по кнопкам, обратно на доску" },
];
