// A board for one day without a sign-in (server: core/day_boards.mjs). The page offers it only when the owner of the studio has allowed it.
import { call, isGuest, setGuest } from "./api.mjs";
import { element, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { guarded } from "./page_parts.mjs";
import { readState } from "./state_page.mjs";

const KEEP = "boards.day.keep";
const hasSignIn = () => !!localStorage.getItem("studio_token");
const keyInAddress = () => location.hash.match(/^#\/link\/([0-9a-f]{48})$/)?.[1] || "";
const clock = moment => new Date(moment).toLocaleString("ru", { weekday: "short", hour: "2-digit", minute: "2-digit" });

async function make() {
  const { key } = await call("day_board", {});
  location.hash = `#/link/${key}`;
}

// #/day makes a board at once: an address to give to somebody.
export async function openDay(match, page) {
  try {
    await make();
  } catch (error) {
    page.showState("Доска на сутки", error.message, page.toList());
  }
}

// The button on the page of whoever has no sign-in. It comes only after the service said that it is allowed.
export function dayOffer() {
  const place = element("span", { "data-part": "day-offer" });
  readState().then(state => state.day_boards && place.replaceChildren(element("button",
    { type: "button", class: "ghost", "data-action": "day-board",
    onclick: event => guarded(make)(event.currentTarget) }, "Доска на сутки без входа")), () => {});
  return place;
}

async function keep(secret) {
  setGuest("");
  const { id } = await call("day_board_keep", { secret });
  localStorage.removeItem(KEEP);
  location.hash = `#/${id}`;
  toast("Доска теперь ваша. Прежний адрес больше не работает");
}

// On the board itself: when it goes away, and how to keep it.
export function dayStrip(screen) {
  const { day_until: until } = screen.store.care;
  if (!until || !isGuest()) {
    return null;
  }
  const secret = keyInAddress();
  const strip = element("aside", { class: "daystrip", role: "status" }, icon("clock", 16), element("span", {}, `Исчезнет: ${clock(until)}`),
    element("button", { type: "button", class: "ghost", "data-action": "day-keep", onclick: event => {
      if (hasSignIn()) {
        guarded(() => keep(secret))(event.currentTarget);
        return;
      }
      localStorage.setItem(KEEP, JSON.stringify({ secret, until }));
      location.href = "../tracker/";
    } }, hasSignIn() ? "Сохранить себе" : "Войти и сохранить"));
  screen.page.append(strip);
  return strip;
}

// After the sign-in: the board that waited for it.
export function keepOffer() {
  const { secret, until } = JSON.parse(localStorage.getItem(KEEP) || "{}");
  if (!secret || until < Date.now()) {
    localStorage.removeItem(KEEP);
    return null;
  }
  return element("aside", { class: "newsstrip", "data-part": "day-keep" }, icon("clock", 18),
    element("div", { class: "grow" }, `Доска без входа исчезнет: ${clock(until)}`),
    element("button", { type: "button", class: "primary", "data-action": "day-keep",
      onclick: event => guarded(() => keep(secret))(event.currentTarget) }, "Сохранить себе"));
}
