// The window where somebody else's page lets a person choose a board (catalogue "boards-picker"): #/pick?site=https://page.example&many=1.
// The answer goes to that one site only, after a press: { kind: "studio-boards-picked", boards: [{ id, title, url }] }. It gives no rights.
import { call, readToken } from "./api.mjs";
import { element } from "./dom.mjs";
import { button } from "./page_parts.mjs";

const MOST_SHOWN = 60;

function siteOf(query) {
  try {
    const { origin, protocol, hostname } = new URL(new URLSearchParams(query || "").get("site") || "");
    return protocol === "https:" || ["localhost", "127.0.0.1"].includes(hostname) ? origin : "";
  } catch {
    return "";
  }
}

export async function openPicker([, query], page) {
  const site = siteOf(query);
  const isMany = new URLSearchParams(query || "").get("many") === "1";
  if (!window.opener || !site) {
    page.showState("Выбор доски", "Это окно открывает другая страница, когда просит выбрать доску.", page.toList());
    return;
  }
  if (!readToken()) {
    page.showState("Сначала войдите", "Войдите в студию в этом браузере и нажмите кнопку на той странице ещё раз.",
      element("a", { class: "primary",
      href: "#/" }, "Войти"));
    return;
  }
  const chosen = new Map();
  const list = element("ul", { class: "rows", "data-part": "pick-list" });
  const send = button("Отдать странице", "pick-send", () => {
    window.opener.postMessage({ kind: "studio-boards-picked", boards: [...chosen.values()] }, site);
    window.close();
  }, { class: "primary", disabled: true });
  const load = async words => {
    const { boards } = await call("boards", words ? { query: words } : {});
    list.replaceChildren(...boards.slice(0, MOST_SHOWN).map(({ id, title, author_name: author }) => element("li", {},
      element("label", { class: "check pickline" },
      element("input", { type: isMany ? "checkbox" : "radio", name: "board", value: id, checked: chosen.has(id), onchange: event => {
        isMany || chosen.clear();
        event.currentTarget.checked ? chosen.set(id, { id, title, url: `${location.href.split("#")[0]}#/${id}` }) : chosen.delete(id);
        send.disabled = !chosen.size;
      } }), element("span", {}, title, element("small", { class: "muted" }, author || ""))))), ...(boards.length ? []
      : [element("li", { class: "empty" }, "Таких досок нет")]));
  };
  let waiting = 0;
  const search = element("input", { type: "search", placeholder: "Найти доску", "aria-label": "Найти доску", oninput: () => {
    clearTimeout(waiting);
    waiting = setTimeout(() => load(search.value.trim()).catch(page.showProblem), 250);
  } });
  page.root.replaceChildren(element("section", { class: "pickpage stack", "data-part": "picker" }, element("h1", {}, "Выбор доски"),
    element("p", {}, element("b", {}, new URL(site).host),
      " получит название и адрес выбранного. Открыть доску по ним сможет только тот, кому она "
      + "и так открыта."), search, list, element("div", { class: "actions" }, send,
        button("Отмена", "pick-cancel", () => window.close()))));
  await load("").catch(page.showProblem);
}
