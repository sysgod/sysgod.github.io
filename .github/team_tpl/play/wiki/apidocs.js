// The tab «Команды» (spec WK-07): what a program can ask the wiki for, in the words of the service itself, with examples that the gate
// runs.
import { call, serviceAddress } from "./api.js";
import { LEVEL_WORDS, part } from "./deskparts.js";
import { button, make } from "./dom.js";
import { devSwitch } from "./devmode.js";
import { soft } from "./screens.js";
import { copyText } from "./state.js";

const LANGUAGES = {
  curl: (address, name, given) =>
    `curl -X POST ${address}${name} \\\n  -H "Authorization: Bearer $WIKI_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d `
    + `'${JSON.stringify(given)}'`,
  JavaScript: (address, name, given) =>
    `const answer = await fetch("${address}${name}", {\n  method: "POST",\n  headers: { Authorization: \`Bearer `
    + `\${process.env.WIKI_KEY}\`, "Content-Type": "application/json" },\n  body: JSON.stringify(${JSON.stringify(
    given)}),\n});\nconsole.log(await answer.json());`,
  Python: (address, name, given) =>
    `import json, os, urllib.request\n\nrequest = urllib.request.Request("${address}${name}",\n    `
    + `data=json.dumps(json.loads(${JSON.stringify(JSON.stringify(given))})).encode(),\n    headers={"Authorization": f"Bearer `
    + `{os.environ['WIKI_KEY']}", "Content-Type": "application/json"})\nprint(json.load(urllib.request.urlopen(request)))`,
};
let language = "curl";

function command(entry, address) {
  const code = make("pre", { class: "command" }, make("code", { text: LANGUAGES[language](address, entry.name, entry.example) }));
  const args = entry.args.map(arg => make("li", {}, make("code", { text: arg.name }),
    " ", make("span", { text: arg.about }), arg.isNeeded ? null : make("span", { text: " (по желанию)" })));
  return make("details", { class: "command-card", data: { command: entry.name } },
    make("summary", {}, make("code", { text: entry.name }), make("span", { text: entry.summary })), make("div", { class: "form-lines" },
    make("small", { class: "soft", text: `Право ключа: ${LEVEL_WORDS[entry.level]}` }),
      args.length ? make("ul", { class: "command-args" }, args) : soft("Полей нет."), code,
    make("div", { class: "actions chips" },
      button("Скопировать пример", () => copyText(code.textContent, "Пример скопирован"),
      { class: "quiet small", icon: "copy", data: { role: "copy-example" } }))));
}

export async function drawDocs(box, redraw) {
  const docs = await call("api_docs");
  const address = `${serviceAddress()}/v1/`;
  const list = make("div", {});
  const show = words => list.replaceChildren(
    ...docs.groups.map(group =>
    ({ ...group, operations: group.operations.filter(entry => `${entry.name} ${entry.summary}`.toLowerCase().includes(words)) }))
    .filter(group => group.operations.length)
      .map(group => part(group.title, "", ...group.operations.map(entry => command(entry, address)))));
  const find = make("input", { type: "search", "aria-label": "Найти команду", placeholder: "Команда или что нужно сделать",
    oninput: () => show(find.value.trim().toLowerCase()) });
  show("");
  box.append(soft(`Каждая команда: POST на ${address}<имя> с ключом с вкладки «Ключи». Ответ в JSON, при отказе поле error говорит причину `
    + `словами. До ${docs.a_minute} вызовов в минуту.`),
    make("ul", { class: "command-args" },
      make("li", {}, "Заголовок ", make("code", { text: "X-Request-Key" }),
      " (или Idempotency-Key): тот же вызов дважды не сделает работу дважды."),
      make("li", {}, "Заголовок ", make("code", { text: `X-Wiki-Version: ${docs.versions.at(-1)}` }),
        " закрепляет поведение: старые программы не ломаются."),
      make("li", {}, "Поле ", make("code", { text: "base" }),
        ": версия, которую вы читали. Если страницу изменили, вики соединит правки или честно откажет.")),
    make("div", { class: "library-tools" }, find,
      make("div", { class: "screen-tabs", role: "group", "aria-label": "Язык примеров" },
      Object.keys(LANGUAGES).map(name => button(name, () => {
      language = name;
      redraw();
    }, { "aria-pressed": String(name === language), data: { language: name } })))), devSwitch(), list);
}
