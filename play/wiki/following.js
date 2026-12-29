// What is sent to me about a page (spec WK-06): everything, only comments, only answers and my name; for a table every edit of a value or
// only the important ones. And news in the notifications of this device.
import { call } from "./api.js";
import { button, make, openMenu, toast } from "./dom.js";
import { notifications } from "./install.mjs";
import { problemText } from "./state.js";

const LEVELS = { all: "Всё: правки и комментарии", comments: "Только комментарии", mentions: "Только ответы и моё имя" };
const BASES = { all: "Любая правка таблицы", important: "Только важное: новые строки, статус, человек, срок" };

// page: { path, following, follow: { level, base } | null, text }
export function followMenu(anchor, page) {
  const now = { level: page.follow?.level || "all", base: page.follow?.base || "all" };
  const set = async (given, words) => {
    try {
      await call("follow", { path: page.path, ...given });
      page.following = given.on !== false;
      page.follow = page.following ? { ...now, ...given } : null;
      toast(words);
    } catch (error) {
      toast(problemText(error));
    }
  };
  const pick = (names, field) => Object.entries(names)
    .map(([value, label]) => ({ label, role: `${field}-${value}`, isActive: page.following && now[field] === value,
    run: () => set({ ...now, on: true, [field]: value }, `Придёт: ${label[0].toLowerCase()}${label.slice(1)}`) }));
  openMenu(anchor, [{ words: page.following ? "Вы следите за страницей" : "Вы не следите за страницей" }, ...pick(LEVELS, "level"),
    ...(page.text.includes("```table") ? [{ words: "Правки в таблицах" }, ...pick(BASES, "base")] : []),
    page.following
    ? { label: "Не следить", icon: "close", role: "follow-off", run: () => set({ on: false }, "Больше не следите за страницей") } : null],
  { label: "Что присылать о странице" });
}

const STATES = { missing: "Этот браузер не умеет показывать уведомления. На iPhone сначала добавьте вики на экран «Домой».",
  blocked: "Браузеру запрещено показывать уведомления вики. Разрешите их рядом с адресом страницы." };

// For the settings: news of the wiki in the notifications of this phone or computer. Off until the person turns it on.
export function deviceNews() {
  const box = make("div", {}, make("small", { class: "soft", text: "Смотрю…" }));
  const draw = async () => {
    const now = await notifications.state().catch(() => "missing");
    if (STATES[now]) {
      box.replaceChildren(make("small", { class: "soft", text: STATES[now] }));
      return;
    }
    const isOn = now === "on";
    box.replaceChildren(button(isOn ? "Не показывать на этом устройстве" : "Показывать на этом устройстве", async event => {
      event.currentTarget.disabled = true;
      try {
        await (isOn ? notifications.turnOff(call) : notifications.turnOn(call));
        toast(isOn ? "Уведомлений здесь больше не будет" : "Готово: вести придут и сюда");
      } catch (error) {
        toast(error.status === undefined ? error.message : problemText(error));
      }
      draw();
    }, { class: "quiet small", icon: "bell", data: { setting: "push", state: now } }), make("small", { class: "soft",
      text: "О каждой вести один раз. Не придёт то, что уже прочитано, и то, что случилось на открытой странице." }));
  };
  draw();
  return box;
}
