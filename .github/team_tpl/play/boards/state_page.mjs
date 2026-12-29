// #/state: what works now, open to everybody without a sign-in, and the strip that tells of planned works beforehand on every page.
import { call, serviceAddress } from "./api.mjs";
import { element, iconButton } from "./dom.mjs";
import { icon } from "./icons.mjs";

const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const [DAYS, SOON_MS, LOOK_AGAIN_MS] = [14, 72 * HOUR_MS, 10 * 60000];
const PART = { boards: "Доски", live: "Правки других сразу", tracker: "Трекер на досках" };
const WORD = { ok: "работает", read: "только чтение", down: "не отвечает", off: "не подключено" };
const HIDDEN = "boards.works.hidden";

let known = null;
export async function readState({ isFresh = false } = {}) {
  if (isFresh || !known || known.at < Date.now() - LOOK_AGAIN_MS) {
    known = { at: Date.now(), coming: fetch(serviceAddress("/v1/state"),
      { signal: AbortSignal.timeout(8000), ...(isFresh ? { cache: "no-store" } : {}) })
      .then(answer => (answer.ok ? answer.json() : Promise.reject(new Error(`ответ ${answer.status}`)))) };
    known.coming.catch(() => {
      known = null;
    });
  }
  return known.coming;
}

const moment = time => new Date(time).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const hourOf = time => new Date(time).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
export const worksWords = ({ from, to }) => (new Date(from).toDateString() === new Date(to).toDateString()
  ? `${moment(from)} – ${hourOf(to)}` : `${moment(from)} – ${moment(to)}`);

// A day is as good as its marks: one for every hour. An hour without a mark = the service did not run then.
function daysOf({ hours, now }) {
  const first = hours[0]?.[0] || now;
  return Array.from({ length: DAYS }, (_, index) => {
    const from = Math.floor(now / DAY_MS) * DAY_MS - (DAYS - 1 - index) * DAY_MS;
    const begin = Math.max(from, first);
    const end = Math.min(from + DAY_MS, Math.floor(now / HOUR_MS) * HOUR_MS);
    const wanted = Math.max(0, Math.round((end - begin) / HOUR_MS));
    const there = hours.filter(([at]) => at >= begin && at < end).length;
    return { from, wanted, there, state: !wanted ? "none" : there >= wanted ? "ok" : there >= wanted - 1 ? "short" : "down" };
  });
}

export async function openStatePage(match, page) {
  const box = element("main", { class: "statepage" }, element("p", { class: "loading" }, "Смотрю…"));
  page.root.replaceChildren(box);
  document.title = "Состояние досок";
  const head = (state, words) => element("header", { "data-state": state }, icon(state === "ok" ? "check" : "close", 28),
    element("h1", {}, words));
  const foot = element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "state-again",
    onclick: () => openStatePage(match, page) }, "Проверить снова"), element("a", { class: "ghost", href: "#/" }, "К доскам"));
  try {
    const state = await readState({ isFresh: true });
    const isGood = state.parts.boards === "ok" && state.parts.tracker !== "down";
    const days = daysOf(state);
    box.replaceChildren(head(isGood ? "ok" : "slow",
      state.paused ? "Доски только читаются" : isGood ? "Доски работают" : "Работает не всё"),
      ...(state.works ? [element("p", { class: "worksline", "data-part": "works" },
        element("b", {}, `Работы: ${worksWords(state.works)}. `), state.works.text)] : []),
      element("dl", {}, Object.entries(state.parts).flatMap(([name, value]) =>
        [element("dt", {}, PART[name]), element("dd", { "data-state": value, "data-check": name }, WORD[value])])),
      element("h2", {}, "Две недели"), element("div", { class: "statedays" },
        days.map(({ from, there, wanted, state: grade }) => element("i", { "data-state": grade, tabindex: "0",
        title: `${new Date(from).toLocaleDateString("ru", { day: "numeric", month: "long" })}: ${wanted ? `отметок ${there} из ${wanted}` : "отметок ещё нет"}` }))),
      element("p", { class: "muted" }, "Сервис отмечается раз в час. Красный день: отметок не хватает."),
        element("p", { class: "muted" }, `Проверено ${moment(Date.now())}`), foot);
  } catch (error) {
    box.replaceChildren(head("down", navigator.onLine ? "Доски не отвечают" : "Нет интернета"), element("p", {}, navigator.onLine
      ? "Мы это видим по той же странице. Сделанное на досках лежит в вашем браузере и уйдёт само." : "Проверьте Wi-Fi или мобильную связь."),
    element("p", { class: "muted" }, `Проверено ${moment(Date.now())}: ${error.message}`), foot);
  }
}

// ---------------------------------------------------------------- the strip

const hidden = () => sessionStorage.getItem(HIDDEN) || localStorage.getItem(HIDDEN) || "";

async function showWorks() {
  const state = await readState().catch(() => null);
  const works = state?.works;
  const old = document.querySelector(".worksstrip");
  const isNear = works && works.to > Date.now() && works.from - Date.now() < SOON_MS;
  const isNow = isNear && works.from <= Date.now();
  if (!isNear || (!isNow && hidden() === String(works.from))) {
    old?.remove();
    return;
  }
  const strip = element("aside", { class: "worksstrip", role: "status", "data-works": isNow ? "now" : "soon" }, icon("clock", 18),
    element("span", { class: "grow" },
    element("b", {}, isNow ? `Идут работы до ${hourOf(works.to)}. ` : `Работы: ${worksWords(works)}. `), works.text),
  isNow ? null : iconButton("close", "Понятно", () => {
    localStorage.setItem(HIDDEN, String(works.from));
    strip.remove();
  }, { class: "tool small" }));
  old ? old.replaceWith(strip) : document.body.append(strip);
}

export function watchWorks() {
  showWorks();
  setInterval(() => document.hidden || showWorks(), LOOK_AGAIN_MS);
}

// ---------------------------------------------------------------- the window of whoever runs the boards

export function worksForm(refresh) {
  const part = moments => new Date(moments - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const box = element("div", { class: "stack", "data-part": "works-form" });
  const [from, to] = [DAY_MS, DAY_MS + HOUR_MS].map((shift, index) =>
    element("input", { type: "datetime-local", name: index ? "worksto" : "worksfrom",
    value: part(Math.ceil((Date.now() + shift) / HOUR_MS) * HOUR_MS), "aria-label": index ? "Конец" : "Начало" }));
  const text = element("input", { name: "workstext", maxlength: 300, placeholder: "что будет: доски можно только смотреть",
    "aria-label": "Что будет" });
  const save = given => async () => {
    try {
      await call("works_set", given());
      known = null;
      await showWorks();
      refresh();
    } catch (error) {
      box.querySelector(".problem")?.remove();
      box.append(element("p", { class: "problem" }, error.message));
    }
  };
  readState({ isFresh: true }).then(({ works }) =>
    box.replaceChildren(...(works ? [element("p", {}, `Объявлено: ${worksWords(works)}. ${works.text}`),
    element("button", { type: "button", class: "ghost", "data-action": "works-off", onclick: save(() => ({ off: true })) }, "Убрать")]
    : [element("div", { class: "inline" }, from, to), text,
      element("button", { type: "button", class: "primary", "data-action": "works-set",
      onclick: save(() => ({ from: new Date(from.value).getTime(), to: new Date(to.value).getTime(), text: text.value })) },
        "Предупредить всех")])),
  error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return box;
}
