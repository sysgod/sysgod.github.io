// The window "who may see and change this" (specs WK-02, WK-06): the studio, groups and people, who can open the page now and why, links
// for people without a login, a page in the internet. The service decides everything: this window only asks and shows its answer.
import { call, readPlace, serviceAddress } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { drawHelpers, drawLimits } from "./sharemore.js";
import { drawMates } from "./ai_wiki.js";
import { siteLine } from "./sitesettings.js";
import { addressOf, copyText, problemText, state } from "./state.js";

const LEVELS = { none: "Закрыто", view: "Чтение", comment: "Комментарии", add: "Добавлять строки", content: "Правка строк", edit: "Правка",
  full: "Полный доступ" };
const LEVEL_WORDS = { add: "пишет новые строки в таблицы, чужих не видит", content: "меняет строки, но не текст, колонки и виды",
  edit: "правит всё, но доступ не раздаёт", full: "правит и решает, кому открыто" };
const LINK_LEVELS = { view: "Только читать", comment: "Читать и комментировать", edit: "Править" };

export function levelList(value, label, onPick, known = Object.keys(LEVELS)) {
  const list = make("select", { "aria-label": label, onchange: event => onPick(event.target.value) },
    known.map(level => make("option", { value: level, text: LEVELS[level], title: LEVEL_WORDS[level] || "" })));
  list.value = value;
  return list;
}

// The site of the page is plain HTML: a messenger reads its card, a search robot its words. Other studios still have only the view inside
// the wiki.
const publicAddress = id => (readPlace() ? `${location.origin}${location.pathname}#/public/${id}` : `${serviceAddress()}/p/${id}`);
const dayText = day => day.split("-").reverse().join(".");
const several = (count, one, few, many) => {
  const tens = count % 100;
  const ones = count % 10;
  return `${count} ${ones === 1 && tens !== 11 ? one : ones > 1 && ones < 5 && (tens < 12 || tens > 14) ? few : many}`;
};

// Names to choose from: groups first, then people; guests are named so.
export function peopleSelect(label, taken, onPick, { guests = true, role = "add-person" } = {}) {
  const groups = (state.groups || []).filter(group => !taken.includes(group.name));
  const people = state.people.filter(person => !taken.includes(person.name) && (guests || person.role !== "guest"));
  const option = (value, text) => make("option", { value, text });
  return make("select", { "aria-label": label, data: { role }, onchange: event => event.target.value && onPick(event.target.value) },
    option("", `${label}…`), groups.length
    ? make("optgroup", { label: "Группы" }, groups.map(group => option(group.name, group.name))) : null,
    make("optgroup", { label: "Люди" },
      people.map(person => option(person.name, person.role === "guest" ? `${person.name} (гость)` : person.name))));
}

function drawWho(people) {
  const rows = people.map(person => make("div", { class: "share-row", data: { who: person.person } },
    make("span", {}, icon("person"),
      make("span", {}, person.name, person.guest ? " (гость)" : "", make("small", { class: "soft", text: ` ${person.why}` }))),
    make("small", { text: LEVELS[person.level] })));
  return make("details", { class: "more-settings", data: { role: "who-here" } },
    make("summary", { text: `Кто может открыть сейчас: ${several(people.length, "человек", "человека", "человек")}` }),
    make("div", { class: "form-lines" }, rows));
}

// page: { path, title, is_folder }. onDone is called after a change.
export async function shareDialog(page, onDone = () => {}) {
  const rules = make("section", { class: "share-rules" }, make("p", { class: "soft", text: "Загружаю…" }));
  const links = make("section", { class: "share-web" });
  const web = make("section", { class: "share-web" });
  const limits = make("section", { class: "share-web", hidden: true });
  const helpers = make("section", { class: "share-web", hidden: true });
  const mates = make("section", { class: "share-web", hidden: true });
  openDialog(`Доступ: ${page.title}`, make("div", { class: "dialog-body" }, limits, rules, helpers, mates, links, web));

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

  function copyRow(who, isAll) {
    const words = isAll
    ? "Откроют все в студии" : `Откроют: ${several(who.length, "человек", "человека", "человек")}. Остальным страница закрыта`;
    const address = page.is_folder ? addressOf(`#/folder/${encodeURIComponent(page.path)}`) : addressOf(pageAddress(page.path));
    return make("div", { class: "share-row" },
      make("span", {}, icon("link"), make("small", { class: "soft", text: words, data: { role: "link-words" } })),
      button("Скопировать ссылку", () => copyText(address, "Ссылка скопирована"),
        { class: "quiet small", icon: "copy", data: { role: "copy-share" } }));
  }

  function groundWords(answer) {
    if (answer.space) {
      return `Правила пространства «${answer.space.name}». Изменение даст здесь своё правило.`;
    }
    return answer.own ? "У этой страницы своё правило, оно действует и на вложенные."
      : answer.from ? `Правило взято у «${answer.from}». Изменение даст здесь своё правило.` : "Правил нет: читают и правят все в студии.";
  }

  async function drawRules() {
    try {
      const [answer, { people: who }] = await Promise.all([call("access", { path: page.path }),
        call("access_people", { path: page.path })]);
      const mayChange = answer.level === "full" && !(answer.own && answer.space);
      const people = Object.fromEntries(answer.people.map(person => [person.name, person.level]));
      // A rule is always sent whole, and somebody else may have changed it since this window was opened: only what was pressed here is laid
      // on the rule of this moment. level null: the name is taken out.
      const save = async (changes, everyone, more = {}) => {
        const now = await call("access", { path: page.path }).catch(() => answer);
        const named = { ...Object.fromEntries(now.people.map(person => [person.name, person.level])), ...changes };
        await change({ everyone: everyone ?? now.everyone, people: Object.fromEntries(Object.entries(named).filter(([, level]) => level)),
          ...more });
      };
      const everyone = levelList(answer.everyone, "Вся студия", level => save({}, level));
      everyone.dataset.role = "everyone";
      everyone.disabled = !mayChange;
      const rows = answer.people.map(({ name, level, isGroup }) => {
        const list = levelList(level, name, next => save({ [name]: next }));
        list.disabled = !mayChange;
        return make("div", { class: "share-row", data: { share: name } }, make("span", {}, icon(isGroup ? "people" : "person"), name), list,
          mayChange ? iconButton("close", `Убрать: ${name}`, () => save({ [name]: null })) : null);
      });
      const hidden = make("input", { type: "checkbox", checked: !!answer.unlisted, disabled: !mayChange, data: { role: "unlisted" },
        onchange: () => save({}, undefined, { unlisted: hidden.checked }) });
      rules.replaceChildren(...[make("h3", { text: "В студии" }),
        make("div", { class: "share-row" }, make("span", {}, icon("home"), "Вся студия"), everyone), ...rows,
        mayChange ? make("div", { class: "share-row" },
          peopleSelect("Добавить человека или группу", Object.keys(people), name => save({ [name]: "edit" })))
          : null,
        make("p", { class: "soft", text: groundWords(answer), data: { role: "rule-words" } }),
        make("div", { class: "actions chips" }, answer.own && mayChange ? button("Снова как у папки выше", () => change({ inherit: true }),
          { class: "quiet small", icon: "undo", data: { role: "inherit" } }) : null,
        !answer.own && mayChange ? button("Отвязать от папки", () => save({}),
          { class: "quiet small", icon: "lock", data: { role: "own-rule" } }) : null),
        make("label", { class: "scope" }, hidden,
          make("span", { text: "Не показывать в поиске и списках: откроет тот, у кого есть ссылка" })),
        copyRow(who, answer.everyone !== "none"), drawWho(who),
        make("p", { class: "soft",
          text: "Правила действуют на сайте, для агентов и бота. Файл лежит в git на ПК студии: кто работает за этим ПК,"
          + " прочтёт и закрытую страницу." }),
      ].filter(Boolean));
    } catch (error) {
      rules.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  }

  // ---------------- links for people without a login ----------------
  async function changeLinks(operation, given) {
    try {
      drawLinks(await call(operation, { path: page.path, ...given }));
      return true;
    } catch (error) {
      toast(problemText(error));
      return false;
    }
  }

  function linkRow(link) {
    const address = `${location.origin}${location.pathname}#/link/${link.id}`;
    const words = link.isOver ? "срок вышел" : link.until ? `до ${dayText(link.until)}` : "без срока";
    return make("div", { class: "share-row", data: { link: link.level } },
      make("span", {}, icon("globe"), `${LINK_LEVELS[link.level]}, ${words}`),
      button("Скопировать", () => copyText(address, "Ссылка скопирована"),
        { class: "quiet small", icon: "copy", data: { role: "copy-link", address } }),
      iconButton("close", `Закрыть ссылку: ${LINK_LEVELS[link.level]}`, () => changeLinks("web_link_close", { id: link.id })));
  }

  // One pair of fields for as long as the window is open: a link that is closed above them does not take away what is chosen.
  const level = make("select", { "aria-label": "Что можно по ссылке" },
    Object.entries(LINK_LEVELS).map(([value, text]) => make("option", { value, text })));
  const until = make("input", { type: "date", "aria-label": "Ссылка работает до" });
  function drawLinks(answer) {
    if (!answer.may_change) {
      links.replaceChildren(...(answer.count ? [make("h3", { text: "По ссылке, без входа" }),
        make("p", { class: "soft", text: `Для людей без входа дано ссылок: ${answer.count}.` })] : []));
      links.hidden = !answer.count;
      return;
    }
    const makeOne = async () => {
      if (level.value !== "edit"
        || await confirmDialog("Дать правку без входа?", "Любой, у кого окажется ссылка, изменит эту страницу и вложенные.",
        "Дать ссылку")) {
        changeLinks("web_link_make", { level: level.value, until: until.value });
      }
    };
    links.replaceChildren(make("h3", { text: "По ссылке, без входа" }), ...answer.links.map(linkRow), answer.allowed
      ? make("div", { class: "share-link" }, level, make("label", { class: "scope" }, make("span", { text: "до дня" }), until),
        button("Сделать ссылку", makeOne, { class: "quiet small", icon: "plus", data: { role: "make-link" } }))
      : make("p", { class: "soft", data: { role: "links-off" }, text: state.me.role === "owner"
        ? "Сейчас выключено для всей вики. Включить: Настройки, «Для всей вики»." : "Выключено. Включает владелец студии в настройках вики." }));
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
        { href: address, target: "_blank", rel: "noopener", text: "Открыть как гость" }), siteLine(page, onDone),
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
  drawLimits(page, limits);
  if (!page.is_folder) {
    drawHelpers(page, helpers);
    drawMates(page, mates);
    call("web_links", { path: page.path }).then(drawLinks, () => {
      links.hidden = true;
    });
    drawWeb();
  }
}
