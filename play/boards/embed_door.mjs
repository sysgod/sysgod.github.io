// A board inside of another page (spec BD-03 §22): #/embed/key?x=&y=&zoom= | ?object= | ?play=seconds. The page that shows the frame is
// named
// by the browser; on a page nobody allowed the board stays closed and its owner is asked. A board behind a sign-in asks for it inside of
// the
// frame: the small window is ours, the token goes only from our address to our address and lives in the memory of the frame.
import { call, readToken, setGuest, setOwnToken } from "./api.mjs";
import { element, toast } from "./dom.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { BoardScreen } from "./screen.mjs";

const MESSAGE = "studio-boards-embed-login";
const LONGEST_TURN = 30;

// Only numbers and a number of a thing pass, everything else of the address is let go.
export function placeOf(query) {
  const given = new URLSearchParams(query || "");
  const [x, y, zoom, play] = ["x", "y", "zoom", "play"].map(name => (given.has(name) ? Number(given.get(name)) : NaN));
  const object = given.get("object") || "";
  return {
    ...([x, y, zoom].every(Number.isFinite) && zoom > 0 ? { camera: { x, y, zoom: Math.max(0.02, Math.min(8, zoom)) } } : {}),
    ...(/^o_[0-9a-f]{12}$/.test(object) ? { object } : {}),
    ...(Number.isFinite(play) && play > 0 ? { play: Math.max(1, Math.min(LONGEST_TURN, Math.round(play))) } : {}),
  };
}

async function showBoard(page, board, place) {
  const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
    document.title = title;
  } });
  await page.openScreen(screen);
  if (!screen.view) {
    return screen;
  }
  const thing = screen.store.objects.get(place.object);
  const { view } = screen;
  if (place.camera) {
    // The middle of the first screen, so a frame of any size shows the same place.
    const { x, y, zoom } = place.camera;
    view.flyTo({ x: x - view.width / 2 / zoom, y: y - view.height / 2 / zoom, zoom });
  } else if (thing) {
    view.flyTo(view.cameraFor(boundsOf(thing), { margin: 16 }));
  }
  if (place.play && screen.framesToShow(place.object).length) {
    screen.turnEvery = place.play;
    screen.present(place.object);
  }
  return screen;
}

// -> the screen of the board, or null
export async function openEmbedDoor(page, key, query = "") {
  const place = placeOf(query);
  const address = window === top ? location.origin : location.ancestorOrigins?.[0] || document.referrer || "";
  const host = address ? new URL(address).hostname : "unknown";
  setGuest(`embed_${key}.${host}`);
  document.documentElement.classList.add("embedded");
  try {
    const { needs, board } = await call("link_open", {});
    if (needs === "login") {
      setGuest("");
      await enter(page, key, place);
      return null;
    }
    return await showBoard(page, board, place);
  } catch (error) {
    setGuest("");
    if (error.isOffline) {
      page.showState("Нет связи с досками", "Проверьте интернет и обновите страницу.");
    } else {
      page.showState("Доска здесь не показывается", "Её владелец узнал об этой странице и может разрешить показ.");
    }
    return null;
  }
}

async function enter(page, key, place) {
  if (readToken()) {
    try {
      const { board, object } = await call("embed_enter", { secret: key });
      await showBoard(page, board, { ...(object ? { object } : {}), ...place });
      return;
    } catch (error) {
      setOwnToken("");
      if (![401, 404].includes(error.status)) {
        throw error;
      }
      page.showState("Доска не открыта вам", "Попросите доступ у того, кто показал эту страницу.", loginButton(page, key, place,
        "Войти другим"));
      return;
    }
  }
  page.showState("Доска студии", "Она открыта только своим. Войдите, и она появится прямо здесь.", loginButton(page, key, place, "Войти"));
}

function loginButton(page, key, place, words) {
  return element("button", { type: "button", class: "primary", "data-action": "embed-login", onclick: () => {
    const opened = window.open(`${location.href.split(/[?#]/)[0]}#/embed-login/${key}`, "_blank", "popup,width=460,height=560");
    if (!opened) {
      toast("Браузер не дал открыть окно входа. Разрешите всплывающие окна и нажмите ещё раз", { isBad: true });
      return;
    }
    const heard = new AbortController();
    window.addEventListener("message", event => {
      if (event.origin !== location.origin || event.source !== opened || event.data?.kind !== MESSAGE
          || typeof event.data.token !== "string") {
        return;
      }
      heard.abort();
      setOwnToken(event.data.token);
      enter(page, key, place).catch(error => page.showState("Доска не открылась", error.message));
    }, { signal: heard.signal });
  } }, words);
}

// The small window: it has the sign-in of this browser and gives it to our own frame only, after a press.
export function openEmbedLogin(page) {
  if (!window.opener) {
    page.showState("Вход для доски на странице", "Это окно открывает кнопка «Войти» внутри рамки с доской.", page.toList());
    return;
  }
  if (!readToken()) {
    page.showState("Сначала войдите", "Войдите в студию в этом браузере, затем вернитесь к странице с доской и нажмите «Войти» ещё раз.",
      element("a", { class: "primary", href: "../tracker/" }, "Войти через трекер"));
    return;
  }
  page.showState("Открыть доску на той странице?", "Доска откроется там с вашими правами, пока страница открыта.",
    element("button", { type: "button", class: "primary", "data-action": "embed-allow", onclick: () => {
      window.opener.postMessage({ kind: MESSAGE, token: readToken() }, location.origin);
      window.close();
    } }, "Открыть"), element("button", { type: "button", class: "ghost", onclick: () => window.close() }, "Не открывать"));
}
