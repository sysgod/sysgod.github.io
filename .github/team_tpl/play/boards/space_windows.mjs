// Windows of teams and spaces (spec BD-03 §8): make and change, people, news, overview, ready spaces, merge and delete.
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, pickFiles, saveFile, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { button, choose, day, fold, guarded, iconFace, many, picker, smallPicture, studioPeople, tick } from "./page_parts.mjs";
import { copyText } from "./manage.mjs";
import { ticksFor } from "./closed_ticks.mjs";

export const SPACE_LEVEL = [["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет"], ["content", "ведёт доски"],
  ["manage", "управляет"]];
const STUDIO = [["", "Вся студия, каждый по своей роли"], ["comment", "Вся студия, но только смотрит и комментирует"],
  ["view", "Вся студия, но только смотрит"],
  ["closed", "Только свои люди"]];
const DOOR = [["hidden", "Не видна тем, кто не в ней"], ["ask", "Видна, входят по просьбе"], ["open", "Видна, входят сами"]];
const PEOPLE_OF_TEAM = [["", "не видят"], ["view", "смотрят"], ["comment", "комментируют"], ["edit", "меняют"]];
const ICONS = ["🚂", "🎮", "🎨", "🧩", "📣", "💡", "🗺️", "🧪", "🎵", "📦", "🏁", "⭐"];

// ---------------------------------------------------------------- an icon: an emoji or an own picture

export function iconChoice(value, run) {
  const face = element("span", { class: "iconnow" }, iconFace(value) || icon("board", 24));
  const set = next => {
    face.replaceChildren(iconFace(next) || icon("board", 24));
    run(next);
  };
  return element("div", { class: "iconchoice", role: "group", "aria-label": "Значок" }, face,
    ICONS.map(emoji => element("button", { type: "button",
    "data-icon": emoji, "aria-label": `Значок ${emoji}`, onclick: () => set(emoji) }, emoji)),
  iconButton("picture", "Своя картинка", guarded(async () => {
    const [file] = await pickFiles("image/png,image/jpeg,image/webp");
    file && set(await smallPicture(file));
  }), { "data-action": "icon-file" }), iconButton("close", "Без значка", () => set(""), { "data-action": "icon-off" }));
}

export function openIcon(title, value, save) {
  const close = openDialog(title, iconChoice(value, guarded(async next => {
    await save(next);
    close();
  })));
}

// ---------------------------------------------------------------- make and change

export async function openMake({ kind = "space", parent = "", onDone }) {
  const [{ blueprints }, { spaces }] = await Promise.all([kind === "space" ? call("blueprints", {}) : { blueprints: [] },
    call("spaces", {})]);
  const teams = spaces.filter(space => space.kind === "team" && ["content", "manage"].includes(space.level));
  let chosenIcon = "";
  const ready = element("div", { class: "templates choice", role: "radiogroup", "aria-label": "Из чего начать" },
    [{ id: "", title: "Пустое", about: "свои доски и разделы" },
    ...blueprints].map(({ id, title, about, icon: emoji, accepted, sections = [] }) => element("label",
      { class: "template", "data-blueprint": id },
    element("input", { type: "radio", name: "blueprint", value: id, ...(id ? {} : { checked: true }) }),
    element("b", {}, iconFace(emoji), title, accepted ? element("i", { class: "accepted", title: "Принято студией" }, " ✓") : null),
    element("span", { class: "muted" }, about || sections.map(section => section.name || section).join(", ")))));
  formDialog(kind === "team" ? "Новая команда" : "Новое пространство", [
    field("Название", element("input", { name: "title", maxlength: 80, required: kind === "team", autocomplete: "off",
      placeholder: kind === "team" ? "Художники"
      : "Rail Empire" })),
    iconChoice("", value => {
      chosenIcon = value;
    }),
    field("Для чего", element("input", { name: "about", maxlength: 200, autocomplete: "off" })),
    kind === "space" && teams.length ? field("В команде", choose([["", "Без команды"], ...teams.map(team => [team.id, team.title])],
      parent, () => {}, { name: "parent" })) : null,
    kind === "team" ? field("Кто входит", choose(DOOR, "ask", () => {}, { name: "privacy" })) : null,
    kind === "space" ? ready : null], "Создать", async given => {
    const filled = Object.fromEntries(Object.entries({ ...given, icon: chosenIcon }).filter(([, value]) => value));
    onDone(await call("space_make", { kind, ...filled }));
  }, { wide: kind === "space" });
}

export function openSpaceSettings(space, onDone) {
  const isTeam = space.kind === "team";
  const set = (given, message = "Сохранено") => guarded(async () => {
    Object.assign(space, await call("space_set", { space: space.id, ...given }));
    onDone(space);
  }, message)();
  const rule = (name, value) => set({ rules: { [name]: value } });
  const line = (name, label) => element("input", { name, maxlength: name === "title" ? 80 : 200, value: space[name] || "",
    "aria-label": label,
    onchange: event => set({ [name]: event.currentTarget.value }) });
  const { rules } = space;
  openDialog(isTeam ? "Команда" : "Пространство", element("div", { class: "stack" }, field("Название", line("title", "Название")),
    iconChoice(space.icon, value => set({ icon: value })), field("Для чего", line("about", "Для чего")),
    field("Кому открыто", choose(STUDIO, space.studio, value => set({ studio: value }), { "data-space-rule": "studio" })),
    isTeam ? field("Дверь", choose(DOOR, space.privacy, value => set({ privacy: value }), { "data-space-rule": "privacy" })) : null,
    !isTeam && space.parent ? field(`Люди команды «${space.parent_title}»`, choose(PEOPLE_OF_TEAM, space.parent_level,
      value => set({ parent_level: value }),
      { "data-space-rule": "parent_level" })) : null,
    fold("spacerules", "Правила досок внутри",
      field("Людей на доску зовут", choose([["", "как у студии"], ["manage", "владелец и совладельцы"],
        ["edit", "все, кто меняет доску"]], rules.inviters || "",
        value => rule("inviters", value), { "data-space-rule": "inviters" })),
      field("Ссылка без входа", choose([["", "как у студии"], ["nobody", "нельзя"], ["view", "смотреть"], ["comment", "комментировать"],
        ["edit", "менять"]], rules.link || "",
        value => rule("link", value), { "data-space-rule": "link" })),
      field("Шаблоны для всей студии", choose([["", "как у студии"], ["edit", "все, кто меняет доску"], ["manage", "владельцы доски"]],
        rules.templates_by || "",
        value => rule("templates_by", value), { "data-space-rule": "templates_by" })),
      tick("У досок могут быть совладельцы", rules.coowners !== false, isOn => rule("coowners", isOn),
        { "data-space-rule": "coowners" }))));
}

// ---------------------------------------------------------------- people

export async function openSpacePeople(spaceId, onDone) {
  const box = element("div", { class: "access stack" });
  openDialog("Люди", box);
  const known = await studioPeople();
  const act = (operation, given, message) => guarded(async () => {
    await call(operation, { space: spaceId, ...given });
    await load();
    onDone();
  }, message);
  async function load() {
    const space = await call("space_read", { space: spaceId });
    const isLeader = space.level === "manage";
    const isTeam = space.kind === "team";
    const address = element("div");
    const asks = (space.asks || []).map(ask => element("div", { class: "askbox", "data-space-ask": ask.person },
      element("div", {}, element("b", {}, ask.name), " просится войти. ",
      ask.text), element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "space-yes",
      onclick: act("space_answer", { person: ask.person, yes: true }, `${ask.name} в команде`) }, "Впустить"),
    button("Отказать", "space-no", act("space_answer", { person: ask.person, yes: false }, "Отказ отправлен")))));
    const link = isLeader && isTeam ? fold("teamlink", `Ссылка, по которой входят${space.link ? ": включена" : ""}`, address,
      space.link ? element("p", { class: "muted" },
        `Работает до ${day(space.link.until)}. Старый адрес не показывается: сделайте новый, прежний погаснет.`) : null,
      element("div", { class: "actions" }, button(space.link ? "Новая ссылка" : "Сделать ссылку", "team-link", guarded(async () => {
        const { key } = await call("space_link", { space: spaceId, on: true, level: "edit", days: 30 });
        const place = `${location.href.split(/[?#]/)[0]}#/enter/${key}`;
        address.replaceChildren(element("div", { class: "askbox" }, element("input",
          { readonly: true, value: place, "aria-label": "Адрес", "data-team-address": "" }),
          button("Скопировать", "team-link-copy", () => copyText(place, "Адрес скопирован"))));
      })), space.link ? button("Выключить", "team-link-off", act("space_link", { on: false }, "Ссылка выключена")) : null)) : null;
    box.replaceChildren(...[...asks, element("div", { class: "person-row" }, element("span", { class: "grow" }, space.owner_name),
      element("span", { class: "muted" }, "владелец")),
      ...space.people.filter(entry => entry.person !== space.owner).map(entry => element("div",
        { class: "person-row", "data-person": entry.person },
        element("span", { class: "grow" }, entry.name || entry.person), isLeader
          ? choose(SPACE_LEVEL, entry.level, level => act("space_access",
          { people: [{ ...entry, level }] }, "Право изменено")(), { "aria-label": `Что может ${entry.name}` })
            : element("span", { class: "muted" },
          SPACE_LEVEL.find(([id]) => id === entry.level)?.[1]),
        isLeader ? iconButton("close", `Убрать: ${entry.name}`, act("space_access", { people: [{ ...entry, level: "" }] },
          "Человек убран"), { class: "tool small" }) : null)),
      isLeader || (space.rules.inviters === "edit" && space.level === "edit")
        ? picker(known, [space.owner, ...space.people.map(entry => entry.person)], ({ id, name }) =>
        act("space_access", { people: [{ person: id, name, level: "edit" }] }, `${name}: теперь здесь`)(),
          { "data-action": "space-person" }) : null,
      link, element("div", { class: "actions" }, isLeader ? button("Таблицей", "space-table", guarded(async () => {
        const { name, table } = await call("space_people_table", { space: spaceId });
        saveFile(name, new Blob([`\ufeff${table.replace(/^\ufeff/, "")}`], { type: "text/csv" }));
      })) : null, space.owner !== (await call("spaces", {})).me ? button(isTeam ? "Выйти из команды" : "Выйти", "space-leave",
        guarded(async () => {
        await call("space_leave", { space: spaceId });
        document.querySelector(".layer")?.remove();
        location.hash = "#/spaces";
      }, "Вы вышли")) : null)].filter(Boolean));
  }
  await load();
}

// ---------------------------------------------------------------- news and overview

const newsLine = (entry, mayRemove, remove) => element("article", { class: "newsline", "data-news": entry.id },
  element("b", {}, entry.title || entry.author_name),
  element("p", {}, entry.text),
    element("small", { class: "muted" },
    `${entry.author_name}, ${timeAgo(entry.created)}${entry.shared_from ? ` · из «${entry.shared_from}»` : ""}`),
  entry.board ? element("a", { href: `#/${entry.board}` }, "Открыть доску") : null,
    mayRemove ? iconButton("trash", "Убрать новость", () => remove(entry), { class: "tool small" }) : null);

export async function openNews(space, boards, onDone) {
  const { news } = await call("space_news", { space: space.id });
  const { spaces } = await call("spaces", {});
  const others = spaces.filter(entry => entry.id !== space.id && ["edit", "content", "manage"].includes(entry.level));
  const mayWrite = ["edit", "content", "manage"].includes(space.level);
  const list = element("div", { class: "stack" });
  const show = rows => list.replaceChildren(...(rows.length ? rows.map(entry => newsLine(entry, mayWrite, guarded(async () => {
    await call("space_news_remove", { space: space.id, news: entry.id });
    show((await call("space_news", { space: space.id })).news);
    onDone();
  }))) : [element("p", { class: "muted" }, "Новостей ещё не было.")]));
  show(news);
  const form = !mayWrite ? null : element("form", { class: "stack", onsubmit: event => {
    event.preventDefault();
    const given = Object.fromEntries(new FormData(form));
    guarded(async () => {
      await call("space_news_add", { space: space.id, text: given.text, ...(given.title ? { title: given.title } : {}),
        ...(given.board ? { board: given.board } : {}),
        to: given.to ? [given.to] : [] });
      form.reset();
      show((await call("space_news", { space: space.id })).news);
      onDone();
    }, "Новость вышла, люди получат уведомление")(form.querySelector("[type=submit]"));
  } }, element("input", { name: "title", maxlength: 100, placeholder: "Заголовок", "aria-label": "Заголовок" }),
  element("textarea", { name: "text", rows: 3, required: true, maxlength: 2000, placeholder: "Что нового", "aria-label": "Что нового" }),
  boards.length ? choose([["", "Без доски"], ...boards.map(board => [board.id, board.title])], "", () => {},
    { name: "board", "aria-label": "О какой доске" }) : null,
  others.length ? choose([["", "Только здесь"], ...others.map(entry => [entry.id, `И в «${entry.title}»`])], "", () => {},
    { name: "to", "aria-label": "Где ещё" }) : null,
  element("button", { type: "submit", class: "primary" }, "Написать"));
  openDialog("Новости", element("div", { class: "stack" }, form, list), { wide: true });
}

export function overviewPart(space, onDays, days) {
  const box = element("section", { class: "overview", "data-part": "overview" }, element("p", { class: "muted" }, "Смотрю…"));
  call("space_overview", { space: space.id, days }).then(({ changed, boards, people, news }) => {
    const objects = changed.reduce((sum, board) => sum + board.who.reduce((part, entry) => part + entry.objects, 0), 0);
    box.replaceChildren(...[element("header", {}, element("h2", {}, "Что поменялось"),
      choose([["1", "за день"], ["7", "за неделю"], ["30", "за месяц"]], String(days),
      value => onDays(Number(value)), { "aria-label": "За сколько", "data-action": "overview-days" })),
    element("p", {}, `${many(boards, "доска", "доски", "досок")}, менялось ${changed.length}, объектов ${objects}, людей ${people}`),
    changed.length ? element("ul", { class: "rows" }, changed.slice(0, 8).map(board => element("li", {},
      element("a", { class: "row", href: `#/${board.id || board.board}` },
      element("b", {}, board.title),
        element("span", { class: "muted" }, board.who.map(entry => `${entry.name}: ${entry.objects}`).join(", ")))))) : null,
    news?.length ? newsLine(news[0], false) : null].filter(Boolean));
  }).catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return box;
}

// ---------------------------------------------------------------- a space as a pattern, two into one, the end

export async function openBlueprint(space, onDone = () => {}) {
  const box = element("div", { class: "stack" });
  const ticks = await ticksFor({ space: space.id }).catch(() => ({ node: null, opened: () => [] }));
  const show = ({ blueprints, may_accept: mayAccept }) => {
    const act = (operation, given, message) => guarded(async () => show(await call(operation,
      given).then(answer => (answer.blueprints ? answer : call("blueprints", {})))), message);
    box.replaceChildren(element("p", {}, "Разделы и доски сохранятся так, как стоят сейчас. Комментарии и люди не войдут."), ticks.node || "",
      element("form", { class: "inline", onsubmit: event => {
        event.preventDefault();
        act("blueprint_save", { space: space.id, title: event.currentTarget.title.value, access: "me",
          closed: ticks.opened() },
          "Готовое пространство сохранено")();
        onDone();
      } }, element("input", { name: "title", value: space.title, maxlength: 80, required: true, "aria-label": "Название" }),
      element("button", { type: "submit", class: "primary" }, "Сохранить")),
      ...blueprints.filter(entry => entry.may_change).map(entry => element("div", { class: "person-row", "data-own-blueprint": entry.id },
        element("input", { class: "grow", value: entry.title, maxlength: 80, "aria-label": "Название",
          onchange: event => act("blueprint_save",
          { blueprint: entry.id, title: event.currentTarget.value }, "Сохранено")() }),
        choose([["me", "только я"], ["studio", "вся студия"]], entry.access,
          access => act("blueprint_save", { blueprint: entry.id, access }, "Сохранено")(), { "aria-label": "Кому видно" }),
        mayAccept ? iconButton("check", entry.accepted ? "Снять отметку «принято»" : "Принято студией",
          act("blueprint_save", { blueprint: entry.id, accepted: !entry.accepted }, "Сохранено"),
          { "aria-pressed": String(!!entry.accepted), "data-action": "blueprint-accept" }) : null,
        iconButton("redo", "Взять доски из этого пространства заново", (...pressed) => act("blueprint_save", { blueprint: entry.id, space: space.id,
          closed: ticks.opened() }, "Содержимое заменено")(...pressed)),
        iconButton("trash", "Удалить", act("blueprint_remove", { blueprint: entry.id }, "Удалено"),
          { "data-action": "blueprint-remove" }))));
  };
  openDialog("Готовое пространство", box, { wide: true });
  call("blueprints", {}).then(show, error => toast(error.message, { isBad: true }));
}

export async function openMerge(space, onDone) {
  const { spaces } = await call("spaces", {});
  const fit = spaces.filter(entry => entry.kind === space.kind && entry.id !== space.id && entry.level === "manage");
  formDialog("Соединить", [element("p", {}, `«${space.title}» вольётся целиком: доски, люди, разделы. Самой её не станет.`),
    field("Куда", choose(fit.map(entry => [entry.id, entry.title]), fit[0]?.id, () => {}, { name: "into", required: true }))],
      "Соединить", async ({ into }) => {
    onDone(await call("space_merge", { from: space.id, into }));
  });
}

export function openDelete(space, onDone) {
  const isTeam = space.kind === "team";
  formDialog(isTeam ? "Удалить команду" : "Удалить пространство", [element("p", {}, "Вернуть можно 90 дней: «Пространства», «Корзина»."),
    field("Что с досками", choose([["keep", "Оставить в общем списке"], ["trash", "Тоже в корзину"]], "keep", () => {},
      { name: "boards" }))], "Удалить", async ({ boards }) => {
    onDone(await call("space_delete", { space: space.id, boards }));
  });
}
