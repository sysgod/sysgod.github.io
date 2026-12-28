// Who sees a board, the link for guests, stars and templates (server: Tools/Boards/core/access.mjs, manage.mjs).
import { call, hasService } from "./api.mjs";
import { element, iconButton, openDialog, toast } from "./dom.mjs";

const LEVEL = [["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет"], ["manage", "решает, кому открыто"]];
const TEAM = [["", "Вся студия, каждый по своей роли"], ["comment", "Вся студия, но только смотрит и комментирует"],
  ["view", "Вся студия, но только смотрит"], ["closed", "Только люди из списка"]];
const LINK = [["", "Выключена"], ["view", "Кто угодно со ссылкой смотрит"], ["comment", "Кто угодно со ссылкой смотрит и комментирует"]];

const select = (options, value, onchange, more = {}) => {
  const node = element("select", { onchange: () => onchange(node.value), ...more },
    options.map(([name, label]) => element("option", { value: name }, label)));
  node.value = value;
  return node;
};

export async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    openDialog("Скопируйте адрес", element("input", { value: text, readonly: true, "aria-label": "Адрес" }));
  }
}

export const guestAddress = key => `${location.href.split("#")[0]}#/link/${key}`;

// Every choice is saved at once; there is no «Сохранить» to forget.
export async function openAccess(boardId, onChange = () => {}) {
  const box = element("div", { class: "access stack" }, element("p", { class: "muted" }, "Открываю…"));
  openDialog("Кому открыта доска", box);
  const saved = element("p", { class: "muted saved", role: "status" });
  let known = [];
  const change = (operation, given, message) => async () => {
    try {
      show(await call(operation, { board: boardId, ...given }));
      saved.textContent = message;
      onChange();
    } catch (error) {
      toast(error.message, { isBad: true });
      load();
    }
  };
  const person = ({ person: id, name, level }, mayChange) => element("div", { class: "person-row", "data-person": id },
    element("span", { class: "grow" }, name || id), mayChange
      ? select(LEVEL, level, value => change("board_access", { people: [{ person: id, name, level: value }] }, "Доступ изменён")(),
        { "aria-label": `Что может ${name || id}` }) : element("span", { class: "muted" }, LEVEL.find(([key]) => key === level)?.[1]
        || level),
    mayChange ? iconButton("close", `Убрать из списка: ${name || id}`,
      change("board_access", { people: [{ person: id, name, level: "" }] }, "Человек убран из списка"), { class: "tool small" }) : null);

  function show({ level, team, people, link, owner, owner_name: ownerName }) {
    const mayChange = level === "manage";
    const free = known.filter(entry => entry.id !== owner && !people.some(listed => listed.person === entry.id));
    const adding = select([["", "Добавить человека…"], ...free.map(({ id, name }) => [id, name])], "", id => id && change("board_access",
      { people: [{ person: id, name: known.find(entry => entry.id === id).name, level: "edit" }] }, "Человек добавлен")(),
    { "data-action": "add-person", "aria-label": "Добавить человека" });
    box.replaceChildren(...[
      saved,
      element("h3", {}, "Студия"),
      mayChange ? select(TEAM, team, value => change("board_access", { team: value }, "Доступ изменён")(), { "data-action": "team",
        "aria-label": "Доступ студии" }) : element("p", {}, TEAM.find(([key]) => key === team)?.[1]),
      element("h3", {}, "Люди"),
      element("div", { class: "person-row" }, element("span", { class: "grow" }, ownerName || owner || "Автор"),
        element("span", { class: "muted" }, "автор")),
      ...people.map(entry => person(entry, mayChange)),
      mayChange && free.length ? adding : null,
      element("p", { class: "muted" }, "Владелец студии видит все доски. Агенты видят то же, что человек, с чьим ключом они работают."),
      element("h3", {}, "Ссылка без входа"),
      mayChange ? select(LINK, link.level, value => change("board_link", { level: value }, value ? "Ссылка включена"
        : "Ссылка выключена")(),
        { "data-action": "link", "aria-label": "Ссылка без входа" }) : element("p", {}, LINK.find(([key]) => key === link.level)?.[1]),
      link.key ? element("button", { type: "button", class: "primary", "data-action": "copy-link",
        onclick: () => copyText(guestAddress(link.key), "Адрес для гостей скопирован") }, "Скопировать адрес для гостей") : null,
      link.level ? element("p", { class: "muted" },
        "Доску увидит каждый, у кого есть адрес. Выключите ссылку, и старый адрес перестанет работать.") : null,
    ].filter(Boolean));
  }

  async function load() {
    try {
      const [state, people] = await Promise.all([call("board_people", { board: boardId }),
        hasService("tracker") ? call("people", {}, { service: "tracker" }).catch(() => ({ people: [] })) : { people: [] }]);
      known = people.people.filter(entry => entry.active !== 0 && entry.active !== false);
      show(state);
    } catch (error) {
      box.replaceChildren(element("p", { class: "problem" }, error.message));
    }
  }
  await load();
}

export async function toggleTemplate(board, isTemplate) {
  await call("board_template", { board, on: isTemplate });
  toast(isTemplate ? "Теперь это шаблон: он есть в окне «Новая доска»" : "Доска больше не шаблон");
}
