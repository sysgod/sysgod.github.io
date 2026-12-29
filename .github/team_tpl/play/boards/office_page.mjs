// The window «Управление досками», address #/admin/<part> (spec BD-03 §11): the parts on the left with a search, one part on the right.
// A part: { name, group, title, words, role, build(page) -> nodes }. role: who may open it; the service checks it again in every operation.
import { call } from "./api.mjs";
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardParts } from "./office_boards.mjs";
import { careParts } from "./office_care.mjs";
import { dataParts } from "./office_data.mjs";
import { doorParts } from "./office_people.mjs";
import { apiParts } from "./office_api.mjs";
import { logParts } from "./office_log.mjs";
import { peopleParts, ruleParts } from "./office_rules.mjs";
import { button, fold } from "./page_parts.mjs";

const GROUPS = ["Обзор", "Доски", "Правила", "Хранение и секреты", "Числа и журнал", "Кого пускать", "Программы", "Люди и вход"];

const tile = (count, label, href) => element("a", { class: "numbertile", href }, element("b", {}, String(count)),
  element("span", { class: "muted" }, label));

async function buildHome(page) {
  const { home } = page;
  const may = role => home.roles.includes(role);
  const nodes = [element("div", { class: "numbertiles" }, [tile(home.boards, "Доски", "#/admin/boards"),
    tile(home.people_30, "Люди за месяц", "#/admin/numbers"),
    tile(home.teams, "Команды", "#/admin/teams"), tile(home.spaces, "Пространства", "#/spaces"),
      tile(home.shared, "Открыты по ссылке", "#/admin/boards/shared"),
    tile(home.trashed, "В корзине", "#/admin/boards/trash")]),
  element("h3", {}, "Ждёт решения"), home.waits.length ? element("ul", { class: "rows", "data-part": "waits" },
    home.waits.map(({ part, count, text }) =>
    element("li", {}, element("a",
      { class: "row", href: `#/admin/${{ access: "asks", found: "finding", boards: "owners" }[part] || part}`, "data-wait": part },
      element("b", {}, String(count)),
      element("span", {}, text))))) : element("p", { class: "muted" }, "Ничего не ждёт.")];
  const { boards, trashed, shared } = home;
  nodes.push(element("h3", {}, "Безопасность"), element("ul", { class: "rows", "data-part": "safety" },
    (await safetyOf(may, { boards, trashed, shared })).map(([isGood, text, part]) =>
    element("li", {}, element("a", { class: "row", href: `#/admin/${part}`, "data-good": String(isGood) },
      icon(isGood ? "check" : "alert", 18), element("span", {}, text))))));
  return nodes;
}

// One line per thing worth a look; only what this role may see.
async function safetyOf(may, { shared }) {
  const { rules } = await call("rules", {});
  const value = Object.fromEntries(rules.map(rule => [rule.name, rule.value]));
  const lines = [[value.link !== "edit" || !shared, value.link === "nobody" ? "Доски нельзя открыть по ссылке"
    : `По ссылке без входа открыто досок: ${shared}`, "access"],
    [value.link_password || value.link === "nobody", value.link_password ? "Ссылка только с паролем" : "Ссылку можно сделать без пароля",
      "access"],
    [value.link_days > 0 || value.link === "nobody", value.link_days ? `Ссылка живёт не дольше ${value.link_days} дней`
      : "У ссылки может не быть срока", "access"],
    [value.trash_days > 0, value.trash_days ? `Корзина чистится через ${value.trash_days} дней` : "Корзина не чистится", "keeping"]];
  if (may("sensitive")) {
    const [numbers, report] = await Promise.all([call("label_numbers", {}), call("findings_report", {})]);
    lines.push([!numbers.labels.length || !numbers.without, numbers.labels.length
      ? `Без метки важности: ${numbers.without} из ${numbers.all}` : "Меток важности ещё нет", "labels"],
      [value.finding && !report.low, value.finding ? `Метка ниже положенной: ${report.low}` : "Поиск секретов выключен", "finding"]);
  }
  if (may("keeping")) {
    const { holds } = await call("keeping", {});
    lines.push([true, `Дел с запретом удаления: ${holds}`, may("cases") ? "cases" : "keeping"]);
  }
  return lines;
}

const PARTS = [{ name: "home", group: GROUPS[0], title: "Обзор", words: "главная безопасность числа ждёт", build: buildHome },
  ...careParts, ...boardParts, ...ruleParts, ...dataParts, ...logParts,
  ...doorParts, ...apiParts, ...peopleParts];

export class OfficePage {
  constructor(root, part, more = "") {
    Object.assign(this, { root, name: part || "home", more });
  }

  async open() {
    this.home = await call("office_home", {});
    const { roles, is_owner: isOwner } = this.home;
    this.parts = PARTS.filter(({ role }) => !role || isOwner || roles.includes(role));
    this.part = this.parts.find(({ name }) => name === this.name) || this.parts[0];
    document.title = `${this.part.title} · Управление досками`;
    this.body = element("section", { class: "officebody stack", "data-office": this.part.name },
      element("p", { class: "muted" }, "Смотрю…"));
    this.list = element("div", { class: "officelist" });
    const search = element("input", { type: "search", placeholder: "Найти раздел", "aria-label": "Найти раздел",
      oninput: () => this.showList(search.value) });
    const nav = element("nav", { class: "officenav", "aria-label": "Разделы управления" }, search, this.list);
    const toggle = button("Разделы", "office-nav", () => {
      nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(nav.classList.contains("open")));
    }, { "aria-expanded": "false", class: "ghost officetoggle" });
    this.root.replaceChildren(element("div", { class: "listpage officepage" },
      element("header", { class: "listbar" }, element("a", { class: "tool", href: "#/", title: "Все доски",
      "aria-label": "Все доски" }, icon("back")), element("h1", {}, "Управление досками"), element("span", { class: "grow" }), toggle),
        element("div", { class: "officeframe" }, nav, element("main", {},
      element("h2", {}, this.part.title), this.body))));
    this.showList();
    this.list.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    await this.load();
  }

  close() {
    this.isClosed = true;
  }

  showList(query = "") {
    const wanted = query.trim().toLowerCase();
    const isWanted = part => !wanted || `${part.title} ${part.words} ${part.group}`.toLowerCase().includes(wanted);
    const line = part => element("a", { class: "menuitem", href: part.href || `#/admin/${part.name}`, "data-office-part": part.name,
      ...(part === this.part ? { "aria-current": "page" } : {}) },
      element("span", {}, part.title), part.href ? element("kbd", {}, "в трекере") : null);
    const groups = GROUPS.map(name => [name, this.parts.filter(part => part.group === name && isWanted(part))]).filter(([,
      parts]) => parts.length);
    this.list.replaceChildren(...(groups.length ? groups.map(([name, parts]) => {
      if (name === GROUPS[0]) {
        return element("div", {}, parts.map(line));
      }
      const box = fold(`office-${name}`, name, parts.map(line));
      (wanted || parts.includes(this.part) || matchMedia("(min-width: 900px)").matches) && (box.open = true);
      return box;
    }) : [element("p", { class: "muted" }, "Нет такого раздела.")]));
  }

  // Draws the part again; what the person wrote and did not save is theirs, so parts call it only after they saved.
  async load() {
    const nodes = await this.part.build(this).catch(error => [element("p", { class: "problem" }, error.message)]);
    this.isClosed || this.body.replaceChildren(...nodes.flat().filter(Boolean));
  }
}
