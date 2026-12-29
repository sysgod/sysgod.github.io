// Parts of «Управление досками» about programs: agents and their limits, webhooks, apps.
import { call } from "./api.mjs";
import { element, formDialog, field, iconButton } from "./dom.mjs";
import { appCard, openAppForm } from "./apps_page.mjs";
import { rulesOf } from "./office_rules.mjs";
import { button, guarded, table, tick } from "./page_parts.mjs";

const GROUP = "Программы";
const muted = text => element("p", { class: "muted" }, text);

async function buildAgents(page) {
  const { programs = [], closed = [], today } = await call("agents_rules", {});
  const set = given => guarded(async () => {
    await call("agents_set", given);
    await page.load();
  }, "Сохранено")();
  const chips = (list, name, given) => element("div", { class: "chiprow", "data-part": name },
    list.map(entry => element("span", { class: "chip" }, entry,
    iconButton("close", `Убрать: ${entry}`, () => set(given(list.filter(other => other !== entry))), { class: "tool small" }))));
  const adding = (title, label, words, list, given) => element("div", { class: "actions" }, button(title, `add-${label}`,
    () => formDialog(title, [field(words, element("input", { name: "entry",
    required: true, maxlength: 60 }))], "Добавить", async ({ entry }) => {
    await call("agents_set", given([...list, entry.trim()]));
    await page.load();
  })));
  return [muted("Программа видит то же, что человек, чей ключ. Здесь можно открыть доски только известным программам и закрыть отдельные инструменты."),
    element("h3", {}, "Каким программам открыто"), programs.length ? chips(programs, "programs", list => ({ programs: list }))
      : muted("Всем."),
    adding("Пускать только…", "program", "Имя программы: claude, codex", programs, list => ({ programs: list })),
    element("h3", {}, "Закрытые инструменты"), closed.length ? chips(closed, "closed", list => ({ closed: list }))
      : muted("Ни один не закрыт."),
    adding("Закрыть инструмент…", "tool", "Имя операции: board_trash", closed, list => ({ closed: list })),
    element("h3", {}, "Пределы"), ...await rulesOf(page, ["api_minute", "agent_day"]),
    element("div", { class: "actions" }, element("a", { class: "ghost", href: "#/admin/features" },
      "Каким людям и командам открыты программы"),
      element("a", { class: "ghost", href: "#/helper" }, "Как подключить помощника")),
    element("h3", {}, "Сегодня"), today.length ? element("div", { "data-part": "agents-today" },
      table(["Программа", "Чей ключ", "Обращений"],
      today.map(entry => [entry.name, entry.program.split(":")[0], String(entry.count)]))) : muted("Программы ещё не заходили.")];
}

const buildHooks = async page => [muted("Вебхук ставит владелец доски: меню доски, «Вебхуки». Письма подписаны, слов с доски в них нет."),
  ...await rulesOf(page, ["hook_sites"])];

async function buildApps(page) {
  const { apps, narrow: isNarrow } = await call("apps", {});
  const allowed = apps.filter(app => app.allowed).map(app => app.id);
  const listed = apps.filter(app => app.state === "listed").map(app => app.id);
  const act = (operation, given, message = "Готово") => guarded(async () => {
    await call(operation, given);
    await page.load();
  }, message);
  const allow = list => act("apps_allow", { apps: list })();
  const waiting = apps.filter(app => app.state === "review" || app.has_news);
  const decide = app => [button("Поставить на полку", "app-yes", act("app_decide", { app: app.id, decision: "yes" }), { class: "primary" }),
    button("Вернуть", "app-no", () => formDialog("Вернуть автору", [field("Что исправить", element("input", { name: "note", required: true,
      maxlength: 300 }))], "Вернуть", async ({ note }) => {
      await call("app_decide", { app: app.id, decision: "no", note });
      await page.load();
    }))];
  return [element("h3", {}, "Ждут проверки"), waiting.length ? element("ul", { class: "applist", "data-part": "apps-waiting" },
    waiting.map(app => appCard(app, decide(app)))) : muted("Ничего не ждёт."),
  element("h3", {}, "На полке"), element("ul", { class: "applist", "data-part": "apps-listed" }, apps.filter(app => ["listed", "blocked"]
    .includes(app.state)).map(app => appCard(app, [app.state === "blocked" ? button("Открыть снова", "app-unblock", act("app_decide",
    { app: app.id, decision: "unblock" })) : button(app.everywhere ? "Выключить на всех досках" : "Включить на всех досках",
      "app-everywhere",
    act("app_install", { app: app.id, off: app.everywhere })), app.state === "blocked" ? null
      : button("Закрыть", "app-block", act("app_decide",
    { app: app.id, decision: "block" })), isNarrow ? tick("Разрешено", app.allowed, isOn => allow(isOn ? [...allowed, app.id]
    : allowed.filter(id => id !== app.id)), { "data-allow": app.id }) : null], { boards: true }))),
  element("h3", {}, "Кто ставит"), ...await rulesOf(page, ["app_makers"]),
  tick("Только приложения из списка разрешённых", isNarrow, isOn => allow(isOn ? listed : []),
    { "data-action": "apps-narrow", disabled: !listed.length }),
  element("div", { class: "actions" }, button("Своё приложение", "app-new", () => openAppForm(() => page.load())),
    element("a", { class: "ghost",
    href: "#/apps" }, "Полка приложений"))];
}

export const apiParts = [
  { name: "agents", group: GROUP, title: "Агенты и пределы", words: "mcp claude codex api ключ инструменты", role: "security",
    build: buildAgents },
  { name: "apps", group: GROUP, title: "Приложения", words: "полка проверка установка", role: "security", build: buildApps },
  { name: "hooks", group: GROUP, title: "Вебхуки", words: "письма другим службам", role: "security", build: buildHooks },
];
