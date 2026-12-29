// «Управление» (spec WK-07): numbers, all content, places, rules of the whole wiki, terms, holds, what the internet sees. The server
// decides who may;
// people, roles and sign-ins are led by the accounts of the studio, this screen only shows the way there.
import { call, serviceAddress } from "./api.js";
import { formDialog, line } from "./asks.js";
import { csvButton, dayOf, drawTable, openDesk, part, pick, say, tick, tile } from "./deskparts.js";
import { openPagePick } from "./dialogs.js";
import { button, confirmDialog, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { pageLink } from "./pagelist.js";
import { soft } from "./screens.js";
import { setStudio, settings } from "./settings.js";
import { copyText, go, state } from "./state.js";
import { savePaper } from "./takeout.js";
import { saveText } from "./transfer.js";

const DAYS = { 7: "За 7 дней", 28: "За 28 дней", 90: "За 90 дней", 365: "За год" };
const act = work => async () => {
  try {
    await work();
  } catch (error) {
    say(error);
  }
};
// One rule for the pages of this screen: whatever a person changed is asked anew, never guessed.
const change = (operation, given, words, redraw) => act(async () => {
  await call(operation, given);
  toast(words);
  redraw();
});

// ---------------- numbers ----------------
const shown = { days: 28, list: "pages", order: "opened" };
const LISTS = { pages: "Страницы", people: "Люди", searches: "Поиск", spaces: "Места" };
const ORDERS = { opened: "Чаще всего читают", unread: "Реже всего читают", updated: "Свежие правки", old: "Давно не меняли" };

function drawDays(days) {
  const most = Math.max(1, ...days.map(day => day.opened));
  const bars = days.map(day => {
    const bar = make("i", { title: `${day.day}: людей ${day.people}, открытий ${day.opened}` });
    bar.style.height = `${Math.max(4, Math.round(day.opened / most * 100))}%`;
    return bar;
  });
  return make("div", { class: "day-bars", role: "img", "aria-label": `Открытия по дням, больше всего за день: ${most}` }, bars);
}

const LIST_VIEWS = {
  async pages(days, redraw) {
    const { pages } = await call("numbers_pages", { days, order: shown.order });
    return [make("div", { class: "library-tools" }, pick("Порядок", ORDERS, shown.order, value => {
      shown.order = value;
      redraw();
    }), csvButton("numbers_pages", () => ({ days, order: shown.order }), "Страницы")),
    drawTable([["Страница"], ["Открытий", true], ["Людей", true], ["Кто менял"], ["Когда"]],
      pages.map(page => [pageLink(page), page.opened, page.people, page.author || "", dayOf(page.updated)]), "Страниц пока нет.")];
  },
  async people(days) {
    const { people } = await call("numbers_people", { days });
    return [csvButton("numbers_people", () => ({ days }), "Люди"),
      drawTable([["Имя"], ["Открытий", true], ["Правок", true], ["Комментариев", true], ["Последний день"]],
      people.map(row => [make("a", { href: `#/person/${encodeURIComponent(row.name)}`, text: row.name }), row.opened ?? "просит не считать",
        row.edits, row.comments,
        row.last || "не было"]), "Никого нет.")];
  },
  async searches(days) {
    const { searches } = await call("numbers_searches", { days });
    const rows = searches.map(row => [row.words, row.times, row.people, row.found || make("b", { class: "is-late-word", text: "ничего" }),
      row.goes.length ? make("span", {}, row.goes.map(pageLink)) : "не открыли ничего"]);
    return [soft("Слова без имён: видно, чего в вики не хватает. Хранятся три месяца."),
      csvButton("numbers_searches", () => ({ days }), "Поиск"),
      drawTable([["Искали"], ["Раз", true], ["Людей", true], ["Нашлось", true], ["Что открыли"]], rows,
        "За эти дни никто ничего не искал.")];
  },
  async spaces(days) {
    const { spaces } = await call("numbers", { days });
    return [drawTable([["Место"], ["Открытий", true], ["Страниц читали", true]], spaces.map(row => [row.name, row.opened, row.pages]),
      "За эти дни никто ничего не открывал.")];
  },
};
async function drawNumbers(box, redraw) {
  const { days } = shown;
  const [sums, list] = await Promise.all([call("numbers", { days }), LIST_VIEWS[shown.list](days, redraw)]);
  box.append(make("div", { class: "library-tools" }, pick("За сколько дней", DAYS, days, value => {
    shown.days = Number(value);
    redraw();
  }), csvButton("numbers", () => ({ days }), "Дни")),
  make("div", { class: "desk-tiles" }, tile("Людей заходило", sums.people, `из ${sums.all_people}`), tile("Открытий", sums.opened),
    tile("Правок", sums.edits, `людей ${sums.writers}`), tile("Страниц", sums.pages, `новых ${sums.fresh}`)),
  sums.by_day.length ? drawDays(sums.by_day) : soft("За эти дни никто ничего не открывал."),
  make("div", { class: "screen-tabs", role: "group", "aria-label": "Что показать" },
    Object.entries(LISTS).map(([name, label]) => button(label, () => {
    shown.list = name;
    redraw();
  }, { "aria-pressed": String(shown.list === name), data: { numbers: name } }))), ...list);
}

// ---------------- all content ----------------
const asked = { query: "", inside: "", open: "", wide: false, folder: "" };
const CLOSE_WORDS = { internet: "Закрыть в интернете", links: "Отозвать ссылки без входа", guests: "Убрать гостей" };
async function drawContent(box, redraw) {
  const given = () => Object.fromEntries(Object.entries({ ...asked, limit: 200 }).filter(([, value]) => value));
  const answer = await call("content_find", given());
  const chosen = new Set();
  const closeChosen = button("Закрыть выбранное", act(async () => {
    const what = [...new Set(answer.pages.filter(page => chosen.has(page.path)).flatMap(page => page.open))]
      .filter(entry => CLOSE_WORDS[entry]);
    if (!what.length || !await confirmDialog("Закрыть выбранные страницы?",
      `Страниц: ${chosen.size}. ${what.map(entry => CLOSE_WORDS[entry]).join(". ")}. Люди студии видят их как раньше.`, "Закрыть",
      { danger: true })) {
      return;
    }
    const { above } = await call("content_close", { paths: [...chosen], what });
    toast(above.length ? `Ещё видны, потому что открыта страница выше: ${above.length}` : "Закрыто");
    redraw();
  }), { class: "danger small", disabled: true, data: { role: "content-close" } });
  const field = (name, label, placeholder) => make("input",
    { type: "search", "aria-label": label, placeholder, value: asked[name], onchange: event => {
    asked[name] = event.target.value.trim();
    redraw();
  } });
  const rows = answer.pages.map(page => {
    const isWide = page.open.some(entry => CLOSE_WORDS[entry]);
    const mark = make("input", { type: "checkbox", "aria-label": `Выбрать ${page.title}`, disabled: !isWide, onchange: () => {
      chosen[mark.checked ? "add" : "delete"](page.path);
      closeChosen.disabled = !chosen.size;
    } });
    return [mark, pageLink(page),
      make("span", {}, page.open.map(entry => make("span",
      { class: `open-mark ${CLOSE_WORDS[entry] ? "is-wide" : ""}`, text: answer.words[entry] }))),
      page.author, dayOf(page.updated)];
  });
  box.append(make("div", { class: "library-tools" }, field("query", "Найти по названию", "Название или путь"),
    field("inside", "Найти по тексту", "Слова из текста"),
    pick("Кому открыто", { "": "Кому угодно", ...answer.words }, asked.open, value => {
      asked.open = value;
      redraw();
    }), tick("Видно людям не из студии", asked.wide, isOn => {
      asked.wide = isOn;
      redraw();
    }, "content-wide")), make("div", { class: "actions chips" }, closeChosen, csvButton("content_find", given, "Содержимое")),
  soft(`Найдено страниц: ${answer.total}${answer.total > answer.pages.length ? `, показаны первые ${answer.pages.length}`
    : ""}. Закрытые от вас страницы сюда не попадают.`),
  drawTable([[""], ["Страница"], ["Кому открыта"], ["Кто менял"], ["Когда"]], rows, "Таких страниц нет."));
}

// ---------------- places ----------------
function placeDialog(path, title, { places, counts }, names, redraw) {
  const lookup = path.toLowerCase();
  const bans = places[lookup] || [];
  const most = counts[lookup] || {};
  const ticks = Object.entries(names).map(([name, words]) => ({ name, box: tick(`Нельзя ${words}`, bans.includes(name)) }));
  const guests = make("input", { type: "number", min: 0, max: 10000, "aria-label": "Гостей не больше", value: most.guests || 0 });
  const people = make("input", { type: "number", min: 0, max: 10000, "aria-label": "Людей не больше", value: most.people || 0 });
  formDialog(`Правила: ${title}`, [soft("Действуют на это место и всё, что в нём. На странице видно, какой запрет и откуда."),
    ...ticks.map(entry => entry.box),
    line("Гостей не больше", guests, "0: без предела"), line("Людей не больше", people)], "Сохранить", async () => {
    await call("workspace_place",
      { path, bans: ticks.filter(entry => entry.box.input.checked).map(entry => entry.name), guests: Number(guests.value),
      people: Number(people.value) });
    toast("Правила места сохранены");
    redraw();
  });
}
const openWords = place => [place.internet && `в интернете ${place.internet}`, place.links && `ссылок ${place.links}`,
  place.forms && `форм ${place.forms}`].filter(Boolean).join(", ") || "ничего";
async function drawPlaces(box, redraw) {
  const answer = await call("places");
  const banWords = bans => bans.map(name => answer.bans[name]).join(", ") || "нет";
  const menu = place => event => openMenu(event.currentTarget, [
    { label: "Запреты и пределы", icon: "lock", role: "place-rules",
      run: () => placeDialog(place.folder, place.name, rules, answer.bans, redraw) },
    { label: "Взять под управление", icon: "person", role: "place-claim", note: "Стать одним из хозяев",
      run: change("places_claim", { ids: [place.id] }, "Вы среди хозяев этого места", redraw) },
    { label: place.isFree ? "Вернуть под общие правила" : "Отпустить от общих правил", icon: "outside", role: "place-free",
      note: place.isFree ? "" : "Общие запреты перестанут действовать",
        run: change("place_free", { id: place.id, on: !place.isFree }, place.isFree ? "Общие правила снова действуют"
        : "Место ведут его хозяева", redraw) },
  ], { label: place.name });
  const { rules } = await call("workspace");
  box.append(make("div", { class: "desk-tiles" }, tile("Пространств", answer.places.length), tile("Страниц", answer.pages),
    tile("В интернете", answer.internet), tile("Ссылок без входа", answer.links),
    tile("Открытых форм", answer.forms)),
  drawTable([["Пространство"], ["Хозяева"], ["Людей", true], ["Страниц", true], ["Открыто миру"], ["Запреты"], [""]],
    answer.places.map(place => [
    make("a", { href: `#/space/${place.id}`, text: `${place.name}${place.archived ? " (в архиве)" : ""}` }),
      place.owners.join(", ") || make("b", { class: "is-late-word", text: "нет хозяина" }), place.size, place.pages, openWords(place),
    place.isFree ? "свои правила" : banWords(place.bans),
      button("Изменить", menu(place), { class: "quiet small", icon: "settings", data: { place: place.name } })]), "Пространств пока нет."),
  part("Правила для папки или страницы", "Запрет можно поставить на любое место, не только на пространство.",
    make("div", { class: "actions chips" },
    button("Выбрать папку", async () => {
      const folder = await chooseFolder("Для какой папки?");
      if (folder) {
        placeDialog(folder, folder, rules, answer.bans, redraw);
      }
    }, { class: "quiet", icon: "folder", data: { role: "rules-folder" } }), button("Выбрать страницу", async () => {
      const page = await openPagePick("Для какой страницы?");
      if (page) {
        placeDialog(page.path, page.title, rules, answer.bans, redraw);
      }
    }, { class: "quiet", icon: "page" }))));
}

// ---------------- rules ----------------
const RULE_ROWS = [
  ["no_export", "Запретить выгрузку", "Никто не скачивает страницы файлами"],
    ["no_publish", "Запретить публикацию и открытые формы", "Уже открытое сразу закрывается, пока стоит запрет"],
  ["no_guests", "Запретить гостей", "Новых гостей позвать нельзя"],
    ["no_copy", "Запретить копию в другое место", "Копия и перенос остаются внутри своего пространства"],
  ["asking", "Кто может просить доступ", "", { all: "Все", nobody: "Никто" }],
    ["inviting", "Кто добавляет людей на страницы", "", { members: "Кто ведёт страницу", owner: "Только владелец" }],
  ["publishers", "Кто публикует", "", { members: "Кто ведёт страницу", owner: "Только владелец" }],
    ["guest_limit", "Гостей в студии не больше", "0: без предела", "number"],
  ["numbers_for", "Кто видит просмотры страницы", "",
    { all: "Все, кто видит страницу", keepers: "Кто ведёт страницу", owner: "Только владелец" }],
  ["key_makers", "Кто делает ключи и подключает программы", "", { owner: "Только владелец", members: "Любой участник", nobody: "Никто" }],
    ["key_days", "Самый долгий срок ключа, дней", "", "number"],
  ["connections", "Куда вики может ходить", "",
    { all: "Любые сайты", checked: "Только проверенные программы", list: "Только сайты из списка" }],
  ["own_code", "Кто ставит свой код", "Код работает взаперти, без доступа к входу человека",
    { nobody: "Никто", owner: "Только владелец", members: "Любой участник" }],
];
function ruleField([name, label, note, kind], value, save) {
  if (!kind) {
    return make("div", { class: "setting-row" }, tick(label, value, isOn => save(name, isOn), `rule-${name}`), soft(note));
  }
  if (kind === "number") {
    const input = make("input", { type: "number", min: 0, value, "aria-label": label, onchange: () => save(name, Number(input.value)) });
    return line(label, input, note);
  }
  return line(label, pick(label, kind, value, picked => save(name, picked)), note);
}
async function drawRules(box, redraw) {
  const { rules } = await call("workspace");
  const save = (name, value) => call("workspace_set", { changes: { [name]: value } }).then(() => toast("Сохранено"), error => {
    say(error);
    redraw();
  });
  const sites = make("textarea", { rows: 3, "aria-label": "Сайты из списка", placeholder: "example.com", value: rules.sites.join("\n"),
    onchange: () => save("sites", sites.value.split(/[\s,]+/).filter(Boolean)) });
  const makers = pick("Кто создаёт пространства", { members: "Любой участник", owner: "Только владелец" }, settings.studio.space_makers
    || "members",
    value => setStudio({ space_makers: value }).then(() => toast("Сохранено"), say));
  box.append(soft("Правило действует сразу на всех, агентов тоже. Для одного места запрет ставят на вкладке «Места»."),
    make("div", { class: "desk-rules" }, RULE_ROWS.map(entry => ruleField(entry, rules[entry[0]], save)),
      line("Кто создаёт пространства", makers),
      line("Сайты из списка", sites, "По одному в строке. *.example.com разрешает и всё, что под ним.")),
    await domainPart(redraw), part("Люди, роли, входы", "Вход, второй шаг, роли, гости и журнал общие для Трекера, Вики и Досок.",
      make("div", { class: "actions chips" },
      make("a", { class: "button-link", href: "#/people/admin", text: "Люди и группы" }),
        make("a", { class: "button-link", href: "../tracker/#/admin", target: "_blank", rel: "noopener",
        text: "Управление входами в Трекере" }))));
}
async function domainPart(redraw) {
  const { domains } = await call("mail_domain");
  const name = make("input", { "aria-label": "Домен студии", placeholder: "studio.com", autocomplete: "off" });
  const run = (given, words) => act(async () => {
    await call("mail_domain", given());
    toast(words);
    redraw();
  });
  return part("Домен студии", "Запись в DNS доказывает, что домен ваш. Потом адреса на нём подключаются к сайтам вики без новой записи.",
    make("div", { class: "rows" },
      domains.map(domain => make("div", { class: "list-row", data: { domain: domain.name } },
      make("div", {}, make("b", { text: domain.name }),
      make("small", { text: domain.state === "ok" ? "Подтверждён"
        : `Добавьте запись TXT: ${domain.record.name} = ${domain.record.value}` })),
    make("div", { class: "actions" }, domain.state === "ok" ? null
      : button("Скопировать запись", () => copyText(`${domain.record.name} TXT ${domain.record.value}`, "Запись скопирована"),
      { class: "quiet small", icon: "copy" }),
      domain.state === "ok" ? null : button("Проверить", run(() => ({ name: domain.name }), "Проверено"),
        { class: "quiet small", data: { role: "domain-check" } }),
      button("Убрать", run(() => ({ name: domain.name, remove: true }), "Домен убран"), { class: "quiet small is-danger" }))))),
    make("div", { class: "library-tools" }, name,
      button("Добавить", run(() => ({ name: name.value }), "Теперь добавьте запись в DNS"),
      { class: "quiet", data: { role: "domain-add" } })));
}

// ---------------- terms ----------------
async function drawTerms(box, redraw) {
  const [{ rules }, gone] = await Promise.all([call("workspace"), call("gone_list")]);
  const number = (label, value, note) => {
    const input = make("input", { type: "number", min: 0, max: 3650, value, "aria-label": label });
    return { input, element: line(label, input, note) };
  };
  const trash = number("Корзина чистится сама через, дней", settings.studio.trash_days || 0, "0: никогда");
  const kept = number("Стёртое можно вернуть ещё, дней", rules.gone_days, "0: стёртое не хранится");
  const history = number("История версий хранится, дней", rules.history_days,
    "0: всегда. Иначе от 30. Последняя версия и названные остаются");
  const save = act(async () => {
    const [goneDays, historyDays] = [Number(kept.input.value), Number(history.input.value)];
    const look = await call("keep_look", { gone_days: goneDays, history_days: historyDays });
    const words = [look.versions && historyDays ? `версий: ${look.versions}` : "", look.pages && goneDays ? `стёртых страниц: ${look.pages}`
      : ""].filter(Boolean).join(", ");
    const isShorter = words || (Number(trash.input.value) > 0 && Number(trash.input.value) !== settings.studio.trash_days);
    if (isShorter && !await confirmDialog("Поставить такие сроки?",
      `${words ? `Ночью навсегда уйдут ${words}. ` : ""}${Number(trash.input.value)
      ? `Страницы старше ${trash.input.value} дн. уйдут из корзины сами. ` : ""}Заморозка сильнее любого срока.`, "Поставить",
      { danger: true })) {
      return;
    }
    await setStudio({ trash_days: Number(trash.input.value) });
    await call("workspace_set", { changes: { gone_days: goneDays, history_days: historyDays } });
    toast("Сроки сохранены");
    redraw();
  });
  const chosen = new Set();
  const erase = button("Стереть выбранное навсегда", act(async () => {
    if (await confirmDialog("Стереть навсегда?", `Страниц: ${chosen.size}. Вернуть их не сможет никто, только из истории git на ПК студии.`,
      "Стереть", { danger: true })) {
      await call("gone_erase", { ids: [...chosen] });
      toast("Стёрто навсегда");
      redraw();
    }
  }), { class: "danger small", disabled: true, data: { role: "gone-erase" } });
  const rows = gone.pages.map(page => {
    const mark = make("input", { type: "checkbox", "aria-label": `Выбрать ${page.title}`, onchange: () => {
      chosen[mark.checked ? "add" : "delete"](page.id);
      erase.disabled = !chosen.size;
    } });
    return [mark, page.title, page.path.split("/").slice(0, -1).join("/"), page.trashed_by || "", page.until ? `до ${dayOf(page.until)}`
      : "", button("Вернуть", act(async () => {
      const { path } = await call("gone_restore", { id: page.id });
      toast("Страница снова на месте");
      go(`#/page/${encodeURIComponent(path)}`);
    }), { class: "quiet small", icon: "undo", data: { back: page.title } })];
  });
  box.append(soft("Сначала все сроки стоят на нуле: вики сама ничего не стирает."),
    make("div", { class: "desk-rules" }, trash.element, kept.element, history.element),
    make("div", { class: "actions chips" }, button("Сохранить сроки", save, { class: "primary", data: { role: "terms-save" } }),
      make("a", { class: "button-link", href: "#/trash", text: "Открыть корзину" })),
    part("Стёртые страницы", gone.days ? "Их уже нет в корзине. Вернутся на прежнее место."
      : "Пока срок равен нулю, стёртое из корзины здесь не остаётся.", rows.length ? make("div", { class: "actions chips" }, erase) : null,
      drawTable([[""], ["Страница"], ["Где лежала"], ["Кто убрал"], ["Хранится"], [""]], rows, "Пусто.")));
}

// ---------------- holds ----------------
async function drawHolds(box, redraw) {
  const { holds } = await call("holds");
  const openNew = () => {
    const title = make("input", { "aria-label": "Имя заморозки", required: true, maxlength: 100 });
    const about = make("input", { "aria-label": "Зачем", maxlength: 1000 });
    const people = make("input", { "aria-label": "Чьи страницы", placeholder: "Имена через запятую" });
    const places = [];
    const chosen = make("span", { class: "soft", text: "" });
    formDialog("Новая заморозка",
      [soft("Страницы, которые писали или меняли эти люди, и всё в этих папках нельзя будет стереть, пока заморозку не снимут."),
      line("Имя", title), line("Зачем", about),
      line("Чьи страницы", people), make("div", { class: "actions chips" }, button("Добавить папку", async () => {
        const folder = await chooseFolder("Какая папка?");
        if (folder && !places.includes(folder)) {
          places.push(folder);
          chosen.textContent = places.join(", ");
        }
      }, { class: "quiet small", icon: "folder" }), chosen)], "Заморозить", async () => {
      await call("hold_make", { title: title.value, about: about.value,
        people: people.value.split(",").map(word => word.trim()).filter(Boolean), places });
      toast("Заморожено");
      redraw();
    });
  };
  const paperOf = (full, names) => [`# Заморозка «${full.title}»`, `${full.about || ""}`,
    `Чьи страницы и какие места: ${names}. Поставил ${full.author}, ${timeText(full.created)}.`,
    ["| Страница | Путь | Кто менял | Изменена | Где |", "|---|---|---|---|---|",
      ...full.pages.map(page => `| ${[page.title, page.path, page.author || "", timeText(page.updated),
      page.trashed ? "в корзине" : ""].map(word => word.replaceAll("|", "/")).join(" | ")} |`)].join("\n")].filter(Boolean).join("\n\n");
  const show = hold => act(async () => {
    const full = await call("hold_show", { id: hold.id });
    const names = [...full.people, ...full.places].join(", ");
    openDialog(hold.title, make("div", { class: "dialog-body" },
      soft(`${names}. Страниц: ${full.pages.length}${full.more ? " и больше" : ""}`),
      make("div", { class: "actions chips" }, csvButton("hold_show", () => ({ id: hold.id }), hold.title),
        button("PDF", act(() => savePaper(`Заморозка «${hold.title}»`, paperOf(full, names))),
        { class: "quiet small", icon: "download", data: { role: "hold-pdf" } })),
      drawTable([["Страница"], ["Кто менял"], ["Когда"], ["Где"]],
        full.pages.map(page => [pageLink(page), page.author || "", dayOf(page.updated), page.trashed ? "в корзине" : ""]),
        "Под ней пока ничего нет.")), { wide: true });
  });
  box.append(soft("Заморозка сильнее корзины, сроков и любой команды: база сама не отдаёт такие страницы. Люди об этом не узнают."),
    make("div", { class: "actions chips" },
    button("Новая заморозка", openNew, { class: "primary", icon: "plus", data: { role: "hold-new" } })),
      drawTable([["Имя"], ["Поставил"], ["Состояние"], [""]], holds.map(hold => [hold.title, `${hold.author}, ${dayOf(hold.created)}`,
    hold.isLive ? "действует" : `снята ${dayOf(hold.closed)}`,
      hold.isLive ? make("div", { class: "actions" },
      button("Что под ней", show(hold), { class: "quiet small", data: { hold: hold.title } }), button("Снять", act(async () => {
      if (await confirmDialog("Снять заморозку?", "Страницы снова можно будет стереть.", "Снять", { danger: true })) {
        await call("hold_close", { id: hold.id });
        redraw();
      }
    }), { class: "quiet small is-danger", data: { role: "hold-close" } })) : ""]), "Заморозок нет."));
}

// ---------------- what the internet sees ----------------
export async function drawOpened(box, redraw) {
  const answer = await call("sites");
  const chosen = new Set();
  const close = button("Закрыть выбранное", act(async () => {
    if (await confirmDialog("Закрыть для интернета?", `Страниц: ${chosen.size}. Ссылки на них сразу перестанут открываться.`, "Закрыть",
      { danger: true })) {
      await call("sites_close", { ids: [...chosen] });
      toast("Закрыто");
      redraw();
    }
  }), { class: "danger small", disabled: true, data: { role: "sites-close" } });
  const rows = answer.pages.map(page => {
    const mark = make("input", { type: "checkbox", "aria-label": `Выбрать ${page.title}`, onchange: () => {
      chosen[mark.checked ? "add" : "delete"](page.id);
      close.disabled = !chosen.size;
    } });
    return [mark, pageLink(page), page.children ? "со вложенными" : "одна страница", page.isFound ? "да" : "нет",
      `${page.author || ""}, ${dayOf(page.created)}`, page.until ? `до ${page.until}` : "без срока",
      make("a", { href: `${serviceAddress()}/p/${page.slug || page.id}`, target: "_blank", rel: "noopener", text: "Открыть" })];
  });
  box.append(...[answer.closedBy ? make("p", { class: "problem", text: answer.closedBy }) : null,
    part("Страницы в интернете", "", rows.length ? make("div", { class: "actions chips" }, close) : null,
    drawTable([[""], ["Страница"], ["Сколько"], ["Находится поиском"], ["Кто открыл"], ["Срок"], [""]], rows, "В интернете ничего нет.")),
  part("Открытые формы", "",
    drawTable([["Страница"], ["Кто открыл"]], answer.forms.map(form => [pageLink(form), `${form.author || ""}, ${dayOf(form.created)}`]),
    "Открытых форм нет.")),
  part("Ссылки без входа", "",
    drawTable([["Страница"], ["Что можно"], ["Кто сделал"], ["Срок"]],
    answer.links.map(link => [pageLink(link), link.level === "view" ? "читать" : link.level === "comment" ? "комментировать" : "править",
    `${link.author || ""}, ${dayOf(link.created)}`, link.until ? `до ${link.until}` : "без срока"]), "Таких ссылок нет."))]
      .filter(Boolean));
}

// ---------------- people ----------------
const ROLES = { owner: "владелец", member: "участник", tester: "тестировщик", guest: "гость" };
async function drawPeople(box) {
  const { people, knowsSignins } = await call("people_panel");
  const tracker = state.config.tracker || "../tracker/";
  const steps = { true: "есть", false: make("b", { class: "is-late-word", text: "нет" }) };
  const cell = value => (value instanceof Node ? value.cloneNode(true) : value);
  box.append(soft("Роль, паузу, второй шаг и входы меняют в Трекере: вход один на все сервисы."),
    make("div", { class: "actions chips" },
      make("a", { class: "button quiet", href: `${tracker}#/admin?part=people`, text: "Люди в Трекере", target: "_blank",
        rel: "noopener" }),
      csvButton("people_panel", () => ({}), "Люди вики")),
    knowsSignins ? "" : make("p", { class: "problem", text: "Трекер не сказал, кто когда входил. Обновите страницу или войдите заново." }),
    drawTable([["Имя"], ["Роль"], ["Последний вход"], ["Второй шаг"], ["Открывал вики"], ["Ключей", true], ["Места"]],
      people.map(row => [make("a", { href: `#/person/${encodeURIComponent(row.name)}`, text: row.name }),
        `${ROLES[row.role] || row.role}${row.paused ? ", на паузе" : ""}`, row.last_signin ? dayOf(row.last_signin)
          : row.second_step === null ? "неизвестно" : "не было",
        cell(steps[row.second_step] ?? "неизвестно"), row.last_open ? dayOf(Date.parse(row.last_open)) : "не было", row.keys,
          row.places.join(", ") || "общие папки"]),
      "Людей пока нет."));
}

// ---------------- the journal ----------------
const KINDS = {
  pages: ["Страницы и папки", ["create", "move", "trash", "restore", "duplicate", "section_move", "archive", "trash_delete", "trash_clear", "take_back", "gone_restore",
    "gone_erase", "import_finish", "import_undo", "snapshot_back", "public_copy", "file_add", "file_remove"]],
  access: ["Доступ", ["access_set", "access_answer", "private_place", "web_link_make", "web_link_close", "table_access_set", "helper_let", "helper_end", "studio_set"]],
  spaces: ["Пространства и люди", ["space_make", "space_set", "space_people", "space_join", "space_leave", "space_archive", "space_remove", "space_link", "space_enter",
    "person_handover", "places_claim", "place_free", "studio_delete"]],
  open: ["Публикации", ["publish", "unpublish", "site_set", "sites_close", "site_domain", "form_share", "booking_link_save", "booking_link_state"]],
  taken: ["Выгрузки", ["export", "export_plan"]],
  keys: ["Ключи и программы", ["key_set", "key_owners", "key_close", "program_save", "program_state", "events_set", "events_close", "hook_set", "hook_delete",
    "hooks_switch", "script_save", "script_set", "script_secret", "script_remove", "source_make", "source_close", "studio_key_stop"]],
  rules: ["Правила и хранение", ["workspace_set", "workspace_place", "hold_make", "hold_close", "content_close", "ai_settings"]],
};
const wanted = { person: "", agent: "", kind: "", since: "", until: "", place: "", refused: false };
const EXPORT_MOST = 20000;
const dayStart = day => new Date(`${day}T00:00:00`).getTime();
const askOf = () => ({ ...(wanted.person ? { person: wanted.person } : {}), ...(wanted.agent ? { agent: wanted.agent } : {}),
  ...(wanted.kind ? { kinds: KINDS[wanted.kind][1] } : {}), ...(wanted.place ? { place: wanted.place } : {}), ...(wanted.refused ? { refused: true } : {}),
  ...(wanted.since ? { since: dayStart(wanted.since) } : {}), ...(wanted.until ? { until: dayStart(wanted.until) + 86400000 } : {}) });
const nameOf = person => state.people.find(entry => entry.id === person)?.name || (person === "guest" ? "гость" : person);
const aboutOf = target => target.replace(/^path:/, "").replace(/^[a-z_]+:/, "");
const cellsOf = (row, words) => [timeText(row.created), nameOf(row.person), row.agent || "", words[row.operation] || row.operation, aboutOf(row.target || ""),
  row.outcome === "ok" ? "" : "отказ"];
const JOURNAL_COLUMNS = ["Когда", "Кто", "Чьими руками", "Что", "О чём", "Чем кончилось"];

async function journalFile() {
  const lines = [JOURNAL_COLUMNS];
  let before = 0;
  for (;;) {
    const { rows, more, words } = await call("journal", { ...askOf(), limit: 200, ...(before ? { before } : {}) });
    lines.push(...rows.map(row => cellsOf(row, words)));
    if (!more || lines.length > EXPORT_MOST) {
      break;
    }
    before = rows.at(-1).id;
  }
  // A cell that begins as a formula would be counted by the program that opens the file.
  const cell = value => `"${String(value).replace(/^[=+\-@\t]/, "'$&").replaceAll("\"", "\"\"")}"`;
  saveText(`\ufeff${lines.map(line => line.map(cell).join(",")).join("\r\n")}`, "Журнал вики.csv", "text/csv");
  toast(lines.length > EXPORT_MOST ? `В файле последние ${EXPORT_MOST} строк. Остальное заберите, сузив дни` : "Сохранено");
}

async function drawJournal(box, redraw) {
  const set = name => value => {
    wanted[name] = value;
    redraw();
  };
  const day = (label, name) => line(label, make("input", { type: "date", value: wanted[name], "aria-label": label, onchange: event => set(name)(event.target.value) }));
  const { rows, more, words } = await call("journal", { ...askOf(), limit: 100 });
  const shownRows = [...rows];
  const table = make("div");
  let isMore = more;
  const draw = () => table.replaceChildren(...[drawTable(JOURNAL_COLUMNS.map(name => [name]), shownRows.map(row => cellsOf(row, words)
    .map((cell, index) => (index === 5 && cell ? make("b", { class: "is-late-word", text: cell }) : cell))), "За эти дни по такому отбору ничего нет."),
  isMore ? make("div", { class: "actions" }, button("Раньше", act(async () => {
    const next = await call("journal", { ...askOf(), limit: 100, before: shownRows.at(-1).id });
    shownRows.push(...next.rows);
    Object.assign(words, next.words);
    isMore = next.more;
    draw();
  }), { class: "quiet", data: { role: "journal-more" } })) : null].filter(Boolean));
  draw();
  const place = wanted.place;
  box.append(soft("Правки самих слов смотрите в «Истории» страницы: здесь действия. Журнал хранится 400 дней."),
    make("div", { class: "library-tools" },
      pick("Кто", Object.fromEntries([["", "Все люди"], ...state.people.map(person => [person.id, person.name])]), wanted.person, set("person")),
      pick("Чьими руками", { "": "Люди и агенты", no: "Сами люди", yes: "Агенты от их имени" }, wanted.agent, set("agent")),
      pick("Что", Object.fromEntries([["", "Все действия"], ...Object.entries(KINDS).map(([key, [title]]) => [key, title])]), wanted.kind, set("kind")),
      button(place ? `Папка: ${place.split("/").pop()}` : "Все папки", act(async () => set("place")(place ? "" : await chooseFolder("Какая папка?") || "")),
        { class: "quiet small", icon: place ? "close" : "folder", data: { role: "journal-place" } }),
      tick("Только отказы", wanted.refused, set("refused"), "journal-refused")),
    make("div", { class: "date-pair" }, day("С какого дня", "since"), day("По какой день", "until")),
    make("div", { class: "actions chips" }, button("Файлом", act(journalFile), { class: "quiet small", icon: "download", data: { role: "journal-csv" } }),
      make("a", { class: "button quiet", href: `${state.config.tracker || "../tracker/"}#/admin?part=journal`, target: "_blank", rel: "noopener",
        text: "Входы и роли: журнал Трекера" })), table);
}

const TABS = { "": { label: "Числа", draw: drawNumbers }, content: { label: "Содержимое", draw: drawContent },
  places: { label: "Места", draw: drawPlaces }, people: { label: "Люди", draw: drawPeople }, rules: { label: "Правила", draw: drawRules },
  terms: { label: "Хранение", draw: drawTerms }, holds: { label: "Заморозки", draw: drawHolds },
    open: { label: "Открыто миру", draw: drawOpened }, journal: { label: "Журнал", draw: drawJournal } };
// The journal is read by the owner alone, so nobody else is led to a closed door.
const tabsOf = () => (state.me?.role === "owner" ? TABS : Object.fromEntries(Object.entries(TABS).filter(([name]) => name !== "journal")));
export const openAdmin = (value, isCurrent) => openDesk({ address: "admin", title: "Управление", tabs: tabsOf(), value, isCurrent });
