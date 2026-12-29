// Rules of the studio for the boards (spec BD-03 §11): rules by parts, roles, functions, terms of work, announcements, doors to the
// tracker.
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton, saveFile } from "./dom.mjs";
import { button, choose, day, fold, guarded, picker, studioPeople, table, tableFile, tick } from "./page_parts.mjs";

// One control for a rule by its kind: a switch, a list, a number.
export function ruleRow(rule, page) {
  const save = value => guarded(async () => {
    await call("rules_set", { rules: { [rule.name]: value } });
    await page.load();
  }, "Сохранено")();
  const more = { "data-rule": rule.name, disabled: !rule.may_change };
  if (typeof rule.start === "boolean") {
    return tick(rule.label, rule.value, save, more);
  }
  const control = rule.options ? choose(rule.options, rule.value, save, more)
    : element("input", { type: typeof rule.start === "number" ? "number" : "text", min: 0, inputmode: "numeric",
    value: String(rule.value), ...more, onchange: event => save(typeof rule.start === "number" ? Number(event.currentTarget.value)
      : event.currentTarget.value) });
  return element("div", { class: "rulerow" }, field(rule.label, control), rule.hint ? element("small", { class: "muted" }, rule.hint)
    : null);
}

export async function rulesOf(page, wanted) {
  const { rules } = await call("rules", {});
  return rules.filter(rule => wanted.includes(rule.name) || wanted.includes(`part:${rule.part}`)).map(rule => ruleRow(rule, page));
}

const ruleGroup = (title, nodes) => element("section", { class: "rulegroup stack" }, element("h3", {}, title), nodes);

async function buildAccess(page) {
  const of = (...names) => rulesOf(page, names);
  return [element("p", { class: "muted" },
    "Правило действует сразу и на доски, которые уже есть. Команда может сделать его строже для своих досок, но не мягче."),
    ruleGroup("Ссылка без входа", await of("link", "link_password", "link_days", "embeds", "day_boards")),
    ruleGroup("Люди", await of("guests", "invites", "coowners", "inviters")),
    ruleGroup("Новые доски", await of("default_team", "default_space", "copying")),
    ruleGroup("Вынос из студии", await of("moving", "leaving")),
    ruleGroup("Живые страницы HTML", await of("page_sites")),
    ruleGroup("Шаблоны и пространства", await of("templates_by", "spaces_by"))];
}

// ---------------------------------------------------------------- roles

async function buildRoles(page) {
  const [{ roles, people, may_change: mayChange }, known] = await Promise.all([call("roles", {}), studioPeople()]);
  const set = (person, name, list) => guarded(async () => {
    await call("role_set", { person, name, roles: list });
    await page.load();
  }, "Роли сохранены")();
  return [element("p", { class: "muted" },
    mayChange ? "Роль открывает человеку или группе свою часть этого окна. Владельцу студии открыто всё."
    : "Роли раздаёт владелец студии."),
    ...people.map(({ person, name, roles: own }) => element("section", { class: "rulegroup stack", "data-role-person": person },
      element("div", { class: "person-row" }, element("b", { class: "grow" }, name || person),
      mayChange ? iconButton("close", `Забрать все роли: ${name}`, () => set(person, name, []), { class: "tool small" }) : null),
        Object.entries(roles).map(([id, label]) => tick(label, own.includes(id), isOn =>
      set(person, name, isOn ? [...own, id] : own.filter(role => role !== id)), { "data-role": id, disabled: !mayChange })))),
    mayChange ? picker(known, people.map(entry => entry.person), ({ id, name }) => formDialog(`Роли: ${name}`,
      Object.entries(roles).map(([role, label]) => element("label", { class: "check settingrow" },
      element("input", { type: "checkbox", name: role, "data-role": role }), element("span", {}, label))), "Дать", async given => {
      const list = Object.keys(given);
      if (!list.length) {
        throw new Error("Отметьте хотя бы одну роль");
      }
      await call("role_set", { person: id, name, roles: list });
      await page.load();
    }), { "data-action": "role-add", label: "Дать роль" }) : null];
}

// ---------------------------------------------------------------- functions

const MODES = [["all", "всем"], ["some", "выбранным"], ["nobody", "никому"]];

async function whom() {
  const [known, { spaces }] = await Promise.all([studioPeople(), call("spaces", {})]);
  return { people: known.people, groups: [...known.groups, ...spaces.filter(space => space.kind === "team").map(({ id, title }) => ({ id,
    name: `Команда «${title}»` }))] };
}

// Chips of chosen people, groups and teams with a list to add one more.
function chosenPeople(known, people, change, more = {}) {
  return element("div", { class: "chips" }, people.map(entry => element("span", { class: "chip" }, entry.name || entry.id,
    iconButton("close", `Убрать: ${entry.name}`, () =>
    change(people.filter(other => other !== entry)), { class: "tool small" }))),
      picker(known, people.map(entry => entry.id), ({ id, name }) => change([...people, { id, name }]),
  { label: "Добавить", ...more }));
}

async function buildFeatures(page) {
  const [{ features }, known] = await Promise.all([call("features", {}), whom()]);
  const act = (operation, given, message) => guarded(async () => {
    await call(operation, given);
    await page.load();
  }, message)();
  const show = feature => element("section", { class: "rulegroup stack", "data-feature": feature.id },
    element("div", { class: "person-row" }, element("b", { class: "grow" }, feature.name,
    feature.is_early ? element("i", { class: "sign" }, "пробная") : null), choose(MODES, feature.mode,
      mode => act("feature_set", { feature: feature.id, mode, people: feature.people }, "Сохранено"),
    { "data-feature-mode": feature.id, "aria-label": `Кому: ${feature.name}` })),
      element("small", { class: "muted" }, `Узнаёт: ${feature.sees}`),
  feature.mode === "some" ? chosenPeople(known, feature.people, people => act("feature_set",
    { feature: feature.id, mode: "some", people }, "Сохранено"), { "data-feature-person": feature.id }) : null,
  feature.asks.map(ask => element("div", { class: "askbox", "data-feature-ask": ask.person },
    element("div", {}, element("b", {}, ask.name), ` просит. ${ask.text}`), element("div", { class: "actions" },
    element("button", { type: "button", class: "primary", "data-action": "feature-yes",
      onclick: () => act("feature_answer", { feature: feature.id, person: ask.person, yes: true }, "Включено") }, "Включить"),
    button("Отказать", "feature-no", () => act("feature_answer", { feature: feature.id, person: ask.person, yes: false },
      "Отказ отправлен"))))),
  feature.says.length ? fold(`says-${feature.id}`, `Отзывы: ${feature.says.length}`,
    feature.says.map(say => element("p", {}, `${"★".repeat(say.mark)} ${say.name}: ${say.text}`))) : null);
  const waits = feature => feature.asks.length > 0;
  return [element("h3", {}, "Функции"), ...features.filter(feature => !feature.site).sort((first,
    second) => waits(second) - waits(first)).map(show),
    element("h3", {}, "Чужие сайты на доске"), ...features.filter(feature => feature.site).sort((first,
      second) => waits(second) - waits(first)).map(show)];
}

// ---------------------------------------------------------------- terms

async function buildTerms(page) {
  const [{ terms, places }, { rows }] = await Promise.all([call("terms", {}), call("terms_log", {})]);
  const now = terms || { title: "Условия работы", text: "", places: ["enter"], repeat_days: 0, on: false, version: 0 };
  const edit = () => formDialog("Условия работы", [field("Заголовок", element("input",
    { name: "title", maxlength: 120, value: now.title, required: true })),
    field("Текст", element("textarea", { name: "text", rows: 10, required: true, value: now.text })),
      element("fieldset", { class: "stack" }, element("legend", {}, "Где спрашивать"),
      Object.entries(places).map(([id, label]) => element("label", { class: "check settingrow" },
        element("input", { type: "checkbox", name: `place_${id}`, checked: now.places.includes(id) }),
        element("span", {}, label)))), field("Спросить снова через, дней (0 = один раз)",
          element("input", { name: "repeat", type: "number", min: 0, max: 730, value: String(now.repeat_days) })),
    element("label", { class: "check settingrow" }, element("input", { type: "checkbox", name: "on", checked: now.on || !terms }),
      element("span", {}, "Спрашивать"))], "Сохранить", async given => {
    await call("terms_set", { title: given.title, text: given.text, places: Object.keys(places).filter(id => given[`place_${id}`]),
      repeat_days: Number(given.repeat) || 0, on: !!given.on });
    await page.load();
  }, { wide: true });
  return [element("p", { class: "muted" },
    terms ? `${terms.on ? "Спрашиваем" : "Не спрашиваем"} ${terms.places.map(id => places[id]).join(", ")}. Версия ${terms.version} от `
      + `${day(terms.changed)}. Новый текст спросит всех заново.`
    : "Условий ещё нет. Когда появятся, человек прочтёт и примет их, прежде чем работать."),
      terms ? element("div", { class: "termstext" }, element("b", {}, terms.title), element("p", {}, terms.text)) : null,
  element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "terms-edit", onclick: edit },
    terms ? "Изменить" : "Написать"),
    rows.length ? button("Журнал таблицей", "terms-csv", () => saveFile("условия работы.csv",
      tableFile([["Кто", "Где", "Версия", "Когда"], ...rows.map(row => [row.name, places[row.place], row.version,
      new Date(row.created).toISOString()])]))) : null), rows.length ? table(["Кто принял", "Где", "Версия", "Когда"],
        rows.slice(0, 100).map(row => [row.name, places[row.place], String(row.version), day(row.created)])) : null];
}

// ---------------------------------------------------------------- announcements

const dateValue = moment => (moment ? new Date(moment).toISOString().slice(0, 10) : "");

async function buildAnnouncements(page) {
  const [{ announcements, news }, known] = await Promise.all([call("announcements_all", {}), whom()]);
  const write = (given = {}, isNew = true) => {
    let people = given.people || [];
    const box = element("div");
    const showPeople = () => box.replaceChildren(chosenPeople(known, people, list => {
      people = list;
      showPeople();
    }, { "data-action": "announcement-person" }), people.length ? "" : element("small", { class: "muted" },
      "Никто не выбран: увидят все."));
    showPeople();
    formDialog(isNew ? "Новое объявление" : "Объявление", [field("Заголовок",
      element("input", { name: "title", maxlength: 100, required: true, value: given.title || "" })),
      field("Текст", element("textarea", { name: "text", rows: 4, maxlength: 1200, value: given.text || "" })),
        field("Надпись на кнопке", element("input", { name: "button", maxlength: 30, value: given.button || "" })),
      field("Куда ведёт кнопка (https:// или #/…)", element("input", { name: "link", maxlength: 300, value: given.link || "" })),
        element("div", { class: "searchfilters" },
        field("Показывать с", element("input", { name: "since", type: "date", value: dateValue(given.since) })),
          field("по", element("input", { name: "until", type: "date", value: dateValue(given.until) })),
        field("Повторять через, дней", element("input", { name: "repeat", type: "number", min: 0,
          value: String(given.repeat_days || 0) }))), field("Кому", box),
      element("label", { class: "check settingrow" }, element("input", { type: "checkbox", name: "important",
        checked: !!given.important }), element("span", {}, "Важное: окном, а не полосой"))],
    isNew ? "Объявить" : "Сохранить", async filled => {
      await call("announcement_set", { ...(isNew ? {} : { announcement: given.id }), title: filled.title, text: filled.text,
        button: filled.button, link: filled.link, important: !!filled.important, people,
        ...(filled.since ? { since: Date.parse(filled.since) } : {}), ...(filled.until
          ? { until: Date.parse(filled.until) + 86400000 - 1 } : {}), repeat_days: Number(filled.repeat) || 0, news: given.news || "" });
      await page.load();
    }, { wide: true });
  };
  const stateOf = entry => (entry.cancelled ? "снято" : entry.since > Date.now() ? `с ${day(entry.since)}` : entry.until
    && entry.until < Date.now() ? "закончилось" : "идёт");
  return [element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "announcement-new",
    onclick: () => write() }, "Новое объявление"),
    choose([["", "Из новости досок…"], ...news.map(entry => [entry.id, entry.title])], "", id => {
      const entry = news.find(known => known.id === id);
      entry && write({ title: entry.title, text: entry.text, news: id });
    }, { "data-action": "announcement-news", "aria-label": "Из новости досок" })),
      announcements.length ? table(["Объявление", "Кому", "Состояние", "Прочли", ""], announcements.map(entry => [
    button(entry.title, `announcement-${entry.id}`, () => write(entry, false), { class: "linkbutton" }),
      entry.people.map(person => person.name).join(", ") || "всем", stateOf(entry), String(entry.seen),
    entry.cancelled ? "" : button("Снять", "announcement-cancel", guarded(async () => {
      await call("announcement_set", { announcement: entry.id, title: entry.title, cancel: true });
      await page.load();
    }, "Объявление снято"))])) : element("p", { class: "muted" }, "Объявлений ещё не было.")];
}

const group = "Правила";
const inTracker = (name, title, words, part) => ({ name, group: "Люди и вход", title, words, href: `../tracker/#/${part}` });
export const ruleParts = [
  { name: "access", group, title: "Общий доступ", words: "ссылка пароль срок гости совладельцы встраивать копировать", role: "security",
    build: buildAccess },
  { name: "roles", group, title: "Роли управления", words: "права администратор содержимое безопасность хранение", role: "security",
    build: buildRoles },
  { name: "features", group, title: "Функции", words: "приложения мурка помощник ии агенты mcp youtube figma пробные отзывы", role: "security",
    build: buildFeatures },
  { name: "terms", group, title: "Условия работы", words: "согласие принять журнал", role: "security", build: buildTerms },
  { name: "announcements", group, title: "Объявления", words: "новости сообщить всем", role: "content", build: buildAnnouncements },
];
// People live in the tracker for all services of the studio: here are only the doors.
export const peopleParts = [
  inTracker("people", "Люди и их роли", "участники выключить удалить пригласить", "admin?part=people"),
  inTracker("guests", "Гости и приглашения", "ссылка срок", "admin?part=guests"),
  inTracker("groups", "Группы людей", "отдел художники", "people?view=groups"),
  inTracker("signin", "Правила входа", "второй код сеанс домен почта", "admin?part=rules"),
  inTracker("company", "Вход компании", "sso saml openid scim", "admin?part=company"),
  inTracker("keys", "Ключи агентов", "программы mcp командная строка", "admin?part=keys"),
];
