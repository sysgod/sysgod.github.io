// More of «Мой вход»: a password, my data in one archive, the lock of this device, leaving by itself after a quiet time, other studios.
// Server: core/passwords.mjs, core/people_care.mjs, core/spaces.mjs.
import { html, isoDate, saveFile, shortDate, toast } from "tracker/base";
import { api, isGuest, space, state } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { answerWithKey, deviceId, hasKeys, secure, signOut } from "tracker/account";
import { find, freshWorkers, lineOf, thenChanged } from "tracker/access_kit";
import { dataArchive } from "tracker/studio_keep";

const MINUTE_MS = 60000;
const LOCK_KEY = "studio_lock";
const ACTIVE_KEY = "studio_active";
const LOCKS = [["", "не закрывать"], ["0", "сразу, как ушёл со страницы"], ["5", "через 5 минут"], ["30", "через полчаса"]];

export async function loadMyAccess() {
  const [password, studios] = await Promise.all([api("password_state"), isGuest() ? { spaces: [] } : api("spaces")]);
  return { password, studios };
}

// ---------------------------------------------------------------- boxes of «Безопасность»

function passwordBox({ password }) {
  if (!password.is_on) {
    return "";
  }
  return html`<section class="panelbox"><h3>Пароль</h3><p class="muted">Ещё один способ войти: ник и пароль. ${password.changed
    ? `Поставлен ${shortDate(isoDate(new Date(password.changed)))}.` : ""}</p><div class="inline"><button type="button" class="ghost"
    data-act="password-set">${password.changed ? "Сменить" : "Поставить пароль"}</button>${password.changed
      ? html`<button type="button" class="ghost danger"
    data-act="password-remove">Убрать</button>` : ""}</div></section>`;
}

function lockBox({ passkeys }) {
  if (!hasKeys()) {
    return "";
  }
  const chosen = localStorage.getItem(LOCK_KEY) ?? "";
  return html`<section class="panelbox"><h3>Замок на этом устройстве</h3><p class="muted">Трекер закроется сам и откроется пальцем или
    лицом. Нужен ключ этого устройства.</p>${passkeys.length
    ? html`<label class="fieldline"><span>Закрывать</span><select data-lock>${LOCKS.map(([value, title]) => option(value, title,
    chosen))}</select></label>`
    : html`<p class="muted">Сначала добавь ключ устройства выше.</p>`}</section>`;
}

const studiosBox = ({ studios }) => (studios.spaces.length
  ? html`<section class="panelbox"><h3>Другие студии</h3>${studios.spaces.map(studio =>
  lineOf(html`<b>${studio.title}</b>${studio.trial ? html` <span class="mark">пробная</span>` : ""}`, [["space-enter", "Перейти",
    { id: studio.id }]]))}</section>` : "");

const dataBox = () => html`<section class="panelbox"><h3>Мои данные</h3><p class="muted">Твоя карточка, записи, слова, письма и время одним
  архивом.</p><button type="button"
  class="ghost" data-act="my-data">Скачать</button></section>`;

export const safetyBoxes = extra => html`${passwordBox(extra)}${lockBox(extra)}${studiosBox(extra)}${dataBox()}`;

// ---------------------------------------------------------------- the lock of this device

let lockWindow = null;

function showLock() {
  if (lockWindow) {
    return;
  }
  const window_ = Object.assign(document.createElement("dialog"), { className: "lockscreen" });
  lockWindow = window_;
  window_.innerHTML = html`<h1>Трекер закрыт</h1><button type="button" class="primary" data-open>Открыть пальцем или лицом</button><p
    class="bad" role="alert"></p>
    <button type="button" class="ghost" data-leave>Выйти совсем</button>`.text;
  window_.addEventListener("cancel", event => event.preventDefault());
  // A browser closes a dialog on the second Escape without asking: the lock comes back at once.
  window_.addEventListener("close", () => {
    window_.remove();
    lockWindow = null;
    if (!window_.dataset.opened) {
      showLock();
    }
  });
  window_.querySelector("[data-open]").addEventListener("click", async () => {
    try {
      await answerWithKey("confirm");
      window_.dataset.opened = "1";
      localStorage.setItem(ACTIVE_KEY, String(Date.now()));
      document.body.classList.remove("islocked");
      window_.close();
    } catch (error) {
      window_.querySelector("[role=alert]").textContent = error.message;
    }
  });
  window_.querySelector("[data-leave]").addEventListener("click", leave);
  document.body.append(window_);
  document.body.classList.add("islocked");
  window_.showModal();
}

const quietFor = () => Date.now() - Number(localStorage.getItem(ACTIVE_KEY) || Date.now());

function lockIfLate() {
  const limit = localStorage.getItem(LOCK_KEY);
  if (limit && state.start && quietFor() >= Number(limit) * MINUTE_MS) {
    showLock();
  }
}

export function chooseLock(value) {
  if (value) {
    localStorage.setItem(LOCK_KEY, value);
  } else {
    localStorage.removeItem(LOCK_KEY);
  }
  toast(value ? "Замок поставлен на этом устройстве" : "Замок снят");
}

// ---------------------------------------------------------------- leaving by itself

let told = 0;
let isWarned = false;

const leave = () => signOut();

// Whoever works in one tab is not thrown out of another: the mark of the last touch is one for the whole browser.
function touched() {
  if (lockWindow || !state.start) {
    return;
  }
  localStorage.setItem(ACTIVE_KEY, String(Date.now()));
  isWarned = false;
  if (state.start.studio.idle_minutes && Date.now() - told > MINUTE_MS) {
    told = Date.now();
    api("still_here").catch(() => {});
  }
}

function watchQuiet() {
  const limit = (state.start?.studio.idle_minutes || 0) * MINUTE_MS;
  if (!limit) {
    return;
  }
  if (quietFor() >= limit) {
    leave();
  } else if (quietFor() >= limit - MINUTE_MS && !isWarned) {
    isWarned = true;
    toast("Через минуту трекер закроется сам: им давно не пользуются. Нажми куда-нибудь, чтобы остаться");
  }
}

let isWatching = false;

export function beginWatch() {
  lockIfLate();
  if (!lockWindow) {
    localStorage.setItem(ACTIVE_KEY, String(Date.now()));
  }
  if (isWatching) {
    return;
  }
  isWatching = true;
  ["pointerdown", "keydown", "wheel", "touchmove"].forEach(name => document.addEventListener(name, touched, { passive: true,
    capture: true }));
  document.addEventListener("visibilitychange", () => {
    // Putting the page away is not a touch: a page left alone for an hour and then hidden must meet its lock.
    if (!document.hidden) {
      watchQuiet();
      lockIfLate();
    }
  });
  setInterval(watchQuiet, 10000);
}

// ---------------------------------------------------------------- other studios

export const spaceBar = () => {
  const studio = state.start.studio.space;
  return studio ? html`<span class="spacemark ${studio.trial ? "istrial" : ""}">${studio.trial ? "Пробная"
    : "Студия"}: ${studio.title}</span><button type="button"
    class="ghost small" data-act="space-leave">Вернуться</button>` : "";
};

export function studiosPart({ spaces }) {
  return html`<section class="panelbox"><h3>Другие студии</h3><p class="muted">У каждой свои данные и свои входы. Пробная помечена в шапке,
    чтобы её не спутали с рабочей.</p>${spaces
    .length ? spaces.map(studio => lineOf(html`<b>${studio.title}</b> <span class="muted">${studio.trial ? "пробная, "
      : ""}${studio.people.length ? `ходят: ${studio.people.map(row =>
    row.name).join(", ")}` : "ходит только владелец"}</span>`, [["space-people", "Кто ходит", { id: studio.id }], ["space-copy",
      "Перенести настройки", { id: studio.id }],
    ["space-enter", "Перейти", { id: studio.id }]]))
      : html`<p>Пока одна. Новую заводят на ПК студии:</p><code class="keytext">node Tools/Tracker/admin.mjs space trial "Пробная
      студия"</code>`}</section>`;
}

export async function loadStudios() {
  const { spaces } = await api("spaces");
  const people = await Promise.all(spaces.map(studio => api("space_people", { space: studio.id })));
  return { spaces: spaces.map((studio, index) => ({ ...studio, people: people[index].people })) };
}

export const MY_ACCESS_ACTIONS = {
  "password-set": thenChanged(async (_, { extra }) => {
    const values = await ask({ title: "Пароль для входа", text: "Несколько слов подряд надёжнее одного сложного.",
      fields: [...(extra.password.needs_old ? [{ name: "old",
      title: "Прежний пароль", type: "password", required: true }] : []), { name: "password", title: "Новый пароль", type: "password",
        required: true, hint: "От 10 знаков" }] });
    if (!values) {
      return false;
    }
    await secure("password_set", values);
    toast("Пароль поставлен");
    return true;
  }),
  "password-remove": thenChanged(async () => await askSure("Убрать пароль?", "Войти можно будет кодом от Мурки или ключом устройства.",
    "Убрать")
    ? secure("password_remove") : false),
  async "my-data"() {
    saveFile(`мои данные ${isoDate(new Date())}.zip`, await dataArchive("my_data", {}), "application/zip");
    toast("Данные собраны в архив");
  },
  async "space-enter"({ id }) {
    space.enter(id, (await secure("space_enter", { space: id, device: deviceId() })).token);
  },
  "space-leave": () => signOut(),
  "space-people": thenChanged(async ({ id }, { extra }) => {
    const studio = find(extra.spaces, id);
    const values = await ask({ title: `Кто ходит в «${studio.title}»`, fields: [{ name: "people", title: "Люди", type: "checks",
      value: studio.people.map(row => row.person),
      options: (await freshWorkers()).filter(person => person.role !== "owner").map(person => [person.id, person.name]) }] });
    return values ? api("space_people_set", { space: id, people: values.people }) : false;
  }),
  "space-copy": thenChanged(async ({ id }, { extra }) => {
    if (!await askSure(`Перенести настройки в «${find(extra.spaces, id).title}»?`,
      "Правила, роли, поля людей и шаблоны проектов там станут как здесь. Записи, люди и ключи не переносятся.",
      "Перенести")) {
      return false;
    }
    await secure("space_copy", { space: id });
    toast("Настройки перенесены");
    return true;
  }),
};

