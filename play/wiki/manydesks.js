// The wiki, the tracker and the boards as programs on many computers at once (dep-silent): the ready rule of the browser
// WebAppInstallForceList for
// Chrome and Edge. The page only writes the text of the rule into a file; it changes nothing until the owner puts it in its place by hand.
import { button, make } from "./dom.js";
import { copyText, state } from "./state.js";
import { saveFile } from "./transfer.js";

const BROWSERS = { Chrome: "SOFTWARE\\Policies\\Google\\Chrome", Edge: "SOFTWARE\\Policies\\Microsoft\\Edge" };
const RULE = "WebAppInstallForceList";

const folderAddress = place => new URL(place, `${location.origin}${location.pathname}`).href.replace(/[?#].*$/, "");
export const deskApps = () => [["Документы студии", "./"], ["Трекер студии", state.config.tracker || "../tracker/"],
  ["Доски студии", state.config.boards || "../boards/"]]
  .map(([name, place]) =>
    ({ url: folderAddress(place), default_launch_container: "window", create_desktop_shortcut: true, fallback_app_name: name }));

const inQuotes = text => `"${text.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
export const regText = apps =>
  ["Windows Registry Editor Version 5.00", "", ...Object.values(BROWSERS).flatMap(place => [`[HKEY_LOCAL_MACHINE\\${place}]`,
  `"${RULE}"=${inQuotes(JSON.stringify(apps))}`, ""])].join("\r\n");
export const jsonText = apps => JSON.stringify({ [RULE]: apps }, null, 2);

// The registry reads Russian names only from UTF-16 with its mark.
function inUtf16(text) {
  const words = new Uint16Array(text.length + 1);
  words[0] = 0xFEFF;
  for (let index = 0; index < text.length; index++) {
    words[index + 1] = text.charCodeAt(index);
  }
  return new Blob([words], { type: "application/octet-stream" });
}

const STEPS = ["Скачайте файл. Сам он ничего не меняет.",
  "Windows: откройте .reg на каждом компьютере с правами администратора или раздайте его групповой политикой. Mac и Linux: положите JSON "
    + "в управляемые правила браузера.",
  "Перезапустите браузер. Проверить: chrome://policy или edge://policy, там появится WebAppInstallForceList."];

// For the owner, in the window «На этом устройстве».
export function manyDesks() {
  const apps = deskApps();
  return make("details", { class: "more-settings", data: { role: "many-desks" } },
    make("summary", { text: "Поставить на многие компьютеры разом" }),
    make("div", { class: "form-lines" },
      make("p", { class: "soft",
        text: "Правило для Chrome и Edge: браузер сам поставит документы, трекер и доски программами. Человек их не удалит, пока правило "
          + "действует." }),
      make("ol", {}, STEPS.map(text => make("li", { text }))),
      make("div", { class: "actions chips" }, button("Файл .reg для Windows", () => saveFile(inUtf16(regText(apps)), "studio-apps.reg"),
        { class: "primary small", icon: "download", data: { role: "desks-reg" } }),
      button("JSON", () => saveFile(new Blob([jsonText(apps)], { type: "application/json" }), "studio-apps.json"),
        { class: "quiet small", icon: "download", data: { role: "desks-json" } }),
      button("Скопировать JSON", () => copyText(jsonText(apps), "Правило скопировано"), { class: "quiet small", icon: "copy" })),
      make("p", { class: "soft",
        text: "Если такое правило уже есть, не ставьте файл поверх: он заменит список целиком. Допишите в него эти строки." }),
      make("pre", { class: "command", data: { role: "desks-text" } }, make("code", { text: jsonText(apps) }))));
}
