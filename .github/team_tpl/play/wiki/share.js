// Who may see and change a page or a folder, and a page for people without a login.
import { call } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { copyText, problemText, state } from "./state.js";

const LEVELS = { none: "Закрыто", view: "Чтение", comment: "Комментарии", edit: "Правка", full: "Полный доступ" };
const levelList = (value, label, onPick, withNone = true) => {
  const list = make("select", { "aria-label": label, onchange: event => onPick(event.target.value) },
    Object.entries(LEVELS).filter(([level]) => withNone || level !== "none")
    .map(([level, text]) => make("option", { value: level, text })));
  list.value = value;
  return list;
};

function publicAddress(id) {
  return `${location.origin}${location.pathname}#/public/${id}`;
}

// page: { path, title, is_folder }. onDone is called after a change.
export async function shareDialog(page, onDone = () => {}) {
  const rules = make("section", { class: "share-rules" }, make("p", { class: "soft", text: "Загружаю…" }));
  const web = make("section", { class: "share-web" });
  openDialog(`Доступ: ${page.title}`, make("div", { class: "dialog-body" }, rules, web));

  async function change(given) {
    try {
      await call("access_set", { path: page.path, ...given });
      toast("Доступ изменён");
      onDone();
    } catch (error) {
      toast(problemText(error));
    }
    await drawRules();
  }

  async function drawRules() {
    try {
      const answer = await call("access", { path: page.path });
      const mayChange = answer.level === "full";
      const people = Object.fromEntries(answer.people.map(person => [person.name, person.level]));
      // A rule is always sent whole: who has what, and what the rest of the studio may do.
      const save = (changes, everyone = answer.everyone) => change({ everyone, people: { ...people, ...changes } });
      const others = state.people.filter(person => !(person.name in people));
      const add = make("select", { "aria-label": "Добавить человека", data: { role: "add-person" },
        onchange: event => event.target.value && save({ [event.target.value]: "edit" }) },
          make("option", { value: "", text: "Добавить человека…" }),
      others.map(person => make("option", { value: person.name, text: person.name })));
      const everyone = levelList(answer.everyone, "Вся студия", level => save({}, level));
      everyone.dataset.role = "everyone";
      everyone.disabled = !mayChange;
      const rows = Object.entries(people).map(([name, level]) => {
        const list = levelList(level, name, next => save({ [name]: next }));
        list.disabled = !mayChange;
        return make("div", { class: "share-row" }, make("span", {}, icon("person"), name), list,
          mayChange ? iconButton("close", `Убрать: ${name}`, () => {
          const { [name]: gone, ...rest } = people;
          change({ everyone: answer.everyone, people: rest });
        }) : null);
      });
      const words = answer.own ? "У этой страницы своё правило, оно действует и на вложенные."
        : answer.from ? `Правило взято у «${answer.from}». Изменение даст здесь своё правило.`
        : "Правил нет: читают и правят все в студии.";
      rules.replaceChildren(...[make("h3", { text: "В студии" }),
        make("div", { class: "share-row" }, make("span", {}, icon("home"), "Вся студия"), everyone), ...rows,
        mayChange && others.length ? make("div", { class: "share-row" }, add) : null, make("p", { class: "soft", text: words }),
        answer.own && mayChange ? button("Снова как у папки", () => change({ inherit: true }),
          { class: "quiet small", data: { role: "inherit" } }) : null,
        make("p", { class: "soft", text: "Правила действуют на сайте, для агентов и бота. Файл лежит в git на ПК студии: кто работает за этим ПК, прочтёт и закрытую страницу." }),
      ].filter(Boolean));
    } catch (error) {
      rules.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  }

  async function drawWeb() {
    try {
      const answer = await call("publish_state", { path: page.path });
      page.published = answer.published;
      const children = make("input", { type: "checkbox", checked: !!answer.children });
      const until = make("input", { type: "date", "aria-label": "Последний день", value: answer.until || "" });
      const save = async () => {
        try {
          await call("publish", { path: page.path, children: children.checked, until: until.value });
          onDone();
        } catch (error) {
          toast(problemText(error));
        }
        drawWeb();
      };
      const address = answer.id ? publicAddress(answer.id) : "";
      web.replaceChildren(...[make("h3", { text: "В интернете" }), make("p", { class: "soft", text: answer.published
        ? "Страницу видит любой, у кого есть ссылка. Комментарии, люди, поиск и другие страницы закрыты."
        : "Без входа страницу никто не видит." }),
      make("label", { class: "scope" }, children, make("span", { text: "Со вложенными страницами" })),
      make("label", { class: "form-line" }, make("span", { text: "Показывать до дня (пусто: без срока)" }), until),
      answer.published ? make("div", { class: "share-link" }, make("a",
        { href: address, target: "_blank", rel: "noopener", text: "Открыть как гость" }),
        button("Скопировать ссылку", () => copyText(address, "Ссылка скопирована"), { class: "quiet small", icon: "link" })) : null,
      make("div", { class: "actions" }, answer.published ? button("Закрыть для всех", async () => {
        await call("unpublish", { path: page.path }).catch(error => toast(problemText(error)));
        onDone();
        drawWeb();
      }, { class: "danger small", data: { role: "unpublish" } }) : null,
        button(answer.published ? "Сохранить" : "Показать в интернете", async () => {
        if (answer.published || await confirmDialog("Показать страницу в интернете?",
          `Её прочтёт любой, у кого окажется ссылка: «${page.title}».`, "Показать")) {
          save();
        }
      }, { class: "primary small", data: { role: "publish" } }))].filter(Boolean));
    } catch (error) {
      web.replaceChildren(make("p", { class: "soft", text: problemText(error) }));
    }
  }

  drawRules();
  if (!page.is_folder) {
    drawWeb();
  }
}
