// Numbers of the service and the log of administration (spec BD-03 §11).
import { addressOf, call } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, saveFile } from "./dom.mjs";
import { copyText } from "./manage.mjs";
import { rulesOf } from "./office_rules.mjs";
import { button, choose, day, fold, guarded, studioPeople, table, tableFile } from "./page_parts.mjs";

const NUMBER = [["boards", "Доски"], ["people", "Люди за день"], ["shared", "По ссылке"], ["templates", "Шаблоны"], ["teams", "Команды"],
  ["spaces", "Пространства"], ["did_board_create", "Создано досок"],
  ["did_board_copy", "Сделано копий"], ["did_gallery_use", "Взято шаблонов"], ["did_template_insert", "Вставлено шаблонов"],
    ["did_export_note", "Скачиваний"], ["did_assist", "Вопросов Мурке"]];

// One number over days as columns; a press or the pointer says the day and the number.
function columns(rows, name) {
  const most = Math.max(1, ...rows.map(row => row[name] || 0));
  const words = element("p", { class: "muted", role: "status" }, "\u00a0");
  const say = row => {
    words.textContent = `${row.day}: ${row[name] || 0}`;
  };
  return element("div", { class: "columnbox" }, element("div", { class: "columns" },
    rows.map(row => element("button", { type: "button", class: "column", "aria-label": `${row.day}: ${row[name] || 0}`,
    style: `--share: ${(row[name] || 0) / most}`,
    onclick: () => say(row), onpointerenter: () => say(row) }))), words);
}

async function buildNumbers(page) {
  const look = page.look ||= { days: 30, by: "day", name: "boards" };
  const [{ rows, people, names_hidden: areHidden }, rules] = await Promise.all([call("numbers", { days: look.days, by: look.by }),
    rulesOf(page, ["names_hidden"])]);
  const change = (name, value) => guarded(async () => {
    look[name] = value;
    await page.load();
  })();
  const shown = NUMBER.filter(([name]) => rows.some(row => row[name] !== undefined));
  return [element("div", { class: "searchfilters" }, choose(shown, look.name, name => change("name", name),
    { "data-number": "name", "aria-label": "Что" }), choose([["30", "30 дней"], ["90", "90 дней"], ["365", "год"], ["800", "два года"]],
    look.days, days =>
    change("days", Number(days)), { "data-number": "days", "aria-label": "За сколько" }),
      choose([["day", "по дням"], ["month", "по месяцам"]], look.by, by => change("by", by),
      { "data-number": "by", "aria-label": "Как" }), button("Таблицей", "numbers-csv", () =>
    saveFile("числа досок.csv", tableFile([["День", ...shown.map(([, title]) => title)],
      ...rows.map(row => [row.day, ...shown.map(([name]) => row[name] ?? "")])])))), columns(rows, look.name),
      fold("numbers-table", "Все числа таблицей",
    table(["День", ...shown.map(([, title]) => title)], [...rows].reverse().map(row => [row.day,
      ...shown.map(([name]) => String(row[name] ?? ""))]))), element("h3", {}, "Кто работал"), ...rules,
      people.length ? table(["Человек", "Дней", "Открывал(а) досок"],
    people.map(person => [person.name, String(person.days), String(person.opens)]),
      { "data-part": areHidden ? "people-hidden" : "people" }) : element("p", { class: "muted" }, "Пока никого.")];
}

// ---------------------------------------------------------------- the log

const DEED = { detectors_set: "что искать на досках", finding_decide: "находка разобрана", board_create: "новая доска",
  board_access: "доступ доски", board_link: "ссылка доски", link_rules: "ссылка доски: правила",
  link_open: "вход по ссылке",
  board_trash: "доска в корзину", board_restore: "доска из корзины", board_purge: "доска удалена навсегда",
    board_owner: "новый владелец доски",
  boards_bulk: "много досок сразу", boards_handover: "передача всех досок человека", rules_set: "правила студии",
    role_set: "роль управления",
  labels_set: "список меток", board_label: "метка доски", hold_set: "дело", case_board: "выгрузка доски для дела",
    export_note: "скачивание",
  export_canvas: "скачивание доски целиком", space_access: "люди пространства", space_make: "новое пространство",
    space_delete: "удаление пространства",
  feature_set: "функция: кому", terms_set: "условия работы", terms_accept: "согласие с условиями", announcement_set: "объявление",
  service_key_make: "новый ключ службы", service_key_close: "отзыв ключа службы", embed_make: "доска на чужой странице",
    embed_decide: "решение о месте доски",
  invite_make: "приглашение со стороны", invite_take: "вход по приглашению" };

// board:b_... in the log = a door to this board.
function thing(target) {
  const [, kind, id] = target.match(/^([a-z]+):(.*)$/s) || [];
  return kind === "board" ? element("a", { href: `#/${id}` }, id) : id || target;
}

// What an operation does, in the words of the service itself, for those the list above has no short name for.
let summaries = null;
const readSummaries = () => {
  summaries ||= fetch(`${addressOf("api")}/v1/help`).then(answer => answer.json())
    .then(({ operations }) => new Map(operations.map(({ name, summary }) => [name, summary]))).catch(() => new Map());
  return summaries;
};

async function buildAudit(page) {
  const where = page.where ||= {};
  const [{ rows, more, keeps_days: keepsDays }, { keys }, { people }, about] = await Promise.all([call("audit", { ...where, limit: 200 }),
    call("service_keys", {}), studioPeople(), readSummaries()]);
  const nameOf = id => people.find(person => person.id === id)?.name || id;
  const set = (name, value) => guarded(async () => {
    page.where = { ...where, [name]: value, before: 0 };
    value || delete page.where[name];
    await page.load();
  })();
  const text = row => [new Date(row.created).toLocaleString("ru"), nameOf(row.person) + (row.agent ? ` (${row.agent})` : ""),
    DEED[row.operation] || about.get(row.operation)?.split(/[:;(]/)[0].trim() || row.operation, thing(row.target),
      row.outcome === "ok" ? "" : "отказ"];
  const target = element("input", { type: "search", placeholder: "Номер доски или человека", "aria-label": "Предмет",
    value: where.target || "", "data-audit": "target", onchange: () => set("target", target.value.trim()) });
  const moment = (name, label, shift = 0) => element("input", { type: "date", "aria-label": label, title: label, "data-audit": name,
    value: where[name] ? new Date(where[name] - shift).toISOString().slice(0, 10) : "",
    onchange: event => set(name, event.currentTarget.value ? Date.parse(event.currentTarget.value) + shift : 0) });
  const showKey = key => openDialog("Ключ службы", element("div", { class: "stack" },
    element("p", {}, "Покажется один раз. Служба шлёт его в заголовке Authorization: Bearer и читает только этот журнал."),
    element("input", { readonly: true, value: key, "aria-label": "Ключ", "data-service-key": "" }),
      element("p", { class: "muted" }, `Адрес: ${addressOf("api")}/v1/audit_feed, тело {"after": 0}; в ответе next, с него продолжать.`),
    element("div", { class: "actions" }, button("Скопировать", "service-key-copy", () => copyText(key, "Ключ скопирован")))));
  return [element("div", { class: "searchfilters officefilters" }, choose([["", "Любой человек"],
    ...people.map(({ id, name }) => [id, name])], where.person || "", person => set("person", person),
    { "data-audit": "person", "aria-label": "Человек" }),
    choose([["", "Любое событие"], ...Object.entries(DEED)], where.operation || "", operation => set("operation", operation),
      { "data-audit": "operation", "aria-label": "Событие" }), choose([["", "Вышло и отказано"], ["ok", "Вышло"], ["refused", "Отказано"]],
      where.outcome || "", outcome => set("outcome", outcome), { "data-audit": "outcome", "aria-label": "Итог" }), target,
        moment("since", "С дня"), moment("until", "По день", 86400000), button("Таблицей", "audit-csv", guarded(async () => {
      const all = [];
      for (let before = 0, isMore = true; isMore && all.length < 50000;) {
        const answer = await call("audit", { ...where, before, limit: 1000 });
        all.push(...answer.rows);
        [before, isMore] = [answer.rows.at(-1)?.id || 0, answer.more];
      }
      saveFile("журнал управления.csv", tableFile([["Когда", "Человек", "Программа", "Откуда", "Событие", "Предмет", "Итог"],
        ...all.map(row => [new Date(row.created).toISOString(), nameOf(row.person), row.agent, row.via, row.operation, row.target,
        row.outcome])]));
    }))), element("p", { class: "muted" }, `Журнал хранится ${keepsDays} дней. Вход, пароли и сеансы пишет журнал трекера.`),
      rows.length ? table(["Когда", "Кто", "Что", "Предмет", ""], rows.map(text), { "data-part": "audit" })
      : element("p", { class: "muted" }, "Таких записей нет."),
  more ? button("Раньше", "audit-more", guarded(async () => {
    page.where = { ...where, before: rows.at(-1).id };
    await page.load();
  })) : null, fold("service-keys", `Ключи внешних служб: ${keys.length}`, element("p", { class: "muted" },
    "Служба, которая собирает журналы, читает этот журнал по своему ключу и больше ничего."),
    keys.length ? table(["Служба", "До", "Читала", ""],
    keys.map(key => [key.name, day(key.until), day(key.seen) || "ещё нет", iconButton("trash", `Отозвать: ${key.name}`,
      guarded(async () => {
      await call("service_key_close", { key: key.id });
      await page.load();
    }, "Ключ отозван"), { class: "tool small" })])) : null, element("div", { class: "actions" },
      button("Новый ключ", "service-key", () => formDialog("Ключ службы", [field("Какой службе",
      element("input", { name: "name", maxlength: 60, required: true })),
    field("На сколько дней", element("input", { name: "days", type: "number", min: 1, max: 730, value: "365" }))], "Сделать",
      async given => {
    const { key } = await call("service_key_make", { name: given.name, days: Number(given.days) });
    await page.load();
    setTimeout(() => showKey(key));
  }))))];
}

async function buildNetwork() {
  const { addresses } = await call("network_addresses", {});
  return [element("p", { class: "muted" },
    "Если сеть пускает только по списку, откройте эти адреса, порт 443. Обязательные нужны всем, остальные только своей функции."),
    table(["Адрес", "Зачем", ""], addresses.map(entry => [element("code", {}, entry.host), entry.why,
    entry.must ? "обязательный" : ""])), element("div", { class: "actions" },
      button("Скопировать список", "network-copy", () => copyText(addresses.map(entry => entry.host).join("\n"), "Список скопирован")))];
}

const group = "Числа и журнал";
export const logParts = [
  { name: "numbers", group, title: "Числа", words: "аналитика доски люди шаблоны месяцы", role: "numbers", build: buildNumbers },
  { name: "audit", group, title: "Журнал управления", words: "аудит события доступ скачивания ключи api", role: "security",
    build: buildAudit },
  { name: "network", group, title: "Адреса для сети", words: "прокси закрытый выход домены", build: buildNetwork },
];
