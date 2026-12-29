// Signing in on the page of the boards (catalogue "login-code", "register", "login-remember", "login-2fa-trusted"). The accounts are those of
// the tracker: the code goes to it, the key it gives is the common one of all services. The page keeps the names of the last sign-ins only.
import { call, hasService } from "./api.mjs";
import { element, field, formDialog, iconButton, toast } from "./dom.mjs";
import { button, guarded } from "./page_parts.mjs";

const TOKEN_KEY = "studio_token";
const DEVICE_KEY = "studio_device";
const TRUST_KEY = "studio_trust";
const LAST_KEY = "studio_last_ways";
const LAST_KEPT = 3;
const ask = (operation, given = {}) => call(operation, given, { service: "tracker" });

// The same number of the browser as in the tracker (tracker/account.js): «number|mark» after «больше не спрашивать».
function deviceId() {
  const known = localStorage.getItem(DEVICE_KEY) || crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, known);
  const trust = localStorage.getItem(TRUST_KEY);
  return trust ? `${known}|${trust}` : known;
}

export function lastWays() {
  try {
    const kept = JSON.parse(localStorage.getItem(LAST_KEY) || "[]");
    return Array.isArray(kept) ? kept.filter(entry => typeof entry?.name === "string").slice(0, LAST_KEPT) : [];
  } catch {
    return [];
  }
}

const keepWays = list => localStorage.setItem(LAST_KEY, JSON.stringify(list.slice(0, LAST_KEPT)));

async function finish(answer, way) {
  if (answer.trust) {
    localStorage.setItem(TRUST_KEY, answer.trust);
  }
  localStorage.setItem(TOKEN_KEY, answer.token);
  const name = answer.person?.name || answer.name || (await ask("start").catch(() => ({}))).me?.name || way.mail || "Участник";
  keepWays([{ name, ...way }, ...lastWays().filter(entry => entry.name !== name)]);
  // The start screen stands under other parts of the page as well: it is drawn anew from the beginning.
  window.dispatchEvent(new Event("hashchange"));
}

const digits = (name, words, more = {}) => element("input", { name, inputmode: "numeric", autocomplete: "one-time-code", required: true,
  placeholder: words, maxlength: 20, ...more });

function form(fields, action, submit) {
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const send = element("button", { type: "submit", class: "primary" }, action);
  const node = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    send.disabled = true;
    problem.hidden = true;
    try {
      await submit(Object.fromEntries(new FormData(node)));
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
    send.disabled = false;
  } }, fields, problem, send);
  return node;
}

export function entryDoor() {
  if (!hasService("tracker")) {
    return [];
  }
  const box = element("section", { class: "entrydoor stack", "data-part": "entry" });
  const show = (...nodes) => {
    box.replaceChildren(...nodes);
    box.querySelector("input")?.focus({ preventScroll: true });
  };
  const back = () => button("Другой способ", "entry-back", start);

  // -> what the first step answered: a key, a wish for a name, a ticket for the second step.
  async function goOn(answer, way, repeat) {
    if (answer.token) {
      await finish(answer, way);
    } else if (answer.needs === "name") {
      show(form([field("Как вас зовут", element("input", { name: "name", required: true, maxlength: 60, autocomplete: "name" }))],
        "Создать профиль",
        async ({ name }) => goOn(await repeat(name), way, repeat)));
    } else if (answer.setup) {
      show(element("p", {}, "В студии нужен второй шаг, а у вас его ещё нет. Настройте его один раз в трекере."),
        element("a", { class: "primary", href: "../tracker/" }, "Открыть трекер"), back());
    } else if (answer.ticket && !answer.second?.includes("digits")) {
      show(element("p", {}, "Второй шаг у вас ключом устройства, он работает на странице трекера."),
        element("a", { class: "primary", href: "../tracker/" }, "Открыть трекер"), back());
    } else if (answer.ticket) {
      const trust = element("input", { type: "checkbox", name: "trust" });
      show(form([field("Код из приложения или запасной код", digits("answer", "000000", { inputmode: "text" })),
        element("label", { class: "check" }, trust,
          element("span", {}, "Больше не спрашивать на этом устройстве, если владелец это разрешил"))],
      "Войти",
      async ({ answer: code }) => finish(await ask("login_second", { ticket: answer.ticket, answer: code, trust: trust.checked }), way)),
        back());
    } else {
      throw new Error("Вход не закончился. Попробуйте через трекер");
    }
  }

  function byMail(known = "") {
    show(form([field("Почта", element("input", { name: "mail", type: "email", required: true, autocomplete: "email", value: known }))],
      "Прислать код", async ({ mail }) => {
        await ask("mail_code", { mail });
        const enter = (code, name) => ask("mail_login", { mail, answer: code, device: deviceId(), ...(name ? { name } : {}) });
        show(element("p", { class: "muted" }, `Если с почтой ${mail} можно войти, на неё ушло письмо с кодом. Он живёт 10 минут.`),
          form([field("Код из письма", digits("code", "0000 0000"))], "Войти",
            async ({ code }) => goOn(await enter(code), { way: "mail", mail }, name => enter(code, name))),
          button("Прислать ещё раз", "entry-again", () => byMail(mail)), back());
      }), back());
  }

  function byCode() {
    show(element("p", { class: "muted" }, "Напишите Мурке в Telegram: /code. Она пришлёт 8 цифр."),
      form([field("Код от Мурки", digits("code", "0000 0000"))], "Войти",
        async ({ code }) => goOn(await ask("login", { code, device: deviceId() }), { way: "code" })), back());
  }

  const open = { mail: byMail, code: byCode };

  function start() {
    const known = lastWays();
    box.replaceChildren(...[known.length ? element("ul", { class: "rows lastways", "data-part": "last-ways" },
      known.map(entry => element("li", {},
      element("button", { type: "button", class: "row", "data-way": entry.way, onclick: () => (open[entry.way] || byCode)(entry.mail
        || "") },
        element("b", {}, entry.name), element("span", { class: "muted" }, entry.way === "mail" ? entry.mail : "код от Мурки")),
      iconButton("close", `Забыть: ${entry.name}`, () => {
        keepWays(lastWays().filter(other => other.name !== entry.name));
        start();
      }, { class: "tool small" })))) : null,
    element("div", { class: "actions" }, button("Код от Мурки", "entry-code", byCode),
      button("Код на почту", "entry-mail", () => byMail()))]
      .filter(Boolean));
  }
  start();
  return [box];
}

// The person works here: the tracker keeps the sign-in alive, and closes it when nobody does anything («Сам выходит после простоя»).
const TELL_MS = 2 * 60000;
export function keepSignedIn(isOn) {
  let told = Date.now();
  const tell = () => {
    if (isOn() && hasService("tracker") && Date.now() - told > TELL_MS) {
      told = Date.now();
      ask("still_here").catch(() => {});
    }
  };
  ["pointerdown", "keydown", "wheel"].forEach(name => window.addEventListener(name, tell, { passive: true, capture: true }));
}

// «Это я»: a change of safety asks for the second step once more. A device key is confirmed on the page of the tracker.
export async function secure(operation, given = {}) {
  try {
    return await ask(operation, given);
  } catch (error) {
    const ways = error.details?.confirm;
    if (error.status !== 428 || !ways) {
      throw error;
    }
    if (!ways.includes("digits")) {
      throw new Error("Подтвердите это в трекере: там стоит ключ устройства");
    }
    const isSure = await new Promise(resolve => {
      formDialog("Подтвердите, что это вы", [field("Код из приложения или запасной код", digits("answer", "000000",
        { inputmode: "text" }))], "Подтвердить", async ({ answer }) => {
        await ask("confirm_me", { answer });
        resolve(true);
      }, { onClose: () => resolve(false) });
    });
    if (!isSure) {
      throw new Error("Не подтверждено, ничего не изменилось");
    }
    return ask(operation, given);
  }
}

// The link of a letter: one press and no more letters of this kind, without a sign-in.
export function openNewsOff([, key], page) {
  page.showState("Не присылать такие письма?", "Письма о новостях студии больше не придут. Вернуть их можно в настройках профиля.",
    button("Не присылать", "news-off", guarded(async () => {
      await ask("news_mail_off", { key });
      page.showState("Готово", "Таких писем больше не будет.", page.toList());
    }), { class: "primary" }), page.toList());
  hasService("tracker") || toast("Трекер к доскам не подключён", { isBad: true });
}
