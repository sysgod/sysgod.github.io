// What stands in the way on this device: an old browser, a slow connection, no help from the graphics card. Measured, not guessed; it
// speaks
// by itself only when something is really bad, and offers what helps.
import { serviceAddress } from "./api.mjs";
import { element, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { button } from "./page_parts.mjs";
import { graphicsOf, sparing } from "./sparing.mjs";

const [SLOW_LINK_MS, BAD_LINK_MS] = [600, 2000];
const [SLOW_DRAW_MS, BAD_DRAW_MS] = [24, 60];
const WATCH_MS = 20000;
const ENOUGH_FRAMES = 40;
const MOVING_MS = 500;   // a longer pause between two pictures is a board that stands still

const middle = list => [...list].sort((first, second) => first - second)[Math.floor(list.length / 2)];

export async function linkOf() {
  const times = [];
  for (let index = 0; index < 3; index++) {
    const started = performance.now();
    try {
      const answer = await fetch(`${serviceAddress("/v1/state")}?t=${Date.now()}`,
        { cache: "no-store", signal: AbortSignal.timeout(8000) });
      await answer.json();
      times.push(performance.now() - started);
    } catch {
      return { ms: 0, isLost: true };
    }
  }
  return { ms: Math.round(middle(times)), isLost: false };
}

// The board is drawn many times as it stands now; what counts is how often a new picture really came. (Reading the canvas back would be
// more exact, but some browsers then stop drawing it with the graphics card.)
async function drawingOf(view) {
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const times = [];
  let last = await nextFrame();
  for (let index = 0; index < 20; index++) {
    view.invalidate();
    const now = await nextFrame();
    times.push(now - last);
    last = now;
  }
  return middle(times);
}

const grade = (value, slow, bad) => (value > bad ? "bad" : value > slow ? "slow" : "good");
const browserName = () => {
  const brand = navigator.userAgentData?.brands.find(({ brand: name }) => !/not|chromium/i.test(name));
  return brand ? `${brand.brand} ${brand.version}` : navigator.userAgent.match(/(Firefox|Edg|Chrome|Version)\/(\d+)/)?.slice(1).join(" ").replace("Version", "Safari") || "браузер";
};

function browserRow() {
  const missing = [["ClipboardItem", "ClipboardItem" in window, "копировать картинкой"],
    ["OffscreenCanvas", "OffscreenCanvas" in window, "сжимать картинки в стороне"],
    ["VideoDecoder", "VideoDecoder" in window, "обложка видео"], ["WebSocket", "WebSocket" in window, "видеть всё сразу"],
    ["container", CSS.supports("container-type: inline-size"), "раскладка узких окон"]].filter(([, isThere]) => !isThere);
  return { name: "browser", title: "Браузер", state: missing.length > 2 ? "bad" : missing.length ? "slow" : "good",
    text: missing.length ? `${browserName()}: не умеет ${missing.map(entry => entry[2]).join(", ")}` : `${browserName()}: всё умеет`,
    help: missing.length ? "Обновите браузер. Лучше всего Chrome, Edge или Safari последней версии" : "" };
}

export async function checkPage(screen) {
  const [link, graphics] = [await linkOf(), graphicsOf()];
  const rows = [browserRow(),
    { name: "link", title: "Связь", state: link.isLost ? "bad" : grade(link.ms, SLOW_LINK_MS, BAD_LINK_MS),
      text: link.isLost ? "сервис не отвечает" : `ответ за ${link.ms} мс`,
      help: link.isLost || link.ms > SLOW_LINK_MS ? "Проверьте Wi-Fi и VPN. Сделанное сохраняется в браузере и уйдёт само" : "" }];
  if (screen) {
    const { store, view } = screen;
    const drawing = await drawingOf(view);
    rows.push({ name: "live", title: "Правки других", state: store.isLive ? "good" : "slow",
      text: store.isLive ? "видны сразу" : "приходят раз в несколько секунд",
      help: store.isLive ? "" : "Прямую связь закрывает сеть или VPN. Работать можно" },
    { name: "drawing", title: "Рисование", state: grade(drawing, SLOW_DRAW_MS, BAD_DRAW_MS),
      text: `кадр за ${drawing.toFixed(1)} мс, вещей ${store.objects.size}`,
      help: drawing > SLOW_DRAW_MS ? "Включите бережный режим или разложите доску на несколько" : "" });
  }
  rows.push({ name: "graphics", title: "Видеокарта", state: graphics.isSoftware ? "slow" : "good",
    text: graphics.isSoftware ? "не помогает, рисует процессор" : "помогает",
    help: graphics.isSoftware ? "В настройках браузера включите «Аппаратное ускорение». Без него доска работает в бережном режиме" : "" });
  return rows;
}

const SIGN = { good: ["check", "хорошо"], slow: ["clock", "медленно"], bad: ["close", "плохо"] };

export function openHealth(screen, { onReport = null } = {}) {
  const box = element("div", { class: "stack", "data-part": "health" }, element("p", { class: "muted" }, "Проверяю…"));
  const close = openDialog("Проверка страницы", box);
  const run = async () => {
    const rows = await checkPage(screen);
    box.replaceChildren(...rows.map(({ name, title, state, text, help }) =>
      element("div", { class: "healthrow", "data-check": name, "data-state": state },
      element("span", { class: "healthsign", title: SIGN[state][1] }, icon(SIGN[state][0], 18)),
        element("div", { class: "grow" }, element("b", {}, title), " ", text,
      help ? element("p", { class: "muted" }, help) : null))),
    element("label", { class: "check settingrow" },
      element("input", { type: "checkbox", role: "switch", checked: sparing.isOn, "data-action": "sparing",
      onchange: event => sparing.choose(event.target.checked ? "on" : "off") }),
        element("span", {}, "Бережный режим: меньше точек, без теней и движения")),
    element("div", { class: "actions" }, button("Проверить снова", "health-again", () => {
      box.replaceChildren(element("p", { class: "muted" }, "Проверяю…"));
      run();
    }), onReport ? button("Сообщить об ошибке", "health-report", () => {
      close();
      onReport();
    }) : null, element("a", { class: "ghost", href: "#/state" }, "Состояние сервиса")));
  };
  run().catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
}

// Looks at the time of the frames the person really gets while the board moves. The sign appears once, and only when most of them are bad.
export function watchHealth(screen, onBad) {
  const { view } = screen;
  let times = [];
  const usual = view.onDraw;
  view.onDraw = (...given) => {
    usual?.(...given);
    view.frameMs < MOVING_MS && times.push(view.frameMs);
  };
  const timer = setInterval(() => {
    if (times.length >= ENOUGH_FRAMES && middle(times) > BAD_DRAW_MS) {
      onBad(middle(times));
    }
    times = [];
  }, WATCH_MS);
  return { close: () => clearInterval(timer) };
}
