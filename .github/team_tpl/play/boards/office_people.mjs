// Parts of «Управление досками» about people (catalogue "admin"): requests, invitations, who is from outside, divisions, domains, roles of
// many at once. Accounts, divisions and domains belong to the tracker; this window asks it with the sign-in of the person.
import { call, hasService } from "./api.mjs";
import { element, field, formDialog, iconButton, toast } from "./dom.mjs";
import { secure } from "./entry_door.mjs";
import { copyText } from "./manage.mjs";
import { rulesOf } from "./office_rules.mjs";
import { button, choose, day, guarded, many, picker, studioPeople, table } from "./page_parts.mjs";

const GROUP = "Кого пускать";
const LEVELS = [["view", "Смотреть"], ["comment", "Комментировать"], ["edit", "Менять"]];
const nameOf = level => LEVELS.find(([name]) => name === level)?.[1].toLowerCase() || level;
const ask = (operation, given = {}) => call(operation, given, { service: "tracker" });
const muted = text => element("p", { class: "muted" }, text);

// ---------------------------------------------------------------- requests

async function buildAsks(page) {
  const [{ asks, door, people }, known] = await Promise.all([call("asks_all", {}), studioPeople()]);
  const decide = (request, level) => guarded(async () => {
    await call("ask_decide", { ask: request.id, level });
    await page.load();
  }, level ? "Доска открыта" : "Отказано");
  const setPeople = list => guarded(async () => {
    await call("asks_people", { people: list });
    await page.load();
  }, "Сохранено")();
  return [asks.length ? element("ul", { class: "rows", "data-part": "asks" }, asks.map(request => element("li", { "data-ask": request.id },
    element("div", { class: "row" }, element("b", {}, `${request.name} → ${request.title}`), element("span", { class: "muted" },
      `просит ${nameOf(request.level)} · ${day(request.created)}${request.text ? ` · «${request.text}»` : ""}`)),
    element("div", { class: "actions" }, choose(LEVELS, request.level, value => {
      request.level = value;
    }, { "aria-label": "Какое право дать", "data-action": "ask-level" }), button("Открыть", "ask-yes",
      node => decide(request, request.level)(node),
      { class: "primary" }), button("Отказать", "ask-no", decide(request, ""))))))
    : muted("Просьб нет. Новая появится здесь сама."),
  element("h3", {}, "Куда идут просьбы"), ...await rulesOf(page, ["asks_to", ...(door === "address" ? ["asks_address"] : [])]),
  ...(door === "people" ? [element("div", { class: "stack", "data-part": "asked" },
    people.map(entry => element("div", { class: "person-row" },
    element("span", { class: "grow" }, entry.name), iconButton("close", `Убрать: ${entry.name}`, () => setPeople(people.filter(other =>
      other.id !== entry.id)), { class: "tool small" }))), picker(known, people.map(entry => entry.id),
        entry => setPeople([...people, entry]),
    { label: "Добавить, кто отвечает", "data-action": "asked-add" }))] : [])];
}

// ---------------------------------------------------------------- invitations

const STATE = { in: "вошёл", waits: "ещё не вошёл", late: "срок вышел" };

function sendAgain(page, invite) {
  return guarded(async () => {
    const { key } = await call("invite_manage", { invite: invite.id, remind: true });
    const address = `${location.href.split("#")[0]}#/invite/${key}`;
    const text = `Приглашение на доску «${invite.title}»: ${address}`;
    await copyText(address, "Новая ссылка скопирована, прежняя больше не работает. Она живёт 30 дней");
    if (invite.email) {
      // The letter is written by the mail program of this person: the studio sends nothing by itself.
      element("a", { href: `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent("Напоминание: доска студии")}&body=${
        encodeURIComponent(text)}` }).click();
    }
    await page.load();
  });
}

async function buildInvites(page) {
  const { invites } = await call("invites_all", {});
  const wanted = page.inviteState || "";
  const list = invites.filter(entry => !wanted || entry.state === wanted);
  return [choose([["", `Все приглашения: ${invites.length}`], ...Object.entries(STATE).map(([name, label]) => [name,
    `${label}: ${invites.filter(entry => entry.state === name).length}`])], wanted, value => {
    page.inviteState = value;
    page.load();
  }, { "aria-label": "Какие приглашения", "data-action": "invites-state" }),
  list.length ? element("ul", { class: "rows", "data-part": "invites" }, list.map(entry => element("li", { "data-invite": entry.id },
    element("div", { class: "row" }, element("b", {}, `${entry.name || entry.email || "Без имени"} → ${entry.title}`),
      element("span", { class: "muted" },
        `${nameOf(entry.level)} · ${STATE[entry.state]} · до ${day(entry.until)} · позвал: ${entry.author_name}`)),
    element("div", { class: "actions" }, entry.state === "in" ? null : button("Напомнить", "invite-remind", sendAgain(page, entry)),
      button("Отозвать", "invite-close", guarded(async () => {
        await call("invite_manage", { invite: entry.id, close: true });
        await page.load();
      }, "Приглашение отозвано")))))) : muted("Таких приглашений нет."),
  element("h3", {}, "Кого можно звать"), ...await rulesOf(page, ["invites", "share_domains"])];
}

// ---------------------------------------------------------------- from outside

async function buildOutsiders() {
  const { guests, visitors } = await call("outsiders", {});
  return [muted("Гости студии вошли со своим именем, посетители пришли по личной ссылке на одну доску."),
    element("h3", {}, `Гости студии: ${guests.length}`), guests.length ? element("div", { "data-part": "guests" },
      table(["Кто", "Досок открыто"],
      guests.map(entry => [entry.name, String(entry.boards)]))) : muted("Гостей нет."),
    element("h3", {}, `По личной ссылке: ${visitors.length}`), visitors.length ? element("div", { "data-part": "visitors" },
      table(["Кто", "Доска", "Что можно", "До"], visitors.map(entry => [entry.name || entry.email,
        element("a", { href: `#/${entry.board}` },
        entry.title), nameOf(entry.level), day(entry.until)]))) : muted("Таких сейчас нет.")];
}

// ---------------------------------------------------------------- divisions with a soft limit

const noTracker = () => [muted("Это хранит трекер, а он к доскам не подключён.")];

async function buildDivisions(page) {
  if (!hasService("tracker")) {
    return noTracker();
  }
  const { divisions } = await ask("divisions");
  const setLimit = division => formDialog(`Мест в отделе «${division.name}»`, [element("p", { class: "muted" },
    "Мягкий предел: никого не выгоняет, лишние места видны здесь."), field("Сколько человек",
      element("input", { name: "most", type: "number",
    min: 0, max: 100000, required: true, value: String(division.rules.most_people || 0) }))], "Сохранить", async ({ most }) => {
    await ask("division_save", { id: division.id, title: division.name, about: division.about || "", rules: { ...division.rules,
      most_people: Number(most) } });
    await page.load();
  });
  return [divisions.length ? element("ul", { class: "rows", "data-part": "divisions" }, divisions.map(division => element("li",
    { "data-division": division.id }, element("div", { class: "row" }, element("b", {}, division.name), element("span",
      { class: division.over ? "problem" : "muted" },
        `${many(division.people.length, "человек", "человека", "человек")}${division.rules.most_people
        ? ` из ${division.rules.most_people}` : ""}${division.over ? `, лишних ${division.over}` : ""}`)),
    division.may_change ? button("Предел", "division-limit", () => setLimit(division)) : null))) : muted("Отделов ещё нет."),
  element("div", { class: "actions" }, element("a", { class: "ghost", href: "../tracker/#/divisions" }, "Отделы и люди в трекере"))];
}

// ---------------------------------------------------------------- domains

async function buildDomains(page) {
  if (!hasService("tracker")) {
    return noTracker();
  }
  const { domains, outside } = await ask("domains").catch(error => (error.status === 403 ? { domains: null } : Promise.reject(error)));
  if (!domains) {
    return [muted("Домены студии ведёт её владелец.")];
  }
  const run = (operation, domain, message) => guarded(async () => {
    const answer = await secure(operation, { domain });
    toast(answer.proved === false ? "Записи в DNS пока нет. Она появляется за время от минуты до суток" : message,
      { isBad: answer.proved === false });
    await page.load();
  });
  return [muted("Свой домен доказывает запись в DNS. Люди с его почтой входят сразу участниками студии."),
    element("ul", { class: "rows", "data-part": "domains" }, domains.map(entry => element("li", { "data-domain": entry.domain },
      element("div", { class: "row" }, element("b", {}, `${entry.domain}${entry.is_main ? " · главный" : ""}`), entry.proved
        ? element("span", { class: "muted" }, `подтверждён ${day(entry.proved)}`)
          : element("span", { class: "muted" }, "Впишите в DNS запись TXT ",
          element("code", {}, entry.record.name), " со словами ", element("code", {}, entry.record.value))),
      element("div", { class: "actions" }, button("Проверить", "domain-check", run("domain_check", entry.domain, "Домен подтверждён")),
        entry.proved && !entry.is_main ? button("Сделать главным", "domain-main", run("domain_main", entry.domain, "Готово")) : null,
        button("Убрать", "domain-remove", run("domain_remove", entry.domain, "Убрано")))))),
    element("div", { class: "actions" }, button("Добавить домен", "domain-add", () => formDialog("Домен студии",
      [field("Домен", element("input",
      { name: "domain", required: true, placeholder: "studio.com" }))], "Добавить", async ({ domain }) => {
      await ask("domain_add", { domain });
      await page.load();
    }), { class: "primary" })),
    outside.length ? element("section", { class: "rulegroup stack", "data-part": "outside" },
      element("h3", {}, "С почтой студии, но гостями"),
      element("p", {}, outside.map(entry => entry.name).join(", ")), element("div", { class: "actions" },
        button("Принять в участники", "take-in",
        guarded(async () => {
          await secure("people_role", { people: outside.map(entry => entry.id || entry.person), role: "member" });
          await page.load();
        }, "Они теперь участники")))) : null];
}

// ---------------------------------------------------------------- the role of many at once

const ROLES = [["member", "Участник"], ["tester", "Тестировщик"], ["guest", "Гость"]];

async function buildMany(page) {
  if (!hasService("tracker")) {
    return noTracker();
  }
  const { people } = await ask("people");
  const chosen = new Set();
  const list = people.filter(entry => entry.active !== 0 && entry.role !== "owner" && !entry.is_program);
  const count = element("span", { class: "muted" }, "Никто не выбран");
  const role = choose(ROLES, "guest", () => {}, { "aria-label": "Новая роль", "data-action": "many-role" });
  return [muted("Гость видит только то, что ему открыли. Срок гостя появляется сам, у участника его нет."),
    element("ul", { class: "rows", "data-part": "many" }, list.map(entry => element("li", {}, element("label", { class: "check" },
      element("input", { type: "checkbox", value: entry.id, onchange: event => {
        event.currentTarget.checked ? chosen.add(entry.id) : chosen.delete(entry.id);
        count.textContent = chosen.size ? `Выбрано: ${chosen.size}` : "Никто не выбран";
      } }), element("span", {}, `${entry.name} · ${ROLES.find(([name]) => name === entry.role)?.[1].toLowerCase() || entry.role}`))))),
    element("div", { class: "actions" }, count, role, button("Сменить роль", "many-set", guarded(async () => {
      if (!chosen.size) {
        throw new Error("Сначала отметьте людей");
      }
      await secure("people_role", { people: [...chosen], role: role.value });
      toast("Роли сменились");
      await page.load();
    }), { class: "primary" }))];
}

export const doorParts = [
  { name: "asks", group: GROUP, title: "Просьбы открыть доску", words: "доступ запрос разрешить отказать", role: "security",
    build: buildAsks },
  { name: "invites", group: GROUP, title: "Приглашения на доски", words: "напомнить отозвать ссылка почта", role: "security",
    build: buildInvites },
  { name: "outsiders", group: GROUP, title: "Кто со стороны", words: "гости посетители внешние", role: "security", build: buildOutsiders },
  { name: "many", group: GROUP, title: "Роль многим сразу", words: "участник гость тестировщик перевести", role: "security",
    build: buildMany },
  { name: "divisions", group: GROUP, title: "Отделы и места", words: "лицензии предел мест", role: "security", build: buildDivisions },
  { name: "domains", group: GROUP, title: "Домены студии", words: "dns почта сайт подтвердить", role: "security", build: buildDomains },
];
