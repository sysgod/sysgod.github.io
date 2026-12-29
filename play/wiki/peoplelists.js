// The lists of the screen «Люди» (spec WK-06): the directory as a table, groups, invitations, looking after people. Every rule and every
// check is the one of the accounts in the Tracker; a refusal comes back in its own words.
import { call } from "./api.js";
import { chooseFiles, formDialog, line } from "./asks.js";
import { tableToCsv } from "./csv.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { choice, dayWords } from "./pagelist.js";
import { ask, fieldInput, fieldWords, forgetPeople, personAddress, readDirectory, ROLES, say } from "./people.js";
import { soft } from "./screens.js";
import { drawSign } from "./signview.js";
import { actions, copyText, state } from "./state.js";
import { saveFile } from "./transfer.js";

const FIELD_TYPES = { text: "Слова", number: "Число", date: "Дата", choice: "Выбор из списка", link: "Ссылка",
  person: "Человек (например руководитель)" };
// The names under which a company system (SCIM) sends what it knows about a person: a field with this name is filled by it.
const OUTSIDE = { "": "Нет, заполняют люди", title: "Должность (title)", department: "Отдел (department)",
  division: "Подразделение (division)", organization: "Компания (organization)",
  costCenter: "Центр затрат (costCenter)", employeeNumber: "Табельный номер (employeeNumber)", nickName: "Прозвище (nickName)" };
const TERMS = { 0: "Без срока", 7: "Неделя", 30: "Месяц", 90: "Три месяца", 365: "Год" };
const INVITE_STATES = { ready: "ждёт ответа", asked: "ждёт решения владельца", used: "пришёл", late: "срок вышел", closed: "отозвано",
  refused: "отказано" };
const JOINED = { member: "Участник", tester: "Тестировщик", guest: "Гость" };
const GROUP_MAKERS = { owner: "Только владелец", members: "Любой участник" };

const redraw = () => {
  forgetPeople();
  actions.openRoute();
};
// replaceChildren writes an absent part as the word "null"; make() leaves it out.
const fill = (body, ...children) => body.replaceChildren(...make("div", {}, ...children).childNodes);
async function run(operation, given, words = "") {
  try {
    const answer = await ask(operation, given);
    if (words) {
      toast(words);
    }
    // The wiki asks the Tracker for people and groups anew, so a new group works in the access window at once.
    await actions.loadPeople(true);
    return answer;
  } catch (error) {
    say(error);
    return null;
  }
}

// ---------------- the directory as a table ----------------
export async function drawTable(body, account) {
  const { people, fields } = await readDirectory();
  const mayAll = account.rights.includes("directory");
  let sort = { by: "name", isBack: false };
  const typed = make("input",
    { type: "search", "aria-label": "Найти в таблице", placeholder: "Любое слово из строки", oninput: () => draw() });
  const columns = [{ id: "name", title: "Имя", read: card => card.name },
    { id: "groups", title: "Группы", read: card => card.groups.join(", ") },
    { id: "about", title: "Чем занят", read: card => card.about },
    ...fields.map(field => ({ id: field.id, title: field.title, field, read: card => {
      const value = card.fields[field.id] ?? "";
      return field.type === "person" ? people.find(entry => entry.person === value)?.name || "" : String(value);
    } }))];
  const table = make("table", { class: "people-table", data: { role: "directory" } });
  const mayWrite = (card, field) => mayAll || (field.editor === "self" && card.person === state.me.person);
  const cell = (card, column) => {
    if (column.id === "name") {
      return make("td", {}, make("a", { href: personAddress(card.name), data: { person: card.name }, text: card.name }));
    }
    if (!column.field || !mayWrite(card, column.field)) {
      return make("td", {}, column.field && card.fields[column.id]
        ? fieldWords(column.field, card.fields[column.id], people) : column.read(card));
    }
    const input = fieldInput(column.field, card.fields[column.id], people);
    input.setAttribute("aria-label", `${column.title}: ${card.name}`);
    input.addEventListener("change", async () => {
      // The row holds the new value at once: a search typed while it is being saved finds it.
      const before = card.fields[column.id];
      card.fields[column.id] = input.value;
      const isSaved = await run("profile_set",
        { ...(card.person === state.me.person ? {} : { person: card.person }), fields: { [column.id]: input.value } }, "Сохранено");
      if (!isSaved) {
        card.fields[column.id] = before;
        input.value = before || "";
      }
    });
    return make("td", {}, input);
  };
  function draw() {
    const words = typed.value.trim().toLowerCase().split(/\s+/);
    const by = columns.find(column => column.id === sort.by) || columns[0];
    const rows = people.filter(card => words.every(word => columns.map(column => column.read(card)).join(" ").toLowerCase().includes(word)))
      .sort((first, second) => by.read(first).localeCompare(by.read(second), "ru", { numeric: true }) * (sort.isBack ? -1 : 1));
    table.replaceChildren(make("thead", {},
      make("tr", {}, columns.map(column => make("th", { "aria-sort": column === by ? (sort.isBack ? "descending" : "ascending") : null },
      make("button", { type: "button", onclick: () => {
        sort = { by: column.id, isBack: column === by && !sort.isBack };
        draw();
      } }, column.title), column.field && mayAll
        ? iconButton("more", `Поле: ${column.title}`, event => fieldMenu(event.currentTarget, column.field)) : null)))),
    make("tbody", {}, rows.map(card => make("tr", { data: { row: card.name } }, columns.map(column => cell(card, column))))));
  }
  draw();
  const toCsv = () => saveFile(new Blob([tableToCsv(["Имя", "Ник", "Роль", ...columns.slice(1).map(column => column.title)],
    people.map(card => [card.name, card.username, ROLES[card.role], ...columns.slice(1).map(column => column.read(card))]))],
    { type: "text/csv;charset=utf-8" }), "Люди.csv");
  fill(body, make("div", { class: "actions chips" }, typed,
    button("Скачать CSV", toCsv, { class: "quiet small", icon: "download", data: { role: "people-csv" } }),
    mayAll ? button("Поле", () => fieldDialog(), { class: "primary small", icon: "plus", data: { role: "field-add" } }) : null),
  make("div", { class: "wide-box" }, table),
  soft(mayAll ? "Поле видят все или только вы: это выбирается у самого поля." : "Свои поля можно править прямо здесь."));
}

function fieldMenu(anchor, field) {
  openMenu(anchor, [{ label: "Изменить поле", icon: "edit", role: "field-edit", run: () => fieldDialog(field) },
    { label: "Убрать поле", icon: "trash", danger: true, role: "field-remove", run: async () => {
      if (await confirmDialog("Убрать поле?", `«${field.title}» пропадёт вместе с тем, что в нём написали люди.`, "Убрать",
        { danger: true }) && await run("field_remove", { id: field.id }, "Поле убрано")) {
        redraw();
      }
    } }], { label: field.title });
}

function fieldDialog(field = null) {
  const title = make("input", { "aria-label": "Название поля", required: true, maxlength: 60, value: field?.title || "" });
  const select = (label, words, value) => {
    const list = make("select", { "aria-label": label }, Object.entries(words).map(([key, text]) => make("option", { value: key, text })));
    list.value = value;
    return list;
  };
  const type = select("Вид поля", FIELD_TYPES, field?.type || "text");
  const options = make("textarea", { rows: 3, "aria-label": "Варианты, каждый с новой строки" });
  options.value = (field?.options || []).join("\n");
  const optionsLine = line("Варианты, каждый с новой строки", options);
  const show = () => {
    optionsLine.hidden = type.value !== "choice";
  };
  type.addEventListener("change", show);
  show();
  const editor = select("Кто заполняет", { self: "Сам человек", owner: "Только владелец" }, field?.editor || "self");
  const audience = select("Кто видит", { studio: "Вся студия", owner: "Только владелец" }, field?.audience || "studio");
  const outside = select("Приходит из системы компании", OUTSIDE, "");
  formDialog(field ? "Поле справочника" : "Новое поле",
    [line("Название", title), line("Вид", type), optionsLine, line("Кто заполняет", editor), line("Кто видит", audience),
    field ? null : line("Приходит из системы компании", outside, "Работает, когда к трекеру подключена система, где заводят людей (SCIM)")],
    "Сохранить", async () => {
    await ask("field_save",
      { ...(field ? { id: field.id } : outside.value ? { id: outside.value } : {}), title: title.value.trim(), type: type.value,
        editor: editor.value, audience: audience.value,
      ...(type.value === "choice" ? { options: options.value.split("\n").map(entry => entry.trim()).filter(Boolean) } : {}) });
    redraw();
  });
}

// ---------------- groups ----------------
export async function drawGroups(body, account) {
  const [{ groups, may_make: mayMake }, { people }] = await Promise.all([ask("groups"), readDirectory()]);
  const mayRules = state.me.role === "owner";
  const rules = mayRules ? (await ask("studio_rules").catch(() => ({}))).rules || {} : {};
  const change = (group, list) =>
    run("group_people", { id: group.id, people: list.map(entry => ({ person: entry.person, lead: entry.lead })) })
    .then(answer => answer && redraw());
  const row = group => make("section", { class: "group-box", data: { group: group.name } },
    make("div", { class: "home-title" }, make("h2", {}, group.icon ? drawSign(group.icon, "", { className: "sign" }) : icon("people"),
    ` ${group.name}`), group.may_change ? iconButton("more", `Действия: ${group.name}`, event => openMenu(event.currentTarget, [
    { label: "Имя, значок, зачем она", icon: "edit", role: "group-edit", run: () => groupDialog(group) },
    { label: "Удалить группу", icon: "trash", danger: true, role: "group-remove", run: async () => {
      if (await confirmDialog("Удалить группу?",
        `Доступ, который давала «${group.name}», исчезнет сразу. Вернуть её можно из корзины групп в трекере.`, "Удалить", { danger: true })
        && await run("group_remove", { id: group.id }, "Группа удалена")) {
        redraw();
      }
    } }], { label: group.name })) : null), group.description ? soft(group.description) : null,
  make("div", { class: "space-people" },
    group.people.map(entry => make("span", { class: "chip", data: { member: entry.name } }, icon("person"), entry.name,
      entry.lead ? make("small", { text: "хозяин" }) : null,
    group.may_change ? iconButton("more", `Что с ${entry.name}`, event => openMenu(event.currentTarget, [
      { label: entry.lead ? "Сделать участником" : "Сделать хозяином", icon: "star", role: "lead",
        run: () => change(group, group.people.map(own => (own === entry ? { ...own, lead: !own.lead } : own))) },
      { label: "Убрать из группы", icon: "close", danger: true, role: "out",
        run: () => change(group, group.people.filter(own => own !== entry)) }], { label: entry.name })) : null))),
  group.may_change
  ? choice(`Добавить в «${group.name}»`, "",
    { "": "Добавить человека…", ...Object.fromEntries(people.filter(card => !group.people.some(entry => entry.person === card.person))
    .map(card => [card.person, card.name])) }, person => person && change(group, [...group.people, { person, lead: false }])) : null);
  fill(body, make("div", { class: "actions chips" },
    mayMake ? button("Новая группа", () => groupDialog(), { class: "primary small", icon: "plus", data: { role: "group-new" } }) : null,
    mayRules && rules.group_makers !== undefined
    ? make("label", { class: "scope" }, "Кто создаёт группы", choice("Кто создаёт группы", rules.group_makers, GROUP_MAKERS,
      value => run("studio_rules_set", { rules: { group_makers: value } }, "Сохранено"))) : null),
  soft("Группу можно назвать в доступе к странице, в упоминании @, в колонке «Человек» и в пространстве."),
  ...(groups.length ? groups.map(row) : [soft("Групп пока нет.")]));
  body.dataset.rights = account.rights.length;
}

function groupDialog(group = null) {
  const title = make("input", { "aria-label": "Имя группы", required: true, maxlength: 60, value: group?.name || "" });
  const sign = make("input", { "aria-label": "Значок группы", maxlength: 4, value: group?.icon || "", placeholder: "🎨" });
  const about = make("input", { "aria-label": "Зачем она", maxlength: 300, value: group?.description || "" });
  formDialog(group ? "Группа" : "Новая группа", [line("Имя", title), line("Значок, один знак", sign), line("Зачем она", about)],
    group ? "Сохранить" : "Создать", async () => {
    await ask("group_save",
      { ...(group ? { id: group.id } : {}), title: title.value.trim(), icon: sign.value.trim(), about: about.value.trim() });
    await actions.loadPeople(true);
    redraw();
  });
}

// ---------------- invitations ----------------
// A letter goes out of the own mail program of the person: the wiki has no mailbox to send from.
const letterTo = (mail, address) => `mailto:${encodeURIComponent(mail)}?subject=${encodeURIComponent("Приглашение в вики студии")}&body=${
  encodeURIComponent(`Привет! Вот ссылка, по которой открывается вики студии. Она работает один раз:\n${address}`)}`;
function showLink(address, words, mail = "") {
  openDialog("Ссылка готова",
    make("div", { class: "dialog-body" }, make("p", { text: words }),
      make("input", { readonly: true, value: address, "aria-label": "Ссылка-приглашение" }),
    make("div", { class: "actions" },
      mail ? make("a", { class: "quiet", href: letterTo(mail, address), data: { role: "letter" } }, icon("share"),
        "Письмо с этой ссылкой") : null,
        button("Скопировать", () => copyText(address, "Ссылка скопирована"), { class: "primary", icon: "copy" }))));
}

function inviteDialog(mayMembers) {
  const title = make("input", { "aria-label": "Кого зовём", required: true, maxlength: 80 });
  const role = make("select", { "aria-label": "Кем" }, Object.entries(JOINED).filter(([name]) => mayMembers || name === "guest")
    .map(([value, text]) => make("option", { value, text })));
  const mail = make("input", { type: "email", "aria-label": "Почта" });
  const days = make("input", { type: "number", min: 1, max: 30, value: "7", "aria-label": "Сколько дней ждёт ссылка" });
  formDialog("Позвать человека",
    [line("Кого зовём", title), line("Кем", role, "Гость видит только страницы, куда его позвали"),
      line("Почта", mail, "Письмо с ссылкой откроется в вашей почте"),
    line("Сколько дней ждёт ссылка", days)], "Позвать", async () => {
    const answer = await ask("invite_make",
      { title: title.value.trim(), role: role.value, days: Number(days.value),
        ...(mail.value.trim() ? { email: mail.value.trim() } : {}) });
    redraw();
    if (answer.link) {
      showLink(answer.link, `Отправьте эту ссылку человеку. Она работает один раз и показывается только сейчас.`, mail.value.trim());
    } else {
      toast("Просьба ушла владельцу: он решит, звать ли гостя");
    }
  });
}

export async function drawInvites(body, account) {
  const { invites } = await ask("invites");
  const mayDecide = account.rights.includes("guests") || account.rights.includes("people");
  const isOwner = state.me.role === "owner";
  const rules = isOwner ? (await ask("studio_rules").catch(() => ({}))).rules || {} : {};
  const row = invite => make("div", { class: "list-row", data: { invite: invite.title } },
    make("div", {}, make("b", { text: invite.title }),
    make("small",
      { text: [JOINED[invite.role] || invite.role, INVITE_STATES[invite.state] || invite.state, invite.email,
        `до ${timeText(invite.expires)}`].filter(Boolean).join(" · ") })),
  invite.state === "asked" && mayDecide
  ? make("div", { class: "actions" },
    button("Отказать", async () => await run("invite_decide", { id: invite.id, agree: false }, "Отказано") && redraw(),
      { class: "quiet small", data: { role: "refuse" } }),
    button("Позвать", async () => {
      const answer = await run("invite_decide", { id: invite.id, agree: true });
      if (answer) {
        redraw();
        toast("Гостя можно звать: ссылку берёт тот, кто просил");
      }
    }, { class: "primary small", data: { role: "agree" } })) : null,
  invite.state === "ready" ? make("div", { class: "actions" }, button("Новая ссылка", async () => {
    const answer = await run("invite_link", { id: invite.id });
    if (answer) {
      showLink(answer.link, "Прежняя ссылка больше не работает.");
    }
  }, { class: "quiet small", icon: "link", data: { role: "invite-link" } }),
    button("Отозвать", async () => await run("invite_close", { id: invite.id }, "Приглашение отозвано") && redraw(),
    { class: "danger small", data: { role: "invite-close" } })) : null);
  const domains = make("input",
    { "aria-label": "Почта своих", value: (rules.domains || []).join(", "), placeholder: "studio.com",
      onchange: () => run("studio_rules_set",
    { rules: { domains: domains.value.split(/[\s,;]+/).filter(Boolean) } }, "Сохранено") });
  fill(body, make("div", { class: "actions chips" },
    button("Позвать", () => inviteDialog(account.rights.includes("people")),
      { class: "primary small", icon: "plus", data: { role: "invite" } })),
    isOwner && rules.domains !== undefined
    ? make("label", { class: "form-line" }, make("span", { text: "Кто входит сразу по почте своего домена" }), domains,
      make("small",
        { class: "soft", text: "Человек с такой почтой становится участником без приглашения, если войдёт через вход компании." })) : null,
    ...(invites.length ? invites.map(row) : [soft("Приглашений нет.")]));
}

// ---------------- looking after people ----------------
export async function drawAdmin(body) {
  const [{ people, gone }, { groups }] = await Promise.all([ask("people_admin"), ask("groups")]);
  const isOwner = state.me.role === "owner";
  const groupsOf = person => groups.filter(group => group.people.some(entry => entry.person === person)).map(group => group.name)
    .join(", ");
  const role = choice("Роль", "", { "": "Все роли", ...ROLES }, () => draw());
  const list = make("div", { class: "rows" });
  const status = person => [ROLES[person.role], person.active ? "" : person.paused ? "на паузе" : "доступ закрыт", person.view_only
    ? "только смотрит" : "", person.expires ? `до ${dayWords(new Date(person.expires).toISOString().slice(0, 10))}` : "",
    person.last_used ? `был ${timeText(person.last_used)}` : "ещё не входил", person.projects.length
    ? `проектов: ${person.projects.length}` : ""].filter(Boolean).join(" · ");
  const row = person => make("div", { class: "list-row", data: { person: person.name, admin: person.id } },
    make("div", {}, make("b", { text: person.name }), make("small", { text: status(person) })),
    person.id === state.me.person
    ? null : iconButton("more", `Действия: ${person.name}`, event => personMenu(event.currentTarget, person, isOwner)));
  function draw() {
    const shown = people.filter(person => !role.value || person.role === role.value);
    list.replaceChildren(...(shown.length ? shown.map(row) : [soft("Таких людей нет.")]));
  }
  draw();
  const toCsv = () =>
    saveFile(new Blob(
      [tableToCsv(["Имя", "Ник", "Роль", "Группы", "Доступ", "Срок", "Последний вход"],
        people.map(person => [person.name, person.username, ROLES[person.role], groupsOf(person.id),
    person.active ? "есть" : "закрыт", person.expires ? new Date(person.expires).toISOString().slice(0, 10) : "", person.last_used
    ? new Date(person.last_used).toISOString().slice(0, 10) : ""]))],
  { type: "text/csv;charset=utf-8" }), "Люди_и_роли.csv");
  fill(body, make("div", { class: "actions chips" }, role,
    button("Скачать CSV", toCsv, { class: "quiet small", icon: "download", data: { role: "admin-csv" } }),
    button("Позвать списком из CSV", () => chooseFiles(".csv,text/csv", false, ([file]) => csvDialog(file)),
      { class: "quiet small", icon: "file", data: { role: "csv-in" } }),
    make("a", { class: "quiet small", href: `${state.config.tracker || "../tracker/"}#/people`,
      text: "Второй шаг, роли из прав: в трекере" })), list,
  gone.length
  ? make("details", {}, make("summary", { text: `Ушли: ${gone.length}` }),
    gone.map(person => make("div", { class: "list-row", data: { gone: person.name } }, make("div", {}, make("b", { text: person.name }),
    make("small", { text: `ушёл ${timeText(person.deleted)}` })),
    make("div", { class: "actions" },
      button("Вернуть", async () => await run("person_return", { person: person.id, now: true }, `${person.name} снова в студии`)
        && redraw(),
    { class: "quiet small", icon: "undo" }),
    isOwner ? button("Передать страницы", () => handOver(person), { class: "quiet small" }) : null)))) : null);
}

function personMenu(anchor, person, isOwner) {
  const act = async (operation, given, words) => await run(operation, { person: person.id, ...given }, words) && redraw();
  openMenu(anchor,
    [...(isOwner
      ? [{ words: "Роль" }, ...Object.entries(JOINED).map(([role, label]) => ({ label, isActive: person.role === role, role: `role-${role}`,
    run: () => act("person_set", { role }, `${person.name}: ${ROLES[role]}`) }))] : []),
  { words: "Доступ" }, { label: "Срок доступа", icon: "clock", role: "until", run: () => termDialog(person, act) },
  { label: person.paused || !person.active ? "Вернуть доступ" : "Убрать из студии", icon: person.active ? "close" : "undo",
    danger: person.active, role: "pause", run: async () => {
    if (!person.active
      || await confirmDialog("Убрать человека?",
        `${person.name} не сможет войти. Личные страницы спрячутся и вернутся, если вернуть доступ. Дела останутся на человеке: их можно передать.`, "Убрать", { danger: true })) {
      act("person_pause", { on: !!person.active }, person.active ? `${person.name} больше не войдёт` : `${person.name} снова в студии`);
    }
  } }, isOwner ? { label: "Передать дела и страницы", icon: "forward", role: "handover", run: () => handOver(person) } : null],
    { label: person.name });
}

function termDialog(person, act) {
  const days = make("select", { "aria-label": "Срок" }, Object.entries(TERMS).map(([value, text]) => make("option", { value, text })));
  formDialog(`Срок доступа: ${person.name}`,
    [line("Сколько дней с сегодня", days, "Когда срок выйдет, вход закроется сам. Страницы останутся.")], "Поставить", () =>
    act("person_until", { days: Number(days.value) }, "Срок поставлен"));
}

// First the whole list of what passes over, then the press: pages of the wiki and work of the Tracker go together.
async function handOver(person) {
  try {
    const { people } = await readDirectory();
    const wiki = await call("person_handover", { person: person.id, only_count: true });
    const to = make("select", { "aria-label": "Кому", required: true },
      [["", "Выберите человека"], ...people.filter(card => card.person !== person.id).map(card => [card.person, card.name])]
      .map(([value, text]) => make("option", { value, text })));
    const things = make("div", { class: "soft" });
    to.addEventListener("change", async () => {
      const work = to.value ? await ask("person_transfer", { person: person.id, to: to.value, only_count: true })
      .catch(() => ({ things: [] })) : { things: [] };
      things.replaceChildren(...work.things.filter(entry => entry.count)
        .map(entry => make("p", { text: `${entry.title}: ${entry.count}` })));
    });
    formDialog(`Передать: ${person.name}`,
      [line("Кому", to),
        make("p", {}, make("b", { text: `Страниц: ${wiki.pages.length}${wiki.more ? " и ещё, передайте повторно" : ""}` })),
      make("div", { class: "rows is-low" }, wiki.pages.map(page => make("small", { text: page.title }))), wiki.places.length
      ? make("p", { text: `Личные папки: ${wiki.places.length}` }) : null,
      wiki.spaces.length ? make("p", { text: `Пространства: ${wiki.spaces.join(", ")}` }) : null, things], "Передать всё", async () => {
      const done = await call("person_handover", { person: person.id, to: to.value });
      await ask("person_transfer", { person: person.id, to: to.value }).catch(say);
      openDialog("Передано",
        make("div", { class: "dialog-body", data: { role: "handed" } },
          make("p", { text: `${done.to}: страниц ${done.pages.length}, личных папок ${done.places.length}, пространств ${done.spaces.length}.` }),
        make("div", { class: "rows is-low" },
          done.pages.map(page => make("a", { href: `#/page/${encodeURIComponent(page.path)}`, text: page.title })))));
    });
  } catch (error) {
    say(error);
  }
}

async function csvDialog(file) {
  const text = await file.text();
  const plan = await run("people_csv", { text, dry: true });
  if (!plan) {
    return;
  }
  const rows = plan.rows || plan.people || [];
  formDialog("Люди из файла",
    [make("p", { text: `Строк: ${rows.length}. Проверьте, что получится:` }), make("div", { class: "rows is-low" }, rows.map(entry =>
    make("small", { text: Object.values(entry).filter(value => typeof value === "string" || typeof value === "number").join(" · ") })))],
    "Применить", async () => {
    const done = await ask("people_csv", { text });
    const links = (done.rows || done.people || []).filter(entry => entry.link);
    redraw();
    if (links.length) {
      showLink(links.map(entry => `${entry.name || entry.title}: ${entry.link}`).join("\n"),
        `Ссылок: ${links.length}. Они показываются только сейчас.`);
    }
  });
}
