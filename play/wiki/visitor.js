// Whoever comes by a link without a login (spec WK-06, core/weblinks.mjs): they say their name when they may write, and get the ordinary
// page of the wiki with one place in it. The number of the link stands in this tab only.
import { call, readToken, useVisitor } from "./api.js";
import { make } from "./dom.js";
import { pageAddress } from "./render.js";
import { problemText } from "./state.js";

const KEPT = "wiki_link";
const readKept = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT));
  } catch {
    return null;
  }
};
const use = ({ id, name }) => useVisitor(`link:${id}:${encodeURIComponent(name)}`);

// The same tab goes on after a reload; somebody with a login of their own is themselves again on every other address.
export function takeVisitor(route) {
  const kept = readKept();
  if (route.name === "link") {
    return { id: route.value, name: kept?.id === route.value ? kept.name : "" };
  }
  if (kept && !readToken()) {
    use(kept);
  }
  return null;
}

// Asks the name when it is needed, then leads to the page of the link.
export async function openByLink({ id, name }, { showGate, start }) {
  use({ id, name });
  let me;
  try {
    me = await call("me", {});
  } catch (error) {
    useVisitor("");
    showGate(error.isOffline ? "Нет связи" : "Ссылка не открылась", problemText(error));
    return;
  }
  const enter = given => {
    sessionStorage.setItem(KEPT, JSON.stringify({ id, name: given }));
    use({ id, name: given });
    history.replaceState(null, "", pageAddress(me.link.path));
    start();
  };
  if (me.link.level === "view" || name) {
    enter(name);
    return;
  }
  const field = make("input", { "aria-label": "Ваше имя", autocomplete: "name", maxlength: 60, required: true });
  showGate("Как вас подписать", "Вы открываете страницу по ссылке, без входа. Имя увидят те, кто читает ваши комментарии и правки.",
    make("form", { class: "form-lines", onsubmit: event => {
      event.preventDefault();
      if (field.value.trim()) {
        enter(field.value.trim());
      }
    } }, field, make("button", { type: "submit", class: "primary", text: "Открыть страницу", data: { role: "link-enter" } })));
  field.focus();
}
