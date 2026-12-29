// Who sees a board, the link for guests, stars and templates (server: Tools/Boards/core/access.mjs, manage.mjs).
import { accessParts } from "./access_more.mjs";
import { call, isGuest } from "./api.mjs";
import { seeAddress } from "./board_links.mjs";
import { element, iconButton, openDialog, toast } from "./dom.mjs";
import { picker, studioPeople } from "./page_parts.mjs";

export const LEVEL = [["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет"], ["manage", "совладелец"]];
const TEAM = [["", "Вся студия, каждый по своей роли"], ["comment", "Вся студия, но только смотрит и комментирует"],
  ["view", "Вся студия, но только смотрит"], ["closed", "Только люди из списка"]];
export const LINK = [["", "Выключена"], ["view", "Кто угодно со ссылкой смотрит"], ["comment", "Кто угодно со ссылкой смотрит и комментирует"],
  ["edit", "Кто угодно со ссылкой рисует и пишет"]];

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
// The window has three pages; the one a person looked at stays while the window is drawn again.
let shownTab = "people";
function accessTabs(tabs) {
  const pages = tabs.map(([name, , nodes]) => element("section", { class: "stack", role: "tabpanel", id: `access-${name}`, "data-tab-page": name,
    "aria-labelledby": `access-tab-${name}`, hidden: name !== shownTab }, nodes.filter(Boolean)));
  const buttons = tabs.map(([name, label]) => element("button", { type: "button", role: "tab", id: `access-tab-${name}`, "data-tab": name, "aria-controls": `access-${name}`,
    "aria-selected": String(name === shownTab), tabindex: name === shownTab ? 0 : -1, onclick: () => turn(name) }, label));
  const turn = name => {
    shownTab = name;
    pages.forEach(page => {
      page.hidden = page.dataset.tabPage !== name;
    });
    buttons.forEach(button => {
      button.setAttribute("aria-selected", String(button.dataset.tab === name));
      button.tabIndex = button.dataset.tab === name ? 0 : -1;
    });
  };
  const bar = element("div", { class: "segments accesstabs", role: "tablist", "aria-label": "Кому открыта доска", onkeydown: event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step) {
      event.preventDefault();
      event.stopPropagation();
      const next = tabs[(tabs.findIndex(([name]) => name === shownTab) + step + tabs.length) % tabs.length][0];
      turn(next);
      buttons.find(button => button.dataset.tab === next).focus();
    }
  } }, buttons);
  return [bar, ...pages];
}

export async function openAccess(boardId, onChange = () => {}) {
  shownTab = "people";
  const box = element("div", { class: "access stack" }, element("p", { class: "muted" }, "Открываю…"));
  openDialog("Кому открыта доска", box);
  const saved = element("p", { class: "muted saved", role: "status" });
  let known = { people: [], groups: [] };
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

  // Who is from outside of the studio is seen at once (catalogue "users-internal").
  let strangers = null;
  async function markOutside() {
    strangers ||= isGuest() ? { outside: [] } : await call("outside_mark", {}).catch(() => ({ outside: [] }));
    box.querySelectorAll(".person-row[data-person]").forEach(row => {
      const isOutside = strangers.outside.includes(row.dataset.person);
      if (isOutside && !row.querySelector(".sidemark")) {
        row.firstElementChild.append(element("span", { class: "sidemark" }, "со стороны"));
      }
    });
  }

  function show(state) {
    const { level, team, people, link, owner, owner_name: ownerName } = state;
    const mayChange = level === "manage" && !isGuest();
    const adding = picker(known, [owner, ...people.map(entry => entry.person)], ({ id, name }) => change("board_access",
      { people: [{ person: id, name, level: "edit" }] }, "Человек добавлен")(), { "data-action": "add-person" });
    const more = accessParts({ boardId, state, known, change, refresh: load });
    const inside = [
      ...more.first,
      element("h3", {}, "Студия"),
      mayChange ? select(TEAM, team, value => change("board_access", { team: value }, "Доступ изменён")(), { "data-action": "team",
        "aria-label": "Доступ студии" }) : element("p", {}, TEAM.find(([key]) => key === team)?.[1]),
      element("h3", {}, "Люди"),
      element("div", { class: "person-row" }, element("span", { class: "grow" }, ownerName || owner || "Автор"),
        element("span", { class: "muted" }, "автор")),
      ...people.map(entry => person(entry, mayChange)),
      mayChange || state.may_invite ? adding : null,
      ...more.people,
      element("p", { class: "muted" }, "Владелец студии видит все доски. Агенты видят то же, что человек, с чьим ключом они работают."),
      ...more.last,
    ];
    const outside = [
      mayChange ? select(LINK, link.level, value => change("board_link", { level: value }, value ? "Ссылка включена"
        : "Ссылка выключена")(),
        { "data-action": "link", "aria-label": "Ссылка без входа" }) : element("p", {}, LINK.find(([key]) => key === link.level)?.[1]),
      link.key ? element("button", { type: "button", class: "primary", "data-action": "copy-link",
        onclick: () => copyText(guestAddress(link.key), "Адрес для гостей скопирован") }, "Скопировать адрес для гостей") : null,
      link.key ? element("button", { type: "button", class: "ghost", "data-action": "copy-see",
        onclick: () => copyText(seeAddress(link.key), "Адрес скопирован: в чате он покажет имя и обложку") }, "Адрес с именем и картинкой для чатов") : null,
      link.level ? element("p", { class: "muted" },
        "Доску увидит каждый, у кого есть адрес. Выключите ссылку, и старый адрес перестанет работать.") : null,
      ...more.link,
    ];
    box.replaceChildren(saved, ...accessTabs([["people", "Люди", inside], ["link", link.level ? "Ссылка: есть" : "Ссылка", outside], ["embed", "Встраивание", more.embed]]));
  }

  async function load() {
    try {
      const [state, people] = await Promise.all([call("board_people", { board: boardId }), studioPeople()]);
      known = people;
      show(state);
      markOutside();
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
