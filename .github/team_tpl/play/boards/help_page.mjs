// «Подключить помощника», address #/helper (catalogue "mcp-tutorials"): how Claude, ChatGPT, Codex and own programs come to the boards.
// Open without a sign-in: nothing here is a secret.
import { addressOf, isGuest, readToken, serviceAddress } from "./api.mjs";
import { element } from "./dom.mjs";
import { copyText } from "./manage.mjs";
import { button } from "./page_parts.mjs";

const code = text => element("div", { class: "codeline" }, element("pre", { class: "codebox" }, text),
  button("Скопировать", "copy-code", () =>
  copyText(text, "Скопировано")));
const steps = (...list) => element("ol", {}, list.map(entry => element("li", {}, entry)));
const part = (name, title, ...content) => element("section", { class: "stack", "data-help": name }, element("h2", {}, title), content);

export function openHelp(_, page) {
  const api = addressOf("api");
  const mcp = `${api}/v1/mcp`;
  document.title = "Подключить помощника · Доски";
  page.root.replaceChildren(element("article", { class: "helppage", "data-part": "connect" },
    element("a", { class: "ghost", href: "#/" }, "Все доски"), element("h1", {}, "Подключить помощника"),
    element("p", {}, "Помощник видит на досках то же, что вы, и ничего больше. Что ему можно, вы выбираете, когда пускаете его."),
    part("claude-code", "Claude Code",
      steps("Выполните команду в терминале:", "Наберите /mcp, выберите studio-boards и войдите: откроется страница трекера.",
      "Отметьте права для досок и нажмите «Пустить».")
      , code(`claude mcp add --transport http studio-boards ${mcp}`)),
    part("claude", "Claude на сайте и в телефоне", steps("Настройки, «Коннекторы», «Добавить свой коннектор».",
      "Вставьте адрес ниже и нажмите «Подключить».",
      "Войдите в трекер и отметьте права для досок."), code(mcp)),
    part("chatgpt", "ChatGPT", steps("Настройки, «Приложения и коннекторы», включите режим разработчика.",
      "Создайте коннектор, вставьте адрес, вход: OAuth.",
      "Войдите в трекер и отметьте права для досок."), code(mcp)),
    part("codex", "Codex", steps("Добавьте в файл ~/.codex/config.toml:", "Выполните codex mcp login studio-boards."),
      code(`[mcp_servers.studio-boards]\nurl = "${mcp}"`)),
    part("cursor", "Cursor и другие", steps("В настройках MCP добавьте сервер с этим адресом. Вход программа откроет сама."),
      code(JSON.stringify({ mcpServers: { "studio-boards": { url: mcp } } }, null, 2))),
    part("ask", "О чём просить", element("ul", {}, ["«Прочитай доску «Дорожная карта» и скажи, какие вопросы открыты»",
      "«Сделай доску «Разбор тестов» и разложи эти отзывы по рамкам»", "«Нарисуй схему: Старт → Бой → Победа?»"].map(text => element("li",
        {}, text)))),
    part("api", "Своя программа", element("p", {},
      "Ключ с выбранными правами выпускают в трекере: «Мой вход», «Программы». Дальше обычные запросы:"),
      code(`curl ${api}/v2/boards -H "Authorization: Bearer КЛЮЧ"`), element("div", { class: "actions" },
        element("a", { class: "ghost", href: serviceAddress("/v2/openapi.json"), target: "_blank", rel: "noopener" },
          "Описание всех адресов"),
        element("a", { class: "ghost", href: "../tracker/#/account?part=programs" }, "Мои ключи"))),
    part("trouble", "Если не выходит", element("ul", {}, [["«Ключу не дали права…»", "Впустите программу заново и отметьте нужное право."],
      ["«Предел обращений…»", "Подождите столько секунд, сколько сказано. Предел меняет управляющий досками."],
      ["«Агентам и программам доски закрыты»", "Так решил владелец студии: «Управление досками», «Программы»."]].map(([words, answer]) =>
      element("li", {}, element("b", {}, words), ` ${answer}`)))),
    readToken() && !isGuest() ? null : element("p", { class: "muted" }, "Чтобы подключить помощника, нужен вход в студию.")));
}
