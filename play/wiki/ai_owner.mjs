// What the assistant costs, the switches of the studio, the log, foreign programs. Shared file: Tools/ServiceKit/page, then page_files.mjs
// copy.
import { choice, clock, el, field, input, lines, money, note, press, row, save, tick, tool, when } from "./ai_kit.mjs";
import { sure } from "./ai_lists.mjs";

const named = (panel, rows) => rows.map(entry => ({ ...entry,
  name: panel.people?.().find(person => person.id === entry.id)?.name || entry.name || entry.id }));
const table = (title, rows, most) => (rows.length ? [el("h3", {}, title), el("div", { class: "ai-bars" },
  ...rows.slice(0, 12).map(entry => el("div", {}, el("span", { class: "ai-cut" }, entry.name || entry.title || entry.id),
  el("meter", { min: 0, max: most || 1, value: entry.dollars, "aria-hidden": "true" }), el("b", {}, money(entry.dollars)), el("small", {},
    `${entry.asks}`))))] : []);
const dayBefore = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

// With `mate`: the numbers of one helper, for whoever leads it.
export async function usageScreen(panel, { mate = 0, name = "" } = {}) {
  const { call, guard, state } = panel;
  const box = el("div", { class: "ai-turns" });
  const from = el("input", { type: "date", value: `${new Date().toISOString().slice(0, 7)}-01`, "aria-label": "С какого дня",
    onchange: guard(() => draw()) });
  const to = el("input", { type: "date", value: dayBefore(0), "aria-label": "По какой день", onchange: guard(() => draw()) });
  async function draw() {
    const usage = await call("ai_usage", { from: from.value, to: to.value, ...(mate ? { mate } : {}) });
    const { month } = usage;
    const most = list => Math.max(...list.map(entry => entry.dollars), 0.0001);
    const line = (name, spent, limit) => el("div", { class: "ai-limit" }, el("span", {}, name), el("b", {},
      `${money(spent)} из ${money(limit)}`), el("meter", { min: 0, max: limit || 1, value: spent, high: limit * 0.8, optimum: 0,
        "aria-label": name }));
    const { asks } = usage.is_studio ? await call("ai_more_list", {}) : { asks: [] };
    const file = guard(async () => save(mate ? `Помощник ${name}.csv` : "Расход Мурки.csv",
      (await call("ai_usage", { from: from.value, to: to.value, ...(mate ? { mate } : {}), csv: true })).csv, "text/csv;charset=utf-8"));
    if (mate) {
      const all = key => usage.kinds.reduce((sum, entry) => sum + entry[key], 0);
      const asks = all("asks");
      box.replaceChildren(el("dl", { class: "ai-numbers" }, ...[["Запусков", asks], ["Не вышло", all("failed")],
        ["Работал", asks ? `${clock(all("milliseconds") / 1000)}, в среднем ${clock(all("milliseconds") / asks / 1000)}` : "0"],
        ["Потратил", money(all("dollars"))]].flatMap(([title, value]) => [el("dt", {}, title), el("dd", {}, String(value))])),
        row(from, to, press("Таблицей", file)), ...table("Кто спрашивал", named(panel, usage.people), most(usage.people)),
        ...table("Дни", usage.days.slice(-14), most(usage.days)));
      return;
    }
    box.replaceChildren(...[line("Мой запас на месяц", month.mine, month.my_limit), usage.is_studio && line("Вся студия", month.studio,
      month.studio_limit), !state.is_owner && press("Попросить больше", guard(async event => {
      await call("ai_more", {});
      event.target.replaceWith(note("Владелец увидит просьбу"));
    })), ...asks.map(ask => {
      const dollars = el("input", { type: "number", min: 1, value: 60, class: "ai-short", "aria-label": "Новый предел, $" });
      const card = el("div", { class: "ai-card" }, el("p", {}, `${ask.person} просит больше${ask.words ? `: ${ask.words}` : ""}`),
        row(dollars, press("Дать", guard(async () => (await call("ai_more_decide", { id: ask.id, dollars: Number(dollars.value) }),
          card.remove())), { class: "ai-button is-main" }),
        press("Нет", guard(async () => (await call("ai_more_decide", { id: ask.id }), card.remove())))));
      return card;
    }), row(from, to, press("Таблицей", file)),
    ...(usage.is_studio ? table("Люди", named(panel, usage.people), most(usage.people)) : []),
      ...table("Помощники", usage.mates, most(usage.mates)), ...table("На что", usage.kinds, most(usage.kinds)),
        ...table("Мои разговоры", usage.talks, most(usage.talks)),
    ...table("Дни", usage.days.slice(-14), most(usage.days)), !usage.kinds.length && note("За эти дни вопросов не было")].filter(Boolean));
  }
  await draw();
  return { title: mate ? `Сколько работал: ${name}` : "Расход", node: [box] };
}

const splitWords = text => text.split(/[\n,;]+/).map(word => word.trim()).filter(Boolean);

export async function ownerScreen(panel) {
  const { call, guard } = panel;
  const state = await panel.refresh();
  const { studio } = state;
  const saved = el("small", { class: "ai-note", role: "status" });
  const change = guard(async settings => {
    Object.assign(studio, (await call("ai_settings", { settings })).studio);
    saved.textContent = "Сохранено";
    await panel.refresh();
  });
  const number = (value, onchange, options = {}) => el("input", { type: "number", min: 0, value, class: "ai-short",
    onchange: event => onchange(Number(event.target.value)), ...options });
  const list = (title, name, hint) => field(title, lines(studio[name].join("\n"), { rows: 2,
    onchange: event => change({ [name]: splitWords(event.target.value) }) }), hint);
  const people = (panel.people?.() || []);
  const groups = panel.groups?.() || [];
  // An empty field: the group has no limit of its own.
  const groupLimit = group => el("input", { type: "number", min: 0, value: studio.groupLimits[group.id] ?? "", class: "ai-short",
    placeholder: "как у всех",
    onchange: event => change({ groupLimits: { [group.id]: event.target.value === "" ? null : Number(event.target.value) } }) });
  const box = el("div", { class: "ai-form" }, tick("Мурка работает", studio.on, on => change({ on })),
    saved, el("fieldset", {}, el("legend", {}, "Что включено"),
      ...Object.entries(state.part_names).map(([part, title]) => tick(title,
        studio.parts[part], isOn => change({ parts: { [part]: isOn } })))),
    el("fieldset", {}, el("legend", {}, "Модели"),
      ...["quick", "usual", "strong"].map(model => tick({ quick: "Быстрая", usual: "Обычная", strong: "Сильная, дороже" }[model],
        studio.models.includes(model), isOn =>
      change({ models: ["quick", "usual", "strong"].filter(entry => (entry === model ? isOn : studio.models.includes(entry))) })))),
    el("fieldset", {}, el("legend", {}, "Предел на месяц, $"),
      row(field("Студия", number(studio.limits.studio, value => change({ limits: { studio: value } }))),
        field("Человек", number(studio.limits.person, value => change({ limits: { person: value } }))),
      field("Помощник", number(studio.limits.mate, value => change({ limits: { mate: value } }))))),
    groups.length > 0 && el("fieldset", {}, el("legend", {}, "Предел каждому в группе, $ на месяц"),
      row(...groups.map(group => field(group.name, groupLimit(group))))),
    people.length > 1 && el("fieldset", {}, el("legend", {}, "Кому Мурка включена"),
      ...people.map(person => tick(person.name, !studio.peopleOff.includes(person.id),
        isOn => change({ peopleOff: isOn ? studio.peopleOff.filter(entry => entry !== person.id) : [...studio.peopleOff, person.id] })))),
    list("Где выключен", "placesOff", "по одному месту в строке, например project:Rail"),
      field("Кто создаёт помощников", choice([["all", "все"], ["owner", "только владелец"]], studio.makers, makers => change({ makers }))),
    field("Строгость ответов", choice(Object.entries(state.strictness), studio.strict, strict => change({ strict: Number(strict) }))),
      list("Слова, которые не уходят Мурке", "words", "названия, имена, номера"),
    list("Сайты для поиска", "sites", "пусто: любые"), list("Чужие программы", "servers", "адреса, которые можно подключить по MCP"),
    state.alone.length > 0 && el("fieldset", {}, el("legend", {}, "Помощники могут делать без вопроса"),
      ...state.alone.map(operation => tick(operation, studio.auto.includes(operation),
        isOn => change({ auto: isOn ? [...studio.auto, operation] : studio.auto.filter(entry => entry !== operation) }))),
      note("Удалять, открывать доступ, писать наружу и трогать деньги Мурка и помощники не могут никогда.")),
    el("fieldset", {}, el("legend", {}, "Сколько дней хранить"),
      row(...Object.entries(state.kept).map(([kind,
        title]) => field(title, number(studio.keep[kind],
          value => (value ? sure(panel, `${title} старше ${value} дн. сотрутся этой же ночью, вернуть нельзя.`,
            "Стирать", () => change({ keep: { [kind]: value } })) : change({ keep: { [kind]: 0 } })))))), note("0: хранить всегда")),
    field("Просьба о записи встречи", lines(studio.consent, { rows: 2, maxLength: 300,
      onchange: event => change({ consent: event.target.value }) })),
        row(field("Имя на страницах", input(studio.name, { maxLength: 40, onchange: event => change({ name: event.target.value }) })),
      field("Значок", input(studio.look, { maxLength: 4, class: "ai-short", onchange: event => change({ look: event.target.value }) }))),
    tick("Журнал со словами вопросов: владелец читает вопросы и ответы людей, люди видят, что журнал включён",
      studio.log, log => change({ log })), row(press("Журнал", () => panel.show("log")), press("Расход", () => panel.show("usage"))));
  return { title: "Настройки Мурки", node: [box] };
}

export async function logScreen(panel) {
  const { call, guard } = panel;
  const body = el("div", { class: "ai-list" });
  const people = panel.people?.() || [];
  const person = choice([["", "все"], ...people.map(entry => [entry.id, entry.name])], "", () => draw());
  const rated = tick("Только с оценкой", false, () => draw());
  const asked = () => ({ ...(person.value ? { person: person.value } : {}), ...(rated.box.checked ? { rated: true } : {}) });
  const draw = guard(async () => {
    const { log, on } = await call("ai_log", asked());
    body.replaceChildren(...[!on && note("Журнал слов выключен: видно кто, когда и сколько, но не что спрашивали."),
      ...log.map(entry => el("div", { class: "ai-item" }, el("div", { class: "ai-open" }, el("b", {},
        `${entry.name}, ${when(entry.created)}`),
      el("small", {}, `${entry.kind}, ${money(entry.dollars || 0)}${entry.rating
        ? `, ${entry.rating.good ? "помогло" : `не помогло${entry.rating.reason ? `: ${entry.rating.reason}` : ""}`}` : ""}`),
          entry.question && el("p", {}, entry.question), entry.answer && el("p", { class: "ai-note" }, entry.answer.slice(0, 300)))))]
            .filter(Boolean));
  });
  await draw();
  return { title: "Журнал", node: [row(person, rated, press("Таблицей",
    guard(async () => save("Журнал Мурки.csv", (await call("ai_log", { ...asked(), csv: true })).csv, "text/csv;charset=utf-8")))),
      body] };
}

export async function serversScreen(panel) {
  const { call, guard } = panel;
  const { servers, allowed } = await call("ai_servers", {});
  const name = input("", { placeholder: "Название" });
  const address = input("", { placeholder: "https://…", inputMode: "url" });
  const key = el("input", { type: "password", autocomplete: "off", placeholder: "если нужен" });
  const again = () => panel.show("servers", {}, { isBack: true });
  const list = el("div", { class: "ai-list" },
    ...servers.map(server => el("div", { class: "ai-card" }, row(el("b", { class: "ai-grow" }, server.name), server.person === panel.person
      && tool("trash", "Отключить", () => sure(panel, `Отключить «${server.name}»? Ключ сотрётся.`,
        "Отключить", async () => (await call("ai_server_remove", { id: server.id }), again())))),
    el("small", {}, server.address), ...server.tools.map(entry => (entry.reads && server.person === panel.person
      ? tick(`${entry.name}: без вопроса. ${entry.words}`, server.free.includes(entry.name), guard(async isOn => {
      server.free = isOn ? [...server.free, entry.name] : server.free.filter(known => known !== entry.name);
      await call("ai_server_save", { id: server.id, address: server.address, free: server.free });
    })) : note(`${entry.name}: всегда спросит. ${entry.words}`))))));
  const form = el("form", { class: "ai-form", onsubmit: guard(async event => {
    event.preventDefault();
    await call("ai_server_save", { name: name.value, address: address.value, ...(key.value ? { key: key.value } : {}) });
    again();
  }) }, field("Название", name), field("Адрес", address, allowed.length ? `Можно: ${allowed.join(", ")}`
    : "Владелец ещё не разрешил ни одного адреса"), field("Ключ", key, "хранится закрытым и больше не показывается"), press("Подключить",
      null, { type: "submit", class: "ai-button is-main" }));
  return { title: "Чужие программы", node: [list, form] };
}
