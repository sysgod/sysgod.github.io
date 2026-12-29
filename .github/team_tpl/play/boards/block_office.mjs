// Block "office" on the page (spec BD-03 §9-§11): the window of administration, terms of work, announcements, what was found on a board and
// its label, functions a person may ask for.
import { call, isGuest, readToken, setTermsWindow } from "./api.mjs";
import { element, field, iconButton, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { OfficePage } from "./office_page.mjs";
import { button, choose, guarded } from "./page_parts.mjs";
import { section } from "./settings_window.mjs";

// ---------------------------------------------------------------- terms of work

// Several calls may be stopped at once: one window answers for all of them.
let asking = null;

function askTerms(terms) {
  asking ||= new Promise(resolve => {
    let isAgreed = false;
    const close = openDialog(terms.title, element("div", { class: "stack", "data-part": "terms" },
      element("div", { class: "termstext" }, element("p", {}, terms.text)),
      element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "terms-yes",
        onclick: event => guarded(async () => {
        await call("terms_accept", { version: terms.version, place: terms.place });
        isAgreed = true;
        close();
      })(event.currentTarget) }, "Принимаю"), button("Не сейчас", "terms-no", () => close()))),
        { wide: true, onClose: () => resolve(isAgreed) });
  }).finally(() => {
    asking = null;
  });
  return asking;
}

// ---------------------------------------------------------------- announcements

const LOOK_AGAIN_MS = 600000;
const heard = { at: 0, list: [], isComing: null };

async function announcements() {
  if (heard.at < Date.now() - LOOK_AGAIN_MS) {
    heard.at = Date.now();
    heard.isComing = call("announcements", {}).catch(() => ({ announcements: [] })).then(answer => {
      heard.list = answer.announcements;
    });
  }
  await heard.isComing;
  return heard.list;
}

function seen(entry) {
  heard.list = heard.list.filter(other => other !== entry);
  call("announcement_seen", { announcement: entry.id }).catch(() => {});
}

// The address was checked by the service (https:// or an address of this page); a foreign one opens beside.
const linkOf = (entry, onPress) => (entry.link ? element("a", { class: "primary", href: entry.link, onclick: onPress,
  ...(entry.link.startsWith("#/") ? {} : { target: "_blank", rel: "noopener noreferrer" }) },
  entry.button || "Открыть") : null);

function openImportant(entry) {
  const close = openDialog(entry.title, element("div", { class: "stack", "data-part": "announcement" },
    element("p", { class: "plaintext" }, entry.text),
    element("div", { class: "actions" }, linkOf(entry, () => close()), button("Понятно", "announcement-ok", () => close()))),
      { onClose: () => seen(entry) });
}

const showImportant = () => announcements().then(list => {
  const entry = list.find(known => known.important);
  entry && !document.querySelector(".layer") && openImportant(entry);
});

// On the list: an important one as a window, the others as one strip under the head.
function listTop(list) {
  announcements().then(entries => {
    const bar = list.root.querySelector(".listbar");
    const entry = entries.find(known => !known.important);
    if (bar && entry) {
      const strip = element("aside", { class: "newsstrip", "data-announcement": entry.id }, icon("bell", 18),
        element("div", {}, element("b", {}, entry.title), " ", entry.text),
        linkOf(entry, () => done()), iconButton("close", "Скрыть объявление", () => done(), { class: "tool small" }));
      const done = () => {
        seen(entry);
        strip.remove();
      };
      bar.after(strip);
    }
  });
  showImportant();
  return [];
}

// ---------------------------------------------------------------- what was found on this board

function buildFindings(side) {
  const { screen } = side;
  const box = element("div", { class: "stack", "data-part": "findings" }, element("p", { class: "muted" }, "Смотрю…"));
  const show = async () => {
    const { findings, label_name: labelName, needed } = await call("findings", { board: screen.boardId });
    const open = findings.filter(entry => entry.state === "open");
    const mistakes = findings.filter(entry => entry.state !== "open");
    const line = entry => {
      const object = screen.store.objects.get(entry.object);
      const decide = state => guarded(async () => {
        await call("finding_decide", { board: screen.boardId, object: entry.object, detector: entry.detector, hash: entry.hash, state });
        await show();
      });
      return element("li", { class: "findingrow", "data-finding": entry.object },
        element("button", { type: "button", class: "row", disabled: !object, onclick: () => screen.showObject(object) },
        element("b", {}, entry.detector_name),
        element("span", {}, entry.mask), element("small", { class: "muted" },
          entry.field === "picture" ? "слова на картинке" : entry.field === "text" ? "" : "скрыто: не видно на холсте")),
      entry.state === "open" ? button("Это ошибка", "finding-mistake", decide("mistake"))
        : button("Всё-таки верно", "finding-open", decide("open")));
    };
    const { labels } = await call("labels", {});
    box.replaceChildren(...[element("p", { class: "muted" },
      "Уберите личное и секретное с доски, поставьте доске нужную метку или отметьте ошибку поиска."),
      needed ? element("p", { class: "askbox", "data-part": "needed" },
        `Для найденного нужна метка «${needed.name}», сейчас ${labelName ? `«${labelName}»` : "метки нет"}.`) : null,
      labels.length ? field("Метка доски", choose([["", "без метки"], ...labels.map(({ id, name }) => [id, name])],
        labels.find(entry => entry.name === labelName)?.id || "", value => guarded(async () => {
        await call("board_label", { board: screen.boardId, label: value });
      }, "Метка поставлена")().then(show), { "data-action": "finding-label" })) : null,
        open.length ? element("ul", { class: "rows" }, open.map(line)) : element("p", {}, "Открытых находок нет."),
      mistakes.length ? element("h3", {}, "Отмечено как ошибка") : null, mistakes.length
        ? element("ul", { class: "rows" }, mistakes.map(line)) : null].filter(Boolean));
  };
  show().catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return [box];
}

const labelSign = ({ id, name, color }) => element("i", { class: `sign labelsign ${color}`, "data-label-sign": id,
  title: `Метка важности: ${name}` }, name);

// --------------------------------------------------------------- functions for a person: what is off may be asked for, a new one is judged

function askRows() {
  const box = element("div", { class: "stack", "data-part": "functions" });
  const show = async () => {
    const { features } = await call("features", {});
    const act = (operation, given, message) => guarded(async () => {
      await call(operation, given);
      await show();
    }, message);
    const off = features.filter(feature => !feature.has);
    const early = features.filter(feature => feature.has && feature.is_early);
    box.replaceChildren(...off.map(feature => element("div", { class: "person-row", "data-function": feature.id },
      element("span", { class: "grow" }, feature.name),
      feature.asked ? element("span", { class: "muted" }, "просьба отправлена")
        : button("Попросить", "function-ask", act("feature_ask", { feature: feature.id }, "Просьба отправлена")))),
    ...early.map(feature => element("div", { class: "person-row", "data-function": feature.id },
      element("span", { class: "grow" }, feature.name, element("small", { class: "muted" }, " пробная")),
      choose([["", "Оценить…"], ...[5, 4, 3, 2, 1].map(mark => [String(mark), "★".repeat(mark)])], "",
        mark => mark && act("feature_say", { feature: feature.id, mark: Number(mark) }, "Спасибо, отзыв записан")(),
        { "data-action": "function-say", "aria-label": `Оценить: ${feature.name}` }))));
    box.parentElement?.toggleAttribute("hidden", !off.length && !early.length);
  };
  show().catch(() => box.parentElement?.setAttribute("hidden", ""));
  return box;
}

const officeLink = () => {
  const link = element("a", { class: "ghost", href: "#/admin", "data-action": "office", hidden: true }, icon("shield", 18),
    " Управление досками");
  call("office_home", {}).then(() => {
    link.hidden = false;
  }).catch(() => {});
  return link;
};

export const officeBlock = {
  name: "office",
  icons: { shield: "M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6z", alert: "M12 4l9 16H3zM12 10v4M12 17v.5" },
  routes: [{ pattern: /^#\/admin(?:\/([a-z]+))?(?:\/([a-z0-9_]+))?$/, open: ([, part, more],
    page) => page.openScreen(new OfficePage(page.root, part, more)) }],
  listTop,
  panels: { findings: { title: "Личное и секретное", build: buildFindings } },
  top: screen => {
    const { label, found } = screen.store.signs || {};
    return [label ? labelSign(label) : null, found && !isGuest() ? element("button",
      { type: "button", class: "tool foundbutton", title: "На доске личные или секретные данные", "data-side": "findings",
      "aria-label": `Личные или секретные данные: ${found}`, onclick: () => screen.side.toggle("findings") }, icon("alert"),
        element("i", { class: "badge" }, String(found))) : null].filter(Boolean);
  },
  boardMenu: screen => (screen.store.mayEdit && !isGuest() ? [{ name: "findings", icon: "shield", label: "Личное и секретное",
    run: () => screen.side.open("findings") }] : []),
  settings: () => (isGuest() || !readToken() ? [] : [section("office", "Студия", [askRows()]), section("officelink", "", [officeLink()])]),
  start: () => {
    isGuest() || showImportant();
    return [];
  },
  startPage: () => setTermsWindow(askTerms),
};
