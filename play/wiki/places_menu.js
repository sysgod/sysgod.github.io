// The top of the side panel (spec WK-06): in which studio we are, its name and sign, other studios and other logins, settings.
import { forgetAll, readPlace, readToken, usePlace, useToken } from "./api.js";
import { button, confirmDialog, icon, make, openMenu, toast } from "./dom.js";
import { askTracker } from "./services.js";
import { onSettings, settings } from "./settings.js";
import { drawSign } from "./signview.js";
import { actions, parts, problemText, readList, state } from "./state.js";

const KNOWN = "wiki_places";
const LOGINS = "wiki_logins";
const HERE = () => readPlace();

const nameOf = place => (place === HERE() ? settings.studio.name : "") || readList(KNOWN).find(entry => entry.id === place)?.title || place
  || "Вики студии";
export function drawBrand() {
  const sign = settings.studio.icon;
  parts.brand.replaceChildren(sign ? drawSign(sign, "", { className: "sign" }) : "", make("span", { text: nameOf(HERE()) }),
    icon("chevron"));
  parts.brand.title = "Студия, входы и настройки";
}

// The settings come after the first drawing, and the name of another studio is only in the list of studios.
let isAsked = false;
onSettings(() => {
  if (!parts.brand) {
    return;
  }
  drawBrand();
  if (HERE() && !isAsked && !readList(KNOWN).some(entry => entry.id === HERE())) {
    isAsked = true;
    readPlaces().then(drawBrand);
  }
});

// The other studios come from the Tracker: only those that let this person in.
export async function readPlaces() {
  const answer = await askTracker("spaces", {}, "").catch(() => null);
  const list = [{ id: "", title: HERE() ? readList(KNOWN).find(entry => entry.id === "")?.title || "Рабочая студия" : settings.studio.name
    || "Вики студии" }, ...(answer?.spaces || [])];
  localStorage.setItem(KNOWN, JSON.stringify(list));
  return list;
}

// Words that are not saved yet belong to the studio they were written in.
async function leaveSaved() {
  await state.screen?.save();
  return !state.screen?.isDirty()
    || confirmDialog("Правка ещё не сохранена", "Если уйти сейчас, она останется черновиком на этом устройстве.", "Перейти");
}
const start = () => {
  forgetAll();
  location.hash = "#/";
  location.reload();
};
export async function goPlace(place) {
  if (place === HERE() || !await leaveSaved()) {
    return;
  }
  try {
    if (place && !readToken(place)) {
      const { token } = await askTracker("space_enter", { space: place, device: "" }, "");
      useToken(token, place);
      // Whoever left this studio and walks in again has changed their mind: the account there is not deleted.
      await askTracker("account_keep", {}, place).catch(() => {});
    }
    usePlace(place);
    start();
  } catch (error) {
    toast(error.message || problemText(error));
  }
}

// ---------------- several logins in one browser ----------------
const readLogins = () => readList(LOGINS);
const keepLogins = list => localStorage.setItem(LOGINS, JSON.stringify(list));
function keepThisLogin() {
  const own = { person: state.me.id || state.me.person || state.me.name, name: state.me.name, token: readToken("") };
  keepLogins([...readLogins().filter(entry => entry.person !== own.person), own]);
}
export async function goLogin(login) {
  if (!await leaveSaved()) {
    return;
  }
  keepThisLogin();
  useToken(login.token, "");
  usePlace("");
  start();
}
async function addLogin() {
  if (!await leaveSaved()) {
    return;
  }
  keepThisLogin();
  // The login itself is made on the page of the Tracker: it puts its key where this page reads it.
  useToken("", "");
  usePlace("");
  forgetAll();
  location.assign(state.config.tracker || "../tracker/");
}

export async function openPlaces(anchor) {
  const places = await readPlaces();
  const others = readLogins().filter(entry => entry.token && entry.token !== readToken(""));
  openMenu(anchor, [{ words: state.me ? `${state.me.name}, ${nameOf(HERE())}` : nameOf(HERE()) },
    ...(places.length > 1
      ? places.map((place, index) =>
        ({ label: place.title, icon: place.id ? "globe" : "home", isActive: place.id === HERE(), note: index < 9
          ? `Ctrl Shift ${index + 1}` : "",
      role: `place-${place.id || "main"}`, run: () => goPlace(place.id) })) : []),
    others.length ? { words: "Другие входы" } : null,
    ...others.map(login => ({ label: login.name, icon: "person", role: `login-${login.person}`, run: () => goLogin(login) })),
    { label: "Добавить вход", icon: "plus", role: "login-add", run: addLogin },
    { label: "Настройки", icon: "settings", role: "settings", run: () => actions.openSettings() },
    { label: "Настроить панель", icon: "sidebar", role: "panel", run: () => actions.panelDialog() },
    { label: "Люди и группы", icon: "people", role: "people", run: () => {
      location.hash = "#/people";
    } },
    { label: "Пространства", icon: "board", role: "spaces", run: () => {
      location.hash = "#/spaces";
    } }], { label: "Студия" });
}
export const goPlaceNumber = async number => {
  const places = await readPlaces();
  if (places[number - 1]) {
    goPlace(places[number - 1].id);
  }
};
// Leaving is told to the accounts of that studio: the login there closes at once, the account itself after some days, until then one may
// come back. Pages stay where they are.
export const leaveButton = place => button("Выйти из этой студии", async () => {
  if (!await confirmDialog("Выйти из студии?",
    `Вход в «${nameOf(place)}» закроется. Страницы останутся там. Несколько дней можно передумать и войти снова.`, "Выйти",
    { danger: true })) {
    return;
  }
  try {
    await askTracker("account_delete", {}, place);
    useToken("", place);
    usePlace("");
    start();
  } catch (error) {
    toast(error.message);
  }
}, { class: "danger small", data: { role: "place-leave" } });
