// «Программы и ключи» (spec WK-07): keys, programs and assistants that were let in, news that go outside, own code, tables that fill
// themselves, the
// description of commands. A key is shown once; everything else about it stays here for its keepers.
import { call, serviceAddress } from "./api.js";
import { emojiMenu, formDialog, line } from "./asks.js";
import { choosePlaces, dayOf, daysField, drawTable, LEVEL_WORDS, openDesk, part, pick, say, showSecret, tick } from "./deskparts.js";
import { openPagePick } from "./dialogs.js";
import { button, confirmDialog, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { pageLink } from "./pagelist.js";
import { soft } from "./screens.js";
import { drawSign } from "./signview.js";
import { copyText, state } from "./state.js";
import { drawSources } from "./datasources.js";
import { drawDocs } from "./apidocs.js";
import { drawScripts } from "./scriptdesk.js";

const KINDS = { key: "ключ", app: "программа", assistant: "помощник", incoming: "входящий адрес", keeper: "ключ управления" };
const act = work => async event => {
  try {
    await work(event);
  } catch (error) {
    say(error);
  }
};
const signOf = (entry, other) => make("span", { class: "desk-sign", "aria-hidden": "true" }, entry.icon ? drawSign(entry.icon) : other);
const placeWords = card => (card.isWide ? "всё, что открыто вам" : card.places.map(place => place.title).join(", "));

// ---------------- keys ----------------
export function signButton(start = "") {
  let value = start;
  const element = button(value || "Значок", event => emojiMenu(event.currentTarget, sign => {
    value = sign;
    element.querySelector("span").textContent = sign || "Значок";
  }, { canClear: true }), { class: "quiet", "aria-label": "Значок" });
  return { element, value: () => value };
}
function keyDialog({ title, words, kind, most, redraw, given = {}, known = null, onMade }) {
  const name = make("input", { "aria-label": "Имя", required: true, maxlength: 60, value: known?.title || given.title || "" });
  const sign = signButton(known?.icon);
  const level = pick("Что можно", LEVEL_WORDS, known?.level || given.level || "view");
  const places = choosePlaces(known?.isWide === false ? known.places : []);
  const days = daysField(known ? Math.max(1, Math.ceil((known.until - Date.now()) / 86400000)) : Math.min(90, most), most);
  formDialog(title, [soft(words), line("Для чего", name),
    make("div", { class: "form-line" }, make("span", { text: "Значок" }), sign.element), line("Что можно", level), places.element,
    days.element],
    known ? "Сохранить" : "Сделать", async () => {
      const card = { title: name.value.trim(), icon: sign.value(), level: level.value, places: places.value(),
        days: Number(days.input.value) };
      if (known) {
        await call("key_set", { id: known.id, ...card });
        toast("Ключ изменён");
      } else {
        const made = await call("key_make", { ...card, kind });
        onMade(made);
      }
      redraw();
    });
}
const showKey = made => showSecret("Ключ готов", made.key,
  "Скопируйте его сейчас: второй раз вики его не покажет, она хранит только отпечаток. В чат и в git ключ не кладут.",
  [make("code", { class: "command",
    text: `curl -H "Authorization: Bearer ${made.key.slice(0, 8)}…" -d "{}" ${serviceAddress()}/v1/key_me` })]);

function ownersDialog(card, redraw) {
  const add = pick("Позвать",
    { "": "Кого позвать…", ...Object.fromEntries(state.people.filter(person => person.role !== "guest")
    .map(person => [person.name, person.name])) }, "");
  const list = make("div", { class: "rows" },
    card.owners.map(owner => make("div", { class: "list-row" },
    make("div", {}, make("b", { text: owner.name }),
    owner.isHere ? null : make("small", { class: "is-late-word", text: "больше не в студии" })),
    card.owners.length > 1 ? button("Убрать", act(async () => {
      await call("key_owners", { id: card.id, remove: owner.name });
      opened.close();
      redraw();
    }), { class: "quiet small" }) : null)));
  const opened = formDialog(`Кто ведёт: ${card.title}`,
    [soft("Они продлевают, меняют и закрывают ключ. Работает он от имени того, кто его сделал."), list, add], "Позвать", async () => {
    if (add.value) {
      await call("key_owners", { id: card.id, add: add.value });
      redraw();
    }
  });
}

// The extension is not in the shop of the browser: it is taken here and put in by hand once.
const clipperPart = ({ most, redraw }) => part("Кнопка для браузера",
  "Сохраняет страницу сайта или выделенное место в вики. Ctrl+Shift+9 открывает поиск по вики поверх любой программы, пока браузер запущен. "
  + "Для Chrome, Edge, Яндекс Браузера.",
  make("ol", { class: "command-args" },
    ["Скачайте архив и распакуйте его в папку, которую не удалите.",
    "Откройте chrome://extensions, включите «Режим разработчика», нажмите «Загрузить распакованное» и выберите папку.",
    "Сделайте ключ для кнопки и вставьте его в настройках расширения."].map(text => make("li", { text }))),
  make("div", { class: "actions chips" },
    make("a", { class: "button-link", href: "clipper.zip", download: "wiki-clipper.zip", text: "Скачать кнопку",
    data: { role: "clipper-zip" } }),
    button("Ключ для кнопки",
      () => keyDialog({ title: "Ключ для кнопки браузера", words: "Ключ пишет от вашего имени туда, куда вы сохраняете.", kind: "key", most,
      redraw, given: { title: "Кнопка браузера", level: "edit" },
      onMade: showKey }), { class: "quiet", icon: "bookmark", data: { role: "clipper-key" } }),
    make("a", { class: "button-link", href: "newtab.zip", download: "wiki-newtab.zip", text: "Скачать новую вкладку",
      data: { role: "newtab-zip" } })),
  soft("Новая вкладка отдельно: она открывает вики в каждой новой вкладке, начало, последнюю страницу или поиск. На телефоне кнопка не "
    + "нужна: установите вики как приложение, и она появится в «Поделиться»."));

const keysShown = { all: false };
function keyRow(card, { redraw, most }) {
  const term = card.isOver ? "срок вышел" : card.until ? `до ${dayOf(card.until)}` : "без срока";
  const menu = event => openMenu(event.currentTarget, [
    { label: "Заменить новым", icon: "sync", role: "key-renew", note: "Старый работает ещё сутки", run: act(async () => {
      showKey(await call("key_renew", { id: card.id }));
      redraw();
    }) },
    { label: "Изменить", icon: "edit", role: "key-set",
      run: () => keyDialog({ title: `Ключ: ${card.title}`, words: "Сам ключ не меняется, новые права действуют сразу.", known: card, most,
      redraw }) },
    { label: "Кто ведёт", icon: "people", role: "key-owners", run: () => ownersDialog(card, redraw) },
  ].filter(entry => card.isMine && (card.kind !== "app" && card.kind !== "incoming" || !["key-renew"].includes(entry.role))),
    { label: card.title });
  const close = act(async () => {
    if (await confirmDialog("Отключить?", `«${card.title}» сразу перестанет работать.`, "Отключить", { danger: true })) {
      await call("key_close", { id: card.id });
      toast("Отключено");
      redraw();
    }
  });
  return make("div", { class: "list-row", data: { key: card.title } }, signOf(card, "🔑"),
    make("div", { class: "desk-words" }, make("b", { text: card.title }),
    make("small", { text: `${KINDS[card.kind]}, ${card.scopes?.length ? "права управления"
      : LEVEL_WORDS[card.level]}: ${placeWords(card)}` }),
    make("small", { class: card.isEnding || card.isOver || card.isOrphan ? "is-late-word" : null,
      text: [card.isOrphan ? "человек ушёл, ключ не работает: замените" : "", term,
      card.last_used ? `пользовались ${timeText(card.last_used)}` : "ещё не пользовались",
      keysShown.all ? card.person : ""].filter(Boolean).join(" · ") })),
        make("div", { class: "actions" }, card.isMine ? button("Изменить", menu, { class: "quiet small", data: { role: "key-menu" } })
        : null,
    button("Отключить", close, { class: "quiet small is-danger", data: { role: "key-close" } })));
}

async function drawKeys(box, redraw) {
  const answer = await call("keys", keysShown.all ? { all: true } : {});
  const most = answer.most_days;
  const reports = { reports: tick("Отчёты о людях и страницах", true), holds: tick("Заморозки", false),
    people: tick("Люди и ключи студии", false),
    export: tick("Выгрузка места", false) };
  const keeper = () => {
    const name = make("input", { "aria-label": "Имя", required: true, maxlength: 60 });
    const days = daysField(Math.min(90, most), most);
    formDialog("Ключ управления",
      [soft("Для программы, которая делает часть работы владельца. Она получит только отмеченное и ничего больше."), line("Для чего", name),
      ...Object.values(reports), days.element], "Сделать", async () => {
      showKey(await call("key_make",
        { title: name.value.trim(), kind: "keeper", days: Number(days.input.value),
        scopes: Object.keys(reports).filter(scope => reports[scope].input.checked) }));
      redraw();
    });
  };
  const openNew = (kind, title, words) => () => keyDialog({ title, words, kind, most, redraw, onMade: showKey });
  box.append(soft(`Ключ пускает программу в вики от вашего имени: не дальше ваших прав и только туда, куда вы разрешите. До `
    + `${answer.a_minute} вызовов в минуту.`), answer.mayMake
    ? make("div", { class: "actions chips" },
      button("Новый ключ", openNew("key", "Новый ключ", "Для своей программы или скрипта."),
      { class: "primary", icon: "plus", data: { role: "key-new" } }),
      button("Адрес для входящих", () => incomingDialog(redraw, most), { class: "quiet", icon: "link", data: { role: "incoming-new" } }),
        answer.mayAll ? button("Ключ управления", keeper, { class: "quiet", icon: "lock", data: { role: "keeper-new" } }) : null)
    : soft("Ключи делает владелец студии. Так решено в «Управлении»."),
  answer.mayAll ? tick("Показать ключи всей студии", keysShown.all, isOn => {
    keysShown.all = isOn;
    redraw();
  }, "keys-all") : "", make("div", { class: "rows" }, answer.keys.length ? answer.keys.map(card => keyRow(card, { redraw, most }))
    : soft("Ключей и подключений пока нет.")),
  answer.mayMake ? clipperPart({ most, redraw }) : "", answer.keys.filter(card => card.isMine).length > 1
    ? make("div", { class: "actions chips" }, button("Отключить все мои", act(async () => {
    if (await confirmDialog("Отключить все свои ключи?", "Все ваши программы и помощники сразу потеряют доступ.", "Отключить все",
      { danger: true })) {
      await call("key_close", { id: "all" });
      redraw();
    }
  }), { class: "quiet small is-danger", data: { role: "keys-close-all" } })) : "");
}

function incomingDialog(redraw, most) {
  const title = make("input", { "aria-label": "Откуда придёт", required: true, maxlength: 60, placeholder: "Форма на сайте" });
  const days = daysField(Math.min(365, most), most);
  const table = make("input", { "aria-label": "Имя таблицы", placeholder: "Первая на странице" });
  const target = {};
  const chosen = make("b", { text: "ещё не выбрано" });
  const tableLine = line("Таблица", table);
  tableLine.hidden = true;
  formDialog("Адрес для входящих", [soft("Чужая программа присылает сюда JSON, и вики делает из него строку таблицы или новую страницу."),
    line("Откуда придёт", title), make("div", { class: "form-line" }, make("span", { text: "Куда складывать" }), chosen,
    make("div", { class: "actions chips" }, button("В таблицу страницы", async () => {
      const page = await openPagePick("На какой странице таблица?");
      if (page) {
        Object.assign(target, { path: page.path, folder: undefined });
        chosen.textContent = `Таблица на странице «${page.title}»`;
        tableLine.hidden = false;
      }
    }, { class: "quiet small", icon: "table", data: { role: "incoming-table" } }), button("Новыми страницами в папку", async () => {
      const folder = await chooseFolder("В какую папку?");
      if (folder) {
        Object.assign(target, { folder, path: undefined });
        chosen.textContent = `Папка ${folder}`;
        tableLine.hidden = true;
      }
    }, { class: "quiet small", icon: "folder" }))), tableLine, days.element], "Сделать адрес", async () => {
    const made = await call("incoming_make",
      { title: title.value.trim(), days: Number(days.input.value),
      ...(target.path ? { path: target.path, ...(table.value ? { table: table.value.trim() } : {}) } : { folder: target.folder }) });
    const address = `${serviceAddress()}${made.address}`;
    showSecret("Адрес готов", address, "Адрес сам и есть ключ: кто его знает, тот присылает записи. Вики покажет его один раз.",
      [make("code", { class: "command", text: `curl -H "Content-Type: application/json" -d '{"Название":"Проба"}' <адрес>` })]);
    redraw();
  });
}

// ---------------- programs that may be let in ----------------
const APP_STATES = { own: "видна только вам", studio: "открыта студии", auto: "всем сразу, вход на 8 часов", closed: "закрыта" };
async function drawApps(box, redraw) {
  const find = make("input",
    { type: "search", "aria-label": "Найти программу", placeholder: "Имя программы", oninput: () => show().catch(say) });
  const list = make("div", { class: "rows" });
  const dialog = known => {
    const title = make("input", { "aria-label": "Имя программы", required: true, maxlength: 60, value: known?.title || "" });
    const about = make("input", { "aria-label": "Что она делает", maxlength: 300, value: known?.about || "" });
    const redirect = make("input",
      { type: "url", "aria-label": "Адрес возврата", required: true, placeholder: "https://…/callback или http://127.0.0.1/",
      value: known?.redirect || "" });
    const level = pick("Что просит", LEVEL_WORDS, known?.level || "view");
    const sign = signButton(known?.icon);
    formDialog(known ? "Изменить программу" : "Добавить программу",
      [soft("Программа получит вход через окно согласия (OAuth 2.1 с PKCE). Тайного ключа у неё нет, поэтому украсть нечего."),
      line("Имя", title), line("Что она делает", about), line("Адрес возврата", redirect),
      line("Что просит", level), make("div", { class: "form-line" }, make("span", { text: "Значок" }), sign.element)], "Сохранить",
        async () => {
      await call("program_save", { ...(known ? { id: known.id } : {}), title: title.value.trim(), about: about.value.trim(),
        redirect: redirect.value.trim(), level: level.value, icon: sign.value() });
      redraw();
    });
  };
  const show = async () => {
    const { apps, mayOpen } = await call("programs", find.value.trim() ? { query: find.value.trim() } : {});
    const change = (app, to, words) => act(async () => {
      if (to !== "closed" || await confirmDialog("Закрыть программу?", `«${app.title}» и все её входы сразу перестанут работать.`,
        "Закрыть", { danger: true })) {
        await call("program_state", { id: app.id, state: to });
        toast(words);
        redraw();
      }
    });
    list.replaceChildren(...(apps.length
      ? apps.map(app => make("div", { class: "list-row", data: { program: app.title } }, signOf(app, "🧩"),
      make("div", { class: "desk-words" }, make("b", { text: app.title }), app.about ? make("small", { text: app.about }) : null,
      make("small", { text: [APP_STATES[app.state], LEVEL_WORDS[app.level], `номер ${app.id}`].join(" · ") })),
        make("div", { class: "actions" },
        button("Номер", () => copyText(app.id, "Номер программы скопирован"), { class: "quiet small", icon: "copy" }),
      app.isMine ? button("Изменить", () => dialog(app), { class: "quiet small" }) : null, mayOpen && app.state !== "studio"
        ? button("Открыть студии", change(app, "studio", "Теперь её может подключить каждый"),
        { class: "quiet small", data: { role: "program-open" } }) : null,
      mayOpen && app.state === "studio" ? button("Без вопросов", change(app, "auto", "Вся студия входит в неё сразу, вход живёт 8 часов"),
        { class: "quiet small", title: "Каждый из студии входит без окна согласия, вход живёт 8 часов", data: { role: "program-auto" } }) : null,
      mayOpen && app.state !== "closed" ? button("Закрыть", change(app, "closed", "Программа закрыта"),
        { class: "quiet small is-danger", data: { role: "program-close" } }) : null))) : [soft("Программ пока нет.")]));
  };
  await show();
  box.append(soft("Список программ, которые студия может подключить. Кто и чем уже подключён, видно на вкладке «Ключи»."),
    make("div", { class: "library-tools" }, find,
    button("Добавить программу", () => dialog(null), { class: "quiet", icon: "plus", data: { role: "program-new" } })), list);
}

// ---------------- assistants ----------------
const quoted = value => JSON.stringify(value);
export function assistantWays(address, key) {
  const headers = { Authorization: `Bearer ${key}` };
  const cursor = `cursor://anysphere.cursor-deeplink/mcp/install?name=studio-wiki&config=${encodeURIComponent(
    btoa(JSON.stringify({ url: address, headers })))}`;
  const code = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "studio-wiki", type: "http", url: address, headers }))}`;
  return { claude: `claude mcp add --transport http studio-wiki ${address} --header ${quoted(`Authorization: Bearer ${key}`)}`, cursor,
    code,
    other: JSON.stringify({ mcpServers: { "studio-wiki": { type: "http", url: address, headers } } }, null, 2) };
}
async function drawAssistants(box, redraw) {
  const [answer, { rules, mayChange }] = await Promise.all([call("keys"), call("workspace")]);
  const address = `${serviceAddress()}/v1/mcp`;
  const show = made => {
    const ways = assistantWays(address, made.key);
    showSecret("Помощник готов", made.key, "Выберите свою программу. Ключ стоит внутри команды и показывается один раз.", [
      make("div", { class: "form-line" }, make("span", { text: "Claude Code: вставьте в терминал" }),
        make("code", { class: "command", text: ways.claude, data: { way: "claude" } }),
        button("Скопировать команду", () => copyText(ways.claude, "Команда скопирована"),
        { class: "quiet small", icon: "copy", data: { role: "copy-claude" } })),
      make("div", { class: "actions chips" },
        make("a", { class: "button-link", href: ways.cursor, text: "Добавить в Cursor", data: { way: "cursor" } }),
        make("a", { class: "button-link", href: ways.code, text: "Добавить в VS Code", data: { way: "code" } }),
        button("Для другой программы", () => copyText(ways.other, "Настройка скопирована"), { class: "quiet small", icon: "copy" }))]);
    redraw();
  };
  const guide = make("b", { text: rules.guide || "встроенная" });
  const mine = answer.keys.filter(card => card.kind === "assistant");
  box.append(soft("Claude Code, Cursor, VS Code и другие помощники читают и пишут вики от вашего имени. Они видят не больше вас и только "
    + "там, где вы разрешили."), answer.mayMake ? make("div", { class: "actions chips" },
    button("Подключить помощника",
      () => keyDialog({ title: "Подключить помощника", words: "Помощник будет работать от вашего имени.", kind: "assistant",
      most: answer.most_days, given: { title: "Claude Code", level: "edit" }, redraw, onMade: show }),
      { class: "primary", icon: "plus", data: { role: "assistant-new" } }))
    : soft("Помощников подключает владелец студии. Так решено в «Управлении»."),
      part("Подключены", "", make("div", { class: "rows" }, mine.length ? mine.map(card => keyRow(card, { redraw, most: answer.most_days }))
      : soft("Пока никого."))),
  part("Памятка помощникам", "Страница, которую каждый помощник читает первой: как искать, где писать, что помнить.",
    make("p", {}, "Сейчас: ", rules.guide ? make("a", { href: `#/page/${encodeURIComponent(rules.guide)}` }, guide) : guide),
    mayChange ? make("div", { class: "actions chips" }, button("Выбрать страницу", act(async () => {
      const page = await openPagePick("Какая страница будет памяткой?");
      if (page) {
        await call("workspace_set", { changes: { guide: page.path } });
        redraw();
      }
    }), { class: "quiet small", icon: "page", data: { role: "guide-pick" } })) : null));
}

// ---------------- news that go outside ----------------
function newsDialog(names, redraw) {
  const title = make("input", { "aria-label": "Имя отправки", required: true, maxlength: 60 });
  const address = make("input", { type: "url", "aria-label": "Адрес сайта", required: true, placeholder: "https://…" });
  const chat = make("input", { "aria-label": "Номер чата", placeholder: "-1001234567890" });
  const chatLine = line("Номер чата", chat, "Адрес сверху: https://api.telegram.org/bot<ключ бота>/sendMessage. Бота добавьте в чат.");
  chatLine.hidden = true;
  const where = pick("Куда", { site: "На сайт или в программу", chat: "В командный чат" }, "site", value => {
    chatLine.hidden = value !== "chat";
    chat.required = value === "chat";
  });
  const ticks = Object.entries(names)
    .map(([event, words]) => ({ event, box: tick(words[0].toUpperCase() + words.slice(1), false, null, `event-${event}`) }));
  const places = choosePlaces([], "Всё, что открыто вам");
  formDialog("Новая отправка", [soft("Вики сама сообщит о переменах. Пока адрес не подтвердит, что он ваш, туда ничего не уйдёт."),
    line("Имя", title), line("Куда", where), line("Адрес", address), chatLine,
    make("fieldset", { class: "site-views" }, make("legend", { text: "О чём" }), ticks.map(entry => entry.box)), places.element], "Сделать",
      async () => {
    const made = await call("events_make",
      { title: title.value.trim(), address: address.value.trim(), ...(where.value === "chat" ? { chat: chat.value.trim() } : {}),
      events: ticks.filter(entry => entry.box.input.checked).map(entry => entry.event), places: places.value() });
    redraw();
    if (made.secret) {
      showSecret("Ключ подписи", made.secret,
        "Этим ключом вики подписывает каждую отправку (заголовок webhook-signature). Проверяйте подпись у себя. Ключ показывается "
        + "один раз.");
    }
  });
}
async function drawNews(box, redraw) {
  const answer = await call("events");
  const row = listener => {
    const run = (operation, given, words) => act(async () => {
      const result = await call(operation, { id: listener.id, ...given });
      toast(result.note || words);
      redraw();
    });
    return make("div", { class: "list-row", data: { listener: listener.title } },
      make("div", { class: "desk-words" }, make("b", { text: listener.title }),
      make("small", { text: `${listener.site}: ${listener.events.map(event => answer.names[event] || event).join(", ")}` }),
      make("small", { class: listener.isChecked && !listener.isPaused ? null : "is-late-word", text: listener.isPaused ? "на паузе"
        : listener.isChecked ? "работает" : "адрес ещё не подтверждён, вести не идут" })),
    make("div", { class: "actions" }, listener.isChecked && !listener.isPaused ? null
      : button("Проверить адрес", run("events_check", {}, "Адрес ответил, вести пойдут"),
      { class: "quiet small", data: { role: "news-check" } }),
      listener.isChecked ? button(listener.isPaused ? "Продолжить" : "Пауза", run("events_set", { paused: !listener.isPaused }, "Готово"),
        { class: "quiet small", data: { role: "news-pause" } }) : null,
      button("Убрать", act(async () => {
        if (await confirmDialog("Прекратить отправку?", "Адрес и ключ подписи сотрутся.", "Убрать", { danger: true })) {
          await call("events_close", { id: listener.id });
          redraw();
        }
      }), { class: "quiet small is-danger", data: { role: "news-close" } })));
  };
  const words = { ok: "дошло", waiting: "ждёт", lost: "не дошло" };
  const log = answer.log.map(entry => [timeText(entry.created), answer.listeners.find(listener => listener.id === entry.listener)?.title
    || "", answer.names[entry.event] || entry.event,
    make("span", { class: entry.state === "lost" ? "is-late-word" : null,
    text: `${words[entry.state]}${entry.note ? `: ${entry.note}` : ""}` }),
    entry.state === "lost" ? button("Повторить", act(async () => {
      await call("events_set", { id: entry.listener, repeat: entry.id });
      toast("Отправлю ещё раз");
      redraw();
    }), { class: "quiet small", data: { role: "news-repeat" } }) : ""]);
  box.append(soft("Перемены в вики приходят на ваш сайт, в программу или в командный чат. Человек получает только вести о страницах, "
    + "которые ему открыты."), answer.isOff ? make("p", { class: "problem", text: "Владелец выключил отправку данных на другие сайты." })
    : "",
    make("div", { class: "actions chips" },
      button("Новая отправка", () => newsDialog(answer.names, redraw), { class: "primary", icon: "plus", data: { role: "news-new" } })),
      make("div", { class: "rows" }, answer.listeners.length ? answer.listeners.map(row) : soft("Отправок пока нет.")),
    part("Последние отправки", "", drawTable([["Когда"], ["Куда"], ["Что"], ["Итог"], [""]], log, "Ещё ничего не уходило.")));
}

const TABS = { "": { label: "Ключи", draw: drawKeys }, apps: { label: "Программы", draw: drawApps },
  helpers: { label: "Помощники", draw: drawAssistants }, news: { label: "Вести наружу", draw: drawNews },
  code: { label: "Свой код", draw: drawScripts }, tables: { label: "Таблицы извне", draw: drawSources },
    docs: { label: "Команды", draw: drawDocs } };
export const openPrograms = (value, isCurrent) =>
  openDesk({ address: "programs", title: "Программы и ключи", tabs: TABS, value: value.split("/")[0], isCurrent });

// ---------------- "a program asks to come in": #/connect?… ----------------
export async function openConnect(isCurrent) {
  const asked = Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
  const app = await call("program_asked", { id: asked.id || "", redirect: asked.redirect || "" });
  if (!isCurrent()) {
    return;
  }
  const levels = Object.fromEntries(Object.entries(LEVEL_WORDS).slice(0, Object.keys(LEVEL_WORDS).indexOf(app.level) + 1));
  const back = params => {
    const target = new URL(asked.redirect);
    Object.entries({ ...params, state: asked.state }).forEach(([name, value]) => value && target.searchParams.set(name, value));
    location.href = target.href;
  };
  document.title = `Подключить ${app.title}`;
  if (app.is_auto) {
    // The owner has let it in for everybody: nothing to choose, the program gets its working day.
    const { code } = await call("program_allow", { id: asked.id, redirect: asked.redirect, challenge: asked.challenge || "", level: app.level });
    back({ code });
    return;
  }
  const level = pick("Что можно", levels, Object.hasOwn(levels, asked.level) ? asked.level : app.level);
  const places = choosePlaces();
  const days = daysField(Math.min(30, app.most_days), app.most_days);
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const allow = button("Пустить", async () => {
    try {
      const { code } = await call("program_allow",
        { id: asked.id, redirect: asked.redirect, challenge: asked.challenge || "", level: level.value, places: places.value(),
        days: Number(days.input.value) });
      back({ code });
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  }, { class: "primary", data: { role: "connect-allow" } });
  const { parts } = await import("./state.js");
  parts.view.replaceChildren(make("div", { class: "home connect-card" },
    make("h1", { text: `${app.icon ? `${app.icon} ` : ""}«${app.title}» просит вход` }), app.about ? soft(app.about) : null,
    make("p", { text: `Программа будет работать от вашего имени. Ответ уйдёт на ${app.goes}. Отключить её можно в любой момент: «Программы `
      + `и ключи».` }), line("Что можно", level), places.element, days.element, problem,
    make("div", { class: "actions" },
      button("Не пускать", () => back({ error: "access_denied" }), { class: "quiet", data: { role: "connect-refuse" } }), allow)));
}
