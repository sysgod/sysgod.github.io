// Spaces of teams (spec WK-06, core/spaces.mjs): the list, the page of one space, its settings, people, copy, archive. A space is a folder
// with members; what each of them may do with its pages is decided by the service.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { openPagePick } from "./dialogs.js";
import { choice } from "./pagelist.js";
import { put, soft } from "./screens.js";
import { peopleSelect } from "./share.js";
import { drawCrumbs } from "./side.js";
import { pickSign } from "./signpick.js";
import { drawSign } from "./signview.js";
import { actions, addressOf, copyText, go, problemText, state } from "./state.js";

const KINDS = { default: "Для всей студии", open: "Открытое: вступает любой", closed: "Закрытое: вступить по просьбе",
  private: "Тайное: видят только участники" };
const KIND_SHORT = { default: "для всех", open: "открытое", closed: "закрытое", private: "тайное" };
const GIVEN = { view: "Чтение", comment: "Комментарии", edit: "Правка", full: "Полный доступ" };
const OTHERS = { none: "Закрыто", ...GIVEN };
const WHO = { members: "Участники", owners: "Только хозяева" };
const FLAGS = { publish: "Публиковать страницы в интернете", guests: "Звать гостей и давать ссылки без входа",
  export: "Выгружать страницы" };
const say = error => toast(problemText(error));
const spaceAddress = id => `#/space/${id}`;
const namesOf = list => list.map(entry => entry.name).join(", ");
const signOf = space => (space.icon ? drawSign(space.icon, "", { className: "sign" }) : icon("board"));

// The side panel shows the same spaces.
async function run(operation, given, words = "") {
  try {
    const answer = await call(operation, given);
    if (words) {
      toast(words);
    }
    actions.loadSide();
    return answer;
  } catch (error) {
    say(error);
    return null;
  }
}

// from: a page that becomes the space with everything inside it.
export function newSpaceDialog(from = null) {
  const name = make("input", { "aria-label": "Имя пространства", maxlength: 80, required: true, value: from?.title || "" });
  const about = make("textarea", { rows: 2, "aria-label": "Зачем оно", maxlength: 500 });
  const kind = make("select", { "aria-label": "Кто может войти" },
    Object.entries(KINDS).map(([value, text]) => make("option", { value, text })));
  kind.value = "open";
  const words = make("small", { class: "soft", text: from ? `Страница «${from.title}» и всё, что в ней` : "Своя папка появится сама" });
  let page = from;
  let sign = "";
  const signButton = button("Значок", () => pickSign(value => {
    sign = value;
    signButton.replaceChildren(sign ? drawSign(sign, "", { className: "sign" }) : "Значок");
  }, { canClear: true }), { class: "quiet small", data: { role: "space-sign" } });
  formDialog("Новое пространство", [line("Имя", name), line("Зачем оно", about), line("Кто может войти", kind),
    make("div", { class: "actions chips" }, signButton, button("Сделать из страницы", async () => {
      page = await openPagePick("Какая страница станет пространством") || page;
      words.textContent = page ? `Страница «${page.title}» и всё, что в ней` : words.textContent;
    }, { class: "quiet small", icon: "page", data: { role: "space-from" } })), words], "Создать", async () => {
    const space = await call("space_make", { name: name.value.trim(), about: about.value.trim(), icon: sign, kind: kind.value,
      ...(page ? { page: page.path } : {}) });
    await actions.loadSide();
    go(spaceAddress(space.id));
  });
}

// ---------------- the list ----------------
function joinButton(space, redraw) {
  if (space.archived || space.kind === "default") {
    return null;
  }
  if (space.mine) {
    return button("Выйти", async () => (await run("space_leave", { id: space.id }, "Вы вышли")) && redraw(),
      { class: "quiet small", data: { role: "leave" } });
  }
  const isAsked = space.kind === "closed" && state.me.role !== "owner";
  return button(isAsked ? "Попроситься" : "Вступить", async () => {
    const answer = await run("space_join", { id: space.id });
    if (answer) {
      toast(answer.joined ? `Вы в «${space.name}»` : "Просьба отправлена хозяину");
      redraw();
    }
  }, { class: "primary small", data: { role: "join" } });
}

export async function openSpaces(value, isCurrent) {
  const isAll = value === "all" && state.me.role === "owner";
  const { spaces } = await call("spaces", isAll ? { all: true } : {});
  if (!isCurrent()) {
    return;
  }
  document.title = "Пространства";
  drawCrumbs("", "Пространства");
  const redraw = () => actions.openRoute();
  const field = make("input",
    { type: "search", placeholder: "Найти пространство", "aria-label": "Найти пространство", oninput: () => draw() });
  const lost = make("input", { type: "checkbox", data: { role: "without-owner" }, onchange: () => draw() });
  const list = make("div", { class: "rows" });
  const row = space => make("div", { class: "list-row space-row", data: { space: space.id } },
    make("a", { href: spaceAddress(space.id) }, signOf(space),
    make("div", {}, make("b", { text: space.name }), make("small", { text: [KIND_SHORT[space.kind], space.archived ? "в архиве" : "",
      `людей: ${space.size}`, isAll ? `хозяева: ${namesOf(space.owners) || "нет"}` : "",
      isAll ? `остальным: ${OTHERS[space.others].toLowerCase()}` : "",
      isAll && space.updated ? `изменено ${timeText(space.updated)}` : "", space.about].filter(Boolean).join(" · ") }))),
  isAll && space.ownerless ? peopleSelect("Назначить хозяина", [], async name =>
    (await run("space_people", { id: space.id, add: [name], owners: [name] }, `${name} теперь хозяин`)) && redraw(),
    { guests: false, role: "give-owner" }) : null,
  isAll ? null : joinButton(space, redraw));
  function draw() {
    const shown = spaces.filter(space => space.name.toLowerCase().includes(field.value.trim().toLowerCase())
      && (!lost.checked || space.ownerless));
    const groups = [["Мои", shown.filter(space => space.mine && !space.archived)],
      [isAll ? "Остальные" : "Можно вступить", shown.filter(space => !space.mine && !space.archived)],
      ["В архиве", shown.filter(space => space.archived)]].filter(([, rows]) => rows.length);
    list.replaceChildren(...(groups.length ? groups.flatMap(([title, rows]) => [make("h2", { text: title }), ...rows.map(row)])
      : [soft(spaces.length ? "Ничего не нашлось." : "Пространств пока нет. Пространство: папка команды со своими людьми и правилами.")]));
  }
  put(make("div", { class: "home-title" }, make("h1", { text: "Пространства" }),
    button("Новое", () => newSpaceDialog(), { class: "primary small", icon: "plus",
    data: { role: "new-space" } })), field, state.me.role === "owner" ? make("div", { class: "actions chips" },
    make("a", { class: "quiet small", href: isAll ? "#/spaces" : "#/spaces/all", data: { role: "all-spaces" },
      text: isAll ? "Только мои и открытые" : "Все, и тайные" }),
    isAll ? make("label", { class: "scope" }, lost, make("span", { text: "только без хозяина" })) : null) : null, list);
  draw();
}

// ---------------- one space ----------------
export async function openSpace(id, isCurrent) {
  const { spaces } = await call("spaces", state.me.role === "owner" ? { all: true } : {});
  const space = spaces.find(entry => entry.id === id);
  if (!isCurrent()) {
    return;
  }
  if (!space) {
    drawCrumbs("", "Пространство");
    put(make("h1", { text: "Такого пространства нет" }), soft("Его удалили, или оно закрыто для вас."),
      make("a", { href: "#/spaces", text: "Все пространства" }));
    return;
  }
  document.title = space.name;
  drawCrumbs("", space.name);
  const redraw = () => actions.openRoute();
  const folder = space.folder.replace(/\.md$/i, "");
  const { pages = [] } = space.mine || space.others !== "none" || state.me.role === "owner"
    ? await call("tree", { folder }).catch(() => ({})) : {};
  const people = make("div", { class: "space-people" },
    [...space.owners.map(entry => ({ ...entry, isOwner: true })), ...space.members].map(entry =>
    make("span", { class: "chip", data: { member: entry.name } }, icon(entry.isGroup ? "people" : "person"), entry.name, entry.isOwner
      ? make("small", { text: "хозяин" }) : null,
      space.manage ? iconButton("more", `Что с ${entry.name}`, event => openMenu(event.currentTarget, [
        { label: entry.isOwner ? "Сделать участником" : "Сделать хозяином", icon: "star", role: "owner", run: async () => {
          const owners = space.owners.map(owner => owner.id).filter(owner => owner !== entry.id);
          await run("space_people", { id, owners: entry.isOwner ? owners : [...owners, entry.id] });
          redraw();
        } }, { label: "Убрать из пространства", icon: "close", danger: true, role: "remove", run: async () => {
          await run("space_people", { id, remove: [entry.id] });
          redraw();
        } }], { label: entry.name })) : null)));
  const add = space.may_invite && !space.archived
    ? peopleSelect("Позвать человека или группу", [...space.owners, ...space.members].map(entry => entry.name),
    async name => (await run("space_people", { id, add: [name] }, `${name}: в пространстве`)) && redraw(),
    { guests: false, role: "space-add" }) : null;
  const inside = pages.filter(page => page.folder === undefined || page.path.split("/").slice(0, -1).join("/")
    .toLowerCase() === folder.toLowerCase());
  put(...[space.archived
    ? make("div", { class: "banner" }, make("span", { text: "Пространство в архиве: страницы целы, но в панели и поиске их нет." }),
    space.manage
    ? button("Вернуть", async () => (await run("space_archive", { id, on: false })) && redraw(),
      { class: "quiet small", icon: "undo", data: { role: "space-back" } }) : null) : null,
  make("div", { class: "home-title" }, make("h1", {}, signOf(space), ` ${space.name}`),
    make("div", { class: "actions" }, joinButton(space, redraw),
    space.mine || space.manage
    ? iconButton("more", "Действия с пространством", event => spaceMenu(event.currentTarget, space, redraw),
      { data: { role: "space-menu" } }) : null)),
  make("p", { class: "soft", text: [KINDS[space.kind], space.about].filter(Boolean).join(". ") }),
  make("section", {}, make("h2", { text: "Люди" }), space.kind === "default"
    ? soft("Здесь вся студия, и новые люди попадают сюда сразу.") : null, people, add),
  make("section", {}, make("h2", { text: "Страницы" }),
    make("div", { class: "rows" },
      [...(/\.md$/i.test(space.folder) ? [{ path: space.folder, title: space.name }] : []),
        ...inside].map(page => make("a", { class: "list-row", href: `#/page/${encodeURIComponent(page.path)}` },
    make("b", { text: page.title })))),
    space.mine ? button("Новая страница здесь", () => actions.newPage(folder), { class: "quiet small", icon: "plus" }) : null)].filter(
    Boolean));
}

function spaceMenu(anchor, space, redraw) {
  const { id } = space;
  openMenu(anchor, [
    space.manage
    ? { label: "Настройки пространства", icon: "settings", role: "space-settings", run: () => settingsOf(space, redraw) } : null,
    space.manage ? { label: "Ссылка-приглашение", icon: "link", role: "space-link", run: () => linkDialog(space, redraw) } : null,
    { label: "Копия пространства", icon: "copy", role: "space-copy", run: () => {
      const name = make("input", { "aria-label": "Имя копии", value: `${space.name} (копия)`, maxlength: 80 });
      formDialog("Копия пространства",
        [line("Имя копии", name), make("p", { class: "soft", text: "Страницы и настройки скопируются, люди нет: позовёте сами." })],
        "Скопировать", async () => {
        const made = await call("space_copy", { id, name: name.value.trim() });
        await actions.loadSide();
        go(spaceAddress(made.id));
      });
    } },
    space.manage && !space.archived ? { label: "В архив", icon: "archive", role: "space-archive", run: async () =>
      (await run("space_archive", { id, on: true }, "Пространство в архиве")) && redraw() } : null,
    space.manage && space.archived ? { label: "Удалить пространство", icon: "trash", danger: true, role: "space-remove", run: async () => {
      if (await confirmDialog("Удалить пространство?",
        `Страницы останутся в папке «${space.folder}» и будут открыты тем же людям. Само «${space.name}» с настройками пропадёт.`,
        "Удалить", { danger: true }) && await run("space_remove", { id }, "Пространство удалено")) {
        go("#/spaces");
      }
    } } : null], { label: space.name });
}

// Every choice is saved at once; the name and the words are saved with their button, so news from others cannot take them away.
function settingsOf(first, redraw) {
  let space = first;
  const body = make("div", { class: "dialog-body" });
  const change = async changes => {
    const answer = await run("space_set", { id: space.id, changes }, "Сохранено");
    space = answer || space;
    draw();
  };
  // The list of exceptions goes whole: what others have added since this window was opened is read first.
  const changeException = async (who, level) => {
    const now = (await call("spaces", {}).catch(() => ({}))).spaces?.find(entry => entry.id === space.id) || space;
    const named = { ...Object.fromEntries(now.exceptions.map(entry => [entry.name, entry.level])), [who]: level };
    await change({ exceptions: Object.fromEntries(Object.entries(named).filter(([, given]) => given)) });
  };
  const select = (label, field, words) => make("label", { class: "form-line" }, make("span", { text: label }),
    choice(label, space[field], words, value => change({ [field]: value })));
  const name = make("input", { "aria-label": "Имя пространства", value: space.name, maxlength: 80 });
  const about = make("textarea", { rows: 2, "aria-label": "Зачем оно", maxlength: 500 });
  about.value = space.about;
  const words = make("form", { class: "form-lines", onsubmit: event => {
    event.preventDefault();
    change({ name: name.value.trim(), about: about.value.trim() });
  } }, line("Имя", name), line("Зачем оно", about),
    make("div", { class: "actions chips" }, button("Значок", () => pickSign(value => change({ icon: value }), { canClear: true }),
    { class: "quiet small", icon: "smile" }), make("button", { type: "submit", class: "primary small", text: "Сохранить имя" })));
  const rest = make("div", { class: "form-lines" });
  function draw() {
    const exceptions = Object.fromEntries(space.exceptions.map(entry => [entry.name, entry.level]));
    rest.replaceChildren(select("Кто может войти", "kind", KINDS), select("Что могут участники", "level", GIVEN),
      select("Что могут остальные в студии", "others", OTHERS),
      make("div", { class: "form-line" }, make("span", { text: "Свой доступ у отдельных людей" }),
        ...space.exceptions.map(entry => make("div", { class: "share-row", data: { exception: entry.name } },
        make("span", {}, icon("person"), entry.name),
        choice(`Доступ: ${entry.name}`, entry.level, OTHERS, level => changeException(entry.name, level)),
        iconButton("close", `Убрать: ${entry.name}`, () => changeException(entry.name, null)))),
        peopleSelect("Добавить исключение", Object.keys(exceptions), person => changeException(person, "view"),
          { guests: false, role: "exception" })),
      select("Кто зовёт людей", "invite_who", WHO), select("Кто меняет верхние страницы раздела", "top_who", WHO),
      make("div", { class: "form-line" }, make("span", { text: "Что здесь можно" }), Object.entries(FLAGS).map(([flag, text]) => {
        const box = make("input",
          { type: "checkbox", checked: space.security[flag], data: { flag },
            onchange: () => change({ security: { [flag]: box.checked } }) });
        return make("label", { class: "scope" }, box, make("span", { text }));
      })));
  }
  draw();
  body.append(words, rest);
  openDialog(`Настройки: ${space.name}`, body, { onclose: redraw });
}

function linkDialog(first, redraw) {
  let space = first;
  const body = make("div", { class: "dialog-body" });
  const turn = async on => {
    space = await run("space_link", { id: space.id, on }) || space;
    draw();
  };
  function draw() {
    const address = addressOf(`#/join/${space.link}`);
    body.replaceChildren(...(space.link ? [make("p", { text: "Кто из студии откроет эту ссылку, сразу попадёт в пространство." }),
      make("input", { readonly: true, value: address, "aria-label": "Ссылка-приглашение" }), make("div", { class: "actions" },
        button("Выключить ссылку", () => turn(false), { class: "danger small", data: { role: "link-off" } }),
        button("Скопировать", () => copyText(address, "Ссылка скопирована"),
          { class: "primary small", icon: "copy" }))] : [make("p",
          { text: "Ссылка выключена. Пока она включена, вступить может любой человек студии, у кого она есть." }),
      make("div", { class: "actions" }, button("Включить ссылку", () => turn(true), { class: "primary", data: { role: "link-on" } }))]));
  }
  draw();
  openDialog("Ссылка-приглашение", body, { onclose: redraw });
}

export async function joinByLink(link, isCurrent) {
  const space = await call("space_enter", { link });
  await actions.loadSide();
  if (isCurrent()) {
    toast(`Вы в «${space.name}»`);
    location.replace(spaceAddress(space.id));
  }
}
