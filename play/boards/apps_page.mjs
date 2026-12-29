// The shelf of apps (#/apps), the window «Приложения» of a board and the form of an app of one's own.
import { call, isGuest, readToken } from "./api.mjs";
import { element, field, formDialog, openDialog, toast } from "./dom.mjs";
import { button, guarded, many } from "./page_parts.mjs";

const SAMPLE = { id: "my-app", name: "Моё приложение", about: "Что оно делает", icon: "🧩", address: "https://example.com/my-app/",
  version: "1",
  permissions: ["board_read", "notify"], width: 340, actions: [{ id: "count", title: "Посчитать", types: ["sticky"] }] };

export function appCard(app, actions = [], { boards = false } = {}) {
  return element("li", { class: "appcard", "data-app-card": app.id, "data-state": app.state }, element("span", { class: "appicon",
    "aria-hidden": "true" }, app.icon || "🧩"), element("div", { class: "appwords" }, element("b", {}, app.name),
      element("p", {}, app.about),
  element("p", { class: "muted" }, [app.permission_names.length ? `Может: ${app.permission_names.join(", ")}` : "Прав не просит",
    app.author_name,
    app.state === "listed" ? "" : app.state_name, boards && app.boards ? many(app.boards, "доска", "доски", "досок") : "", app.has_news
      ? "есть новое описание" : ""].filter(Boolean).join(" · ")), app.note ? element("p", { class: "muted" }, app.note) : null),
  element("div", { class: "actions" }, actions));
}

export function openAppForm(done, app = null) {
  const { id, name, about, icon, address, version, permissions, width, actions } = app || SAMPLE;
  const text = element("textarea", { name: "manifest", rows: 16, spellcheck: false, required: true, class: "codebox",
    "aria-label": "Описание приложения" });
  text.value = JSON.stringify({ id, name, about, icon, address, version, permissions, width, actions }, null, 2);
  formDialog(app ? "Описание приложения" : "Своё приложение", [element("p", { class: "muted" },
    "Описание приложения: имя, адрес, права, свои действия. "
    + "Пока приложение не проверено, оно работает только на пробных досках."), field("Описание (JSON)", text)], "Сохранить",
      async ({ manifest }) => {
    let given;
    try {
      given = JSON.parse(manifest);
    } catch {
      throw new Error("Это не JSON: проверьте кавычки и запятые");
    }
    await call("app_save", { manifest: given });
    toast("Сохранено. Дальше: «Пробная доска»");
    await done();
  }, { wide: true });
}

const matches = (app, words) => !words || `${app.name} ${app.about}`.toLowerCase().includes(words.trim().toLowerCase());

// ---------------------------------------------------------------- the shelf

export async function openShelf(_, page) {
  if (!readToken() || isGuest()) {
    page.showState("Сначала войдите", "Приложения студии видны тем, кто вошёл.", page.toList());
    return;
  }
  document.title = "Приложения · Доски";
  const list = element("ul", { class: "applist", "data-part": "shelf" });
  let apps = [];
  let words = "";
  const act = (operation, given, message) => guarded(async () => {
    await call(operation, given);
    await load();
  }, message);
  const ownActions = app => [button("Изменить", "app-edit", () => openAppForm(load, app)),
    button("Пробная доска", "app-trial", guarded(async () => {
    const { board } = await call("app_trial", { app: app.id, title: `Проба: ${app.name}` });
    location.hash = `#/${board}`;
  })), app.state === "draft" || app.has_news ? button("Отдать на проверку", "app-submit",
    act("app_submit", { app: app.id }, "Ушло на проверку"),
    { class: "primary" }) : null];
  const show = () => {
    const found = apps.filter(app => matches(app, words));
    list.replaceChildren(...(found.length ? found.map(app => appCard(app, app.mine ? ownActions(app) : []))
      : [element("li", { class: "empty" },
      apps.length ? "Такого приложения нет" : "На полке пока пусто")]));
  };
  async function load() {
    ({ apps } = await call("apps", {}));
    show();
  }
  page.root.replaceChildren(element("section", { class: "helppage", "data-part": "apps" },
    element("a", { class: "ghost", href: "#/" }, "Все доски"),
    element("h1", {}, "Приложения"),
      element("p", {}, "Приложение работает сбоку от доски с вашими правами. Включают его в меню доски: «Приложения»."),
    element("input", { type: "search", placeholder: "Найти приложение", "aria-label": "Найти приложение", oninput: event => {
      words = event.currentTarget.value;
      show();
    } }), list, element("div", { class: "actions" }, button("Своё приложение", "app-new", () => openAppForm(load), { class: "primary" }),
      button("Пустая пробная доска", "trial-new", guarded(async () => {
        const { board } = await call("app_trial", {});
        location.hash = `#/${board}`;
      })))));
  await load().catch(page.showProblem);
}

// ---------------------------------------------------------------- apps of one board

export function openBoardApps(screen) {
  const box = element("div", { class: "stack", "data-part": "board-apps" }, element("p", { class: "muted" }, "Смотрю…"));
  const close = openDialog("Приложения", box, { wide: true });
  let words = "";
  let known = null;
  const install = (app, off) => guarded(async () => {
    known = await call("app_install", { app: app.id, board: screen.boardId, off });
    await screen.apps.refresh();
    show();
  }, off ? "Приложение выключено" : "Приложение включено на этой доске");
  const actions = app => {
    const isOn = app.here || app.everywhere;
    return [isOn && !app.why_not ? button("Открыть", "app-open", () => {
      close();
      screen.apps.open(app.id);
    }, { class: "primary" }) : null, app.here && known.may_install ? button("Выключить", "app-off", install(app, true)) : null,
    !isOn && !app.why_not && known.may_install ? button("Включить", "app-on", install(app, false), { class: "primary" }) : null,
    app.why_not ? element("span", { class: "muted" }, app.why_not) : !isOn && !known.may_install ? element("span", { class: "muted" },
      "Включает тот, кому это разрешила студия") : null];
  };
  const list = element("ul", { class: "applist" });
  const show = () => {
    const found = known.apps.filter(app => matches(app, words)).sort((first, second) => (second.here || second.everywhere) - (first.here
      || first.everywhere));
    list.replaceChildren(...(found.length ? found.map(app => appCard(app, actions(app)))
      : [element("li", { class: "empty" }, "Приложений нет")]));
  };
  call("apps", { board: screen.boardId }).then(answer => {
    known = answer;
    box.replaceChildren(element("input", { type: "search", placeholder: "Найти приложение", "aria-label": "Найти приложение",
      oninput: event => {
      words = event.currentTarget.value;
      show();
    } }), list, element("div", { class: "actions" }, element("a", { class: "ghost", href: "#/apps" }, "Полка и свои приложения")));
    show();
  }, error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
}
