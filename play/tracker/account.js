// The person and their way in (SK-01): the second step, keys of devices, sign-in of a company, invitation, where I am signed in, my card.
// The page holds no secrets: a key for the code application and spare codes are shown once and kept nowhere. Server:
// Tools/Tracker/core/account*.mjs.
import { ago, fullTime, html, icon, isoDate, plural, raw, saveFile, shortDate, toast } from "tracker/base";
import { ApiError, api, attempt, isGuest, state, token } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { notifications } from "tracker/install";
import { qrPicture } from "tracker/qr";

const DEVICE_KEY = "studio_device";
// After «больше не спрашивать»: the mark goes with the number of the browser, «number|mark» (core/account_trust.mjs).
const TRUST_KEY = "studio_trust";
const COMPANY_KEY = "studio_company";
const PHOTO_SIZE = 256;
const WEEKDAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const changed = () => window.dispatchEvent(new CustomEvent("tracker:changed"));

// A number of this browser made by chance: by it the tracker knows a new device from an old one. It opens nothing.
export function deviceId() {
  const known = localStorage.getItem(DEVICE_KEY) || crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, known);
  const trust = localStorage.getItem(TRUST_KEY);
  return trust ? `${known}|${trust}` : known;
}

// ---------------------------------------------------------------- keys of devices in the browser

const toBytes = text => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), letter => letter.charCodeAt(0));
const toText = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const hasKeys = () => !!window.PublicKeyCredential && window.isSecureContext;

// The browser says «not allowed» both for «cancelled» and for «no such key»: the person gets one plain sentence.
async function askDevice(run) {
  try {
    return await run();
  } catch (error) {
    throw new Error({ InvalidStateError: "Ключ этого устройства уже добавлен",
      SecurityError: "На этом адресе ключи устройств не работают. Открой трекер на сайте студии" }[error.name]
      || "Ключ не сработал: отмена, время вышло или на этом устройстве его нет");
  }
}

export async function answerWithKey(purpose, given = {}) {
  const { question, site, allowed } = await api("passkey_start", { purpose, ...given });
  const credential = await askDevice(() => navigator.credentials.get({ publicKey: { challenge: toBytes(question), rpId: site,
    userVerification: "required", timeout: 120000,
    allowCredentials: allowed.map(id => ({ type: "public-key", id: toBytes(id) })) } }));
  const { clientDataJSON, authenticatorData, signature, userHandle } = credential.response;
  const answer = { id: credential.id, client: toText(clientDataJSON), data: toText(authenticatorData), signature: toText(signature),
    ...(userHandle?.byteLength ? { handle: toText(userHandle) } : {}) };
  return api("passkey_finish", { answer, ...given, ...(purpose === "enter" ? { device: deviceId() } : {}) });
}

async function addKey() {
  const start = await secure("passkey_add_start");
  const credential = await askDevice(() => navigator.credentials.create({ publicKey: { challenge: toBytes(start.question),
    rp: { id: start.site, name: "Студия" },
    user: { id: toBytes(start.handle), name: start.name, displayName: start.name }, pubKeyCredParams: start.algorithms.map(alg =>
      ({ type: "public-key", alg })),
    authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" }, attestation: "none",
      timeout: 120000,
    excludeCredentials: start.known.map(id => ({ type: "public-key", id: toBytes(id) })) } }));
  const values = await ask({ title: "Как назвать ключ", text: "По имени ты узнаешь его в списке.", fields: [{ name: "title", title: "Имя",
    value: "Этот ПК" }] });
  await api("passkey_add_finish", { title: values?.title || "", answer: { id: credential.id,
    client: toText(credential.response.clientDataJSON),
    attestation: toText(credential.response.attestationObject) } });
  toast("Ключ добавлен: теперь можно входить без кода");
  changed();
}

// ---------------------------------------------------------------- «this is me» before a dangerous change

function askConfirm(ways) {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
    const byKey = ways.includes("passkey") && hasKeys();
    window_.innerHTML = html`<form class="confirmme"><header><h2>Подтверди, что это ты</h2><button type="button" class="icon ghost"
      data-close
      aria-label="Закрыть">${icon("close")}</button></header><p>Эта настройка меняет безопасность.</p>
      ${ways.includes("digits") ? html`<label class="fieldline"><span>Код из приложения или запасной код</span><input name="answer"
        autocomplete="one-time-code"
        required></label><button class="primary">Подтвердить</button>` : ""}
      ${byKey ? html`<button type="button" class="${ways.includes("digits") ? "ghost" : "primary"}" data-key>${icon("lock", 16)} Ключ
        устройства</button>` : ""}
      <p class="bad" role="alert"></p></form>`.text;
    document.body.append(window_);
    let isDone = false;
    const run = async action => {
      try {
        await action();
        isDone = true;
        window_.close();
      } catch (error) {
        window_.querySelector("[role=alert]").textContent = error.message;
      }
    };
    window_.querySelector("form").addEventListener("submit", event => {
      event.preventDefault();
      run(() => api("confirm_me", { answer: event.target.elements.answer.value }));
    });
    window_.querySelector("[data-key]")?.addEventListener("click", () => run(() => answerWithKey("confirm")));
    window_.querySelector("[data-close]").addEventListener("click", () => window_.close());
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(isDone);
    });
    window_.showModal();
  });
}

const CANCELLED = "Не сохранено: ты не подтвердил, что это ты";

// An operation that may ask «is it you?»: asks, then does what was wanted.
export async function secure(operation, body = {}) {
  try {
    return await api(operation, body);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 428) {
      throw error;
    }
    if (!await askConfirm(error.data.confirm)) {
      throw new Error(CANCELLED, { cause: error });
    }
    return api(operation, body);
  }
}

// Leaving closes the sign-in on the server too: a copied token of a closed page opens nothing.
export async function signOut() {
  try {
    const { sessions } = await api("sessions");
    const current = sessions.find(session => session.is_current);
    if (current) {
      await api("session_close", { id: current.id });
    }
  } catch {
    // Without the network the person still leaves this browser.
  }
  token.clear();
  location.reload();
}

// ---------------------------------------------------------------- secrets that are shown once

const codeList = codes => html`<div class="codelist">${codes.map(code => html`<code>${code}</code>`)}</div>`;

function showCodes(title, text, codes) {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
    window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2></header><p>${text}</p>${codeList(codes)}
      <footer><button type="button" class="ghost" data-save>Скачать</button><button class="primary">Я
        сохранил</button></footer></form>`.text;
    window_.querySelector("[data-save]").addEventListener("click", () => saveFile("коды студии.txt",
      `${title}\r\n${codes.join("\r\n")}\r\n`, "text/plain"));
    // Escape would throw away codes nobody has written down.
    window_.addEventListener("cancel", event => event.preventDefault());
    window_.addEventListener("close", () => {
      window_.remove();
      resolve();
    });
    document.body.append(window_);
    window_.showModal();
  });
}

export function showSecret(title, text, value) {
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button class="icon ghost"
    aria-label="Закрыть">${icon("close")}</button></header><p>${text}</p>
    <input readonly value="${value}" class="secret" aria-label="${title}"><footer><button type="button" class="primary"
      data-copy>Скопировать</button></footer></form>`.text;
  window_.querySelector("[data-copy]").addEventListener("click", async () => {
    window_.querySelector(".secret").select();
    await navigator.clipboard.writeText(value);
    toast("Скопировано");
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

const setupPicture = ({ secret, address }) => html`<div class="setup">${raw(qrPicture(address))}<div class="stack"><p>1. Открой приложение с
  кодами (Google Authenticator, 1Password, Aegis) и
  сними этот рисунок.</p><p class="muted">Не снимается? Введи ключ руками:</p><code
    class="keytext">${secret.match(/.{4}/g).join(" ")}</code></div></div>`;

const SPARE_TEXT = "Телефон потерялся: один такой код заменит код из приложения. Каждый работает один раз. Второй раз их не увидеть.";

async function turnOnSecond() {
  const start = await secure("second_start");
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form><header><h2>Второй шаг входа</h2><button type="button" class="icon ghost" data-close
    aria-label="Закрыть">${icon("close")}</button></header>
    ${setupPicture(start)}<label class="fieldline"><span>2. Введи 6 цифр, которые показало приложение</span><input name="answer"
      inputmode="numeric"
    autocomplete="one-time-code" required></label><p class="bad" role="alert"></p><footer><button
      class="primary">Включить</button></footer></form>`.text;
  document.body.append(window_);
  window_.querySelector("[data-close]").addEventListener("click", () => window_.close());
  window_.addEventListener("close", () => window_.remove());
  window_.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    try {
      const { codes } = await api("second_finish", { answer: event.target.elements.answer.value });
      window_.close();
      await showCodes("Запасные коды", SPARE_TEXT, codes);
      changed();
    } catch (error) {
      window_.querySelector("[role=alert]").textContent = error.message;
    }
  });
  window_.showModal();
}

// ---------------------------------------------------------------- the way in, before the tracker opens

let place = null;
let onEntered = null;
const draw = markup => {
  place.innerHTML = html`<div class="login">${markup}</div>`.text;
  place.querySelector("input")?.focus();
};

// An error stays on the same screen: a wrong digit must not throw the person back to the start.
function bindForm(run) {
  const form = place.querySelector("form");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    event.stopPropagation();
    const button = form.querySelector(".primary");
    button.disabled = true;
    try {
      await run(form.elements);
    } catch (error) {
      form.querySelector("[role=alert]").textContent = error.message;
    }
    button.disabled = false;
  });
}

const again = html`<p><button type="button" class="ghost" data-again>Начать вход сначала</button></p>`;
const bindAgain = () => place.querySelector("[data-again]")?.addEventListener("click", () => location.reload());

async function takeAnswer(answer) {
  if (answer.token) {
    token.set(answer.token);
    history.replaceState(null, "", location.hash.startsWith("#/invite/") ? "#/my" : location.href);
    await onEntered();
  } else if (answer.setup) {
    await showSetup(answer.ticket);
  } else {
    showSecond(answer);
  }
}

function showSecond({ ticket, second }) {
  const byKey = second.includes("passkey") && hasKeys();
  draw(html`<h1>Второй шаг</h1>${second.includes("digits") ? html`<p>Введи код из приложения. Нет телефона: введи запасной код.</p><form
    class="stack" data-form="second">
    <input name="answer" autocomplete="one-time-code" required placeholder="6 цифр" aria-label="Код из приложения"><button
      class="primary">Войти</button><label class="flag"><input type="checkbox" name="trust"> Больше не спрашивать на этом устройстве, если
      владелец это разрешил</label>
    <p class="bad" role="alert"></p></form>` : html`<p>Подтверди вход ключом устройства.</p><p class="bad" role="alert"></p>`}
    ${byKey ? html`<button type="button" class="${second.includes("digits") ? "ghost" : "primary"}" data-key>${icon("lock", 16)} Ключ
      устройства</button>` : ""}
    ${byKey || second.includes("digits") ? "" : html`<p>В этом браузере нет твоего ключа. Открой трекер там, где ты его
      добавил.</p>`}${again}`);
  bindAgain();
  if (second.includes("digits")) {
    bindForm(async ({ answer, trust }) => {
      const answered = await api("login_second", { ticket, answer: answer.value, trust: trust.checked });
      if (answered.trust) {
        localStorage.setItem(TRUST_KEY, answered.trust);
      }
      return takeAnswer(answered);
    });
  }
  bindKey("second", { ticket });
}

function bindKey(purpose, given = {}) {
  place.querySelector("[data-key]")?.addEventListener("click", async () => {
    try {
      await takeAnswer(await answerWithKey(purpose, given));
    } catch (error) {
      place.querySelector("[role=alert]").textContent = error.message;
    }
  });
}

async function showSetup(ticket) {
  const start = await api("second_start", { ticket });
  draw(html`<h1>Нужен второй шаг</h1><p>Владелец студии попросил всех входить в два шага. Настрой его один раз.</p>${setupPicture(start)}
    <form class="stack" data-form="setup"><label class="fieldline"><span>2. Введи 6 цифр, которые показало приложение</span><input
      name="answer" inputmode="numeric"
    autocomplete="one-time-code" required></label><button class="primary">Включить и войти</button><p class="bad"
      role="alert"></p></form>${again}`);
  place.firstElementChild.classList.add("widelogin");
  bindAgain();
  bindForm(async ({ answer }) => {
    const { codes, ...entered } = await api("second_finish", { ticket, answer: answer.value });
    await showCodes("Запасные коды", SPARE_TEXT, codes);
    await takeAnswer(entered);
  });
}

function showInvite(secret) {
  draw(html`<h1>Тебя позвали в студию</h1><p>Ссылка работает один раз. Как тебя зовут?</p><form class="stack" data-form="invite"><input
    name="name" class="plain" maxlength="60"
    autocomplete="name" placeholder="Имя" aria-label="Имя"><button class="primary">Войти</button><p class="bad" role="alert"></p></form>`);
  bindForm(async ({ name }) => takeAnswer(await api("invite_open", { secret, name: name.value, device: deviceId() })));
}

function showEmergency() {
  draw(html`<h1>Аварийный вход</h1><p>Только для владельца, когда обычный вход закрыт. Вход будет на один час.</p><form class="stack"
    data-form="emergency">
    <input name="person" class="plain" required placeholder="Твоё имя в трекере" aria-label="Имя" autocomplete="username"><input
      name="answer" class="plain" required
    placeholder="Аварийный код" aria-label="Аварийный код" autocomplete="off"><button class="primary">Войти</button><p class="bad"
      role="alert"></p></form>${again}`);
  bindAgain();
  bindForm(async ({ person, answer }) => takeAnswer(await api("login_emergency", { person: person.value.trim(), answer: answer.value,
    device: deviceId() })));
}

function showPassword() {
  draw(html`<h1>Вход паролем</h1><form class="stack" data-form="password"><input name="person" class="plain" required
        placeholder="Твой ник" aria-label="Ник"
    autocomplete="username"><input name="password" type="password" class="plain" required placeholder="Пароль" aria-label="Пароль"
    autocomplete="current-password"><button class="primary">Войти</button><p class="bad" role="alert"></p></form><p class="muted">Забыл
      пароль? Войди кодом от Мурки и
    поставь новый: «Мой вход».</p>${again}`);
  bindAgain();
  bindForm(async ({ person, password }) => takeAnswer(await api("login_password", { name: person.value, password: password.value.trim(),
    device: deviceId() })));
}

// What stands on the first screen under the code of Мурка.
export function moreWays() {
  return html`<div class="ways">${hasKeys() ? html`<button type="button" class="ghost" data-key>${icon("lock", 16)} Войти ключом
    устройства</button>` : ""}<span id="passwordWay"></span><span id="companyWays"></span>
    <button type="button" class="link" data-emergency>Аварийный вход владельца</button></div>`;
}

export async function bindWays() {
  bindKey("enter");
  place.querySelector("[data-emergency]")?.addEventListener("click", showEmergency);
  const { company, company_only: companyOnly, passwords } = await api("login_ways").catch(() => ({ company: [] }));
  const passwordWay = place.querySelector("#passwordWay");
  if (passwordWay && passwords) {
    passwordWay.innerHTML = html`<button type="button" class="ghost" data-password>Войти паролем</button>`.text;
    passwordWay.firstElementChild.addEventListener("click", showPassword);
  }
  const box = place.querySelector("#companyWays");
  if (box && company.length) {
    box.innerHTML = company.map(entry => html`<button type="button" class="${companyOnly ? "primary"
      : "ghost"}" data-company="${entry.id}">${entry.title}</button>`.text).join("");
    box.querySelectorAll("[data-company]").forEach(button => button.addEventListener("click", async () => {
      try {
        await goToCompany(button.dataset.company);
      } catch (error) {
        place.querySelector("[role=alert]").textContent = error.message;
      }
    }));
  }
}

// The secret of this tab goes along with the question, so an answer cannot be finished in another browser.
async function goToCompany(provider, link = false) {
  const browser = crypto.randomUUID() + crypto.randomUUID();
  const { address } = await (link ? secure : api)("company_start", { provider, browser, link });
  sessionStorage.setItem(COMPANY_KEY, JSON.stringify({ browser, hash: link ? "#/account" : location.hash }));
  location.href = address;
}

async function finishCompany() {
  const search = new URLSearchParams(location.search);
  const kept = JSON.parse(sessionStorage.getItem(COMPANY_KEY) || "null");
  if (!kept || !search.get("state")) {
    return null;
  }
  sessionStorage.removeItem(COMPANY_KEY);
  // The code leaves the address line at once: neither history nor a copied link keeps it.
  history.replaceState(null, "", `${location.pathname}${kept.hash || ""}`);
  if (!search.get("code")) {
    throw new Error("Система компании не пустила или вход отменили. Попробуй ещё раз");
  }
  return api("company_finish", { state: search.get("state"), answer: search.get("code"), browser: kept.browser, device: deviceId(),
    ...(search.get("iss") ? { issuer: search.get("iss") } : {}) });
}

// app.js calls this before anything else. true = the way in is taken over by this file (invitation, return from a company).
export async function openWayIn(app, { entered, showLogin }) {
  place = app;
  onEntered = entered;
  const [, invite] = location.hash.match(/^#\/invite\/([0-9a-f]{20,})$/) || [];
  if (invite) {
    if (token.get()) {
      history.replaceState(null, "", "#/my");
      toast("Ты уже вошёл. Приглашение осталось неиспользованным");
      return false;
    }
    showInvite(invite);
    return true;
  }
  try {
    const answer = await finishCompany();
    if (answer && !answer.linked) {
      await takeAnswer(answer);
      return true;
    }
    if (answer) {
      toast("Вход компании привязан");
    }
  } catch (error) {
    if (token.get()) {
      toast(error.message, { bad: true });
      return false;
    }
    showLogin(error.message);
    return true;
  }
  return false;
}

export const loginWithCode = async code => takeAnswer(await api("login", { code, device: deviceId() }));

// ---------------------------------------------------------------- «Мой вход»

const partLink = (part, name, title, chosen) => html`<a class="chipbutton ${part === chosen ? "on" : ""}" href="#/account${part
  ? `?part=${part}` : ""}">${icon(name, 16)} ${title}</a>`;

export async function loadAccount() {
  const [account, ways, push] = await Promise.all([api("account"), api("login_ways").catch(() => ({ company: [] })),
    notifications.state().catch(() => "missing")]);
  return { ...account, company: ways.company, push };
}

function secondBlock({ factors, rules, me }) {
  const isRequired = rules.second_required === "everybody" || (rules.second_required === "guests" && me.role === "guest");
  return html`<section class="panelbox"><h3>Второй шаг входа ${factors.application ? html`<span class="goodmark">включён</span>` : ""}</h3>
    <p class="muted">После кода от Мурки трекер спросит ещё и код из приложения на телефоне. Чужой с твоим Telegram не войдёт.</p>
    ${factors.application ? html`<div class="inline"><button type="button" class="ghost" data-act="second-codes">Новые запасные коды
      (осталось ${factors.spare})</button>
      <button type="button" class="ghost" data-act="second-on">Сменить телефон</button>${isRequired && !factors.passkeys
        ? html`<span class="muted">Владелец требует второй шаг</span>`
      : html`<button type="button" class="ghost danger" data-act="second-off">Выключить</button>`}</div>`
    : html`<button type="button" class="primary" data-act="second-on">Включить</button>`}</section>`;
}

function keysBlock({ passkeys }) {
  return html`<section class="panelbox"><h3>Ключи устройств</h3><p class="muted">Вход пальцем, лицом или PIN этого устройства, без кода от
    Мурки.</p>
    ${passkeys.map(key => html`<div class="linkline"><span class="grow"><b>${key.title}</b> <span class="muted">${key.last_used
      ? `входил ${ago(key.last_used)}` : "ещё не входил"}</span></span>
      <button type="button" class="ghost small" data-act="key-rename" data-id="${key.id}" data-title="${key.title}">Имя</button>
      <button type="button" class="ghost small danger" data-act="key-remove" data-id="${key.id}"
        data-title="${key.title}">Убрать</button></div>`)}
    ${hasKeys() ? html`<button type="button" class="${passkeys.length ? "ghost" : "primary"}" data-act="key-add">${icon("plus",
      16)} Добавить ключ</button>`
    : html`<p class="muted">Этот браузер не умеет ключи устройств.</p>`}</section>`;
}

export const sessionLine = (session, person = "") => html`<div class="linkline"><span class="grow"><b>${session.device}</b>${session.country
  ? `, ${session.country}` : ""}
  ${session.is_current ? html`<span class="goodmark">этот вход</span>` : ""}<br><span class="muted"
    title="${fullTime(session.created)}">${session.method ? `${session.method}, ` : ""}
  ${ago(session.last_used || session.created)}${session.ends ? `, до ${shortDate(isoDate(new Date(session.ends)))}` : ""}</span></span>
  ${session.is_current ? "" : html`<button type="button" class="ghost small" data-act="session-close" data-id="${session.id}"
    data-person="${person}">Завершить</button>`}</div>`;

function placesBlock({ sessions }) {
  return html`<section class="panelbox"><h3>Где я вошёл</h3><p class="muted">Документы и доски узнают о закрытом входе за
    минуту.</p>${sessions.map(session => sessionLine(session))}
    <div class="inline">${sessions.length > 1 ? html`<button type="button" class="ghost" data-act="sessions-close">Завершить все, кроме
      этого</button>` : ""}
    <button type="button" class="ghost" data-act="logout">Выйти здесь</button></div></section>`;
}

const PUSH_TEXT = { on: "Приходят в этот браузер.", off: "Важное придёт, даже когда трекер закрыт.",
  blocked: "Браузер запретил уведомления: разреши их рядом с адресом страницы.",
  missing: "Этот браузер не умеет уведомления." };

function safetyPart(extra, boxes) {
  const linked = extra.links.map(link => link.provider);
  return html`${secondBlock(extra)}${keysBlock(extra)}${placesBlock(extra)}
    ${extra.company.length ? html`<section class="panelbox"><h3>Вход компании</h3>${extra.company.map(entry => html`<div
      class="linkline"><span class="grow">${entry.title}</span>
      ${linked.includes(entry.id) ? html`<button type="button" class="ghost small" data-act="company-unlink"
        data-id="${entry.id}">Отвязать</button>`
      : html`<button type="button" class="ghost small" data-act="company-link"
      data-id="${entry.id}">Привязать</button>`}</div>`)}</section>` : ""}
    ${isGuest() ? "" : html`<section class="panelbox"><h3>Уведомления</h3><p class="muted">${PUSH_TEXT[extra.push]}</p>${["on",
      "off"].includes(extra.push)
      ? html`<button type="button" class="ghost" data-act="push-turn" data-state="${extra.push}">${extra.push === "on" ? "Выключить"
      : "Включить"}</button>` : ""}</section>`}
    ${boxes}<section class="panelbox"><h3>Удалить учётную запись</h3><p class="muted">Можно передумать ${plural(extra.rules.delete_days,
      "день",
      "дня", "дней")}. Потом исчезнет всё о тебе, кроме имени под
      тем, что ты написал.</p><button type="button" class="ghost danger" data-act="account-delete">Удалить</button></section>`;
}

const fieldInput = (field, value) => (field.type === "choice" ? html`<select name="field.${field.id}">${["", ...field.options].map(name =>
  option(name, name || "не выбрано", value || ""))}</select>`
  : field.type === "person" ? html`<select name="field.${field.id}">${[["", "никто"], ...state.start.people.filter(person =>
  person.active).map(person => [person.id, person.name])]
    .map(([id, name]) => option(id, name, value || ""))}</select>`
    : html`<input name="field.${field.id}" type="${{ date: "date", link: "url" }[field.type] || "text"}" value="${value
    || ""}" maxlength="500">`);

export function cardForm(card, fields, mayAll) {
  const hours = card.hours || { days: [1, 2, 3, 4, 5], from: "", to: "" };
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return html`<form data-form="card" data-id="${card.person}" class="stack"><label class="fieldline"><span>Имя</span><input name="name"
    required maxlength="60" value="${card.name}"></label>
    <label class="fieldline"><span>Чем занимаюсь</span><textarea name="about" rows="2" maxlength="1000">${card.about}</textarea></label>
    <div class="two"><label class="fieldline"><span>Часовой пояс</span><input name="zone" list="zones" value="${card.time_zone}"
      placeholder="${Intl.DateTimeFormat().resolvedOptions().timeZone}"><datalist id="zones">${zones.map(zone => html`<option
        value="${zone}"></option>`)}</datalist></label>
      <div class="fieldline"><span>Рабочие часы</span><div class="hours"><input type="time" name="from" value="${hours.from}"
        aria-label="С"><input type="time" name="to" value="${hours.to}"
        aria-label="До"></div></div></div>
    <div class="weekdays" role="group" aria-label="Рабочие дни">${WEEKDAYS.map((name, index) => html`<label><input type="checkbox"
      name="day" value="${index + 1}"
      ${hours.days.includes(index + 1) ? raw("checked") : ""}><span>${name}</span></label>`)}</div>
    ${fields.filter(field => field.editor === "self" || mayAll).map(field => html`<label
      class="fieldline"><span>${field.title}</span>${fieldInput(field, card.fields[field.id])}</label>`)}
    <button class="primary">Сохранить</button></form>`;
}

export function awayBlock(card) {
  return html`<h3>Когда меня не будет</h3>${card.away.map(period => html`<div class="linkline"><span
    class="grow">${shortDate(period.start_date)} – ${shortDate(period.end_date)}
      <span class="muted">${period.note}${period.stand_in ? `, вместо меня ${nameOf(period.stand_in)}` : ""}</span></span><button
        type="button" class="ghost small" data-act="away-add" data-person="${card.person}" data-id="${period.id}" data-from="${period.start_date}" data-to="${period.end_date}" data-note="${period.note}"
        data-stand="${period.stand_in || ""}">Изменить</button><button type="button" class="ghost small" data-act="away-remove"
      data-id="${period.id}" data-person="${card.person}">Убрать</button></div>`)}
    <button type="button" class="ghost" data-act="away-add" data-person="${card.person}">${icon("plus", 16)} Добавить период</button>`;
}

const nameOf = id => state.start.people.find(person => person.id === id)?.name || id;

function cardPart({ card, fields, rights }) {
  return html`<section class="panelbox"><div class="face"><span class="photo" data-photo="${card.photo ? card.person
    : ""}">${[...card.name][0]}</span><div class="stack">
    <button type="button" class="ghost" data-act="photo-pick" data-person="${card.person}">Выбрать фото</button>${card.photo
      ? html`<button type="button" class="ghost small" data-act="photo-remove" data-person="${card.person}">Убрать фото</button>`
      : ""}</div></div>
    ${cardForm(card, fields, rights.includes("directory"))}</section><section class="panelbox">${awayBlock(card)}</section>`;
}

// `more`: the parts other files add: {boxes: markup in «Безопасность», parts: [[name, icon, title, markup]]}.
export function accountView(extra, part = "", { boxes = "", parts = [] } = {}) {
  setTimeout(showFaces);
  const { me } = extra;
  return html`<div class="overview account">${me.delete_at ? html`<section class="panelbox warning"><h3>Учётная запись исчезнет
    ${shortDate(isoDate(new Date(me.delete_at)))}</h3>
      <button type="button" class="primary" data-act="account-keep">Передумал, оставить</button></section>` : ""}
    ${extra.card ? html`<div class="filters flat">${partLink("", "lock", "Безопасность", part)}${partLink("card", "mine", "Карточка",
      part)}${parts.map(([name, sign, title]) => partLink(name, sign, title, part))}</div>` : ""}
    ${me.expires ? html`<p class="muted">Доступ открыт до ${shortDate(isoDate(new Date(me.expires)))}.</p>` : ""}
    ${part === "card" && extra.card ? cardPart(extra) : parts.find(([name]) => name === part)?.[3] || safetyPart(extra, boxes)}</div>`;
}

// The card of a record for a guest: to read and to comment. The server refuses the rest anyway; here it is simply not offered.
const GUEST_BUTTONS = "[data-card=hide], [data-card=print], [data-card=copy], [data-download], [data-card^=comment],"
  + " [data-cardform=comment] *";

export function keepReading(layer) {
  if (!isGuest()) {
    return;
  }
  layer.querySelectorAll("button, select, input, textarea").forEach(control => {
    if (!control.matches(GUEST_BUTTONS)) {
      control.disabled = true;
      control.hidden = control.tagName === "BUTTON";
    }
  });
}

// ---------------------------------------------------------------- photos

const faces = new Map();

export async function showFaces() {
  const wanted = [...document.querySelectorAll("[data-photo]:not([data-photo=\"\"])")];
  const missing = [...new Set(wanted.map(box => box.dataset.photo))].filter(person => !faces.has(person));
  for (let start = 0; start < missing.length; start += 30) {
    const { photos } = await api("photos", { people: missing.slice(start, start + 30) }).catch(() => ({ photos: [] }));
    photos.forEach(photo => faces.set(photo.person, `data:${photo.type};base64,${photo.data}`));
  }
  wanted.filter(box => faces.has(box.dataset.photo) && !box.querySelector("img")).forEach(box =>
    box.replaceChildren(Object.assign(new Image(), { src: faces.get(box.dataset.photo), alt: "" })));
}

// The picture is made small here: the place where it was taken, written inside a photo of a phone, does not get out.
async function smallPhoto(file) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Не открывается как картинка. Попробуй JPEG или PNG");
  });
  const side = Math.min(picture.width, picture.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: PHOTO_SIZE, height: PHOTO_SIZE });
  canvas.getContext("2d").drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, PHOTO_SIZE,
    PHOTO_SIZE);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

function pickPhoto({ person }) {
  const picker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
  picker.addEventListener("change", () => attempt(async () => {
    await api("photo_set", { person, type: "image/jpeg", data: await smallPhoto(picker.files[0]) });
    faces.delete(person);
    changed();
  }));
  picker.click();
}

// ---------------------------------------------------------------- actions of the page

const askSure = (title, text, button) => ask({ title, text, button, danger: true });
const thenChanged = run => async (...given) => {
  if (await run(...given) !== false) {
    changed();
  }
};

export const ACCOUNT_ACTIONS = {
  "second-on": () => turnOnSecond(),
  "second-off": thenChanged(async () => await askSure("Выключить второй шаг?", "Войти сможет каждый, у кого есть твой Telegram.",
    "Выключить") ? secure("second_off") : false),
  "second-codes": thenChanged(async () => showCodes("Новые запасные коды", `${SPARE_TEXT} Прежние больше не работают.`,
    (await secure("spare_codes")).codes)),
  "key-add": () => addKey(),
  "key-rename": thenChanged(async ({ id, title }) => {
    const values = await ask({ title: "Имя ключа", fields: [{ name: "title", title: "Имя", value: title, required: true }] });
    return values ? api("passkey_rename", { key: id, title: values.title }) : false;
  }),
  "key-remove": thenChanged(async ({ id, title }) => await askSure(`Убрать ключ «${title}»?`, "Войти им больше не получится.", "Убрать")
    ? secure("passkey_remove", { key: id }) : false),
  "session-close": thenChanged(({ id, person }) => api("session_close", { id, ...(person ? { person } : {}) })),
  "sessions-close": thenChanged(async () => toast(`Завершено входов: ${(await api("sessions_close")).closed}`)),
  "signin-mine": thenChanged(({ id }) => api("inbox_seen", { ids: [Number(id)] })),
  async "signin-deny"({ session }) {
    if (!await askSure("Это был не ты?",
      "Тот вход закроется, и ключи, которые с него добавили, исчезнут. Остальные входы тоже лучше закрыть.", "Закрыть чужой вход")) {
      return;
    }
    const { passkeys_removed: removed } = await api("session_deny", { id: session });
    await api("sessions_close");
    toast(`Чужой вход закрыт${removed ? `, убрано ключей: ${removed}` : ""}. Включи второй шаг, чтобы это не повторилось`);
    location.hash = "#/account";
  },
  "company-link": ({ id }) => goToCompany(id, true),
  "company-unlink": thenChanged(({ id }) => secure("company_unlink", { provider: id })),
  "push-turn": thenChanged(({ state: now }) => (now === "on" ? notifications.turnOff(api) : notifications.turnOn(api))),
  "account-delete": thenChanged(async () => await askSure("Удалить учётную запись?",
    "Все другие входы закроются сразу, ключи погаснут. Пока идут дни на раздумье, можно войти и передумать. "
      + "Записи и страницы документов останутся под твоим именем, закрытые откроет владелец.", "Удалить")
    ? secure("account_delete") : false),
  "account-keep": thenChanged(() => api("account_keep")),
  "photo-pick": pickPhoto,
  "photo-remove": thenChanged(async ({ person }) => {
    faces.delete(person);
    await api("photo_set", { person });
  }),
  "away-add": thenChanged(async ({ person, id, from = "", to = "", note = "отпуск", stand = "" }) => {
    const others = state.start.people.filter(entry => entry.active && entry.id !== person).map(entry => [entry.id, entry.name]);
    const values = await ask({ title: "Когда не будет", fields: [{ name: "start_date", title: "С", type: "date", required: true, value: from },
      { name: "end_date", title: "По", type: "date", required: true, value: to },
      { name: "note", title: "Почему", value: note }, { name: "stand_in", title: "Кто вместо", value: stand, options: [["", "Никто"],
        ...others] }] });
    return values ? api("away_add", { person, ...values, ...(id ? { id: Number(id) } : {}) }) : false;
  }),
  "away-remove": thenChanged(({ id, person }) => api("away_remove", { id: Number(id), person })),
};

export const ACCOUNT_FORMS = {
  async card(form) {
    const data = new FormData(form);
    const [from, to] = [data.get("from"), data.get("to")];
    const fields = Object.fromEntries([...data].filter(([name]) => name.startsWith("field.")).map(([name, value]) => [name.slice(6),
      value]));
    await api("profile_set", { person: form.dataset.id, name: data.get("name"), about: data.get("about"),
      time_zone: data.get("zone").trim(), fields,
      hours: from && to ? { days: data.getAll("day").map(Number), from, to } : null });
    toast("Карточка сохранена");
    form.closest("dialog")?.close();
    changed();
  },
};
